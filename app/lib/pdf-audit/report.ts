/**
 * The audit report: a record of one audit of an existing PDF, in the same
 * form as the review report for documents made here (../review-report.ts).
 *
 * It adds what the audit knows about the file, each definite problem and the
 * page it's on (in the JSON), and the SHA-256 of the file itself, so anyone can confirm
 * which file was audited. It is made in the browser and downloaded; nothing
 * is stored or sent anywhere.
 */
import type { Template, TemplateBlock } from "../../types/template";
import type { CheckResult, ManualReview } from "../accessibility-checks";
import {
  REPORT_LIMITS,
  checkResultBlocks,
  formatReportDate,
  paragraph,
  plain,
  reportText,
  reviewSections,
  summaryText,
  table,
  type ReviewReport,
} from "../review-report";
import { flattenPreview, MAX_PREVIEW_NODES, previewNodeText, type ScreenReaderPreview } from "./preview";
import type { AuditedPdf } from "./read";

export const AUDIT_REPORT_FORMAT = "a11y-studio-pdf-audit-report";
export const AUDIT_REPORT_VERSION = 1;

export type AuditReport = Pick<
  ReviewReport,
  "generatedAt" | "reviewer" | "summary" | "automatedChecks" | "manualReview" | "limits"
> & {
  format: typeof AUDIT_REPORT_FORMAT;
  version: typeof AUDIT_REPORT_VERSION;
  file: {
    name: string;
    /** SHA-256 of the file's bytes. */
    fingerprint: string;
    pages: number;
    title: string | null;
    language: string | null;
    tagged: boolean;
    /** The PDF/UA part the file claims, which is not proof that it conforms. */
    claimsPdfUa: string | null;
  };
  /** Every definite problem in the screen reader preview, in reading order. */
  problems: { page: number | null; tag: string; content: string; problem: string }[];
  /** True when the file has more tags than were read or previewed. */
  partial: boolean;
};

export type AuditReportInput = {
  generatedAt: Date;
  reviewerName: string;
  reviewerNotes: string;
  fileName: string;
  fingerprint: string;
  pdf: AuditedPdf;
  preview: ScreenReaderPreview;
  checks: CheckResult[];
  manualReviews: ManualReview[];
  /** Labels of the manual review items the reviewer confirmed. */
  confirmed: ReadonlySet<string>;
};

export function buildAuditReport(input: AuditReportInput): AuditReport {
  const { pdf, preview } = input;
  return {
    format: AUDIT_REPORT_FORMAT,
    version: AUDIT_REPORT_VERSION,
    generatedAt: input.generatedAt.toISOString(),
    reviewer: { name: input.reviewerName.trim(), notes: input.reviewerNotes.trim() },
    file: {
      name: input.fileName,
      fingerprint: input.fingerprint,
      pages: pdf.pageCount,
      title: pdf.title ?? null,
      language: pdf.language ?? null,
      tagged: preview.tagged,
      claimsPdfUa: pdf.pdfUaPart ?? null,
    },
    ...reviewSections(input),
    problems: flattenPreview([...preview.opening, ...preview.nodes, ...preview.outside]).flatMap((node) =>
      node.problems.map((problem) => ({
        page: node.page ?? null,
        tag: node.tag,
        content: previewNodeText(node),
        problem,
      })),
    ),
    partial: pdf.truncated || preview.truncated,
    limits: REPORT_LIMITS,
  };
}

/** The audit report as JSON, for records and tools. */
export function auditReportJson(report: AuditReport) {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/**
 * The report as a document, for the PDF engine to make a tagged PDF of. It is
 * an overview: the problems one by one, and what each check tests, are in the
 * JSON report only.
 */
export function auditReportTemplate(report: AuditReport): Template {
  const { file } = report;

  const blocks: TemplateBlock[] = [
    paragraph(summaryText(report.summary)),
    table(
      "Audit details",
      ["Detail", "Value"],
      [
        ["File", plain(file.name)],
        ["Pages", String(file.pages)],
        ["Title", plain(file.title ?? "") || "None"],
        ["Language", plain(file.language ?? "") || "None"],
        ["Tagged", file.tagged ? "Yes" : "No"],
        ["Reviewer", report.reviewer.name],
        ["Date", formatReportDate(report.generatedAt)],
        ["File fingerprint (SHA-256)", file.fingerprint],
      ],
    ),
  ];
  if (report.partial) {
    blocks.push(
      paragraph(
        `This file has more tags than could be read or previewed in full (the preview stops at ${MAX_PREVIEW_NODES} tags), so problems later in the file may be missing from this report.`,
      ),
    );
  }

  blocks.push(...checkResultBlocks(report));

  return {
    id: "pdf-audit-report",
    title: reportText(`PDF accessibility audit report: ${plain(file.name)}`),
    language: "en",
    pageNumbersEnabled: true,
    blocks,
  };
}

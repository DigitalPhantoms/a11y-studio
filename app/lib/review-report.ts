/**
 * The review report: a record of one accessibility review of a finished
 * document, for the reviewer to keep as evidence.
 *
 * It says which automated checks ran and what each found, what each check
 * can't confirm, which manual review items the reviewer confirmed, who
 * reviewed, when, and fingerprints that tie the report to the exact template
 * and document reviewed.
 *
 * The report is made in the browser and downloaded, as a tagged PDF (made by
 * this app's PDF engine) and as JSON. Nothing is stored or sent anywhere.
 */
import type { Template, TemplateBlock } from "../types/template";
import type { CheckReference, CheckResult, CheckStatus, ManualReview } from "./accessibility-checks";
import { richTextPlainText } from "./rich-text";

export const REVIEW_REPORT_FORMAT = "a11y-studio-review-report";
export const REVIEW_REPORT_VERSION = 1;

export const REPORT_STATUS_LABELS: Record<CheckStatus, string> = {
  pass: "Passed",
  issue: "Needs attention",
  review: "Review",
  "not-applicable": "Not applicable",
};

export const REPORT_LIMITS =
  "This report records what A11y Studio checked and what the reviewer confirmed. It is not a certification of WCAG or PDF/UA conformance, and it is not legal advice or an ADA compliance determination. Automated checks cover a limited set of document-structure rules; review the exported PDF with accessibility tools and assistive technology as well.";

export type ReviewReport = {
  format: typeof REVIEW_REPORT_FORMAT;
  version: typeof REVIEW_REPORT_VERSION;
  /** ISO 8601, in UTC. */
  generatedAt: string;
  reviewer: { name: string; notes: string };
  document: {
    id: string;
    title: string;
    language: string;
    /** SHA-256 of the final document, as checked. */
    fingerprint: string;
  };
  template: {
    id: string;
    title: string;
    /** SHA-256 of the template the document was made from: its version. */
    fingerprint: string;
  };
  summary: {
    applicable: number;
    passed: number;
    issues: number;
    manualConfirmed: number;
    manualTotal: number;
    /** No automated issues and every manual item confirmed. */
    complete: boolean;
  };
  automatedChecks: {
    id: string;
    title: string;
    status: CheckStatus;
    result: string;
    finding: string;
    checks: string;
    limits: string;
    references: CheckReference[];
  }[];
  manualReview: {
    item: string;
    confirmed: boolean;
    why: string;
    references: CheckReference[];
  }[];
  limits: string;
};

export type ReviewReportInput = {
  generatedAt: Date;
  reviewerName: string;
  reviewerNotes: string;
  document: { id: string; template: Template; fingerprint: string };
  template: { id: string; title: string; fingerprint: string };
  checks: CheckResult[];
  manualReviews: ManualReview[];
  /** Labels of the manual review items the reviewer confirmed. */
  confirmed: ReadonlySet<string>;
};

/** Text as one plain line. */
export const plain = (value: string) => richTextPlainText(value).replace(/\s+/g, " ").trim();

/** The summary, the checks and the manual review, as every report records them. */
export function reviewSections(
  input: Pick<ReviewReportInput, "checks" | "manualReviews" | "confirmed">,
): Pick<ReviewReport, "summary" | "automatedChecks" | "manualReview"> {
  const { checks, manualReviews, confirmed } = input;
  const applicable = checks.filter((check) => check.status !== "not-applicable").length;
  const passed = checks.filter((check) => check.status === "pass").length;
  const issues = checks.filter((check) => check.status === "issue").length;
  const manualConfirmed = manualReviews.filter((item) => confirmed.has(item.label)).length;

  return {
    summary: {
      applicable,
      passed,
      issues,
      manualConfirmed,
      manualTotal: manualReviews.length,
      complete: issues === 0 && manualConfirmed === manualReviews.length,
    },
    automatedChecks: checks.map((check) => ({
      id: check.id,
      title: check.title,
      status: check.status,
      result: REPORT_STATUS_LABELS[check.status],
      finding: check.detail,
      checks: check.about.checks,
      limits: check.about.limits,
      references: check.about.references,
    })),
    manualReview: manualReviews.map((item) => ({
      item: item.label,
      confirmed: confirmed.has(item.label),
      why: item.why,
      references: item.references,
    })),
  };
}

export function buildReviewReport(input: ReviewReportInput): ReviewReport {
  return {
    format: REVIEW_REPORT_FORMAT,
    version: REVIEW_REPORT_VERSION,
    generatedAt: input.generatedAt.toISOString(),
    reviewer: { name: input.reviewerName.trim(), notes: input.reviewerNotes.trim() },
    document: {
      id: input.document.id,
      title: plain(input.document.template.title),
      language: input.document.template.language,
      fingerprint: input.document.fingerprint,
    },
    template: {
      id: input.template.id,
      title: plain(input.template.title),
      fingerprint: input.template.fingerprint,
    },
    ...reviewSections(input),
    limits: REPORT_LIMITS,
  };
}

/** The report as JSON, for records and tools. */
export function reviewReportJson(report: ReviewReport) {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/**
 * Text people typed, made safe to put in the report's PDF. Plain strings are
 * escaped by the PDF engine, but "{{name}}" would read as an unfilled
 * placeholder, so an invisible word joiner goes between the braces.
 */
export function reportText(value: string) {
  return value.replace(/\{\{/g, "{⁠{").replace(/\}\}/g, "}⁠}");
}

/** The date for people to read. The JSON report has the exact UTC time. */
export function formatReportDate(iso: string) {
  return new Date(iso).toLocaleString("en", { dateStyle: "long", timeStyle: "short" });
}

let blockCounter = 0;
const id = (prefix: string) => `report-${prefix}-${(blockCounter += 1)}`;

export const heading = (level: "h2" | "h3", text: string): TemplateBlock => ({
  id: id("heading"),
  type: "heading",
  headingLevel: level,
  textContent: text,
});

export const paragraph = (text: string): TemplateBlock => ({
  id: id("paragraph"),
  type: "paragraph",
  textContent: text,
});

export const table = (caption: string, headers: string[], rows: string[][]): TemplateBlock => ({
  id: id("table"),
  type: "table",
  // Findings can quote the document, so every cell is treated as typed text.
  tableData: { caption, headers, rows: rows.map((row) => row.map(reportText)) },
});

export const countNoun = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** Where the review stands, for the top of the report. */
export function summaryText(summary: ReviewReport["summary"]) {
  const toReview = summary.applicable - summary.passed - summary.issues;
  const automated = [
    `${summary.passed} of ${summary.applicable} applicable automated checks passed`,
    summary.issues > 0 && countNoun(summary.issues, "needs attention", "need attention"),
    toReview > 0 && countNoun(toReview, "needs a person to review it", "need a person to review them"),
  ].filter(Boolean);
  return `${summary.complete ? "Review complete" : "Review not complete"}. ${automated.join("; ")}. ${summary.manualConfirmed} of ${summary.manualTotal} manual checks were done.`;
}

/** The results of the checks and the manual review, the reviewer's notes, and the limits. */
export function checkResultBlocks(
  report: Pick<ReviewReport, "automatedChecks" | "manualReview" | "reviewer" | "limits">,
): TemplateBlock[] {
  const { notes } = report.reviewer;
  const blocks: TemplateBlock[] = [
    heading("h2", "Automated checks"),
    table(
      "Automated check results",
      // Cells may break inside a word, but headings don't. The no-break space
      // keeps this column wide enough for "Passed" and "applicable".
      ["Check", "Check\u00a0result", "Finding"],
      report.automatedChecks.map((check) => [check.title, check.result, check.finding]),
    ),
    heading("h2", "Manual review"),
    table(
      "Manual checks",
      ["Check", "Done by reviewer"],
      report.manualReview.map((item) => [item.item, item.confirmed ? "Yes" : "No"]),
    ),
  ];
  if (notes) {
    blocks.push(heading("h2", "Reviewer notes"), paragraph(reportText(notes)));
  }
  blocks.push(heading("h2", "Limits of this report"), paragraph(report.limits));
  return blocks;
}

/**
 * The report as a document, for the PDF engine to make a tagged PDF of. It is
 * an overview: what each check tests, its references and the ids are in the
 * JSON report only.
 */
export function reviewReportTemplate(report: ReviewReport): Template {
  const blocks: TemplateBlock[] = [
    paragraph(summaryText(report.summary)),
    table(
      "Review details",
      ["Detail", "Value"],
      [
        ["Document", report.document.title],
        ["Template", report.template.title],
        ["Reviewer", report.reviewer.name],
        ["Date", formatReportDate(report.generatedAt)],
        ["Document fingerprint (SHA-256)", report.document.fingerprint],
      ],
    ),
    ...checkResultBlocks(report),
  ];

  return {
    id: `review-report-${report.document.id}`,
    title: reportText(`Accessibility review report: ${report.document.title}`),
    language: "en",
    pageNumbersEnabled: true,
    blocks,
  };
}

/** SHA-256 of a value's JSON, in hex. Runs in the browser; nothing is sent. */
export async function fingerprint(value: unknown): Promise<string> {
  return fingerprintBytes(new TextEncoder().encode(JSON.stringify(value)));
}

/** SHA-256 of bytes, such as a file's, in hex. */
export async function fingerprintBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

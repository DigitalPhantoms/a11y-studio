import { describe, expect, it } from "vitest";
import { getPdfAuditChecks, getPdfAuditManualReviews } from "../../app/lib/pdf-audit/checks";
import { buildScreenReaderPreview } from "../../app/lib/pdf-audit/preview";
import type { AuditedPdf, AuditElement } from "../../app/lib/pdf-audit/read";
import {
  AUDIT_REPORT_FORMAT,
  auditReportJson,
  auditReportTemplate,
  buildAuditReport,
} from "../../app/lib/pdf-audit/report";
import { validatePdfTemplate } from "../../app/lib/pdf-validation";
import { fingerprintBytes } from "../../app/lib/review-report";
import { encodeRichText } from "../../app/lib/rich-text";
import { generateInNode } from "../support/engine";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { inspectPdf } from "../support/pdf-inspect";

const element = (role: string, text: string, page = 1): AuditElement => ({
  role,
  standardRole: role,
  text,
  pages: [page],
  content: text ? [{ kind: "text", text }] : [],
});

const auditedPdf = (overrides: Partial<AuditedPdf> = {}): AuditedPdf => ({
  pageCount: 2,
  title: "Sample",
  language: "en",
  displayDocTitle: true,
  marked: true,
  structure: [element("H1", "Sample"), element("P", "Some text.")],
  untagged: [],
  artifactRuns: 0,
  pageText: ["Sample Some text.", ""],
  links: [],
  fields: [],
  fonts: [],
  unmappedRoles: [],
  truncated: false,
  ...overrides,
});

function makeReport(pdf: AuditedPdf, { fileName = "sample.pdf", confirmAll = false, name = "Sample Reviewer", notes = "" } = {}) {
  const manualReviews = getPdfAuditManualReviews(pdf);
  return buildAuditReport({
    generatedAt: new Date("2026-12-18T15:30:00Z"),
    reviewerName: name,
    reviewerNotes: notes,
    fileName,
    fingerprint: "a".repeat(64),
    pdf,
    preview: buildScreenReaderPreview(pdf),
    checks: getPdfAuditChecks(pdf),
    manualReviews,
    confirmed: new Set(confirmAll ? manualReviews.map((item) => item.label) : []),
  });
}

describe("PDF audit report", () => {
  it("records the file, the checks and the review, and round-trips as JSON", () => {
    const report = makeReport(auditedPdf(), { confirmAll: true });
    expect(report.format).toBe(AUDIT_REPORT_FORMAT);
    expect(report.file).toMatchObject({ name: "sample.pdf", pages: 2, tagged: true, claimsPdfUa: null });
    expect(report.automatedChecks).toHaveLength(getPdfAuditChecks(auditedPdf()).length);
    expect(report.summary.complete).toBe(true);
    expect(report.problems).toEqual([]);
    expect(JSON.parse(auditReportJson(report))).toEqual(report);
    expect(auditReportTemplate(report).blocks[0].textContent).toMatch(/^Review complete/);
  });

  it("lists each definite problem with its page, and exports as an accessible PDF", async () => {
    const report = makeReport(
      auditedPdf({ structure: [element("H1", "Sample"), element("H3", "Skipped", 2)] }),
      { notes: "Tested with NVDA." },
    );
    expect(report.summary.complete).toBe(false);
    expect(report.problems).toEqual([
      expect.objectContaining({ page: 2, tag: "H3", problem: "Skips from heading level 1 to level 3." }),
    ]);
    const template = auditReportTemplate(report);
    expect(validatePdfTemplate(template)).toEqual([]);
    const summary = await inspectPdf((await generateInNode(template)).bytes);
    expectAccessiblePdf(summary, template);
    const text = summary.pageText.join(" ");
    // The headings check says what is wrong; the list by page is in the JSON.
    expect(text).toContain("Skips from heading level 1");
    expect(text).not.toContain("Problems by location");
    // Results aren't broken inside a word by a narrow column.
    for (const word of ["Passed", "attention", "applicable"]) expect(text).toContain(word);
    expect(text).toContain("Tested with NVDA.");
  });

  it("reports on an untagged PDF with no title or language", () => {
    const report = makeReport(
      auditedPdf({ structure: undefined, marked: false, title: undefined, language: undefined }),
    );
    expect(report.file).toMatchObject({ tagged: false, title: null, language: null });
    expect(validatePdfTemplate(auditReportTemplate(report))).toEqual([]);
  });

  it("treats text from the file as text, whatever it contains", async () => {
    const hostile = `{{field}} <b>x</b> \u0000\u0007 ${encodeRichText("<p>y</p>")} \ud800 名前 {{{a}}}`;
    const pdf = auditedPdf({
      title: encodeRichText("<p>{{title}}</p>"),
      language: "{{lang}}",
      structure: [element("H3", hostile)],
      unmappedRoles: ["{{role}}"],
    });
    const braces = auditReportTemplate(makeReport(pdf, { fileName: "{{file}}.pdf", name: "{{who}}" }));
    expect(validatePdfTemplate(braces)).toEqual([]);
    const template = auditReportTemplate(makeReport(pdf, { fileName: "Q&A <b>.pdf" }));
    expect(validatePdfTemplate(template)).toEqual([]);
    expectAccessiblePdf(await inspectPdf((await generateInNode(template)).bytes), template);
  });

  it("says when the file was too large to check in full", () => {
    const report = makeReport(auditedPdf({ truncated: true }));
    expect(report.partial).toBe(true);
    const text = auditReportTemplate(report).blocks.map((block) => block.textContent ?? "").join(" ");
    expect(text).toContain("more tags than could be read");
  });

  it("fingerprints a file's bytes with SHA-256", async () => {
    expect(await fingerprintBytes(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

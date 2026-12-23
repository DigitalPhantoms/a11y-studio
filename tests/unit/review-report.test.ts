import { describe, expect, it } from "vitest";
import { getChecks, getManualReviews } from "../../app/lib/accessibility-checks";
import { validatePdfTemplate } from "../../app/lib/pdf-validation";
import {
  REVIEW_REPORT_FORMAT,
  buildReviewReport,
  fingerprint,
  reportText,
  reviewReportJson,
  reviewReportTemplate,
  type ReviewReportInput,
} from "../../app/lib/review-report";
import { fillTemplate, getTemplateFields } from "../../app/lib/template-output";
import type { Template } from "../../app/types/template";
import { kitchenSinkDocument as kitchenSinkTemplate, minimalDocument } from "../fixtures/documents";
import { generateInNode } from "../support/engine";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { inspectPdf } from "../support/pdf-inspect";

// The checker reports on finished documents, with every placeholder filled.
const kitchenSinkDocument = fillTemplate(
  kitchenSinkTemplate,
  Object.fromEntries(getTemplateFields(kitchenSinkTemplate).map((field) => [field.key, "Sample"])),
);

const generatedAt = new Date("2026-12-14T15:30:00Z");

function input(document: Template, overrides: Partial<ReviewReportInput> = {}): ReviewReportInput {
  const manualReviews = getManualReviews(document);
  return {
    generatedAt,
    reviewerName: "  Sample Reviewer ",
    reviewerNotes: "",
    document: { id: "doc-1", template: document, fingerprint: "a".repeat(64) },
    template: { id: "tpl-1", title: "Source template", fingerprint: "b".repeat(64) },
    checks: getChecks(document),
    manualReviews,
    confirmed: new Set(manualReviews.map((item) => item.label)),
    ...overrides,
  };
}

describe("review report", () => {
  it("records the checks, the manual review, the reviewer and the versions", () => {
    const report = buildReviewReport(input(kitchenSinkDocument));
    expect(report.format).toBe(REVIEW_REPORT_FORMAT);
    expect(report.generatedAt).toBe("2026-12-14T15:30:00.000Z");
    expect(report.reviewer.name).toBe("Sample Reviewer");
    expect(report.document).toMatchObject({ id: "doc-1", fingerprint: "a".repeat(64) });
    expect(report.template).toMatchObject({ id: "tpl-1", fingerprint: "b".repeat(64) });
    expect(report.automatedChecks.map((check) => check.id)).toEqual(
      getChecks(kitchenSinkDocument).map((check) => check.id),
    );
    for (const check of report.automatedChecks) {
      expect(check.checks, check.id).not.toBe("");
      expect(check.limits, check.id).not.toBe("");
    }
    expect(report.summary.complete).toBe(report.summary.issues === 0);
  });

  it("says when the review is not complete", () => {
    const report = buildReviewReport(input(kitchenSinkDocument, { confirmed: new Set() }));
    expect(report.summary.complete).toBe(false);
    expect(report.summary.manualConfirmed).toBe(0);
    expect(report.manualReview.every((item) => !item.confirmed)).toBe(true);
    const intro = reviewReportTemplate(report).blocks[0].textContent;
    expect(intro).toMatch(/^Review not complete/);
  });

  it("round-trips as JSON", () => {
    const report = buildReviewReport(input(minimalDocument));
    expect(JSON.parse(reviewReportJson(report))).toEqual(report);
  });

  it("keeps typed braces from reading as placeholders", () => {
    expect(getTemplateFields({ ...minimalDocument, title: reportText("{{name}}") })).toEqual([]);
    const report = buildReviewReport(
      input(minimalDocument, { reviewerName: "{{who}}", reviewerNotes: "Checked {{field}} with NVDA." }),
    );
    expect(validatePdfTemplate(reviewReportTemplate(report))).toEqual([]);
  });

  it("makes a report document that passes the PDF engine's own rules", () => {
    const report = buildReviewReport(input(kitchenSinkDocument, { reviewerNotes: "Tested with NVDA." }));
    expect(validatePdfTemplate(reviewReportTemplate(report))).toEqual([]);
  });

  it("exports as a tagged, accessible PDF", async () => {
    const report = buildReviewReport(input(kitchenSinkDocument, { reviewerNotes: "Tested with NVDA." }));
    const template = reviewReportTemplate(report);
    const summary = await inspectPdf((await generateInNode(template)).bytes);
    expectAccessiblePdf(summary, template);
    const text = summary.pageText.join(" ");
    expect(text).toContain("Sample Reviewer");
    expect(text).toContain("a".repeat(16));
    expect(text).toContain("Tested with NVDA.");
    // An overview: the explanations are in the JSON report only.
    expect(text).not.toContain(report.automatedChecks[0].limits);
    expect(template.blocks.filter((block) => block.type === "heading").map((block) => block.textContent)).toEqual([
      "Automated checks",
      "Manual review",
      "Reviewer notes",
      "Limits of this report",
    ]);
  });

  it("fingerprints content with SHA-256", async () => {
    const one = await fingerprint(minimalDocument);
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(await fingerprint(structuredClone(minimalDocument))).toBe(one);
    expect(await fingerprint({ ...minimalDocument, title: "Changed" })).not.toBe(one);
  });
});

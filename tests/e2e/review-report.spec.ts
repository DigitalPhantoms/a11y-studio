import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { kitchenSinkDocument, kitchenSinkValues } from "../fixtures/documents";
import { fillTemplate } from "../../app/lib/template-output";
import {
  REVIEW_REPORT_FORMAT,
  reviewReportTemplate,
  type ReviewReport,
} from "../../app/lib/review-report";
import { inspectPdf } from "../support/pdf-inspect";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { seedDocument } from "./support/storage";

async function download(page: Page, name: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name }).click(),
  ]);
  return { filename: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

test.describe("review report", () => {
  test("asks for the reviewer, then downloads the report as JSON and as a tagged PDF", async ({ page }) => {
    const { checkerUrl, documentId } = await seedDocument(page, kitchenSinkDocument, {
      values: kitchenSinkValues,
    });
    await page.goto(checkerUrl);
    await expect(page.getByRole("heading", { name: "Your results" })).toBeVisible();

    // Confirm one manual item only: the report records an incomplete review too.
    const checklist = page.getByRole("group", { name: "Manual accessibility review" });
    const boxes = await checklist.getByRole("checkbox").all();
    await boxes[0].check();
    const firstItem = (await boxes[0].locator("xpath=..").innerText()).trim();

    // No name: an error, and focus goes to the field.
    await page.getByRole("button", { name: "Download report (JSON)" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "reviewer" })).toHaveText(
      "Enter the reviewer’s name to create the report.",
    );
    const name = page.getByLabel("Reviewer name (required)");
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute("aria-invalid", "true");

    await name.fill("Sample Reviewer");
    await page.getByLabel("Notes (optional)").fill("Tested with NVDA.");

    const json = await download(page, "Download report (JSON)");
    expect(json.filename).toBe("kitchen-sink-fixture-for-ada-lovelace-accessibility-review.json");
    const report = JSON.parse(json.bytes.toString("utf8")) as ReviewReport;
    expect(report.format).toBe(REVIEW_REPORT_FORMAT);
    expect(report.reviewer).toEqual({ name: "Sample Reviewer", notes: "Tested with NVDA." });
    expect(report.document.id).toBe(documentId);
    expect(report.template.id).toBe(kitchenSinkDocument.id);
    expect(report.document.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(report.template.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(report.summary.complete).toBe(false);
    expect(report.manualReview.filter((item) => item.confirmed).map((item) => item.item)).toEqual([firstItem]);
    expect(Date.now() - Date.parse(report.generatedAt)).toBeLessThan(5 * 60_000);
    await expect(page.getByRole("status").filter({ hasText: "Review report downloaded" })).toHaveText(
      "Review report downloaded as JSON.",
    );

    const pdf = await download(page, "Download report (PDF)");
    expect(pdf.filename).toBe("kitchen-sink-fixture-for-ada-lovelace-accessibility-review.pdf");
    const summary = await inspectPdf(pdf.bytes);
    // The PDF was made by a second click, so only its time differs from the
    // JSON's; the structure checked here doesn't depend on the time.
    expectAccessiblePdf(summary, reviewReportTemplate(report));
    const text = summary.pageText.join(" ");
    expect(text).toContain("Sample Reviewer");
    expect(text).toContain(report.document.fingerprint.slice(0, 16));
    expect(text).toContain(fillTemplate(kitchenSinkDocument, kitchenSinkValues).title);
  });
});

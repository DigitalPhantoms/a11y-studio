import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { kitchenSinkDocument, kitchenSinkValues, minimalDocument } from "../fixtures/documents";
import { fillTemplate } from "../../app/lib/template-output";
import { inspectPdf } from "../support/pdf-inspect";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { seedDocument } from "./support/storage";

async function completeManualReview(page: Page) {
  const checklist = page.getByRole("group", { name: "Manual accessibility review" });
  const boxes = checklist.getByRole("checkbox");
  await expect(boxes.first()).toBeVisible();
  for (const box of await boxes.all()) await box.check();
}

async function downloadPdf(page: Page) {
  const button = page.getByRole("button", { name: /Download tagged PDF/ });
  await expect(button).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const path = await download.path();
  return { filename: download.suggestedFilename(), bytes: await readFile(path) };
}

test.describe("checker and tagged PDF download", () => {
  test("downloads a fully tagged PDF of the completed document", async ({ page }) => {
    const { checkerUrl } = await seedDocument(page, kitchenSinkDocument, { values: kitchenSinkValues });
    await page.goto(checkerUrl);
    await expect(page.getByRole("heading", { name: "Your results" })).toBeVisible();
    await completeManualReview(page);

    const { filename, bytes } = await downloadPdf(page);
    expect(filename).toBe("kitchen-sink-fixture-for-ada-lovelace.pdf");
    const summary = await inspectPdf(bytes);
    expectAccessiblePdf(summary, fillTemplate(kitchenSinkDocument, kitchenSinkValues), {
      allowUnembeddedFonts: ["Helvetica"],
    });
  });

  test("includes document-only additions and adds the document to the library", async ({ page }) => {
    const { checkerUrl } = await seedDocument(page, minimalDocument, {
      additions: [
        { position: 1, block: { id: "added-paragraph", type: "paragraph", textContent: "A paragraph added only to this document." } },
      ],
    });
    await page.goto(checkerUrl);
    await completeManualReview(page);
    const { bytes } = await downloadPdf(page);
    const summary = await inspectPdf(bytes);
    expect(summary.pageText.join(" ")).toContain("A paragraph added only to this document.");

    await page.goto("/doc-library");
    const savedDocuments = page.getByRole("region", { name: "Saved documents" });
    await expect(savedDocuments.getByRole("heading", { name: minimalDocument.title })).toBeVisible();
  });

  test("download stays disabled until the manual review is complete", async ({ page }) => {
    const { checkerUrl } = await seedDocument(page, minimalDocument);
    await page.goto(checkerUrl);
    const button = page.getByRole("button", { name: /Download tagged PDF/ });
    await expect(button).toBeDisabled();
    await expect(page.getByText("Complete the manual review checklist to continue.")).toBeVisible();
    await completeManualReview(page);
    await expect(button).toBeEnabled();
  });

  test("each check explains its limits and links to the standard behind it", async ({ page }) => {
    const { checkerUrl } = await seedDocument(page, minimalDocument);
    await page.goto(checkerUrl);
    await expect(page.getByText(/applicable checks passed/)).toBeVisible();

    const titleCheck = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Document title" }) });
    await titleCheck.getByText("About this check").click();
    await expect(titleCheck.getByText("Whether the title describes the document.", { exact: false })).toBeVisible();
    await expect(titleCheck.getByRole("link", { name: /WCAG 2\.2 success criterion 2\.4\.2 Page Titled/ })).toHaveAttribute(
      "href",
      "https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html",
    );

    // The minimal document has no images, so the image check doesn't apply.
    const imageCheck = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Image alternatives" }) });
    await expect(imageCheck.getByText("Not applicable")).toBeVisible();

    const checklist = page.getByRole("group", { name: "Manual accessibility review" });
    await checklist.getByText("Why this can’t be automated").first().click();
    await expect(checklist.getByRole("link", { name: /1\.4\.3 Contrast \(Minimum\)/ })).toBeVisible();
    // Opening an explanation doesn't count as completing the review.
    await expect(page.getByRole("button", { name: /Download tagged PDF/ })).toBeDisabled();
  });

  test("blocks export while placeholders are empty", async ({ page }) => {
    const { checkerUrl } = await seedDocument(page, kitchenSinkDocument);
    await page.goto(checkerUrl);
    await expect(page.getByText("Complete every document field in the editor before exporting.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Download tagged PDF/ })).toBeDisabled();
  });
});

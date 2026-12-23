import { expect, test } from "@playwright/test";
import { kitchenSinkDocument, kitchenSinkValues, longDocument, minimalDocument } from "../fixtures/documents";
import { seedBuilderDraft, seedDocument } from "./support/storage";
import { expectPageCount, previewControls, waitForPreview } from "./support/preview";

test.describe("PDF preview", () => {
  test("renders a multi-page document and moves between pages", async ({ page }) => {
    await seedBuilderDraft(page, longDocument);
    await page.goto("/preview");
    await waitForPreview(page);
    const controls = previewControls(page);

    await expectPageCount(controls.preview, 10);
    await expect(controls.pageNumber).toHaveValue("1");
    await expect(controls.previousPage).toBeDisabled();

    await controls.nextPage.click();
    await expect(controls.pageNumber).toHaveValue("2");

    await controls.pageNumber.fill("9");
    await controls.pageNumber.press("Enter");
    await expect(controls.pageNumber).toHaveValue("9");
    await expect(page.getByRole("region", { name: "PDF pages, page 9 of 10" })).toBeVisible();

    await controls.pageNumber.fill("10");
    await controls.pageNumber.press("Enter");
    await expect(controls.nextPage).toBeDisabled();
  });

  test("search jumps to the page that contains the text", async ({ page }) => {
    await seedBuilderDraft(page, longDocument);
    await page.goto("/preview");
    await waitForPreview(page);
    const controls = previewControls(page);

    await controls.search.fill("Sixty rows of measurements");
    await controls.findButton.click();
    await expect(controls.pageNumber).toHaveValue("6");
    // pdf.js marks matches in its text layer; there is no accessible role for a
    // highlight, so the class name is the only hook.
    await expect(controls.preview.locator(".textLayer .highlight").first()).toBeVisible();
  });

  test("zoom controls change and reset the scale", async ({ page }) => {
    await seedBuilderDraft(page, minimalDocument);
    await page.goto("/preview");
    await waitForPreview(page);
    const controls = previewControls(page);

    const zoomLabel = controls.preview.getByText(/^\d+%$/);
    const before = Number((await zoomLabel.textContent())?.replace("%", ""));
    await controls.zoomIn.click();
    await expect(zoomLabel).toHaveText(`${before + 10}%`);
    await controls.zoomOut.click();
    await controls.zoomOut.click();
    await expect(zoomLabel).toHaveText(`${before - 10}%`);
    await controls.fitPage.click();
    await expect(zoomLabel).not.toHaveText(`${before - 10}%`);
  });

  test("shows a document's text, including filled-in placeholders", async ({ page }) => {
    const { workspaceUrl } = await seedDocument(page, kitchenSinkDocument, { values: kitchenSinkValues });
    await page.goto(workspaceUrl);
    await waitForPreview(page);
    const controls = previewControls(page);

    await controls.search.fill("Prepared for Ada Lovelace");
    await controls.findButton.click();
    await expect(controls.preview.locator(".textLayer .highlight").first()).toBeVisible();
  });

  test("updates when the document changes", async ({ page }) => {
    const template = { ...minimalDocument, title: "Preview {{subject}}" };
    const { workspaceUrl } = await seedDocument(page, template, { values: { subject: "first value" } });
    await page.goto(workspaceUrl);
    await waitForPreview(page);
    const controls = previewControls(page);

    const field = page.getByRole("textbox", { name: "Subject" });
    await field.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("zebra crossing");
    await expect(controls.status).toHaveText("PDF updated", { timeout: 60_000 });
    await controls.search.fill("Preview zebra crossing");
    await controls.findButton.click();
    await expect(controls.preview.locator(".textLayer .highlight").first()).toBeVisible();
  });

  test("clicking a block in the preview opens it in the editor", async ({ page }) => {
    const { workspaceUrl } = await seedDocument(page, minimalDocument);
    await page.goto(workspaceUrl);
    await waitForPreview(page);

    // The clickable block areas are drawn over the PDF canvas and are hidden
    // from assistive technology (the editor list is the accessible route), so
    // they can only be found by class.
    const blockAreas = page.locator(".pdfjs-block-bounds-box");
    await expect(blockAreas).toHaveCount(3);
    await blockAreas.nth(1).click();
    const block = page.getByRole("listitem", { name: "Heading block 2" });
    await expect(block).toHaveAttribute("aria-current", "true");
    await expect(block.getByRole("textbox", { name: "Write a descriptive heading" })).toBeFocused();
    // The preview marks the same block, and only that one.
    await expect(page.locator(".pdfjs-block-bounds-box.is-selected")).toHaveCount(1);
  });

  test("clicking a block that holds a field goes to that field while filling in", async ({ page }) => {
    const template = {
      ...minimalDocument,
      blocks: [{ id: "greeting", type: "paragraph" as const, textContent: "Dear {{guest}}, welcome to the event." }],
    };
    const { workspaceUrl } = await seedDocument(page, template, { values: { guest: "Ada" } });
    await page.goto(workspaceUrl);
    await waitForPreview(page);
    await page.locator(".pdfjs-block-bounds-box").first().click();
    await expect(page.getByRole("tab", { name: "Fill in" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("textbox", { name: "Guest" })).toBeFocused();
    await expect(page.locator(".pdfjs-block-bounds-box.is-selected")).toHaveCount(1);
  });

  test("explains how to fix an image that cannot be embedded", async ({ page }) => {
    await seedBuilderDraft(page, {
      ...minimalDocument,
      blocks: [
        ...minimalDocument.blocks,
        { id: "remote-image", type: "image", imageData: { src: "https://example.com/picture.png", altText: "Remote picture" } },
      ],
    });
    await page.goto("/preview");
    const controls = previewControls(page);
    await expect(controls.status).toHaveText("Preview update failed", { timeout: 60_000 });
    await expect(controls.preview.getByRole("alert")).toHaveText(
      "Upload image files into the template. External image URLs are not fetched during PDF generation.",
    );
  });
});

import { expect, type Locator, type Page } from "@playwright/test";

/** The live PDF preview region and its controls. */
export function previewControls(page: Page) {
  const preview = page.getByRole("region", { name: "PDF document preview" });
  return {
    preview,
    status: preview.getByRole("status").first(),
    search: preview.getByRole("searchbox", { name: "Find in document" }),
    findButton: preview.getByRole("button", { name: "Find", exact: true }),
    pageNumber: preview.getByRole("spinbutton", { name: "Page number" }),
    previousPage: preview.getByRole("button", { name: "Previous page" }),
    nextPage: preview.getByRole("button", { name: "Next page" }),
    zoomIn: preview.getByRole("button", { name: "Zoom in" }),
    zoomOut: preview.getByRole("button", { name: "Zoom out" }),
    fitPage: preview.getByRole("button", { name: "Fit page" }),
    pages: preview.getByRole("region", { name: /^PDF pages, page \d+ of/ }),
  };
}

/** Waits until the preview has rendered the current document. */
export async function waitForPreview(page: Page, timeout = 60_000) {
  const { status, pages } = previewControls(page);
  await expect(status).toHaveText("PDF updated", { timeout });
  await expect(pages).toBeVisible({ timeout });
}

/** Page count shown next to the page number input ("of 10"). */
export async function expectPageCount(preview: Locator, count: number) {
  await expect(preview.getByText(`of ${count}`, { exact: true })).toBeVisible();
}

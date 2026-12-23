/**
 * The browser copy of the visitor's work lives in IndexedDB: work saved in
 * localStorage by earlier versions moves over, it survives a reload, other
 * tabs see changes, and it holds far more than localStorage's ~5 MB.
 */
import { expect, test } from "@playwright/test";
import type { Template } from "../../app/types/template";
import { minimalDocument } from "../fixtures/documents";
import { readStoredValue, seedBuilderDraft } from "./support/storage";

const LIBRARY_KEY = "a11y-studio-library-v1";

test.describe("browser storage", () => {
  test("work saved in localStorage moves to IndexedDB and survives a reload", async ({ page }) => {
    const saved: Template = { ...minimalDocument, id: "moved-template", title: "Moved from localStorage" };
    await seedBuilderDraft(page, saved, [saved]);
    await page.goto("/template-library");
    await expect(page.getByText("Moved from localStorage").first()).toBeVisible();

    // Gone from localStorage, kept in IndexedDB.
    await expect.poll(() => page.evaluate((key) => window.localStorage.getItem(key), LIBRARY_KEY)).toBeNull();
    expect(await readStoredValue(page, LIBRARY_KEY)).toContain("Moved from localStorage");

    await page.reload();
    await expect(page.getByText("Moved from localStorage").first()).toBeVisible();
  });

  test("a library larger than localStorage allows is saved and shown in other tabs", async ({ page, context }) => {
    await seedBuilderDraft(page, minimalDocument);
    await page.goto("/template-library");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const other = await context.newPage();
    await other.goto("/template-library");
    await expect(other.getByRole("heading", { level: 1 })).toBeVisible();

    // About 12 MB of text: more than any browser's localStorage holds.
    const big: Template = {
      ...minimalDocument,
      id: "big-template",
      title: "A very large template",
      blocks: [{ id: "big", type: "paragraph", textContent: "x".repeat(6_000_000) }],
    };
    // Save it the way the app does: through the Template Library's import.
    await page.locator("#template-import").setInputFiles({
      name: "big.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(big)),
    });
    await expect(page.getByText("A very large template").first()).toBeVisible();
    await expect.poll(async () => ((await readStoredValue(page, LIBRARY_KEY)) ?? "").length).toBeGreaterThan(6_000_000);
    await expect(page.getByRole("complementary", { name: "Storage problem" })).toHaveCount(0);

    // The other tab picks the change up without a reload.
    await expect(other.getByText("A very large template").first()).toBeVisible();
  });
});

import { expect, test } from "@playwright/test";
import { kitchenSinkDocument } from "../fixtures/documents";
import { seedBuilderDraft } from "./support/storage";
import { waitForPreview } from "./support/preview";

test.describe("PDF style and color", () => {
  test("are chosen separately in the builder, kept after a reload and used by the preview", async ({ page }) => {
    await seedBuilderDraft(page, kitchenSinkDocument);
    await page.goto("/template-builder");
    // The first preview needs React running: a change made before hydration is lost.
    await waitForPreview(page);
    await page.getByRole("tab", { name: "Document Setup" }).click();
    const style = page.getByLabel("PDF style");
    const colors = page.getByRole("group", { name: "PDF color" });
    await expect(style).toHaveValue("classic");
    await expect(colors.getByRole("radio", { name: "Black" })).toBeChecked();

    await style.selectOption({ label: "Modern" });
    // The hint follows React state, so this also confirms the change was applied.
    await expect(style).toHaveAccessibleDescription(/title banner/);
    await colors.getByRole("radio", { name: "Teal" }).check();
    await expect(colors.getByRole("radio", { name: "Teal" })).toBeChecked();
    await waitForPreview(page);

    await page.reload();
    await waitForPreview(page);
    await page.getByRole("tab", { name: "Document Setup" }).click();
    await expect(page.getByLabel("PDF style")).toHaveValue("modern");
    await expect(page.getByRole("group", { name: "PDF color" }).getByRole("radio", { name: "Teal" })).toBeChecked();
    await waitForPreview(page);
  });
});

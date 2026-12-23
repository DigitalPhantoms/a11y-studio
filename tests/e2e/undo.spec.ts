import { expect, test } from "@playwright/test";
import type { Template } from "../../app/types/template";
import { seedBuilderDraft } from "./support/storage";
import { waitForPreview } from "./support/preview";

const draft: Template = {
  id: "undo-test",
  title: "Report",
  language: "en",
  blocks: [
    { id: "p1", type: "paragraph", textContent: "First paragraph." },
    { id: "p2", type: "paragraph", textContent: "Second paragraph." },
  ],
};

test.describe("Template Builder undo and redo", () => {
  test("take back a removed block with the buttons and the keyboard", async ({ page }) => {
    await seedBuilderDraft(page, draft);
    await page.goto("/template-builder");
    // React must be running before the first change, or the change is lost.
    await waitForPreview(page);

    const history = page.getByRole("group", { name: "Edit history" });
    const undoButton = history.getByRole("button", { name: "Undo" });
    const redoButton = history.getByRole("button", { name: "Redo" });
    const count = page.locator(".panel-count").first();
    const status = page.getByRole("status").filter({ hasText: /Undid|Redid|Nothing/ });

    await expect(undoButton).toHaveAttribute("aria-disabled", "true");
    await expect(count).toHaveText("2 blocks");

    await page.getByRole("button", { name: "Remove paragraph block 1" }).click();
    await expect(count).toHaveText("1 block");
    await expect(undoButton).toHaveAttribute("aria-disabled", "false");

    // Pressed from the keyboard: focus must stay on Undo. (Safari doesn't
    // focus a button that is clicked with a mouse, so a click can't test this.)
    await undoButton.focus();
    await page.keyboard.press("Enter");
    await expect(count).toHaveText("2 blocks");
    await expect(status).toHaveText("Undid removed paragraph block 1.");
    await expect(undoButton).toBeFocused();
    await expect(redoButton).toHaveAttribute("aria-disabled", "false");

    await page.keyboard.press("ControlOrMeta+Shift+Z");
    await expect(count).toHaveText("1 block");
    await page.keyboard.press("ControlOrMeta+Z");
    await expect(count).toHaveText("2 blocks");

    // Pressing Undo with nothing left says so and keeps focus on the button.
    // (Playwright won't click an aria-disabled button, so use the keyboard.)
    await undoButton.focus();
    await page.keyboard.press("Enter");
    await expect(status).toHaveText("Nothing to undo.");
    await expect(undoButton).toBeFocused();
  });

  test("leave Ctrl+Z inside a text field to the field", async ({ page }) => {
    await seedBuilderDraft(page, draft);
    await page.goto("/template-builder");
    await waitForPreview(page);

    const count = page.locator(".panel-count").first();
    await page.getByRole("button", { name: "Remove paragraph block 1" }).click();
    await expect(count).toHaveText("1 block");

    const title = page.locator("#document-title");
    await title.click();
    await title.press("End");
    await title.pressSequentially(" draft");
    await expect(title).toHaveValue("Report draft");
    await title.press("ControlOrMeta+Z");
    // The block removal was not undone from inside the field.
    await expect(count).toHaveText("1 block");
  });

  test("the history is not kept after a reload", async ({ page }) => {
    await seedBuilderDraft(page, draft);
    await page.goto("/template-builder");
    await waitForPreview(page);
    await page.getByRole("button", { name: "Remove paragraph block 1" }).click();
    await expect(page.locator(".panel-count").first()).toHaveText("1 block");

    await page.reload();
    await waitForPreview(page);
    await expect(
      page.getByRole("group", { name: "Edit history" }).getByRole("button", { name: "Undo" }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator(".panel-count").first()).toHaveText("1 block");
  });
});

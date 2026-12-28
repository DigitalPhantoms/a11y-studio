/** How the Template Builder and the document editor open, add and find blocks. */
import { expect, test, type Page } from "@playwright/test";
import type { Template } from "../../app/types/template";
import { minimalDocument } from "../fixtures/documents";
import { waitForPreview } from "./support/preview";
import { seedBuilderDraft, seedDocument } from "./support/storage";

const block = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

async function openBuilder(page: Page, template: Template = minimalDocument) {
  await seedBuilderDraft(page, template);
  await page.goto("/template-builder");
  await waitForPreview(page);
}

test.describe("Template Builder", () => {
  test("opens one block at a time, only when asked", async ({ page }) => {
    await openBuilder(page);
    const open = page.locator('[data-block-id][aria-current="true"]');
    await expect(open).toHaveAccessibleName("Paragraph block 1");

    // Scrolling never opens a block (ATAG A.3.2.3).
    await page.mouse.move(300, 600);
    await page.mouse.wheel(0, 600);
    await expect(open).toHaveAccessibleName("Paragraph block 1");

    // With a pointer, the cursor lands in the text, ready to type.
    const second = block(page, "Heading block 2");
    await second.getByRole("button", { name: /Getting started/ }).click();
    await expect(open).toHaveCount(1);
    await expect(open).toHaveAccessibleName("Heading block 2");
    await expect(second.getByRole("textbox")).toBeFocused();

    // From the keyboard, focus stays on the button that was pressed.
    const toggle = block(page, "Paragraph block 3").getByRole("button", { name: /giraffe/ });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(open).toHaveAccessibleName("Paragraph block 3");
    const pressed = block(page, "Paragraph block 3").getByRole("button", { name: "Paragraph", exact: true });
    await expect(pressed).toBeFocused();
    await expect(pressed).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Enter");
    await expect(open).toHaveCount(0);
  });

  test("adds a block below the open one and puts the cursor in it", async ({ page }) => {
    await openBuilder(page);
    const first = block(page, "Paragraph block 1");
    await first.getByRole("button", { name: "Add block below" }).click();
    await first.getByRole("button", { name: "Callout" }).click();

    const added = block(page, "Callout block 2");
    await expect(added).toHaveAttribute("aria-current", "true");
    await expect(added.getByRole("textbox", { name: "Callout title" })).toBeFocused();
    await expect(block(page, "Heading block 3")).toBeVisible();
  });

  test("keeps focus in the list when a block is removed", async ({ page }) => {
    await openBuilder(page);
    await page.getByRole("button", { name: "Remove paragraph block 1" }).click();
    await expect(
      block(page, "Heading block 1").getByRole("button", { name: /Getting started/ }),
    ).toBeFocused();
  });

  test("saving adds to the library without a download; the backup file is separate", async ({ page }) => {
    await openBuilder(page);
    let downloads = 0;
    page.on("download", () => (downloads += 1));
    await page.getByRole("button", { name: "Save template" }).click();
    await expect(page.getByText("Saved to your Template Library.")).toBeVisible();
    expect(downloads).toBe(0);

    await page.getByRole("button", { name: "More" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download backup file/ }).click();
    expect((await download).suggestedFilename()).toMatch(/\.json$/);
  });

  test("problem links open the tab, block or dialog that holds the field", async ({ page }) => {
    await openBuilder(page, {
      ...minimalDocument,
      logoEnabled: true,
      logo: { src: "", altText: "", everyPage: false },
      blocks: [
        ...minimalDocument.blocks,
        { id: "photo", type: "image", imageData: { src: "", altText: "", caption: "" } },
        { id: "grid", type: "table", tableData: { caption: "", headers: ["A", "B"], rows: [["1", "2"]] } },
      ],
    });
    await page.getByRole("button", { name: "Save template" }).click();

    await page.getByRole("link", { name: /Logo: alternative text/ }).click();
    await expect(page.getByRole("tab", { name: "Document Setup" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#document-logo-alt")).toBeFocused();

    await page.getByRole("link", { name: /Image block 4/ }).click();
    await expect(page.locator("#image-alt-photo")).toBeFocused();

    await page.getByRole("link", { name: /Table block 5/ }).click();
    await expect(page.getByRole("dialog", { name: "Edit table" })).toBeVisible();
    await expect(page.locator("#table-caption-grid")).toBeFocused();
  });

  test("the first block stays open when it is moved", async ({ page }) => {
    await openBuilder(page);
    const first = page.locator(".editor-block").first();
    const id = await first.getAttribute("data-block-id");
    await first.getByRole("button", { name: /^Move down/ }).click();
    const second = page.locator(".editor-block").nth(1);
    await expect(second).toHaveAttribute("data-block-id", id!);
    await expect(second).toHaveAttribute("aria-current", "true");
  });

  test("the Template Library is one click away, beside Save template", async ({ page }) => {
    await openBuilder(page);
    const library = page.locator(".workspace-actions").getByRole("link", { name: "Template Library" });
    await expect(library).toBeVisible();
    await page.getByRole("button", { name: "More" }).click();
    await expect(page.locator(".toolbar-dropdown-menu").getByText("Template Library")).toHaveCount(0);
    await library.click();
    await expect(page).toHaveURL(/\/template-library$/);
  });

  test("a list item's buttons sit clear of its text box", async ({ page }) => {
    await openBuilder(page);
    await page.locator(".add-block-section").getByRole("button", { name: "List" }).click();
    const row = page.locator(".list-editor-row").first();
    const field = await row.locator(".rich-text-editor").boundingBox();
    const indent = await row.getByRole("button", { name: "Indent list item 1" }).boundingBox();
    expect(indent!.y - (field!.y + field!.height)).toBeGreaterThanOrEqual(8);
  });

  test("the site menu opens in front of the sticky bar", async ({ page }) => {
    await openBuilder(page);
    await page.getByRole("button", { name: "My Workspace" }).click();
    const links = page.locator(".dropdown-menu a");
    await expect(links).toHaveCount(3);
    for (const link of await links.all()) {
      // True only if nothing is drawn over the middle of the link.
      expect(await link.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        );
      })).toBe(true);
    }
  });

  test("the tabs work with the arrow keys", async ({ page }) => {
    await openBuilder(page);
    const content = page.getByRole("tab", { name: "Content" });
    const setup = page.getByRole("tab", { name: "Document Setup" });
    await content.focus();
    await page.keyboard.press("ArrowRight");
    await expect(setup).toBeFocused();
    await expect(page.getByRole("tabpanel", { name: "Document Setup" })).toBeVisible();
    await page.keyboard.press("Home");
    await expect(content).toBeFocused();
    await expect(page.getByRole("tabpanel", { name: "Content" })).toBeVisible();
  });

  test("reflows at 320 pixels without scrolling sideways", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openBuilder(page);
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole("tab", { name: "Document Setup" }).click();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
});

test.describe("document editor", () => {
  test("shows only the fields first, and inserts blocks where asked", async ({ page }) => {
    const template: Template = { ...minimalDocument, title: "Notes for {{client_name}}" };
    const { workspaceUrl } = await seedDocument(page, template);
    await page.goto(workspaceUrl);
    await waitForPreview(page);
    await expect(page.getByRole("textbox", { name: "Client Name" })).toBeVisible();
    await expect(block(page, "Paragraph block 1")).toBeHidden();

    await page.getByRole("tab", { name: "Edit Content" }).click();
    const add = async (below: string, type: string) => {
      const card = block(page, below);
      await card.getByRole("button", { name: "Add block below" }).click();
      await card.getByRole("button", { name: type, exact: true }).click();
    };
    await add("Paragraph block 1", "List");
    await expect(block(page, "List block 2")).toHaveAttribute("aria-current", "true");
    // Between two added blocks, then: the new one goes right below the open one.
    await add("List block 2", "Callout");
    await expect(block(page, "Callout block 3")).toHaveAttribute("aria-current", "true");
    await block(page, "List block 2").getByRole("button", { name: /^List/ }).click();
    await add("List block 2", "Paragraph");
    await expect(block(page, "Paragraph block 3")).toHaveAttribute("aria-current", "true");
    await expect(block(page, "Callout block 4")).toBeVisible();
    await expect(block(page, "Heading block 5")).toBeVisible();
  });

  test("moves, drags and removes template blocks like the Template Builder", async ({ page }) => {
    const template: Template = {
      id: "arrange-test",
      title: "Arrange",
      language: "en",
      blocks: ["One", "Two", "Three"].map((textContent, index) => ({
        id: `p${index + 1}`,
        type: "paragraph",
        textContent,
      })),
    };
    const { workspaceUrl } = await seedDocument(page, template);
    await page.goto(workspaceUrl);
    await waitForPreview(page);
    await page.getByRole("tab", { name: "Edit Content" }).click();

    const cards = page.locator(".document-content-editor .editor-block");
    const order = () =>
      cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-block-id")));
    const history = page.getByRole("group", { name: "Edit history" });

    await page.getByRole("button", { name: "Move down paragraph block 1" }).click();
    await expect.poll(order).toEqual(["p2", "p1", "p3"]);
    // The moved block stays the open one.
    await expect(block(page, "Paragraph block 2")).toHaveAttribute("aria-current", "true");

    // The drag handle, from the keyboard.
    await page.getByRole("button", { name: "Reorder paragraph block 3" }).focus();
    await page.keyboard.press("Space");
    await expect(page.locator(".editor-block.is-dragging")).toBeVisible();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Space");
    await expect.poll(order).toEqual(["p2", "p3", "p1"]);

    // p1 is still the open block.
    await page.getByRole("button", { name: "Remove paragraph block 3" }).click();
    await expect.poll(order).toEqual(["p2", "p3"]);
    await expect(block(page, "Paragraph block 2").locator(".block-toggle")).toBeFocused();

    await history.getByRole("button", { name: "Undo" }).click();
    await expect.poll(order).toEqual(["p2", "p3", "p1"]);
    await history.getByRole("button", { name: "Redo" }).click();
    await expect.poll(order).toEqual(["p2", "p3"]);

    // Kept in the draft.
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/Draft saved at/)).toBeVisible();
    await page.reload();
    await waitForPreview(page);
    await page.getByRole("tab", { name: "Edit Content" }).click();
    await expect.poll(order).toEqual(["p2", "p3"]);
  });

  test("undo takes back a filled-in value", async ({ page }) => {
    const template: Template = { ...minimalDocument, title: "Notes for {{client_name}}" };
    const { workspaceUrl } = await seedDocument(page, template);
    await page.goto(workspaceUrl);
    await waitForPreview(page);
    const field = page.getByRole("textbox", { name: "Client Name" });
    await field.click();
    await field.pressSequentially("Ada");
    await expect(field).toHaveText("Ada");
    await page.getByRole("group", { name: "Edit history" }).getByRole("button", { name: "Undo" }).click();
    await expect(field).toHaveText("");
  });
});

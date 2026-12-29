/** Create a Document: a one-time document, from an empty page to its PDF, with no template. */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { inspectPdf } from "../support/pdf-inspect";
import { axeScan } from "./support/axe";
import { waitForPreview } from "./support/preview";
import { readStoredValue } from "./support/storage";

const DRAFTS_KEY = "a11y-studio-document-drafts-v1";

async function openNewDocument(page: Page) {
  await page.goto("/create-document");
  await expect(page).toHaveURL(/documentId=/);
  await expect(page.getByRole("heading", { level: 1, name: "Create a Document" })).toBeVisible();
}

async function write(page: Page, title: string, text: string) {
  await page.getByLabel("Document title").fill(title);
  await page
    .getByRole("region", { name: "Add a Block at the End" })
    .getByRole("button", { name: /Paragraph/ })
    .click();
  // The block's rich text editor, inside its card in the list.
  const editor = page
    .getByRole("list", { name: "Content blocks in reading order" })
    .locator('[contenteditable="true"]');
  await editor.click();
  await page.keyboard.type(text);
  await expect(editor).toContainText(text);
}

test.describe("Create a Document", () => {
  test("stores nothing until the first edit, then lists the document as unfinished", async ({ page }) => {
    await openNewDocument(page);
    await waitForPreview(page);
    expect(await readStoredValue(page, DRAFTS_KEY)).toBeNull();
    expect((await (await axeScan(page)).analyze()).violations).toEqual([]);

    await page.getByLabel("Document title").fill("Board notice");
    await page.getByRole("link", { name: "Document Library", exact: true }).click();
    const section = page.getByRole("region", { name: "Unfinished Documents" });
    await expect(section.getByText(/^Created without a template/)).toBeVisible();
    await section.getByRole("link", { name: "Continue editing Board notice" }).click();
    await expect(page).toHaveURL(/\/create-document\?documentId=/);
    await expect(page.getByLabel("Document title")).toHaveValue("Board notice");
    await page.reload();
    await expect(page.getByLabel("Document title")).toHaveValue("Board notice");
  });

  test("keeps two documents apart", async ({ page }) => {
    await openNewDocument(page);
    await page.getByLabel("Document title").fill("First one");
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "New document" }).click();
    await expect(page.getByLabel("Document title")).toHaveValue("");
    await page.getByLabel("Document title").fill("Second one");
    await page.getByRole("link", { name: "Document Library", exact: true }).click();
    const section = page.getByRole("region", { name: "Unfinished Documents" });
    await expect(section.getByRole("heading", { name: "First one" })).toBeVisible();
    await expect(section.getByRole("heading", { name: "Second one" })).toBeVisible();
  });

  test("won't export an empty document, and says what to fix", async ({ page }) => {
    await openNewDocument(page);
    await page.getByRole("link", { name: /Check & export/ }).click();
    await expect(page.getByText(/The document has no content/)).toBeVisible();
    await page.getByRole("tab", { name: "Document Setup" }).click();
    await page.getByRole("link", { name: "Document title is empty" }).click();
    await expect(page.getByLabel("Document title")).toBeFocused();
    await expect(page).toHaveURL(/\/create-document/);
  });

  test("exports a tagged PDF, prints double braces, and can be edited again from the library copy", async ({ page }) => {
    await openNewDocument(page);
    await write(page, "One-time notice", "Write {{name}} on the form.");
    await page.getByRole("link", { name: /Check & export/ }).click();
    const boxes = page.getByRole("group", { name: "Manual accessibility review" }).getByRole("checkbox");
    await expect(boxes.first()).toBeVisible();
    for (const box of await boxes.all()) await box.check();
    const button = page.getByRole("button", { name: /Download tagged PDF/ });
    await expect(button).toBeEnabled();
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    const summary = await inspectPdf(await readFile(await download.path()));
    expect(summary.pageText.join(" ").replaceAll("\u2060", "")).toContain("{{name}}");

    await page.goto("/doc-library");
    const card = page.getByRole("article");
    await expect(card).toHaveCount(1);
    await expect(card.getByText(/^Created without a template/)).toBeVisible();
    await page.getByLabel("Template", { exact: true }).selectOption({ label: "No template" });
    await expect(card).toHaveCount(1);

    // Import only the finished copy, as on another device: no draft comes with it.
    const [json] = await Promise.all([
      page.waitForEvent("download"),
      card.getByRole("button", { name: /Download JSON/ }).click(),
    ]);
    const file = await json.path();
    await card.getByRole("button", { name: /^Remove/ }).click();
    await expect(card).toHaveCount(0);
    await page.locator("#document-import").setInputFiles({
      name: "notice.json", mimeType: "application/json", buffer: await readFile(file),
    });
    await card.getByRole("link", { name: "Edit again" }).click();
    await expect(page.getByLabel("Document title")).toHaveValue("One-time notice");
    await expect(
      page.getByRole("list", { name: "Content blocks in reading order" }).locator('[contenteditable="true"]'),
    ).toHaveText("Write {{name}} on the form.");
    // Unedited, it can still go straight to the checker.
    await page.getByRole("link", { name: /Check & export/ }).click();
    await expect(page.getByRole("heading", { name: "Your results" })).toBeVisible();
  });

  test("saves a template copy, and opens one for bulk creation", async ({ page }) => {
    await openNewDocument(page);
    await write(page, "Plain letter", "Hello there.");
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Create in bulk from a spreadsheet" }).click();
    await expect(page.getByText(/first type a name in double braces/)).toBeVisible();

    await page.getByLabel("Document title").fill("Letter for {{client_name}}");
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Save as template" }).click();
    await expect(page.getByText(/A copy was saved to your Template Library .* 1 field to fill in/)).toBeVisible();
    await expect(page.getByLabel("Document title")).toHaveValue("Letter for {{client_name}}");

    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Create in bulk from a spreadsheet" }).click();
    await expect(page).toHaveURL(/\/template-library\/.+\/bulk$/);
    await expect(page.getByRole("heading", { name: "Upload Your Data" })).toBeVisible();
  });

  test("undoes a change to the document setup", async ({ page }) => {
    await openNewDocument(page);
    await page.getByRole("tab", { name: "Document Setup" }).click();
    const orientation = page.locator("#document-orientation");
    await orientation.selectOption("landscape");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(orientation).toHaveValue("portrait");
  });

  test("says so when a linked document isn't in this browser", async ({ page }) => {
    await page.goto("/create-document?documentId=missing");
    await expect(page.getByRole("heading", { name: "Document Not Found" })).toBeVisible();
  });
});

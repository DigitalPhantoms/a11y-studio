/** "Save draft" keeps unfinished work to come back to, but never lets an unfinished PDF out. */
import { expect, test } from "@playwright/test";
import type { Template } from "../../app/types/template";
import { minimalDocument } from "../fixtures/documents";
import { axeScan } from "./support/axe";
import { waitForPreview } from "./support/preview";
import { seedBuilderDraft, seedDocument } from "./support/storage";

const unfinished: Template = {
  ...minimalDocument,
  id: "unfinished",
  title: "Notes for {{client_name}}",
  blocks: [
    ...minimalDocument.blocks,
    { id: "photo", type: "image", imageData: { src: "", altText: "", caption: "" } },
  ],
};

test.describe("Save draft", () => {
  test("confirms the save on a first visit, before anything was edited", async ({ page }) => {
    await page.goto("/template-builder");
    await waitForPreview(page);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/^Draft saved to your Template Library/)).toBeVisible();
  });

  test("keeps an unfinished template in the library after another one is started", async ({ page }) => {
    await seedBuilderDraft(page, unfinished);
    await page.goto("/template-builder");
    await waitForPreview(page);

    // The checked save refuses it; the draft save keeps it.
    await page.getByRole("button", { name: "Save template" }).click();
    await expect(page.getByRole("link", { name: /Image block 4/ })).toBeVisible();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/Draft saved to your Template Library .*1 thing to fix/)).toBeVisible();

    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "New template" }).click();
    await expect(page.locator("#document-title")).toHaveValue("New document template");

    await page.goto("/template-library");
    const card = page.getByRole("article").filter({ hasText: unfinished.title });
    await expect(card.getByText(/Unfinished:.*1 thing to fix/)).toBeVisible();
    await card.getByRole("link", { name: "Edit template" }).click();
    await expect(page.locator("#document-title")).toHaveValue(unfinished.title);
  });

  test("lists an unfinished document to continue, and still blocks its PDF", async ({ page }) => {
    const { workspaceUrl, checkerUrl } = await seedDocument(page, unfinished);
    await page.goto("/doc-library");
    await expect(page.getByRole("heading", { name: "No Saved Documents Yet" })).toBeVisible();

    await page.goto(workspaceUrl);
    await waitForPreview(page);
    await page.getByRole("textbox", { name: "Client Name" }).fill("Ada");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/^Draft saved at/)).toBeVisible();

    await page.goto("/doc-library");
    const section = page.getByRole("region", { name: "Unfinished Documents" });
    await expect(section.getByRole("heading", { name: "Notes for Ada" })).toBeVisible();
    expect((await (await axeScan(page)).analyze()).violations).toEqual([]);

    // Removing it can be undone.
    await section.getByRole("button", { name: "Remove draft Notes for Ada" }).click();
    await expect(section).toHaveCount(0);
    await page.getByRole("button", { name: "Undo removing Notes for Ada" }).click();
    await section.getByRole("link", { name: "Continue editing Notes for Ada" }).click();
    await expect(page.getByRole("textbox", { name: "Client Name" })).toHaveText("Ada");

    // Still blocked, even with the whole manual review ticked.
    await page.goto(checkerUrl);
    for (const box of await page.locator(".manual-review-item input").all()) await box.check();
    await expect(page.getByRole("button", { name: /Download tagged PDF/ })).toBeDisabled();
  });

  test("removing a downloaded document doesn't bring its draft back as unfinished", async ({ page }) => {
    const { documentId, workspaceUrl } = await seedDocument(page, minimalDocument);
    await page.evaluate(
      ([id, template]) => {
        const saved = {
          id, templateId: template.id, templateTitle: template.title, title: "Finished one", language: "en",
          createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", values: {}, document: template,
        };
        window.localStorage.setItem("a11y-studio-documents-v1", JSON.stringify({ documents: [saved] }));
      },
      [documentId, minimalDocument] as const,
    );
    await page.goto(workspaceUrl);
    await waitForPreview(page);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/^Draft saved at/)).toBeVisible();

    // One card for one document.
    await page.goto("/doc-library");
    await expect(page.getByRole("article")).toHaveCount(1);
    await page.getByRole("button", { name: "Remove Finished one" }).click();
    await expect(page.getByRole("article")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo removing Finished one" }).click();
    await page.getByRole("link", { name: "Edit again" }).click();
    await expect(page.getByRole("button", { name: "Save draft" })).toBeVisible();
  });
});

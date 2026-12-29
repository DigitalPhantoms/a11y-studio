/**
 * WCAG 2.2 AA sweep of the app's own interface (ATAG 2.0 A.1.1.1).
 *
 * Every route is scanned with axe-core, in the light and the dark theme. axe
 * covers only part of WCAG; the criteria it can't test are checked by the
 * focused tests below and by the manual review in
 * docs/compliance/accessibility-conformance.md.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { Template } from "../../app/types/template";
import { IMAGES, minimalDocument } from "../fixtures/documents";
import { axeScan } from "./support/axe";
import { previewControls, waitForPreview } from "./support/preview";
import { readStoredValue, seedBuilderDraft, seedDocument } from "./support/storage";

const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const STATIC_ROUTES = [
  "/",
  "/about",
  "/accessibility",
  "/how-to-use",
  "/privacy-policy",
  "/settings",
  "/admin",
  "/shared",
  "/invite",
  "/doc-library",
  "/doc-templates",
  "/form-templates",
  "/table-templates",
  "/template-library",
  "/audit-pdf",
  "/create-document",
];

/** Loads every page in this theme, as if the visitor had chosen it. */
async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => window.localStorage.setItem("a11y-studio-theme", value), theme);
}

async function expectNoViolations(page: Page) {
  // Let client components and fonts settle before scanning.
  await page.waitForLoadState("networkidle");
  const results = await (await axeScan(page)).withTags(WCAG_22_AA).analyze();
  const summary = results.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.nodes
        .slice(0, 5)
        .map((node) => node.target.join(" "))
        .join(" | ")}`,
  );
  expect(summary).toEqual([]);
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe, ${theme} theme`, () => {
    test.beforeEach(({ page }) => useTheme(page, theme));

    for (const route of STATIC_ROUTES) {
      test(`${route} meets WCAG 2.2 AA in axe`, async ({ page }) => {
        await page.goto(route);
        await expectNoViolations(page);
      });
    }

    test("template builder meets WCAG 2.2 AA in axe", async ({ page }) => {
      await seedBuilderDraft(page, minimalDocument);
      await page.goto("/template-builder");
      // By element: once the live preview loads, the document's title has the same role and level.
      await expect(page.locator("h1")).toBeVisible();
      await expectNoViolations(page);

      // Everything that starts out closed.
      const block = page.getByRole("listitem", { name: "Paragraph block 1" });
      await block.getByText("Spacing and language").click();
      await block.getByRole("button", { name: "Add block below" }).click();
      await page.getByRole("button", { name: "More" }).click();
      await expectNoViolations(page);

      await page.getByRole("tab", { name: "Document Setup" }).click();
      await page.getByText("Change margins and text sizes").click();
      for (const name of ["logo", "header", "footer", "page numbers"])
        await page.getByRole("checkbox", { name: new RegExp(`^Include (a )?${name}`) }).check();
      await expectNoViolations(page);
    });

    test("builder preview meets WCAG 2.2 AA in axe", async ({ page }) => {
      await seedBuilderDraft(page, minimalDocument);
      await page.goto("/preview");
      await expectNoViolations(page);
    });

    test("document workspace and checker meet WCAG 2.2 AA in axe", async ({ page }) => {
      const { workspaceUrl, checkerUrl } = await seedDocument(
        page,
        { ...minimalDocument, title: "Notes for {{client_name}}" },
        { values: { client_name: "Ada" } },
      );
      await page.goto(workspaceUrl);
      await expect(page.locator("h1")).toBeVisible();
      await page.getByRole("button", { name: "Formatting" }).click();
      await expectNoViolations(page);
      await page.getByRole("tab", { name: "Edit Content" }).click();
      await expectNoViolations(page);

      await page.goto(checkerUrl);
      await expect(page.locator("h1")).toBeVisible();
      await expectNoViolations(page);
    });

    test("PDF audit results and report form meet WCAG 2.2 AA in axe", async ({ page }) => {
      await page.goto("/audit-pdf");
      // Sent as contents: Playwright's WebKit sometimes can't read a file given by path.
      await page.getByLabel("PDF file").setInputFiles({
        name: "kitchen-sink.pdf",
        mimeType: "application/pdf",
        buffer: await readFile("tests/fixtures/baselines/kitchen-sink.pdf"),
      });
      await expect(page.getByRole("heading", { name: "Download an optional review report" })).toBeVisible();
      await expectNoViolations(page);
    });

    test("bulk generation page meets WCAG 2.2 AA in axe", async ({ page }) => {
      await seedDocument(page, minimalDocument);
      await page.goto(`/template-library/${encodeURIComponent(minimalDocument.id)}/bulk`);
      await expect(page.locator("h1")).toBeVisible();
      await expectNoViolations(page);
    });
  });
}

test.describe("criteria axe can't test", () => {
  // 1.4.10 Reflow: 320 CSS pixels wide is 1280 pixels at 400% zoom.
  for (const route of ["/", "/how-to-use", "/accessibility", "/privacy-policy", "/template-library", "/doc-library", "/audit-pdf"]) {
    test(`${route} reflows at 320 pixels without scrolling sideways`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  // ATAG 2.0 A.3.6.3 and A.3.6.2: follow the device until a theme is chosen, then keep the choice.
  test("the theme follows the device until one is chosen, and the choice is saved", async ({ page }) => {
    const html = page.locator("html");
    const saved = () => page.evaluate(() => window.localStorage.getItem("a11y-studio-theme"));
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/about");
    await expect(html).toHaveCSS("color-scheme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 18, 21)");

    // Also while the page is open, and without saving anything.
    await page.waitForLoadState("networkidle");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).toHaveCSS("color-scheme", "light");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(244, 246, 248)");
    await page.reload();
    await expect(html).toHaveCSS("color-scheme", "light");
    expect(await saved()).toBeNull();

    // From here on the choice wins over the device.
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(html).toHaveCSS("color-scheme", "dark");
    expect(await saved()).toBe("dark");
    await page.reload();
    await expect(html).toHaveCSS("color-scheme", "dark");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await page.reload();
    await expect(html).toHaveCSS("color-scheme", "light");
  });

  test("the theme is right before the app's scripts load, and a change while they load is kept", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/_next/static/**/*.js", async (route) => {
      await held;
      await route.continue();
    });
    const html = page.locator("html");
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/about", { waitUntil: "commit" });
    await expect(page.locator("h1")).toBeVisible();
    await expect(html).toHaveCSS("color-scheme", "light");

    await page.emulateMedia({ colorScheme: "dark" });
    release();
    await expect(html).toHaveCSS("color-scheme", "dark");
  });

  test("the guide opens every topic at once, and its contents mark the section on screen", async ({ page }) => {
    await page.goto("/how-to-use");
    const topics = page.locator("details.guide-topic");
    await expect(topics.first()).not.toHaveAttribute("open");
    await page.getByRole("button", { name: "Open all topics" }).click();
    await expect(page.locator("details.guide-topic:not([open])")).toHaveCount(0);
    await expectNoViolations(page);

    const link = page.getByRole("navigation", { name: "On This Page" }).getByRole("link", { name: "Document Library" });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "location");
    await expect(page.locator(".guide-nav [aria-current]")).toHaveCount(1);
  });

  // ATAG 2.0 A.4.1.1: removing a saved template can be undone, and focus isn't lost.
  test("a removed template can be put back with Undo", async ({ page }) => {
    await seedDocument(page, minimalDocument);
    await page.goto("/template-library");
    const name = minimalDocument.title;
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    const undo = page.getByRole("button", { name: `Undo removing ${name}` });
    await expect(undo).toBeFocused();
    await expect(page.getByRole("heading", { name })).toHaveCount(0);
    await undo.click();
    await expect(page.getByRole("status").filter({ hasText: "are back" })).toBeVisible();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    // The document draft came back with it.
    await expect
      .poll(async () => (await readStoredValue(page, "a11y-studio-document-drafts-v1")) ?? "")
      .toContain(minimalDocument.id);
  });

  // ATAG 2.0 A.2.1.1: the live preview exposes each image's alternative text.
  test("the live preview announces images with their alternative text", async ({ page }) => {
    const withImage: Template = {
      ...minimalDocument,
      id: "a11y-image-preview",
      blocks: [
        {
          id: "img",
          type: "image",
          imageData: { src: IMAGES.png, altText: "Blue rectangle with a yellow circle", caption: "" },
        },
        ...minimalDocument.blocks,
      ],
    };
    await seedBuilderDraft(page, withImage);
    await page.goto("/template-builder");
    await waitForPreview(page);
    await expect(
      previewControls(page).pages.getByRole("img", { name: "Blue rectangle with a yellow circle" }),
    ).toBeAttached();
  });
});

// ATAG 2.0 A.3.4.1: move the editing focus by structure, from the keyboard.
test.describe("navigating by block", () => {
  const focusedBlock = (page: Page) =>
    page.evaluate(() => document.activeElement?.closest("[data-block-id]")?.getAttribute("aria-label") ?? null);

  test("the builder outline and Alt+Page Down/Up move focus between blocks", async ({ page }) => {
    await seedBuilderDraft(page, minimalDocument);
    await page.goto("/template-builder");
    await waitForPreview(page);

    const outline = page.getByRole("navigation", { name: /Go to a block/ });
    await outline.getByText("Go to a block").click();
    await outline.getByRole("button", { name: /^Heading: Getting started/ }).click();
    await expect.poll(() => focusedBlock(page)).toBe("Heading block 2");
    await expect(outline.getByRole("status")).toHaveText("Heading block 2 of 3.");

    await page.keyboard.press("Alt+PageDown");
    await expect.poll(() => focusedBlock(page)).toBe("Paragraph block 3");
    await page.keyboard.press("Alt+PageDown");
    await expect(outline.getByRole("status")).toHaveText("This is the last block.");
    await page.keyboard.press("Alt+PageUp");
    await page.keyboard.press("Alt+PageUp");
    await expect.poll(() => focusedBlock(page)).toBe("Paragraph block 1");

    // Focus lands in the block's content, not on its reorder handle.
    const tag = await page.evaluate(() => document.activeElement?.closest(".block-actions") === null);
    expect(tag).toBe(true);
  });

  test("the document editor has the same block navigation", async ({ page }) => {
    const { workspaceUrl } = await seedDocument(page, minimalDocument);
    await page.goto(workspaceUrl);
    await expect(page.locator("h1")).toBeVisible();
    await page.getByRole("navigation", { name: /Go to a block/ }).getByText("Go to a block").click();
    await page.keyboard.press("Alt+PageDown");
    await expect.poll(() => focusedBlock(page)).toBe("Paragraph block 1");
    await page.keyboard.press("Alt+PageDown");
    await expect.poll(() => focusedBlock(page)).toBe("Heading block 2");
  });
});

// ATAG 2.0 B.2.1.1, WCAG 3.1.2: mark the language of a phrase inside a block.
test("a phrase inside a block can be marked as another language", async ({ page }) => {
  await seedBuilderDraft(page, minimalDocument);
  await page.goto("/template-builder");
  await waitForPreview(page);

  const block = page.locator('[data-block-id="min-intro"]');
  const editor = block.locator('[contenteditable="true"]');
  await editor.click();
  // Select the word "paragraph".
  await editor.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent?.indexOf("paragraph") ?? -1;
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + "paragraph".length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return;
    }
  });

  const languageButton = block.getByRole("button", { name: "Language", exact: true });
  await languageButton.click();
  await expect(languageButton).toHaveAttribute("aria-expanded", "true");
  const select = block.getByLabel("Language of the selected words");
  await expect(select).toBeFocused();
  await expectNoViolations(page);
  await select.selectOption("fr");
  await block.getByRole("button", { name: "Apply language" }).click();

  await expect(editor.locator('span[lang="fr"]')).toHaveText("paragraph");
  await expect
    .poll(async () => (await readStoredValue(page, "a11y-studio-library-v1")) ?? "")
    .toContain('<span lang=\\"fr\\">paragraph</span>');

  // With the cursor in the phrase, the button announces its language and the
  // form offers to remove it.
  await expect(languageButton).toHaveAccessibleDescription("French");
  await languageButton.click();
  await block.getByRole("button", { name: "Remove language" }).click();
  await expect(editor.locator("span[lang]")).toHaveCount(0);
});

// Dropdown lists take the theme's colors, so options stay readable even where
// the browser draws the open list with the system background.
for (const theme of ["light", "dark"] as const) {
  test(`dropdown options use the ${theme} theme's colors`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme === "light" ? "dark" : "light" });
    await useTheme(page, theme);
    await seedBuilderDraft(page, minimalDocument);
    await page.goto("/template-builder");
    await waitForPreview(page);
    const colors = await page.evaluate(() => {
      const select = document.querySelector("select");
      const option = select?.querySelector("option");
      const root = getComputedStyle(document.documentElement);
      const probe = document.createElement("span");
      document.body.append(probe);
      const resolve = (variable: string) => {
        probe.style.color = `var(${variable})`;
        return getComputedStyle(probe).color;
      };
      const result = option
        ? {
            scheme: root.colorScheme,
            background: getComputedStyle(option).backgroundColor,
            color: getComputedStyle(option).color,
            paper: resolve("--paper"),
            ink: resolve("--ink"),
          }
        : null;
      probe.remove();
      return result;
    });
    expect(colors).not.toBeNull();
    expect(colors?.scheme).toBe(theme);
    expect(colors?.background).toBe(colors?.paper);
    expect(colors?.color).toBe(colors?.ink);
  });
}

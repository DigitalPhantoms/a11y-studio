/**
 * Parses each fixture's tagged PDF and checks its accessibility structure:
 * tag tree, headings, alt text, lists, tables, TOC, form fields, links,
 * language of parts, artifacts and embedded fonts.
 */
import { expect, test } from "@playwright/test";
import { ALL_FIXTURES } from "../fixtures/documents";
import { fillTemplate } from "../../app/lib/template-output";
import { inspectPdf } from "../support/pdf-inspect";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { generatePdf } from "./support/generate";

/** Form fields name Helvetica as their default font (no page content uses it). */
const KNOWN_UNEMBEDDED = ["Helvetica"];

test.describe("tagged PDF structure", () => {
  for (const fixture of ALL_FIXTURES) {
    test(`${fixture.name} is fully tagged`, async ({ page }) => {
      const template = fillTemplate(fixture.template, fixture.values ?? {});
      const summary = await inspectPdf(await generatePdf(page, template));
      expectAccessiblePdf(summary, template, { allowUnembeddedFonts: KNOWN_UNEMBEDDED });
    });
  }

  test("preview PDFs show the same pages without form fields", async ({ page }) => {
    const fixture = ALL_FIXTURES.find((item) => item.name === "kitchen-sink")!;
    const template = fillTemplate(fixture.template, fixture.values ?? {});
    const preview = await inspectPdf(await generatePdf(page, template, "preview"));
    const download = await inspectPdf(await generatePdf(page, template, "download"));
    expect(preview.pageCount).toBe(download.pageCount);
    expect(preview.fields).toEqual([]);
    expect(download.fields.length).toBeGreaterThan(0);
  });
});

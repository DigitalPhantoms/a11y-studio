/**
 * PDF themes are a style (decoration) combined with a color palette. Every
 * combination must meet WCAG AA contrast, and a styled PDF must carry the same
 * tags, text, links, fields and bookmarks as a Classic one.
 */
import { describe, expect, it } from "vitest";
import {
  combinePdfTheme,
  contrastRatio,
  DEFAULT_PDF_PALETTE,
  DEFAULT_PDF_STYLE,
  PDF_PALETTES,
  PDF_STYLES,
  resolvePdfPalette,
  resolvePdfStyle,
  resolvePdfTheme,
  type ThemeRgb,
} from "../../app/lib/pdf-theme";
import { isNumericCell, isTotalRow } from "../../app/lib/pdf-engine/layout/build";
import { fillTemplate } from "../../app/lib/template-output";
import { isTemplate } from "../../app/lib/template-validation";
import type { Template } from "../../app/types/template";
import { ALL_FIXTURES, kitchenSinkDocument, kitchenSinkValues, minimalDocument } from "../fixtures/documents";
import { generateInNode } from "../support/engine";
import { expectAccessiblePdf } from "../support/pdf-assertions";
import { findByRole, inspectPdf, structOutline, type PdfSummary } from "../support/pdf-inspect";
import { getTextRuns, type TextRun } from "../support/pdf-text-positions";

const WHITE: ThemeRgb = [255, 255, 255];
const TEXT_CONTRAST = 4.5;
const GRAPHICS_CONTRAST = 3;

describe("styles and palettes", () => {
  it("have unique ids and start with the defaults (Classic, Black)", () => {
    for (const list of [PDF_STYLES, PDF_PALETTES]) {
      const ids = list.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(PDF_STYLES[0]).toBe(DEFAULT_PDF_STYLE);
    expect(PDF_PALETTES[0]).toBe(DEFAULT_PDF_PALETTE);
    expect(DEFAULT_PDF_STYLE.id).toBe("classic");
    expect(DEFAULT_PDF_PALETTE.id).toBe("black");
  });

  it("fall back to the defaults for a missing or unknown id", () => {
    expect(resolvePdfStyle(undefined)).toBe(DEFAULT_PDF_STYLE);
    expect(resolvePdfStyle("ocean")).toBe(DEFAULT_PDF_STYLE);
    expect(resolvePdfPalette(42)).toBe(DEFAULT_PDF_PALETTE);
    expect(resolvePdfStyle("modern").id).toBe("modern");
    expect(resolvePdfPalette("teal").id).toBe("teal");
    expect(resolvePdfTheme({})).toEqual(combinePdfTheme(DEFAULT_PDF_STYLE, DEFAULT_PDF_PALETTE));
  });

  it("are stored as strings on a template; unknown ids are allowed", () => {
    expect(isTemplate({ ...minimalDocument, themeStyle: "modern", themeColor: "teal" })).toBe(true);
    expect(isTemplate({ ...minimalDocument, themeStyle: "removed", themeColor: "removed" })).toBe(true);
    expect(isTemplate({ ...minimalDocument, themeStyle: 3 })).toBe(false);
    expect(isTemplate({ ...minimalDocument, themeColor: null })).toBe(false);
  });

  it("Classic in Green draws with the colors the PDF used before themes", () => {
    const theme = resolvePdfTheme({ themeStyle: "classic", themeColor: "green" });
    expect(theme.colors).toMatchObject({
      text: [0, 0, 0],
      heading: [0, 0, 0],
      bullet: [0, 0, 0],
      accent: [0x40, 0x59, 0x51],
      running: [0x40, 0x59, 0x51],
      tableBorder: [0x71, 0x80, 0x79],
      tableHeaderFill: [0xed, 0xf3, 0xec],
      tableHeaderText: [0, 0, 0],
      calloutFill: [0xed, 0xf3, 0xec],
    });
  });
});

const COMBINATIONS = PDF_STYLES.flatMap((style) =>
  PDF_PALETTES.map((palette) => [`${style.name} in ${palette.name}`, combinePdfTheme(style, palette)] as const),
);

describe.each(COMBINATIONS)("%s contrast", (_name, theme) => {
  const c = theme.colors;
  // Body text, lists and dividers can sit on the page, in a callout or in a shaded table row.
  const backgrounds: Array<[string, ThemeRgb]> = [
    ["page", WHITE],
    ["table stripe", c.tableStripeFill],
    ["callout", c.calloutFill],
  ];

  it.each(backgrounds)("body text on the %s background meets 4.5:1", (_bg, background) => {
    expect(contrastRatio(c.text, background)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("headings and header/footer text meet 4.5:1 on the page, and headings on their band", () => {
    expect(contrastRatio(c.heading, WHITE)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(contrastRatio(c.heading, c.headingFill)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(contrastRatio(c.running, WHITE)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("table header text meets 4.5:1 on its fill, and the title meets it on its banner", () => {
    expect(contrastRatio(c.tableHeaderText, c.tableHeaderFill)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(contrastRatio(c.bannerText, c.bannerFill)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it.each(backgrounds)("rules, bars, bullets and table lines meet 3:1 on the %s background", (_bg, background) => {
    expect(contrastRatio(c.accent, background)).toBeGreaterThanOrEqual(GRAPHICS_CONTRAST);
    expect(contrastRatio(c.bullet, background)).toBeGreaterThanOrEqual(GRAPHICS_CONTRAST);
    expect(contrastRatio(c.tableBorder, background)).toBeGreaterThanOrEqual(GRAPHICS_CONTRAST);
  });
});

describe("bullet tags follow the style's shapes", () => {
  const listDocument: Template = {
    ...minimalDocument,
    blocks: [
      {
        id: "bullets",
        type: "list",
        listData: { style: "bulleted", items: ["Top", "Nested"], levels: [0, 1] },
      },
    ],
  };

  it.each([
    ["classic", "Disc", "•", "Circle", "○"],
    ["modern", "Square", "■", "Circle", "○"],
    ["editorial", "None", "–", "Disc", "•"],
  ])("%s", async (themeStyle, topNumbering, topLabel, nestedNumbering, nestedLabel) => {
    const summary = await inspectPdf((await generateInNode({ ...listDocument, themeStyle })).bytes);
    const lists = findByRole(summary.structTree, "L");
    expect(lists.map((list) => list.attributes?.ListNumbering)).toEqual([topNumbering, nestedNumbering]);
    const labels = findByRole(summary.structTree, "Lbl").map((label) => label.actualText);
    expect(labels).toEqual([topLabel, nestedLabel]);
  });
});

/** Bullet shapes are a style choice; the bullet tests above check those tag values. */
const withoutBulletShape = (line: string) =>
  line
    .replace(/ListNumbering=(Disc|Circle|Square|None)\b/, "ListNumbering=<bullet>")
    .replace(/actual="[•○■–]"/, "actual=<bullet>");

const shape = (summary: PdfSummary) => ({
  structOutline: structOutline(summary.structTree, 80).map(withoutBulletShape),
  outlines: summary.outlines,
  // Decoration can move content, so links and fields are compared without their page.
  links: summary.links.map(({ uri, dest, inStructTree }) => ({ uri, dest, inStructTree })),
  fields: summary.fields.map(({ name, type, tooltip, required, options, inStructTree }) => ({
    name,
    type,
    tooltip,
    required,
    options,
    inStructTree,
  })),
  title: summary.title,
  language: summary.language,
});

async function expectSameDocument(base: Template, variant: Template, values?: Record<string, string>) {
  const plain = await generateInNode(base, { values });
  const styled = await generateInNode(variant, { values });
  const styledSummary = await inspectPdf(styled.bytes);
  expect(shape(styledSummary)).toEqual(shape(await inspectPdf(plain.bytes)));
  const filled = values ? fillTemplate(variant, values) : variant;
  expectAccessiblePdf(styledSummary, filled, { allowUnembeddedFonts: ["Helvetica"] });
  return { plain, styled };
}

const OTHER_STYLES = PDF_STYLES.filter((style) => style !== DEFAULT_PDF_STYLE);

describe.each(OTHER_STYLES.map((style) => [style.id] as const))("%s style output", (themeStyle) => {
  for (const fixture of ALL_FIXTURES) {
    it(`${fixture.name}: same tags, text, links and fields as Classic, and still accessible`, async () => {
      const { plain, styled } = await expectSameDocument(
        fixture.template,
        { ...fixture.template, themeStyle },
        fixture.values,
      );
      // The kitchen sink uses every styled element.
      if (fixture.name === "kitchen-sink") {
        expect(Buffer.from(styled.bytes).equals(Buffer.from(plain.bytes)), "the style changes the PDF").toBe(false);
      }
    });
  }
});

describe.each(PDF_PALETTES.map((palette) => [palette.id] as const))("%s palette output", (themeColor) => {
  it.each(PDF_STYLES.map((style) => [style.id] as const))(
    "kitchen sink in %s: same document as the default palette, and still accessible",
    async (themeStyle) => {
      await expectSameDocument(
        { ...kitchenSinkDocument, themeStyle },
        { ...kitchenSinkDocument, themeStyle, themeColor },
        kitchenSinkValues,
      );
    },
  );
});

describe("invoice tables", () => {
  it.each(["1,200", "$45.00", "(12.50)", "-3", "15%", "EUR 9,99", "9.99 USD", "£1 250.00", "0"])("%s is a number", (text) => {
    expect(isNumericCell(text)).toBe(true);
  });

  it.each(["12/05/2026", "555-1234", "3 items", "INV-001", "INV001", "ABC 12", "Total", "","Jan 5, 2026", "1.2.3a"])(
    "%s is not a number",
    (text) => {
      expect(isNumericCell(text)).toBe(false);
    },
  );

  it.each([
    [["Total", "", "$1,250.00"], true],
    [["", "", "Amount due", "$90"], true],
    [["Subtotal", "$10"], true],
    [["Grand total", "$10"], true],
    [["Balance due", "$10"], true],
    [["Totally new widget", "$10"], false],
    [["Widget", "$10"], false],
  ])("%j is a total row: %s", (cells, expected) => {
    expect(isTotalRow(cells as string[])).toBe(expected);
  });

  const invoice: Template = {
    ...minimalDocument,
    blocks: [
      {
        id: "items",
        type: "table",
        tableData: {
          caption: "Items",
          headers: ["Description", "Qty", "Unit price", "Amount"],
          rows: [
            ["Design work", "3", "$400.00", "$1,200.00"],
            ["Hosting (yearly)", "1", "$50.00", "$50.00"],
            ["Total", "", "", "$1,250.00"],
          ],
        },
      },
    ],
  };

  it("right-aligns amount columns and bolds the total row, with the same tags as Classic", async () => {
    const { plain, styled } = await expectSameDocument(invoice, { ...invoice, themeStyle: "invoice" });
    const runsOf = async (bytes: Uint8Array) => getTextRuns(bytes);
    const [classicRuns, invoiceRuns] = await Promise.all([runsOf(plain.bytes), runsOf(styled.bytes)]);
    const run = (runs: TextRun[], text: string) => runs.find((item) => item.text.trim() === text)!;

    // Amounts end at the same right edge as their column heading; descriptions stay left.
    const right = (item: TextRun) => item.x + item.width;
    expect(right(run(invoiceRuns, "$1,250.00"))).toBeCloseTo(right(run(invoiceRuns, "$1,200.00")), 0);
    expect(right(run(invoiceRuns, "Amount"))).toBeCloseTo(right(run(invoiceRuns, "$1,200.00")), 0);
    expect(right(run(invoiceRuns, "Unit price"))).toBeCloseTo(right(run(invoiceRuns, "$400.00")), 0);
    expect(run(invoiceRuns, "$400.00").x).toBeGreaterThan(run(classicRuns, "$400.00").x);
    expect(run(invoiceRuns, "Design work").x).toBeCloseTo(run(classicRuns, "Design work").x, 0);

    // The total row is bold (the heading font); other body rows are not.
    const bold = run(invoiceRuns, "Description").font;
    expect(run(invoiceRuns, "Total").font).toBe(bold);
    expect(run(invoiceRuns, "$1,250.00").font).toBe(bold);
    expect(run(invoiceRuns, "$1,200.00").font).not.toBe(bold);
    expect(run(classicRuns, "Total").font).not.toBe(bold);
  });

  it("keeps a table's own alignment: a centred table is not right-aligned", async () => {
    const centred: Template = { ...invoice, blocks: [{ ...invoice.blocks[0], style: { align: "center" } }] };
    const { plain, styled } = await expectSameDocument(centred, { ...centred, themeStyle: "invoice" });
    const [classicRuns, invoiceRuns] = await Promise.all([getTextRuns(plain.bytes), getTextRuns(styled.bytes)]);
    const x = (runs: TextRun[]) => runs.find((item) => item.text.trim() === "$50.00")!.x;
    expect(x(invoiceRuns)).toBeCloseTo(x(classicRuns), 0);
  });
});

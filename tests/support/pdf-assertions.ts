/**
 * Accessibility checks for a generated PDF, derived from the template it was
 * made from. They hold for any engine, so the same checks run against the
 * captured Puppeteer baselines and the browser engine.
 */
import { expect } from "@playwright/test";
import type { Template } from "../../app/types/template";
import { getTocEntries, hasTemplateTitleHeading } from "../../app/lib/template-output";
import { richTextPlainText } from "../../app/lib/rich-text";
import { getTableFormFields } from "../../app/lib/table-fields";
import { findByRole, flattenStructTree, type PdfSummary } from "./pdf-inspect";

const squash = (value: string) => value.replace(/\s+/g, " ").trim();

export type ExpectedPdf = {
  headings: Array<{ level: number; text: string }>;
  figureAlts: string[];
  tables: Array<{ caption: string; headers: string[] }>;
  listBlocks: number;
  tocEntries: number;
  fields: Array<{ tooltip: string; type: string; required: boolean; options?: string[] }>;
  partLanguages: string[];
  hasRunningMatter: boolean;
  pageSize: [number, number];
};

/** What a correct tagged PDF of `template` (already filled) must contain. */
export function expectedPdf(template: Template): ExpectedPdf {
  const headings = template.blocks
    .filter((block) => block.type === "heading")
    .map((block) => ({
      level: Number((block.headingLevel ?? "h2").slice(1)),
      text: squash(richTextPlainText(block.textContent ?? "")),
    }));
  if (!hasTemplateTitleHeading(template)) headings.unshift({ level: 1, text: squash(template.title) });

  const fields = template.blocks.flatMap((block, index) => {
    if (block.type === "form-field" && block.fieldData) {
      const field = block.fieldData;
      const label = richTextPlainText(field.label);
      const helper = richTextPlainText(field.helperText);
      return [
        {
          tooltip: helper ? `${label}. ${helper}` : label,
          type: { text: "Tx", textarea: "Tx", checkbox: "Btn", select: "Ch", signature: "Sig" }[field.fieldType],
          required: field.required,
          options: field.fieldType === "select" ? field.options : undefined,
        },
      ];
    }
    if (block.type === "table" && block.tableData) {
      return getTableFormFields(block.id, block.tableData, `field_${index + 1}`).map((cell) => ({
        tooltip: cell.label,
        type: cell.fieldType === "checkbox" ? "Btn" : "Tx",
        required: false,
      }));
    }
    return [];
  });

  const landscape = template.pageOrientation === "landscape";
  return {
    headings,
    figureAlts: [
      ...(template.logo?.src && !template.logo.everyPage ? [template.logo.altText] : []),
      ...template.blocks.flatMap((block) => (block.type === "image" && block.imageData ? [block.imageData.altText] : [])),
    ],
    tables: template.blocks.flatMap((block) =>
      block.type === "table" && block.tableData
        ? [{ caption: squash(richTextPlainText(block.tableData.caption)), headers: block.tableData.headers.map((h) => squash(richTextPlainText(h))) }]
        : [],
    ),
    listBlocks: template.blocks.filter((block) => block.type === "list").length,
    tocEntries: template.blocks
      .filter((block) => block.type === "toc" && block.tocData)
      .reduce((count, block) => count + getTocEntries(template.blocks, block.tocData!.maxLevel).length, 0),
    fields,
    partLanguages: [
      ...new Set(
        template.blocks
          .map((block) => block.lang)
          .filter((lang): lang is string => Boolean(lang) && lang!.toLowerCase() !== template.language.toLowerCase()),
      ),
    ],
    hasRunningMatter: Boolean(
      ((template.headerEnabled ?? Boolean(template.header)) && richTextPlainText(template.header ?? "").trim()) ||
        ((template.footerEnabled ?? Boolean(template.footer)) && richTextPlainText(template.footer ?? "").trim()) ||
        template.pageNumbersEnabled ||
        (template.logo?.src && template.logo.everyPage),
    ),
    pageSize: landscape ? [842, 595] : [595, 842],
  };
}

export type AccessibilityCheckOptions = {
  /**
   * Fonts that may be referenced without being embedded. Both engines name
   * Helvetica as the form fields' default font (the AcroForm /DR entry the
   * viewer uses for typed text); no page content uses it.
   */
  allowUnembeddedFonts?: string[];
};

/** Asserts that a tagged (download) PDF meets every structural requirement. */
export function expectAccessiblePdf(summary: PdfSummary, template: Template, options: AccessibilityCheckOptions = {}) {
  const expected = expectedPdf(template);

  // Document-level metadata
  expect(summary.marked, "MarkInfo /Marked").toBe(true);
  expect(summary.hasStructTree, "structure tree").toBe(true);
  expect(summary.title, "document title").toBe(template.title);
  expect(summary.language, "document language").toBe(template.language);
  expect(summary.displayDocTitle, "DisplayDocTitle").toBe(true);
  expect(summary.pdfUaPart, "PDF/UA identifier").toBe("1");
  for (const size of summary.pageSizes) expect(size, "page size").toEqual(expected.pageSize);

  const tree = summary.structTree;
  const roles = flattenStructTree(tree).map((node) => node.mappedRole ?? node.role);

  // Headings, in order
  const headings = flattenStructTree(tree)
    .filter((node) => /^H[1-6]$/.test(node.mappedRole ?? node.role))
    .map((node) => ({ level: Number((node.mappedRole ?? node.role).slice(1)), text: squash(node.text) }));
  expect(headings, "heading tags").toEqual(expected.headings);

  // Bookmarks follow the headings
  expect(summary.outlines.map((item) => squash(item.title)), "bookmarks").toEqual(expected.headings.map((h) => h.text));

  // Figures with alt text, block placement and a bounding box
  const figures = findByRole(tree, "Figure");
  expect(figures.map((figure) => figure.alt), "figure alt text").toEqual(expected.figureAlts);
  for (const figure of figures) {
    expect(figure.attributes?.Placement, "figure placement").toBe("Block");
    expect(figure.attributes?.BBox, "figure bounding box").toBe("yes");
  }

  // Lists: every item has a label and a body
  const lists = findByRole(tree, "L");
  expect(lists.length, "list tags").toBeGreaterThanOrEqual(expected.listBlocks);
  for (const item of findByRole(tree, "LI")) {
    const kinds = item.children.map((child) => child.mappedRole ?? child.role);
    expect(kinds, "list item children").toContain("LBody");
    expect(kinds, "list item children").toContain("Lbl");
  }

  // Tables: caption and column headings with scope
  const tables = findByRole(tree, "Table");
  expect(tables.length, "table tags").toBe(expected.tables.length);
  tables.forEach((table, index) => {
    const caption = findByRole(table, "Caption")[0];
    expect(squash(caption?.text ?? ""), "table caption").toBe(expected.tables[index].caption);
    const headerCells = findByRole(table, "TH").slice(0, expected.tables[index].headers.length);
    expect(headerCells.map((cell) => cell.attributes?.Scope), "header scope").toEqual(
      expected.tables[index].headers.map(() => "Column"),
    );
    for (const [cellIndex, cell] of headerCells.entries()) {
      expect(squash(cell.text), "header text").toContain(expected.tables[index].headers[cellIndex]);
    }
  });

  // Table of contents
  expect(findByRole(tree, "TOCI").length, "table of contents entries").toBe(expected.tocEntries);
  if (expected.tocEntries > 0) expect(roles).toContain("TOC");

  // Form fields: names, types, required flags, and tags
  const fieldShape = (field: { tooltip?: string; type: string; required: boolean; options?: string[] }) => ({
    tooltip: field.tooltip,
    type: field.type,
    required: field.required,
    ...(field.options ? { options: field.options } : {}),
  });
  expect(summary.fields.map(fieldShape), "form fields").toEqual(expected.fields.map(fieldShape));
  for (const field of summary.fields) expect(field.inStructTree, `field ${field.name} tagged`).toBe(true);
  expect(findByRole(tree, "Form").length, "Form tags").toBe(expected.fields.length);

  // Links: described and tagged
  for (const link of summary.links) {
    expect(link.contents?.trim(), "link description").toBeTruthy();
    expect(link.inStructTree, "link tagged").toBe(true);
  }

  // Language of parts
  const languages = new Set(flattenStructTree(tree).map((node) => node.lang?.toLowerCase()).filter(Boolean));
  for (const lang of expected.partLanguages) expect(languages.has(lang.toLowerCase()), `language ${lang}`).toBe(true);

  // Repeated page matter is marked as an artifact on every page
  if (expected.hasRunningMatter) {
    for (const [index, count] of summary.artifactsPerPage.entries()) {
      expect(count, `artifacts on page ${index + 1}`).toBeGreaterThan(0);
    }
  }

  // Fonts are embedded, with a Unicode map for text extraction
  const allowed = new Set(options.allowUnembeddedFonts ?? []);
  for (const font of summary.fonts) {
    if (allowed.has(font.name)) continue;
    expect(font.embedded, `font ${font.name} embedded`).toBe(true);
  }
}

/**
 * The PDF audit reads real files: tagged PDFs from this app's engine, the same
 * PDFs with tagging mistakes added, and untagged PDFs made with pdf-lib.
 */
import { describe, expect, it } from "vitest";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  StandardFonts,
  type PDFObject,
} from "pdf-lib";
import { getPdfAuditChecks } from "../../app/lib/pdf-audit/checks";
import {
  buildScreenReaderPreview,
  flattenPreview,
  onlyProblems,
  previewNodeText,
  previewOutline,
} from "../../app/lib/pdf-audit/preview";
import {
  ENCRYPTED_PDF,
  NOT_A_PDF,
  PdfAuditError,
  TOO_LARGE,
  MAX_AUDIT_FILE_BYTES,
  readPdfForAudit,
} from "../../app/lib/pdf-audit/read";
import { fillTemplate } from "../../app/lib/template-output";
import type { Template } from "../../app/types/template";
import { kitchenSinkDocument, kitchenSinkValues, minimalDocument } from "../fixtures/documents";
import { generateInNode } from "../support/engine";

async function pdfjs() {
  return (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as typeof import("pdfjs-dist");
}

async function audit(bytes: Uint8Array) {
  const pdf = await readPdfForAudit(bytes, { pdfjs: await pdfjs() });
  const checks = Object.fromEntries(getPdfAuditChecks(pdf).map((check) => [check.id, check]));
  const preview = buildScreenReaderPreview(pdf);
  return { pdf, checks, preview };
}

const engineBytes = async (template: Template) => (await generateInNode(template)).bytes;

/** Loads a PDF, lets `change` edit its structure elements, and saves it. */
async function editStructure(bytes: Uint8Array, change: (element: PDFDict, doc: PDFDocument) => void) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of("S")) && object.get(PDFName.of("P"))) {
      change(object, doc);
    }
  }
  return doc.save({ useObjectStreams: false });
}

const role = (element: PDFDict) => (element.get(PDFName.of("S")) as PDFName | undefined)?.decodeText();

async function untaggedPdf(text: string | null, options: { title?: string } = {}) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([400, 300]);
  if (text) page.drawText(text, { x: 40, y: 200, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  if (options.title) doc.setTitle(options.title);
  return doc.save();
}

const kitchenSink = fillTemplate(kitchenSinkDocument, kitchenSinkValues);

describe("PDF audit of this app's tagged PDFs", () => {
  it("finds no definite problems", async () => {
    const { pdf, checks, preview } = await audit(await engineBytes(kitchenSink));
    expect(pdf.structure?.length).toBeGreaterThan(0);
    expect(pdf.language).toBe(kitchenSink.language);
    expect(pdf.title).toBe(kitchenSink.title);
    expect(pdf.pdfUaPart).toBe("1");
    const issues = Object.values(checks).filter((check) => check.status === "issue");
    expect(issues.map((check) => `${check.id}: ${check.detail}`)).toEqual([]);
    expect(preview.problemCount).toBe(0);
    expect(preview.outside).toEqual([]);
  });

  it("previews headings, lists, tables and images the way a screen reader reads them", async () => {
    const { preview } = await audit(await engineBytes(kitchenSink));
    const text = flattenPreview(preview.nodes).map(previewNodeText);
    expect(text.find((line) => line.startsWith("Heading level 1"))).toBe(`Heading level 1, ${kitchenSink.title}`);
    expect(text.some((line) => /^Heading level 2, /.test(line))).toBe(true);
    expect(text.some((line) => /^List with \d+ items$/.test(line))).toBe(true);
    expect(text.some((line) => /^• /.test(line))).toBe(true);
    expect(text.some((line) => /^Table with \d+ rows and \d+ columns/.test(line))).toBe(true);
    // Body cells are read with their column heading.
    expect(flattenPreview(preview.nodes).some((line) => line.segments.some((segment) => segment.kind === "cell" && segment.label))).toBe(true);
    expect(text.some((line) => /^Graphic, \S/.test(line))).toBe(true);
  });

  it("keeps words apart, and reads each label once", async () => {
    const { preview } = await audit(await engineBytes(kitchenSink));
    const text = flattenPreview(preview.nodes).map(previewNodeText);
    // Words drawn separately with no space character between them.
    expect(text.some((line) => line.includes("This paragraph has bold, italic, underlined"))).toBe(true);
    // A list item's own bullet or letter, not a second marker.
    expect(text).toContain("• First bullet");
    expect(text).toContain("a. Option alpha");
    // A form field says "form field" once.
    expect(text).toContain("form field, Comments");
    // A checkbox in a table cell is read as a field, under its column heading.
    expect(text.some((line) => /\| Approved: form field, /.test(line))).toBe(true);
  });

  it("nests tags inside their containers, and tables keep their rows", async () => {
    const { preview } = await audit(await engineBytes(kitchenSink));
    // The engine wraps everything in one Document tag.
    expect(preview.nodes.map((node) => node.tag)).toEqual(["Document"]);
    const outline = previewOutline(preview.nodes);
    expect(outline[0]).toBe("[Document]");
    expect(outline[1]).toBe(`  Heading level 1, ${kitchenSink.title}`);
    const table = flattenPreview(preview.nodes).find((node) => node.role === "Table");
    expect(table?.children.every((row) => row.role === "TR")).toBe(true);
    expect(table?.children[0].segments.every((cell) => cell.kind === "header")).toBe(true);
  });

  it("marks a passage in another language", async () => {
    const template: Template = {
      ...minimalDocument,
      blocks: [...minimalDocument.blocks, { id: "fr", type: "paragraph", textContent: "Bonjour tout le monde.", lang: "fr" }],
    };
    const { preview } = await audit(await engineBytes(template));
    const french = flattenPreview(preview.nodes).find((line) => previewNodeText(line).includes("Bonjour"));
    expect(french?.notes).toEqual(["Read in French (fr)"]);
  });
});

describe("PDF audit of tagging mistakes", () => {
  it("reports a figure with no alternative text", async () => {
    const bytes = await editStructure(await engineBytes(kitchenSink), (element) => {
      if (role(element) === "Figure") element.delete(PDFName.of("Alt"));
    });
    const { checks, preview } = await audit(bytes);
    expect(checks["image-alternatives"].status).toBe("issue");
    const graphic = flattenPreview(preview.nodes).find((line) => line.announce === "Graphic");
    expect(graphic?.problems[0]).toMatch(/^Graphic with no description/);
    // Narrowed to problems, only the figures and the containers holding them remain.
    const narrowed = flattenPreview(onlyProblems(preview.nodes));
    expect(narrowed.filter((node) => node.problems.length > 0).every((node) => node.role === "Figure")).toBe(true);
    expect(narrowed.some((node) => node.role === "P")).toBe(false);
  });

  it("reports a skipped heading level", async () => {
    let changed = false;
    const bytes = await editStructure(await engineBytes(kitchenSink), (element) => {
      if (!changed && role(element) === "H2") {
        element.set(PDFName.of("S"), PDFName.of("H4"));
        changed = true;
      }
    });
    const { checks, preview } = await audit(bytes);
    expect(checks.headings.status).toBe("issue");
    expect(checks.headings.detail).toContain("Skips from heading level 1 to level 4");
    expect(flattenPreview(preview.nodes).find((line) => line.announce === "Heading level 4")?.problems).toEqual([
      "Skips from heading level 1 to level 4.",
    ]);
  });

  it("reports a tag that isn't standard or mapped", async () => {
    let changed = false;
    const bytes = await editStructure(await engineBytes(minimalDocument), (element) => {
      if (!changed && role(element) === "P") {
        element.set(PDFName.of("S"), PDFName.of("BodyCopy"));
        changed = true;
      }
    });
    const { checks, preview } = await audit(bytes);
    expect(checks["role-mapping"].status).toBe("issue");
    expect(checks["role-mapping"].detail).toContain("BodyCopy");
    expect(flattenPreview(preview.nodes).some((line) => line.problems.some((problem) => problem.includes("BodyCopy")))).toBe(true);
  });

  it("stops at a cycle in the tags", async () => {
    const bytes = await editStructure(await engineBytes(minimalDocument), (element, doc) => {
      if (role(element) !== "P") return;
      // The paragraph lists its own parent as a child.
      const parent = element.get(PDFName.of("P")) as PDFRef;
      const kids = element.get(PDFName.of("K"));
      const list = kids instanceof PDFArray ? kids : doc.context.obj([kids as PDFObject]);
      list.push(parent);
      element.set(PDFName.of("K"), list);
    });
    const { checks } = await audit(bytes);
    expect(checks.tagged.status).toBe("pass");
  });

  it("reports a missing language and a title readers aren't told to show", async () => {
    const doc = await PDFDocument.load(await engineBytes(minimalDocument), { updateMetadata: false });
    doc.catalog.delete(PDFName.of("Lang"));
    doc.catalog.delete(PDFName.of("ViewerPreferences"));
    const { checks, preview } = await audit(await doc.save());
    expect(checks["document-language"].status).toBe("issue");
    expect(checks["document-title"].status).toBe("issue");
    expect(checks["document-title"].detail).toContain("DisplayDocTitle");
    expect(preview.opening[1].problems[0]).toMatch(/^No language/);
  });
});

describe("PDF audit of untagged and unreadable files", () => {
  it("reports an untagged PDF and previews its text by page", async () => {
    const { checks, preview } = await audit(await untaggedPdf("Quarterly figures"));
    expect(checks.tagged.status).toBe("issue");
    expect(checks["document-title"].status).toBe("issue");
    expect(checks["document-language"].status).toBe("issue");
    expect(checks.headings.status).toBe("not-applicable");
    expect(preview.tagged).toBe(false);
    expect(preview.nodes).toEqual([]);
    expect(previewNodeText(preview.outside[0])).toBe("Page 1, Quarterly figures");
  });

  it("reports a page with no text as a possible scan", async () => {
    const { checks, preview } = await audit(await untaggedPdf(null, { title: "Scan" }));
    expect(checks["text-present"].status).toBe("issue");
    expect(preview.outside[0].problems[0]).toMatch(/scanned/);
  });

  it("reports untagged text in a tagged PDF", async () => {
    const doc = await PDFDocument.load(await engineBytes(minimalDocument), { updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.getPage(0).drawText("Stray footnote", { x: 40, y: 40, size: 10, font });
    const { checks, preview } = await audit(await doc.save());
    expect(checks["untagged-content"].status).toBe("issue");
    expect(checks["untagged-content"].detail).toContain("page 1");
    expect(previewNodeText(preview.outside[0])).toBe("Not tagged, Stray footnote");
  });

  it("refuses files that aren't PDFs, protected PDFs and very large files", async () => {
    const pdfjsModule = await pdfjs();
    await expect(readPdfForAudit(new TextEncoder().encode("not a pdf"), { pdfjs: pdfjsModule })).rejects.toThrow(NOT_A_PDF);

    const doc = await PDFDocument.load(await untaggedPdf("Secret"));
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: "Standard" });
    const encrypted = await doc.save();
    await expect(readPdfForAudit(encrypted, { pdfjs: pdfjsModule })).rejects.toThrow(ENCRYPTED_PDF);

    const huge = new Uint8Array(MAX_AUDIT_FILE_BYTES + 1);
    await expect(readPdfForAudit(huge, { pdfjs: pdfjsModule })).rejects.toBeInstanceOf(PdfAuditError);
    await expect(readPdfForAudit(huge, { pdfjs: pdfjsModule })).rejects.toThrow(TOO_LARGE);
  });

  it("reads a title from the document info", async () => {
    const { pdf } = await audit(await untaggedPdf("Text", { title: "Annual report" }));
    expect(pdf.title).toBe("Annual report");
  });
});

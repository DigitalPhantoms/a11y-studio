import { describe, expect, it } from "vitest";
import { findTemplateSaveProblems, isTemplate, isTemplateBlock, normalizeTemplate } from "../../app/lib/template-validation";
import { encodeRichText } from "../../app/lib/rich-text";
import { minimalDocument } from "../fixtures/documents";

describe("templates saved with a font choice", () => {
  const legacy = { ...minimalDocument, fontPack: "lexend" };

  it("still load", () => {
    expect(isTemplate(legacy)).toBe(true);
  });

  it("drop the stale font value when normalised", () => {
    expect(normalizeTemplate(legacy)).not.toHaveProperty("fontPack");
  });
});

describe("findTemplateSaveProblems", () => {
  const image = (id: string, altText: string) => ({
    id,
    type: "image" as const,
    imageData: { src: "data:image/png;base64,", altText },
  });
  const table = (id: string, caption: string) => ({
    id,
    type: "table" as const,
    tableData: { caption, headers: ["A"], rows: [[""]] },
  });
  const field = (id: string, label: string) => ({
    id,
    type: "form-field" as const,
    fieldData: { fieldType: "text" as const, label, helperText: "", required: false },
  });
  const ids = (template: Parameters<typeof findTemplateSaveProblems>[0]) =>
    findTemplateSaveProblems(template).map((problem) => problem.fieldId);

  it("finds an empty logo and image alt text", () => {
    const template = {
      ...minimalDocument,
      logoEnabled: true,
      logo: { src: "data:image/png;base64,", altText: "  ", everyPage: false },
      blocks: [image("a", "A chart"), image("b", "")],
    };
    expect(ids(template)).toEqual(["document-logo-alt", "image-alt-b"]);
  });

  it("ignores the logo when it is turned off", () => {
    const template = { ...minimalDocument, logoEnabled: false, logo: undefined, blocks: [] };
    expect(ids(template)).toEqual([]);
  });

  it("finds a table with no caption text", () => {
    const template = {
      ...minimalDocument,
      blocks: [table("a", "Sales by month"), table("b", encodeRichText("<p> </p>"))],
    };
    expect(findTemplateSaveProblems(template)).toEqual([
      {
        fieldId: "table-caption-b",
        openerId: "table-edit-b",
        message: "Table block 2: caption is empty",
      },
    ]);
  });

  it("finds empty and repeated form field labels", () => {
    const template = {
      ...minimalDocument,
      blocks: [field("a", "Name"), field("b", "Email"), field("c", " name "), field("d", "")],
    };
    expect(ids(template)).toEqual(["field-label-a", "field-label-c", "field-label-d"]);
  });

  it("uses the document editor's ids, and doesn't link a logo it can't edit", () => {
    const template = {
      ...minimalDocument,
      logoEnabled: true,
      logo: { src: "data:image/png;base64,", altText: "", everyPage: false },
      blocks: [table("t", ""), field("f", "")],
    };
    expect(
      findTemplateSaveProblems(template, { idPrefix: "document-", logoEditable: false }),
    ).toEqual([
      {
        message:
          "Logo: alternative text is empty. Add it to the template in the Template Builder.",
      },
      {
        fieldId: "document-table-caption-t",
        openerId: "document-table-edit-t",
        message: "Table block 1: caption is empty",
      },
      {
        fieldId: "document-field-label-f",
        message: "Form field block 2: field label is empty",
      },
    ]);
  });
});

describe("tables with grouped headings", () => {
  const table = (headerGroups: unknown) => ({
    id: "t",
    type: "table",
    tableData: { caption: "Sales", headerGroups, headers: ["Region", "Jan", "Feb"], rows: [["North", "1", "2"]] },
  });

  it("accept group rows whose spans add up to the columns", () => {
    expect(isTemplateBlock(table([[{ text: "", span: 1 }, { text: "Q1", span: 2 }]]))).toBe(true);
    expect(isTemplateBlock(table(undefined))).toBe(true);
  });

  it("reject group rows that don't fit the columns or aren't shaped right", () => {
    expect(isTemplateBlock(table([[{ text: "Q1", span: 2 }]]))).toBe(false);
    expect(isTemplateBlock(table([[{ text: "Q1", span: 1.5 }, { text: "", span: 1.5 }]]))).toBe(false);
    expect(isTemplateBlock(table([[{ text: 3, span: 3 }]]))).toBe(false);
    expect(isTemplateBlock(table([[]]))).toBe(false);
    expect(isTemplateBlock(table("Q1"))).toBe(false);
  });
});

describe("which cells of a table are headings", () => {
  const table = (headings: unknown) => ({
    id: "t",
    type: "table",
    tableData: { caption: "Sales", headings, headers: ["Region", "Jan"], rows: [["North", "1"]] },
  });

  it("accepts the first row, the first column, both, or no setting", () => {
    for (const headings of ["first-row", "first-column", "both", undefined]) {
      expect(isTemplateBlock(table(headings)), String(headings)).toBe(true);
    }
  });

  it("rejects anything else", () => {
    expect(isTemplateBlock(table("first-cell"))).toBe(false);
    expect(isTemplateBlock(table(true))).toBe(false);
  });
});

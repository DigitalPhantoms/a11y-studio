import {
  HEADING_LEVELS,
  TOC_MAX_LEVELS,
  type BlockType,
  type Template,
  type TemplateBlock,
} from "../types/template";
import { richTextPlainText } from "./rich-text";

export function isTemplate(value: unknown): value is Template {
  if (typeof value !== "object" || value === null) return false;
  const template = value as Partial<Template>;
  if (
    typeof template.id !== "string" ||
    typeof template.title !== "string" ||
    typeof template.language !== "string" ||
    (template.layout !== undefined &&
      (typeof template.layout !== "object" || template.layout === null)) ||
    // Unknown style and color ids are allowed: they fall back to the defaults.
    (template.themeStyle !== undefined && typeof template.themeStyle !== "string") ||
    (template.themeColor !== undefined && typeof template.themeColor !== "string") ||
    (template.headerEnabled !== undefined &&
      typeof template.headerEnabled !== "boolean") ||
    (template.header !== undefined && typeof template.header !== "string") ||
    (template.headerAlignment !== undefined &&
      !isTextAlignment(template.headerAlignment)) ||
    (template.logo !== undefined &&
      (typeof template.logo !== "object" ||
        template.logo === null ||
        typeof template.logo.src !== "string" ||
        typeof template.logo.altText !== "string" ||
        typeof template.logo.everyPage !== "boolean")) ||
    (template.footerEnabled !== undefined &&
      typeof template.footerEnabled !== "boolean") ||
    (template.footer !== undefined && typeof template.footer !== "string") ||
    (template.footerAlignment !== undefined &&
      !isTextAlignment(template.footerAlignment)) ||
    (template.pageNumbersEnabled !== undefined &&
      typeof template.pageNumbersEnabled !== "boolean") ||
    (template.pageNumberAlignment !== undefined &&
      !isTextAlignment(template.pageNumberAlignment)) ||
    !Array.isArray(template.blocks) ||
    !template.blocks.every(isTemplateBlock)
  )
    return false;

  return (
    template.blocks.filter((block) => block.type === "header").length <= 1 &&
    template.blocks.filter((block) => block.type === "footer").length <= 1
  );
}

export type TemplateSaveProblem = {
  /**
   * The id of the input to fix, or none when it can't be fixed on this page,
   * such as the logo of a document.
   */
  fieldId?: string;
  /**
   * The id of a button to press first when the input only exists inside a
   * dialog, such as a table's caption.
   */
  openerId?: string;
  /** What is wrong, for an error message. */
  message: string;
};

export type TemplateSaveProblemOptions = {
  /**
   * Put before each block input's id: "" in the Template Builder, "document-"
   * in the document editor.
   */
  idPrefix?: string;
  /** False where the logo can't be edited, as when filling in a document. */
  logoEditable?: boolean;
};

/**
 * Everything that has to be fixed before a template is saved or downloaded,
 * or a document is checked and exported:
 * - an empty alt-text box: the logo's, when a logo is included, and each
 *   image block's;
 * - a table with no caption;
 * - a form field with no label, or with the same label as another form field.
 */
export function findTemplateSaveProblems(
  template: Template,
  { idPrefix = "", logoEditable = true }: TemplateSaveProblemOptions = {},
): TemplateSaveProblem[] {
  const problems: TemplateSaveProblem[] = [];
  const logoOn = template.logoEnabled ?? Boolean(template.logo?.src);
  if (logoOn && !template.logo?.altText.trim()) {
    problems.push(
      logoEditable
        ? {
            fieldId: "document-logo-alt",
            message: "Logo: alternative text is empty",
          }
        : {
            message:
              "Logo: alternative text is empty. Add it to the template in the Template Builder.",
          },
    );
  }

  const fieldLabelKey = (block: TemplateBlock) =>
    (block.fieldData?.label ?? "").trim().toLowerCase();
  const fieldLabelCounts = new Map<string, number>();
  for (const block of template.blocks) {
    if (block.type !== "form-field") continue;
    const key = fieldLabelKey(block);
    fieldLabelCounts.set(key, (fieldLabelCounts.get(key) ?? 0) + 1);
  }

  template.blocks.forEach((block, index) => {
    const position = index + 1;
    if (block.type === "image" && !block.imageData?.altText.trim()) {
      problems.push({
        fieldId: `${idPrefix}image-alt-${block.id}`,
        message: `Image block ${position}: alternative text is empty`,
      });
    }
    if (
      block.type === "table" &&
      !richTextPlainText(block.tableData?.caption ?? "").trim()
    ) {
      problems.push({
        fieldId: `${idPrefix}table-caption-${block.id}`,
        openerId: `${idPrefix}table-edit-${block.id}`,
        message: `Table block ${position}: caption is empty`,
      });
    }
    if (block.type === "form-field") {
      const key = fieldLabelKey(block);
      if (!key) {
        problems.push({
          fieldId: `${idPrefix}field-label-${block.id}`,
          message: `Form field block ${position}: field label is empty`,
        });
      } else if ((fieldLabelCounts.get(key) ?? 0) > 1) {
        problems.push({
          fieldId: `${idPrefix}field-label-${block.id}`,
          message: `Form field block ${position}: the label “${block.fieldData?.label.trim()}” is used by another form field`,
        });
      }
    }
  });
  return problems;
}

function isTextAlignment(value: unknown): value is "left" | "center" | "right" {
  return value === "left" || value === "center" || value === "right";
}

export function normalizeTemplate(input: Template): Template {
  // Templates saved while documents had a font choice still carry "fontPack".
  // There is one document font now, so the stale value is dropped.
  const template = { ...input } as Template & { fontPack?: unknown };
  delete template.fontPack;
  const legacyHeader = template.blocks.find((block) => block.type === "header");
  const legacyFooter = template.blocks.find((block) => block.type === "footer");
  const footerEnabled =
    template.footerEnabled ?? Boolean(template.footer ?? legacyFooter);
  const footerAlignment = template.footerAlignment ?? "left";
  const pageNumbersEnabled = template.pageNumbersEnabled ?? false;

  return {
    ...template,
    headerEnabled:
      template.headerEnabled ?? Boolean(template.header ?? legacyHeader),
    header: template.header ?? legacyHeader?.textContent,
    headerAlignment: template.headerAlignment ?? "left",
    footerEnabled,
    footer: template.footer ?? legacyFooter?.textContent,
    footerAlignment,
    pageNumbersEnabled,
    pageNumberAlignment: template.pageNumberAlignment ?? "right",
    blocks: template.blocks
      .filter((block) => block.type !== "header" && block.type !== "footer")
      .filter(
        (block) =>
          block.type !== "heading" ||
          block.headingLevel !== "h1" ||
          richTextPlainText(block.textContent ?? "") !== template.title,
      )
      .map(
        (block): TemplateBlock =>
          block.type === "heading" && block.headingLevel === "h1"
            ? { ...block, headingLevel: "h2" }
            : block,
      )
      .map(
        (block): TemplateBlock =>
          block.type === "paragraph"
            ? { ...block, textContent: block.textContent ?? "" }
            : block,
      ),
  };
}

/** Group rows whose spans are whole numbers adding up to the column count. */
function validHeaderGroups(value: unknown, columns: number): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        Array.isArray(row) &&
        row.length > 0 &&
        row.every(
          (cell) =>
            typeof cell === "object" &&
            cell !== null &&
            typeof cell.text === "string" &&
            Number.isInteger(cell.span) &&
            cell.span >= 1,
        ) &&
        row.reduce((sum: number, cell: { span: number }) => sum + cell.span, 0) === columns,
    )
  );
}

export function isTemplateBlock(value: unknown): value is TemplateBlock {
  if (typeof value !== "object" || value === null) return false;
  const block = value as Partial<TemplateBlock> & {
    type?: BlockType | "header" | "footer";
  };
  if (
    typeof block.id !== "string" ||
    ![
      "heading",
      "paragraph",
      "list",
      "columns",
      "table",
      "image",
      "page-break",
      "header",
      "footer",
      "callout",
      "form-field",
      "toc",
      "divider",
    ].includes(block.type ?? "")
  ) {
    return false;
  }
  if (block.lang !== undefined && typeof block.lang !== "string") return false;
  // Individual style values are clamped when the PDF is built (see resolveBlockStyle).
  if (block.style !== undefined && (typeof block.style !== "object" || block.style === null))
    return false;
  if (
    block.type === "heading" &&
    (typeof block.textContent !== "string" ||
      !(HEADING_LEVELS as readonly string[]).includes(block.headingLevel ?? "h2"))
  ) {
    return false;
  }
  if (
    block.type === "paragraph" &&
    block.textContent !== undefined &&
    typeof block.textContent !== "string"
  )
    return false;
  if (
    (block.type === "header" || block.type === "footer") &&
    typeof block.textContent !== "string"
  )
    return false;
  if (
    block.type === "list" &&
    (!block.listData ||
      !["bulleted", "numbered", "lettered"].includes(block.listData.style) ||
      !Array.isArray(block.listData.items) ||
      !block.listData.items.every((item) => typeof item === "string") ||
      (block.listData.levels !== undefined &&
        (!Array.isArray(block.listData.levels) ||
          !block.listData.levels.every((level) => typeof level === "number"))))
  ) {
    return false;
  }
  if (
    block.type === "image" &&
    (!block.imageData ||
      typeof block.imageData.src !== "string" ||
      typeof block.imageData.altText !== "string" ||
      (block.imageData.caption !== undefined &&
        typeof block.imageData.caption !== "string"))
  ) {
    return false;
  }
  if (
    block.type === "columns" &&
    (!Array.isArray(block.columns) ||
      !block.columns.every(
        (column) =>
          typeof column === "object" &&
          column !== null &&
          typeof column.id === "string" &&
          typeof column.content === "string" &&
          typeof column.widthRatio === "number",
      ))
  ) {
    return false;
  }
  if (
    block.type === "table" &&
    (!block.tableData ||
      typeof block.tableData.caption !== "string" ||
      !Array.isArray(block.tableData.headers) ||
      !block.tableData.headers.every((header) => typeof header === "string") ||
      !Array.isArray(block.tableData.rows) ||
      !block.tableData.rows.every(
        (row) =>
          Array.isArray(row) && row.every((cell) => typeof cell === "string"),
      ) ||
      (block.tableData.fillable !== undefined &&
        (!Array.isArray(block.tableData.fillable) ||
          !block.tableData.fillable.every(
            (row) =>
              Array.isArray(row) &&
              row.every(
                (cell) => typeof cell === "boolean" || cell === "text" || cell === "checkbox",
              ),
          ))) ||
      (block.tableData.fillableType !== undefined &&
        !["text", "checkbox"].includes(block.tableData.fillableType)) ||
      (block.tableData.headings !== undefined &&
        !["first-row", "first-column", "both"].includes(block.tableData.headings)) ||
      (block.tableData.headerGroups !== undefined &&
        !validHeaderGroups(block.tableData.headerGroups, block.tableData.headers.length)))
  ) {
    return false;
  }
  if (
    block.type === "callout" &&
    (!block.calloutData ||
      typeof block.calloutData.title !== "string" ||
      typeof block.calloutData.content !== "string")
  ) {
    return false;
  }
  if (block.type === "form-field") {
    const field = block.fieldData;
    if (
      !field ||
      !["text", "textarea", "checkbox", "select", "signature"].includes(
        field.fieldType,
      ) ||
      typeof field.label !== "string" ||
      typeof field.helperText !== "string" ||
      typeof field.required !== "boolean" ||
      (field.options !== undefined &&
        (!Array.isArray(field.options) ||
          !field.options.every((o) => typeof o === "string")))
    ) {
      return false;
    }
  }
  if (
    block.type === "toc" &&
    (!block.tocData ||
      typeof block.tocData.title !== "string" ||
      !(TOC_MAX_LEVELS as readonly string[]).includes(block.tocData.maxLevel))
  ) {
    return false;
  }
  return true;
}
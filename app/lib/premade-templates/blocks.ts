import type {
  HeadingLevel,
  ListStyle,
  TableData,
  TemplateBlock,
} from "../../types/template";

/**
 * Short ways to write the blocks of a premade template. Ids must be unique
 * within a template and must not change, because saved documents refer to them.
 */

export const heading = (
  id: string,
  headingLevel: Exclude<HeadingLevel, "h1">,
  textContent: string,
): TemplateBlock => ({ id, type: "heading", headingLevel, textContent });

export const paragraph = (id: string, textContent: string): TemplateBlock => ({
  id,
  type: "paragraph",
  textContent,
});

/** Rich text: only the tags `sanitizeRichHtml` keeps, such as p and strong. */
export const rich = (html: string) => `a11y-rich-text:${html}`;

/** `levels` nests items, as in `ListData`. */
export const list = (
  id: string,
  style: ListStyle,
  items: string[],
  levels?: number[],
): TemplateBlock => ({
  id,
  type: "list",
  listData: { style, items, ...(levels ? { levels } : {}) },
});

/** Two or more columns of equal width. */
export const columns = (id: string, contents: string[]): TemplateBlock => ({
  id,
  type: "columns",
  columns: contents.map((content, index) => ({
    id: `${id}-${index + 1}`,
    widthRatio: 100 / contents.length,
    content,
  })),
});

export const callout = (
  id: string,
  title: string,
  content: string,
): TemplateBlock => ({ id, type: "callout", calloutData: { title, content } });

export const table = (id: string, tableData: TableData): TemplateBlock => ({
  id,
  type: "table",
  tableData,
});

/** The same fillable cells in every row, for `TableData.fillable`. */
export const everyRow = (
  rowCount: number,
  cells: Array<"text" | "checkbox" | false>,
) => Array.from({ length: rowCount }, () => [...cells]);

/** Blank body rows, for tables that are filled in on the finished PDF. */
export const blankRows = (rowCount: number, columnCount: number) =>
  Array.from({ length: rowCount }, () => Array<string>(columnCount).fill(""));

/**
 * Body rows that start with a placeholder, such as {{task_1}}, and are blank
 * after it. A row with no text at all has no height in the PDF, so plain rows
 * need something in them.
 */
export const namedRows = (key: string, rowCount: number, columnCount: number) =>
  blankRows(rowCount, columnCount).map((row, index) => [
    `{{${key}_${index + 1}}}`,
    ...row.slice(1),
  ]);

export const divider = (id: string): TemplateBlock => ({ id, type: "divider" });

/** Starts a new page, so a section or table is not split. */
export const pageBreak = (id: string): TemplateBlock => ({ id, type: "page-break" });

export const contents = (id: string): TemplateBlock => ({
  id,
  type: "toc",
  tocData: { title: "Contents", maxLevel: "h2" },
});

type FieldType = NonNullable<TemplateBlock["fieldData"]>["fieldType"];

export const field = (
  id: string,
  fieldType: FieldType,
  label: string,
  {
    help = "",
    required = false,
    options,
  }: { help?: string; required?: boolean; options?: string[] } = {},
): TemplateBlock => ({
  id,
  type: "form-field",
  fieldData: {
    fieldType,
    label,
    helperText: help,
    required,
    ...(options ? { options } : {}),
  },
});

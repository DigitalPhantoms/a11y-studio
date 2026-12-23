import type { TableData } from "../types/template";
import { richTextPlainText } from "./rich-text";
import { columnHeadingText, hasRowHeadings } from "./table-headers";

/**
 * Fillable table cells.
 *
 * A table can mark any body cell as a form field, and each cell chooses its
 * own kind: a text field or a checkbox, so one table can hold both. The marks
 * live in `TableData.fillable`, a grid shaped like `rows`.
 *
 * Older saves stored `true` for a fillable cell and one table-wide
 * `fillableType`. Those are still read (a `true` takes the table-wide type) and
 * are rewritten as per-cell types the next time the table is edited.
 *
 * Nothing here depends on React or the PDF libraries, so the editor, the HTML
 * renderer, the PDF route and the accessibility checker all share it.
 */

export type TableFieldType = "text" | "checkbox";

export type TableCellPosition = { row: number; col: number };

export type TableFillableCell = TableCellPosition & { fieldType: TableFieldType };

/** One entry per body cell: the cell's field type, or false when it is not a field. */
export type FillableGrid = Array<Array<TableFieldType | false>>;

/** Same shape as PdfFormField in pdf-tagging.ts (kept structural to avoid a circular import). */
export type TableFormField = {
  id: string;
  name: string;
  fieldType: TableFieldType;
  label: string;
  helperText: string;
  required: boolean;
  options: string[];
};

/**
 * The field type of a cell, or null when the cell is plain content. A row
 * heading (the first column, when the table has row headings) is never a
 * field; a mark left there from before is kept but not used.
 */
export function getCellFieldType(
  table: TableData,
  row: number,
  col: number,
): TableFieldType | null {
  if (col === 0 && hasRowHeadings(table)) return null;
  const mark = table.fillable?.[row]?.[col];
  if (mark === "text" || mark === "checkbox") return mark;
  if (mark === true) return table.fillableType === "checkbox" ? "checkbox" : "text";
  return null;
}

export function isFillableCell(table: TableData, row: number, col: number): boolean {
  return getCellFieldType(table, row, col) !== null;
}

/** Every fillable body cell that still exists in the table, in reading order. */
export function getFillableCells(table: TableData): TableFillableCell[] {
  const cells: TableFillableCell[] = [];
  table.rows.forEach((cellsInRow, row) => {
    for (let col = 0; col < Math.max(cellsInRow.length, table.headers.length); col++) {
      const fieldType = getCellFieldType(table, row, col);
      if (fieldType) cells.push({ row, col, fieldType });
    }
  });
  return cells;
}

export function hasFillableCells(table: TableData | undefined): boolean {
  return Boolean(table && getFillableCells(table).length > 0);
}

/** A full rows x columns grid of explicit field types, however `fillable` happens to be shaped. */
export function getFillableGrid(table: TableData): FillableGrid {
  return table.rows.map((_, row) =>
    table.headers.map((__, col) => getCellFieldType(table, row, col) ?? false),
  );
}

/**
 * Returns the table with a new fillable grid. The grid carries every cell's
 * type, so the old table-wide `fillableType` is dropped. A grid with no field
 * in it is dropped too, so tables that don't use the feature keep exactly the
 * shape they had before it existed.
 */
export function withFillableGrid(table: TableData, grid: FillableGrid): TableData {
  const { fillable: _fillable, fillableType: _fillableType, ...rest } = table;
  if (!grid.some((row) => row.some(Boolean))) return rest;
  return { ...rest, fillable: grid };
}

/** Table with one cell made a field of `fieldType`, or made plain content with `false`. */
export function setCellField(
  table: TableData,
  row: number,
  col: number,
  fieldType: TableFieldType | false,
): TableData {
  const grid = getFillableGrid(table);
  if (grid[row] && col < grid[row].length) grid[row][col] = fieldType;
  return withFillableGrid(table, grid);
}

/** Ids are used in the PDF as the link target that is later turned into a field. */
export function tableCellFieldId(blockId: string, row: number, col: number): string {
  return `${blockId}--r${row + 1}-c${col + 1}`;
}

/**
 * The name a screen reader announces for a fillable cell. The cell's own text
 * comes first, because that is what sits next to the field on the page. Then
 * the row's first cell, when it holds text, says which row this is:
 *
 *   text "Red", row "Q1"   ->  "Q1, Red"
 *   no text,    row "Mon"  ->  "Mon, Time"   (column heading stands in for the text)
 *   no text,    no row label -> "Time, row 2"
 *
 * Labels are unique within a table.
 */
export function getTableFieldLabels(table: TableData): Map<string, string> {
  const labels = new Map<string, string>();
  const cells = getFillableCells(table);
  // Group labels come first, so "Jan" under "Q1" reads "Q1 Jan".
  const heading = (col: number) => columnHeadingText(table, col);

  const base = new Map<string, string>();
  for (const { row, col } of cells) {
    const own = richTextPlainText(table.rows[row]?.[col] ?? "").trim();
    const rowLabel =
      col > 0 && !isFillableCell(table, row, 0)
        ? richTextPlainText(table.rows[row]?.[0] ?? "").trim()
        : "";
    base.set(
      `${row},${col}`,
      rowLabel
        ? `${rowLabel}, ${own || heading(col)}`
        : own || `${heading(col)}, row ${row + 1}`,
    );
  }

  // Two rows can start with the same text, or two columns can share a heading.
  // Only then is the position added, so every label stays unique.
  const counts = new Map<string, number>();
  for (const label of base.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
  for (const { row, col } of cells) {
    const label = base.get(`${row},${col}`)!;
    labels.set(
      `${row},${col}`,
      (counts.get(label) ?? 0) > 1 ? `${label} (row ${row + 1}, column ${col + 1})` : label,
    );
  }
  return labels;
}

/**
 * The PDF form fields for one table block. `namePrefix` must be unique per
 * block (route.ts passes the block's `field_N` name), so field names never collide.
 */
export function getTableFormFields(
  blockId: string,
  table: TableData,
  namePrefix: string,
): TableFormField[] {
  const labels = getTableFieldLabels(table);
  return getFillableCells(table).map(({ row, col, fieldType }) => ({
    id: tableCellFieldId(blockId, row, col),
    name: `${namePrefix}_r${row + 1}_c${col + 1}`,
    fieldType,
    label: labels.get(`${row},${col}`) ?? `Row ${row + 1}, column ${col + 1}`,
    helperText: "",
    required: false,
    options: [],
  }));
}

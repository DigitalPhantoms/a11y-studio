/**
 * Grouped column headings: the `headerGroups` rows that sit above a table's
 * column headings. Everything that reads, edits or draws them goes through
 * here, so the rules for blank group cells live in one place.
 */
import type { TableData, TableHeaderGroup, TableHeadings } from "../types/template";
import { richTextPlainText } from "./rich-text";

/** Which cells are headings; older saves, without the setting, have first-row headings. */
export function tableHeadings(table: TableData): TableHeadings {
  return table.headings ?? "first-row";
}

/** Whether the top row (`headers`, with any group rows) is column headings. */
export function hasColumnHeadings(table: TableData): boolean {
  return tableHeadings(table) !== "first-column";
}

/** Whether each row's first cell is that row's heading. */
export function hasRowHeadings(table: TableData): boolean {
  return tableHeadings(table) !== "first-row";
}

/**
 * Whether every heading cell has text: each column heading (when the first
 * row is headings) and each row's first cell (when the first column is),
 * including the top row's, which is a row heading when the top row is not
 * column headings. Group cells may be blank: blank means "no group".
 */
export function headingsHaveText(table: TableData): boolean {
  const columns = !hasColumnHeadings(table) || (table.headers.length > 0 && table.headers.every((text) => !isBlank(text)));
  const rowsFirst = hasColumnHeadings(table) ? table.rows : [table.headers, ...table.rows];
  const rows = !hasRowHeadings(table) || rowsFirst.every((row) => !isBlank(row[0] ?? ""));
  return columns && rows;
}

/** How many group rows a table may have. More than this is hard to read aloud. */
export const MAX_HEADER_GROUP_ROWS = 3;

const isBlank = (text: string) => richTextPlainText(text).trim() === "";

/**
 * Returns group rows that fit `columns`: whole positive spans adding up to
 * the column count (cut or padded with a blank cell). Rows that are blank all
 * the way across are dropped unless `keepBlankRows` is set (the editor keeps
 * a row the user has just added). Undefined when no row is left.
 */
export function normalizeHeaderGroups(
  groups: TableHeaderGroup[][] | undefined,
  columns: number,
  { keepBlankRows = false } = {},
): TableHeaderGroup[][] | undefined {
  if (!groups || columns <= 0) return undefined;
  const out: TableHeaderGroup[][] = [];
  for (const row of groups.slice(0, MAX_HEADER_GROUP_ROWS)) {
    const cells: TableHeaderGroup[] = [];
    let used = 0;
    for (const cell of row) {
      if (used >= columns) break;
      const span = Math.min(Math.max(1, Math.floor(Number(cell.span) || 1)), columns - used);
      cells.push({ text: cell.text, span });
      used += span;
    }
    if (used < columns) cells.push({ text: "", span: columns - used });
    if (keepBlankRows || cells.some((cell) => !isBlank(cell.text))) out.push(cells);
  }
  return out.length > 0 ? out : undefined;
}

/** The group rows of a table, made to fit its columns. */
export function tableHeaderGroups(table: TableData): TableHeaderGroup[][] {
  return normalizeHeaderGroups(table.headerGroups, table.headers.length) ?? [];
}

/** Table with new group rows; drops the field when no row is left. */
export function withHeaderGroups(
  table: TableData,
  groups: TableHeaderGroup[][] | undefined,
  options: { keepBlankRows?: boolean } = {},
): TableData {
  const { headerGroups: _old, ...rest } = table;
  const next = normalizeHeaderGroups(groups, table.headers.length, options);
  return next ? { ...rest, headerGroups: next } : rest;
}

/** Start column of every cell in a group row. */
function starts(row: TableHeaderGroup[]): number[] {
  const out: number[] = [];
  let col = 0;
  for (const cell of row) {
    out.push(col);
    col += cell.span;
  }
  return out;
}

export type HeaderCellLayout = {
  /** The cell's text: a group label or a column heading ("" for blank space). */
  text: string;
  /** Top heading row the cell occupies (0 = top group row). */
  row: number;
  rowSpan: number;
  col: number;
  colSpan: number;
  /** A column's own heading (from `headers`), rather than a group label. */
  leaf: boolean;
  /**
   * Blank space no heading reaches into. Only happens when a blank group cell
   * sits over part of a wider group, which the importer and editor never make.
   */
  blank: boolean;
};

export type HeaderLayout = {
  /** Heading rows: group rows plus the column heading row. */
  rowCount: number;
  /** Every heading cell, in reading order (by top row, then column). */
  cells: HeaderCellLayout[];
};

/**
 * Works out the heading grid. A cell reaches up through the rows above it
 * while every column it covers is blank there, so "Region" under a blank
 * group cell becomes one heading two rows tall.
 */
export function headerLayout(table: TableData): HeaderLayout {
  // Without column headings the top row is ordinary cells: no heading rows.
  if (!hasColumnHeadings(table)) return { rowCount: 0, cells: [] };
  const columns = table.headers.length;
  const groups = tableHeaderGroups(table);
  const rowCount = groups.length + 1;
  // taken[r][c]: column c of group row r is part of some cell already.
  const taken = groups.map(() => new Array<boolean>(columns).fill(false));
  const blankAt = groups.map((row) => {
    const flags = new Array<boolean>(columns).fill(false);
    starts(row).forEach((start, i) => {
      if (!isBlank(row[i].text)) return;
      for (let c = start; c < start + row[i].span; c++) flags[c] = true;
    });
    return flags;
  });

  const cells: HeaderCellLayout[] = [];
  const reachUp = (bottom: number, col: number, colSpan: number) => {
    let top = bottom;
    while (top > 0) {
      const above = top - 1;
      let free = true;
      for (let c = col; c < col + colSpan; c++) if (!blankAt[above][c] || taken[above][c]) free = false;
      if (!free) break;
      for (let c = col; c < col + colSpan; c++) taken[above][c] = true;
      top = above;
    }
    return top;
  };

  // Bottom-up, so each blank is claimed by the cell directly beneath it.
  for (let c = 0; c < columns; c++) {
    const top = reachUp(groups.length, c, 1);
    cells.push({ text: table.headers[c] ?? "", row: top, rowSpan: groups.length - top + 1, col: c, colSpan: 1, leaf: true, blank: false });
  }
  for (let r = groups.length - 1; r >= 0; r--) {
    starts(groups[r]).forEach((start, i) => {
      const cell = groups[r][i];
      if (isBlank(cell.text)) return;
      for (let c = start; c < start + cell.span; c++) taken[r][c] = true;
      const top = reachUp(r, start, cell.span);
      cells.push({ text: cell.text, row: top, rowSpan: r - top + 1, col: start, colSpan: cell.span, leaf: false, blank: false });
    });
  }
  // Whatever blank space is left becomes empty cells, one per run of columns.
  groups.forEach((_, r) => {
    let c = 0;
    while (c < columns) {
      if (taken[r][c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < columns && !taken[r][c]) c++;
      cells.push({ text: "", row: r, rowSpan: 1, col: start, colSpan: c - start, leaf: false, blank: true });
    }
  });

  cells.sort((a, b) => a.row - b.row || a.col - b.col);
  return { rowCount, cells };
}

/** The group labels over a column, top first (plain text, blanks left out). */
export function columnGroupLabels(table: TableData, col: number): string[] {
  const labels: string[] = [];
  for (const row of tableHeaderGroups(table)) {
    const list = starts(row);
    const i = list.findIndex((start, index) => col >= start && col < start + row[index].span);
    const text = i >= 0 ? richTextPlainText(row[i].text).trim() : "";
    if (text) labels.push(text);
  }
  return labels;
}

/**
 * A column's full heading as plain text, groups first ("Q1 Jan"). Falls back
 * to "column N" when the column's own heading is blank.
 */
export function columnHeadingText(table: TableData, col: number): string {
  if (!hasColumnHeadings(table)) return `column ${col + 1}`;
  const own = richTextPlainText(table.headers[col] ?? "").trim() || `column ${col + 1}`;
  return [...columnGroupLabels(table, col), own].join(" ");
}

/* ---------- editing ---------- */

/** Group rows with column `col` taken out (a cell that only covered it goes too). */
export function removeGroupColumn(groups: TableHeaderGroup[][] | undefined, col: number): TableHeaderGroup[][] | undefined {
  return groups?.map((row) => {
    const list = starts(row);
    return row
      .map((cell, i) => (col >= list[i] && col < list[i] + cell.span ? { ...cell, span: cell.span - 1 } : cell))
      .filter((cell) => cell.span > 0);
  });
}

/** Group rows with a new ungrouped column added at the end. */
export function appendGroupColumn(groups: TableHeaderGroup[][] | undefined): TableHeaderGroup[][] | undefined {
  return groups?.map((row) => [...row, { text: "", span: 1 }]);
}

/**
 * Merges cell `index` of group row `row` with its neighbour on the left or
 * right. The clicked cell's text wins; if it is blank, the neighbour's is kept.
 */
export function mergeGroup(
  groups: TableHeaderGroup[][],
  row: number,
  index: number,
  direction: "left" | "right",
): TableHeaderGroup[][] {
  return groups.map((cells, r) => {
    const other = direction === "left" ? index - 1 : index + 1;
    if (r !== row || !cells[index] || !cells[other]) return cells;
    const [first, second] = direction === "left" ? [other, index] : [index, other];
    const text = isBlank(cells[index].text) ? cells[other].text : cells[index].text;
    const merged = { text, span: cells[first].span + cells[second].span };
    return [...cells.slice(0, first), merged, ...cells.slice(second + 1)];
  });
}

/** Splits cell `index` of group row `row` into one cell per column; the first keeps the text. */
export function splitGroup(groups: TableHeaderGroup[][], row: number, index: number): TableHeaderGroup[][] {
  return groups.map((cells, r) => {
    if (r !== row) return cells;
    const cell = cells[index];
    if (!cell || cell.span <= 1) return cells;
    const parts = Array.from({ length: cell.span }, (_, i) => ({ text: i === 0 ? cell.text : "", span: 1 }));
    return [...cells.slice(0, index), ...parts, ...cells.slice(index + 1)];
  });
}

/**
 * Group rows after column `from` moves to position `to` (an index in the
 * final order). In each row the column:
 * - keeps a one-column group label of its own, taking it along;
 * - otherwise joins the group it lands inside, or the group it came from if
 *   it lands right next to it;
 * - otherwise is left ungrouped, ready to be merged left or right.
 */
export function moveGroupColumn(
  groups: TableHeaderGroup[][] | undefined,
  from: number,
  to: number,
): TableHeaderGroup[][] | undefined {
  return groups?.map((row) => {
    const owner = cellAt(row, from);
    const ownCell = owner >= 0 && row[owner].span === 1 && !isBlank(row[owner].text) ? row[owner] : null;
    // Take the column out, remembering which cell it came from.
    const cells = row.map((cell, i) => ({ ...cell, span: i === owner ? cell.span - 1 : cell.span, home: i === owner }));
    const remaining = cells.filter((cell) => cell.span > 0);
    const plain = (list: typeof remaining) => list.map(({ text, span }) => ({ text, span }));

    const left = to > 0 ? cellAt(remaining, to - 1) : -1;
    const right = cellAt(remaining, to);
    if (ownCell) {
      if (left >= 0 && left === right) {
        // Lands inside another group: split it around the column.
        const cell = remaining[left];
        const before = to - starts(remaining)[left];
        return plain([
          ...remaining.slice(0, left),
          { ...cell, span: before },
          { ...ownCell, home: false },
          { ...cell, span: cell.span - before },
          ...remaining.slice(left + 1),
        ]);
      }
      const at = right >= 0 ? right : remaining.length;
      return plain([...remaining.slice(0, at), { ...ownCell, home: false }, ...remaining.slice(at)]);
    }
    const join =
      left >= 0 && left === right ? left : left >= 0 && remaining[left].home ? left : right >= 0 && remaining[right].home ? right : -1;
    if (join >= 0) return plain(remaining.map((cell, i) => (i === join ? { ...cell, span: cell.span + 1 } : cell)));
    const at = right >= 0 ? right : remaining.length;
    return plain([...remaining.slice(0, at), { text: "", span: 1, home: false }, ...remaining.slice(at)]);
  });
}

/** Index of the cell covering column `col`, or -1. */
function cellAt(row: TableHeaderGroup[], col: number): number {
  const list = starts(row);
  return list.findIndex((start, i) => col >= start && col < start + row[i].span);
}

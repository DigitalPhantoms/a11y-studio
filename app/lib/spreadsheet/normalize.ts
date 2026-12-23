import type { TableData, TableHeaderGroup } from "../../types/template";
import { columnGroupLabels, MAX_HEADER_GROUP_ROWS, normalizeHeaderGroups } from "../table-headers";
import { LIMITS, type ImportIssue, type ImportedTable, type RawSheet } from "./types";

// These mirror how the template engine reads cell text (template-output.ts and
// rich-text.ts): {{key}} is a fill-in field, and this prefix marks encoded HTML.
const RICH_TEXT_PREFIX = "a11y-rich-text:";
const PLACEHOLDER = /\{\{/g;
const GENERIC_SHEET_NAME = /^(sheet|page|table|worksheet|data)\s*\d*$/i;
const NUMERIC = /^[-+]?[\d.,]+%?$/;
const SPREADSHEET_ERROR = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!|SPILL!|CALC!)$/;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * How to treat heading rows:
 * - "merges": merged cells over several columns at the top become grouped headings;
 * - "infer": no merges are known, but a first row like "Q1,,,Q2,," over a full
 *   second row is read as groups (CSV files lose their merges);
 * - "none": one heading row; merged cells are split, as before groups existed.
 */
/**
 * How the top of the sheet is read: grouped headings from merged cells, guessed
 * groups (for CSV), plain column headings, or "data": the top row is ordinary
 * cells (for first-column headings), so it is kept exactly as it is.
 */
export type HeadingMode = "merges" | "infer" | "none" | "data";

/** Lists up to `max` locations, then "and N more". */
function listLocations(items: string[], max = 4): string {
  if (items.length <= max) return items.join("; ");
  return `${items.slice(0, max).join("; ")}; and ${items.length - max} more`;
}

function cleanCell(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​﻿]/g, "")
    .replace(/[\s ]+/g, " ")
    .trim();
}

/** Makes cell text safe to store: it must not be read as a placeholder or as encoded rich text. */
function neutralize(value: string): { value: string; placeholder: boolean; richPrefix: boolean } {
  let out = value;
  const richPrefix = out.startsWith(RICH_TEXT_PREFIX);
  if (richPrefix) out = out.replace(RICH_TEXT_PREFIX, "a11y-rich-text :");
  const placeholder = /\{\{/.test(out);
  if (placeholder) out = out.replace(PLACEHOLDER, "{ {");
  return { value: out, placeholder, richPrefix };
}

function draftCaption(sheetName: string): string {
  const name = cleanCell(sheetName.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/(\w)[_-]+(?=\w)/g, "$1 "));
  return GENERIC_SHEET_NAME.test(name) ? "" : name;
}

/** A merged range in the cleaned grid (inclusive bounds). */
type GridMerge = { ref?: string; top: number; bottom: number; left: number; right: number };

/**
 * Finds a "Q1,,,Q2,," first row over a full row of sub-headings, the shape a
 * merged heading row takes once saved as CSV. Returns the would-be merges.
 */
function inferGroupMerges(grid: string[][]): GridMerge[] {
  if (grid.length < 3) return [];
  const [top, below] = grid;
  const width = top.length;
  const merges: GridMerge[] = [];
  let c = 0;
  while (c < width) {
    if (!top[c]) {
      // No group here: the column needs its own heading below.
      if (!below[c]) return [];
      c++;
      continue;
    }
    let end = c;
    while (end + 1 < width && !top[end + 1]) end++;
    if (end > c) {
      for (let k = c; k <= end; k++) if (!below[k]) return [];
      merges.push({ top: 0, bottom: 0, left: c, right: end });
    }
    c = end + 1;
  }
  if (merges.length === 0) return [];
  // A row of numbers under the groups is data, not headings.
  const sub = merges.flatMap((m) => below.slice(m.left, m.right + 1));
  if (sub.every((cell) => NUMERIC.test(cell))) return [];
  return merges;
}

/**
 * Takes the heading rows off the top of the grid: returns the group rows, the
 * row index of the column headings, and the merges used up.
 */
function buildHeaderGroups(
  grid: string[][],
  merges: GridMerge[],
): { groups: TableHeaderGroup[][]; headerRow: number; used: Set<GridMerge> } | null {
  const wide = merges.filter((m) => m.right > m.left);
  // Heading rows are the top rows that a merge over several columns reaches.
  let headerRow = 0;
  while (wide.some((m) => m.top <= headerRow && m.bottom >= headerRow)) headerRow++;
  if (headerRow === 0 || headerRow > MAX_HEADER_GROUP_ROWS || headerRow + 1 >= grid.length) return null;

  const width = grid[0].length;
  const used = new Set<GridMerge>();
  // owner[r][c]: which merge (or own text) fills group row r, column c.
  const owner: Array<Array<GridMerge | string | null>> = Array.from({ length: headerRow }, () =>
    new Array(width).fill(null),
  );
  const covered = Array.from({ length: headerRow }, () => new Array<boolean>(width).fill(false));
  const leaf = grid[headerRow].slice();

  for (const m of merges) {
    if (m.top >= headerRow) continue;
    used.add(m);
    for (let r = m.top; r <= Math.min(m.bottom, headerRow - 1); r++)
      for (let c = m.left; c <= m.right; c++) covered[r][c] = true;
    const text = grid[m.top][m.left];
    if (m.bottom >= headerRow) {
      // A heading merged down into the column heading row: it is the column's own heading.
      leaf[m.left] = text;
    } else {
      // Shown in the merge's bottom row; the blank cells above let it reach up.
      for (let c = m.left; c <= m.right; c++) owner[m.bottom][c] = m;
    }
  }
  // Unmerged text in a heading row is a one-column group.
  for (let r = 0; r < headerRow; r++)
    for (let c = 0; c < width; c++) if (!covered[r][c] && grid[r][c]) owner[r][c] = grid[r][c];

  // A label over a blank column heading is that column's heading (a CSV'd vertical merge).
  for (let c = 0; c < width; c++) {
    if (leaf[c]) continue;
    for (let r = headerRow - 1; r >= 0; r--) {
      const o = owner[r][c];
      if (o === null) continue;
      const single = typeof o === "string" || o.left === o.right;
      if (single) {
        leaf[c] = typeof o === "string" ? o : grid[o.top][o.left];
        owner[r][c] = null;
      }
      break;
    }
  }
  grid[headerRow] = leaf;

  const groups = owner.map((row) => {
    const cells: TableHeaderGroup[] = [];
    let c = 0;
    while (c < width) {
      const o = row[c];
      if (o === null) {
        let end = c;
        while (end + 1 < width && row[end + 1] === null) end++;
        cells.push({ text: "", span: end - c + 1 });
        c = end + 1;
      } else if (typeof o === "string") {
        cells.push({ text: o, span: 1 });
        c++;
      } else {
        cells.push({ text: grid[o.top][o.left], span: o.right - o.left + 1 });
        c = o.right + 1;
      }
    }
    return cells;
  });
  const normalized = normalizeHeaderGroups(groups, width);
  if (!normalized || !normalized.some((row) => row.some((cell) => cell.span > 1))) return null;
  return { groups: normalized, headerRow, used };
}

export function normalizeSheet(raw: RawSheet, mode: HeadingMode = "merges"): ImportedTable {
  const issues: ImportIssue[] = [...(raw.notes ?? [])];
  const fixed = (message: string, location?: string) => issues.push({ severity: "fixed", message, location });
  const warn = (message: string, location?: string, code?: ImportIssue["code"]) =>
    issues.push({ severity: "warning", message, location, code });

  // 1. Clean whitespace and control characters.
  let changedCells = 0;
  let grid = raw.rows.map((row) =>
    row.map((cell) => {
      const cleaned = cleanCell(cell);
      if (cleaned !== cell) changedCells++;
      return cleaned;
    }),
  );
  if (changedCells > 0) {
    fixed(`Removed extra spaces, line breaks and hidden characters in ${plural(changedCells, "cell")}.`);
  }
  // Where each grid row and column came from, so merges can follow the cleanup.
  let rowIds = grid.map((_, r) => r);

  // 2. A lone title above the table becomes the caption. Cells that only hold a
  // repeated merged value don't count, so a merged banner still reads as one cell.
  const copied = new Set(raw.copiedCells ?? []);
  let title = "";
  const filledRows = grid.map((_, r) => r).filter((r) => grid[r].some(Boolean));
  if (filledRows.length >= 3) {
    const [first, second] = filledRows;
    const own = grid[first].filter((cell, c) => cell && !copied.has(`${first},${c}`));
    const distinctBelow = new Set(grid[second].filter(Boolean)).size;
    if (own.length === 1 && distinctBelow >= 2) {
      title = own[0];
      grid = grid.filter((_, r) => r !== first);
      rowIds = rowIds.filter((_, r) => r !== first);
      fixed(`Used the title row "${title}" as the table caption instead of a heading row.`);
    }
  }

  // 3. Drop fully empty rows and columns.
  const beforeRows = grid.length;
  const keepRows = grid.map((row) => row.some(Boolean));
  grid = grid.filter((_, r) => keepRows[r]);
  rowIds = rowIds.filter((_, r) => keepRows[r]);
  const width = Math.max(0, ...grid.map((row) => row.length));
  grid = grid.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? ""));
  const keepColumns = Array.from({ length: width }, (_, c) => grid.some((row) => row[c]));
  const colIds = keepColumns.map((_, c) => c).filter((c) => keepColumns[c]);
  const droppedColumns = width - colIds.length;
  grid = grid.map((row) => row.filter((_, c) => keepColumns[c]));
  if (beforeRows - grid.length > 0 || droppedColumns > 0) {
    const parts = [
      beforeRows - grid.length > 0 ? plural(beforeRows - grid.length, "empty row") : "",
      droppedColumns > 0 ? plural(droppedColumns, "empty column") : "",
    ].filter(Boolean);
    fixed(`Removed ${parts.join(" and ")}.`);
  }

  if (grid.length === 0) {
    return { sheetName: raw.name, table: { caption: "", headers: [], rows: [] }, issues, totalRows: 0 };
  }

  // 4. Merged cells, moved to where their rows and columns ended up. One that
  // was only in the title row went into the caption.
  const toGrid = (ids: number[], start: number, span: number) => {
    const hits = ids.map((id, i) => (id >= start && id < start + span ? i : -1)).filter((i) => i >= 0);
    return hits.length > 0 ? [hits[0], hits[hits.length - 1]] : null;
  };
  let merges: GridMerge[] = [];
  for (const m of raw.merges) {
    const rows = toGrid(rowIds, m.row, m.rowSpan);
    const cols = toGrid(colIds, m.col, m.colSpan);
    if (rows && cols) merges.push({ ref: m.ref, top: rows[0], bottom: rows[1], left: cols[0], right: cols[1] });
  }
  if (mode === "infer" && merges.length === 0) merges = inferGroupMerges(grid);

  // 5. Grouped headings from merged cells over several columns at the top.
  let groups: TableHeaderGroup[][] | undefined;
  let headerRow = 0;
  let used = new Set<GridMerge>();
  if (mode !== "none" && mode !== "data") {
    const built = buildHeaderGroups(grid, merges);
    if (built) {
      groups = built.groups;
      headerRow = built.headerRow;
      used = built.used;
      if (mode === "infer") {
        fixed(
          "Read the first row as grouped column headings, because its labels sit over several columns each.",
          "Row 1",
        );
      } else {
        const refs = merges.filter((m) => used.has(m) && m.ref).map((m) => m.ref!);
        fixed(
          "Kept merged heading cells as grouped column headings, so each column is read out with its group.",
          refs.length > 0 ? `Cells ${listLocations(refs)}` : undefined,
        );
      }
    }
  }
  const split = merges.filter((m) => !used.has(m) && m.ref).map((m) => m.ref!);
  if (split.length > 0) {
    fixed(
      "Split merged cells and repeated their value in every cell, because cells in the body of a table can't be merged.",
      `Cells ${listLocations(split)}`,
    );
  }
  grid = grid.slice(headerRow);

  // 6. Headers. A top row of ordinary cells ("data") is kept as it is.
  const headerLabel = (c: number) => `Column ${c + 1}`;
  const blankHeaders: string[] = [];
  let headers = grid[0].map((h, c) => {
    if (h || mode === "data") return h;
    blankHeaders.push(headerLabel(c));
    return headerLabel(c);
  });
  if (blankHeaders.length > 0) {
    fixed(`Named ${plural(blankHeaders.length, "blank column heading")} so every column has one.`, blankHeaders.join(", "));
  }
  // Headings only need to be unique together with their groups: "Jan" can sit under both "Q1 2025" and "Q1 2026".
  const seen = new Map<string, number>();
  const renamed: string[] = [];
  const groupKey = (c: number) =>
    groups ? columnGroupLabels({ caption: "", headers, rows: [], headerGroups: groups }, c).join("\u0000") : "";
  headers = headers.map((h, c) => {
    if (mode === "data") return h;
    const key = `${groupKey(c)}\u0001${h.toLowerCase()}`;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1) return h;
    const next = `${h} (${count})`;
    renamed.push(next);
    return next;
  });
  if (renamed.length > 0) {
    fixed("Renamed repeated column headings so each one is unique.", renamed.join(", "));
  }
  if (mode !== "data" && headers.every((h) => NUMERIC.test(h))) {
    warn("Every column heading is a number, so the first row may be data rather than headings.", `Row ${headerRow + 1}`);
  }

  let rows = grid.slice(1);
  const totalRows = rows.length;
  if (rows.length === 0) warn("The sheet has headings but no data rows.");

  // 7. Size caps keep the table editable and the PDF tagging manageable.
  if (headers.length > LIMITS.maxColumns) {
    warn(
      `The sheet has ${headers.length} columns, but a table can hold ${LIMITS.maxColumns}. Only the first ${LIMITS.maxColumns} will be imported; the other ${headers.length - LIMITS.maxColumns} will be left out. Split the data into several tables.`,
      undefined,
      "columns-cut",
    );
    headers = headers.slice(0, LIMITS.maxColumns);
    rows = rows.map((row) => row.slice(0, LIMITS.maxColumns));
    groups = normalizeHeaderGroups(groups, LIMITS.maxColumns);
  }
  const rowLimit = Math.min(LIMITS.maxRows, Math.max(1, Math.floor(LIMITS.maxCells / Math.max(headers.length, 1))));
  if (rows.length > rowLimit) {
    warn(
      `The sheet has ${totalRows} data rows, but only the first ${rowLimit} will be imported; the other ${totalRows - rowLimit} will be left out. A table can hold up to ${LIMITS.maxCells} cells so it stays quick to edit. Import the rest as a second table.`,
      undefined,
      "rows-cut",
    );
    rows = rows.slice(0, rowLimit);
  }
  if (headers.length > LIMITS.wideColumns) {
    warn(
      `${headers.length} columns may not fit on a portrait page. Consider setting the template to landscape.`,
    );
  }

  // 8. Content that the template engine would misread.
  let placeholderCells = 0;
  let richPrefixCells = 0;
  const safe = (value: string) => {
    const result = neutralize(value);
    if (result.placeholder) placeholderCells++;
    if (result.richPrefix) richPrefixCells++;
    return result.value;
  };
  groups = groups?.map((row) => row.map((cell) => ({ ...cell, text: safe(cell.text) })));
  headers = headers.map(safe);
  rows = rows.map((row) => row.map(safe));
  const draft = safe(title || draftCaption(raw.name));
  if (placeholderCells > 0) {
    fixed(
      `Changed "{{" to "{ {" in ${plural(placeholderCells, "cell")}, because "{{name}}" would be treated as a fill-in field.`,
    );
  }
  if (richPrefixCells > 0) {
    fixed(`Altered text starting with "${RICH_TEXT_PREFIX}" in ${plural(richPrefixCells, "cell")} so it isn't read as formatted text.`);
  }

  // 9. Things to review.
  const errors: string[] = [];
  const empties: string[] = [];
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      const where = `Row ${r + 1}, ${headers[c]}`;
      if (SPREADSHEET_ERROR.test(cell)) errors.push(where);
      else if (cell === "") empties.push(where);
    }),
  );
  if (errors.length > 0) {
    warn(`${plural(errors.length, "cell")} ${errors.length === 1 ? "contains a spreadsheet error" : "contain spreadsheet errors"} such as #N/A. Replace ${errors.length === 1 ? "it" : "them"} with real values.`, listLocations(errors));
  }
  if (empties.length > 0) {
    warn(
      `${plural(empties.length, "empty cell")}. Screen readers announce these as blank, so enter "None" or "N/A" where a value is intentionally missing.`,
      listLocations(empties),
    );
  }

  const caption = draft;
  if (caption) {
    warn(
      `The caption was drafted from ${title ? "the title row" : "the sheet name"}. Check that it describes what the table shows.`,
      undefined,
      "caption-draft",
    );
  } else {
    warn("There is no caption yet. Add one that describes what the table shows.", undefined, "caption-missing");
  }

  const table: TableData = groups ? { caption, headerGroups: groups, headers, rows } : { caption, headers, rows };
  return { sheetName: raw.name, table, issues, totalRows };
}

/**
 * Reads a sheet, and when it could also be read with grouped headings (or
 * without them), attaches both readings so the user can choose.
 */
export function importSheet(raw: RawSheet): ImportedTable {
  const reading = readHeadings(raw);
  return {
    ...reading,
    // The top row as ordinary cells, for first-column headings.
    topRowAsData: normalizeSheet(raw, "data"),
    // Judged on the default reading's body rows, below all its heading rows.
    suggestedHeadings: hasRowLabels(reading.table) ? "both" : "first-row",
  };
}

/** The default reading, with the grouped/plain choice attached when there is one. */
function readHeadings(raw: RawSheet): ImportedTable {
  if (raw.merges.length > 0) {
    const grouped = normalizeSheet(raw, "merges");
    if (!grouped.table.headerGroups) return grouped;
    const plain = normalizeSheet(raw, "none");
    return { ...grouped, headingChoice: { grouped, plain, groupedByDefault: true } };
  }
  const plain = normalizeSheet(raw, "none");
  const grouped = normalizeSheet(raw, "infer");
  if (!grouped.table.headerGroups) return plain;
  return { ...plain, headingChoice: { grouped, plain, groupedByDefault: false } };
}

/**
 * Whether the first column labels the rows: below the top row, every first
 * cell is text (not a number), no two are the same, and most other filled
 * cells are numbers. "North | 1 | 2" reads as a row heading over figures; a
 * list of names beside emails and phone numbers does not.
 */
export function hasRowLabels(table: TableData): boolean {
  const rows = table.rows;
  if (rows.length < 2 || table.headers.length < 2) return false;
  const labels = rows.map((row) => (row[0] ?? "").trim().toLowerCase());
  if (labels.some((label) => label === "" || NUMERIC.test(label))) return false;
  if (new Set(labels).size !== labels.length) return false;
  const values = rows.flatMap((row) => row.slice(1)).map((cell) => cell.trim()).filter(Boolean);
  return values.length > 0 && values.filter((cell) => NUMERIC.test(cell)).length * 2 >= values.length;
}

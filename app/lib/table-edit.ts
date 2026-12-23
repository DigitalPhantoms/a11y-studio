/**
 * Reordering a table's rows and columns. Everything parallel to the grid
 * moves with it: headings, cells, fillable fields and heading groups.
 */
import type { TableData } from "../types/template";
import { getFillableGrid, withFillableGrid } from "./table-fields";
import { moveGroupColumn, normalizeHeaderGroups, withHeaderGroups } from "./table-headers";

function move<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

const inRange = (n: number, length: number) => Number.isInteger(n) && n >= 0 && n < length;

/** Table with column `from` moved to position `to`. */
export function moveTableColumn(table: TableData, from: number, to: number): TableData {
  const columns = table.headers.length;
  if (!inRange(from, columns) || !inRange(to, columns) || from === to) return table;
  const moved: TableData = {
    ...table,
    headers: move(table.headers, from, to),
    rows: table.rows.map((row) => move(row, from, to)),
  };
  const groups = normalizeHeaderGroups(table.headerGroups, columns, { keepBlankRows: true });
  const withGroups = groups ? withHeaderGroups(moved, moveGroupColumn(groups, from, to), { keepBlankRows: true }) : moved;
  return withFillableGrid(withGroups, getFillableGrid(table).map((row) => move(row, from, to)));
}

/** Table with body row `from` moved to position `to`. */
export function moveTableRow(table: TableData, from: number, to: number): TableData {
  const rows = table.rows.length;
  if (!inRange(from, rows) || !inRange(to, rows) || from === to) return table;
  return withFillableGrid({ ...table, rows: move(table.rows, from, to) }, move(getFillableGrid(table), from, to));
}

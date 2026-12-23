/**
 * Bulk documents: one template filled from a spreadsheet, one document per
 * row. Everything here is pure, so it runs in unit tests without a browser.
 *
 * The manual review is done once, for the template. Each row then only has
 * to pass the automated checks a single document passes before export, and
 * have a value for every placeholder.
 */
import type { Template } from "../types/template";
import { getChecks } from "./accessibility-checks";
import { validatePdfTemplate } from "./pdf-validation";
import { richTextPlainText } from "./rich-text";
import type { RawSheet } from "./spreadsheet/types";
import { columnLetters } from "./spreadsheet/xlsx";
import { fillTemplate, getTemplateFields, safeFilename, type TemplateField } from "./template-output";

/** PDF generation takes about a second a document, so keep a batch to minutes. */
export const BULK_MAX_ROWS = 500;

export type BulkSheet = {
  name: string;
  /** Column headings from the first non-empty row. */
  columns: string[];
  rows: BulkSheetRow[];
  /** Rows left out because the sheet has more than BULK_MAX_ROWS. */
  rowsLeftOut: number;
};

export type BulkSheetRow = {
  /** The row's number in the spreadsheet, as the person sees it (from 1). */
  rowNumber: number;
  cells: string[];
};

/** For each placeholder key, the index of the column it is filled from, or null. */
export type ColumnMapping = Record<string, number | null>;

export type BulkRow = {
  rowNumber: number;
  values: Record<string, string>;
  /** The filled-in document. */
  document: Template;
  /** Its title as plain text. */
  title: string;
  /** Name of its PDF in the download, unique within the batch. */
  filename: string;
  /** Why the row can't be exported. Empty when it is ready. */
  problems: string[];
};

const isBlank = (cell: string | undefined) => !cell || cell.trim() === "";

/**
 * Reads a sheet as records: the first non-empty row holds the column
 * headings and every later non-empty row is one document. Returns null when
 * the sheet has no headings.
 */
export function readBulkSheet(raw: RawSheet): BulkSheet | null {
  const firstRow = raw.firstRow ?? 0;
  const headerIndex = raw.rows.findIndex((row) => row.some((cell) => !isBlank(cell)));
  if (headerIndex < 0) return null;

  const header = raw.rows[headerIndex];
  const dataRows = raw.rows
    .slice(headerIndex + 1)
    .map((cells, offset) => ({ rowNumber: firstRow + headerIndex + offset + 2, cells }))
    .filter((row) => row.cells.some((cell) => !isBlank(cell)));

  // Keep columns up to the last one with a heading or any data.
  let width = header.length;
  while (width > 0 && isBlank(header[width - 1]) && dataRows.every((row) => isBlank(row.cells[width - 1]))) {
    width--;
  }
  const columns = Array.from({ length: width }, (_, index) =>
    isBlank(header[index]) ? `Column ${columnLetters(index)}` : header[index].trim(),
  );

  return {
    name: raw.name,
    columns,
    rows: dataRows.slice(0, BULK_MAX_ROWS).map((row) => ({
      rowNumber: row.rowNumber,
      cells: Array.from({ length: width }, (_, index) => (row.cells[index] ?? "").trim()),
    })),
    rowsLeftOut: Math.max(0, dataRows.length - BULK_MAX_ROWS),
  };
}

/** "Client Name", "client_name" and "client-name" all compare equal. */
function comparable(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Matches each placeholder to the column whose heading is its key or its
 * label, ignoring case, spaces and punctuation. Each column is used once.
 */
export function suggestMapping(columns: string[], fields: TemplateField[]): ColumnMapping {
  const used = new Set<number>();
  const mapping: ColumnMapping = {};
  for (const field of fields) {
    const names = new Set([comparable(field.key), comparable(field.label)]);
    const index = columns.findIndex((column, i) => !used.has(i) && names.has(comparable(column)));
    mapping[field.key] = index >= 0 ? index : null;
    if (index >= 0) used.add(index);
  }
  return mapping;
}

/** Adds -2, -3 and so on before the extension of names already taken. */
function uniqueName(name: string, taken: Set<string>) {
  const dot = name.lastIndexOf(".");
  const base = name.slice(0, dot);
  const extension = name.slice(dot);
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base}-${n}${extension}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Fills the template once per row and lists what stops each row exporting. */
export function prepareBulkRows(template: Template, sheet: BulkSheet, mapping: ColumnMapping): BulkRow[] {
  const fields = getTemplateFields(template);
  const taken = new Set<string>();
  return sheet.rows.map((row) => {
    const values: Record<string, string> = {};
    for (const field of fields) {
      const column = mapping[field.key];
      values[field.key] = column === null || column === undefined ? "" : (row.cells[column] ?? "");
    }
    const document = fillTemplate(template, values);
    const title = richTextPlainText(document.title);

    const problems: string[] = [];
    const missing = fields.filter((field) => isBlank(values[field.key]));
    if (missing.length > 0) {
      problems.push(`Missing ${missing.map((field) => field.label).join(", ")}.`);
    }
    const checkIssues = getChecks(document)
      .filter((check) => check.status === "issue")
      .map((check) => `${check.title}: ${check.detail}`);
    problems.push(...checkIssues);
    // The export's own checks overlap the ones above, so they are only listed
    // when nothing else is: each is still enforced when the PDF is made.
    if (problems.length === 0) problems.push(...new Set(validatePdfTemplate(document)));

    return {
      rowNumber: row.rowNumber,
      values,
      document,
      title,
      filename: uniqueName(safeFilename(title, "pdf"), taken),
      problems,
    };
  });
}

/** Each problem with the rows it affects, most common first. */
export function summarizeProblems(rows: BulkRow[]) {
  const byProblem = new Map<string, number[]>();
  for (const row of rows) {
    for (const problem of row.problems) {
      byProblem.set(problem, [...(byProblem.get(problem) ?? []), row.rowNumber]);
    }
  }
  return [...byProblem]
    .map(([problem, rowNumbers]) => ({ problem, rowNumbers }))
    .sort((a, b) => b.rowNumbers.length - a.rowNumbers.length);
}

/** "Row 2", "Rows 2 and 5", "Rows 2, 5 and 9", or a count past 8 rows. */
export function describeRows(rowNumbers: number[]) {
  if (rowNumbers.length === 1) return `Row ${rowNumbers[0]}`;
  if (rowNumbers.length > 8) {
    return `${rowNumbers.length} rows, including rows ${rowNumbers.slice(0, 5).join(", ")}`;
  }
  return `Rows ${rowNumbers.slice(0, -1).join(", ")} and ${rowNumbers[rowNumbers.length - 1]}`;
}

/** A CSV with one column per placeholder, to fill in and upload. */
export function blankCsv(fields: TemplateField[]) {
  const quote = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  return `${fields.map((field) => quote(field.key)).join(",")}\r\n`;
}

export function bulkArchiveName(template: Template) {
  const title = richTextPlainText(template.title).replace(/\{\{[^}]*\}\}/g, " ");
  return safeFilename(`${title} documents`, "zip");
}

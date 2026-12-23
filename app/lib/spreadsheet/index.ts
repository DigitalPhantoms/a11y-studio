import { decodeCsvBytes, detectDelimiter, parseCsv } from "./csv";
import { importSheet } from "./normalize";
import { LIMITS, SpreadsheetImportError, type ImportedTable, type RawSheet } from "./types";
import { readXlsx } from "./xlsx";

export * from "./types";
export { hasRowLabels, importSheet, normalizeSheet, type HeadingMode } from "./normalize";

export const SPREADSHEET_ACCEPT = ".csv,.tsv,.txt,.xlsx,.xlsm";

function isZip(bytes: Uint8Array) {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

/**
 * Reads a CSV/TSV or .xlsx file and returns one cleaned-up table per non-empty
 * sheet. Runs entirely in the browser; nothing is uploaded.
 */
export async function parseSpreadsheet(file: File): Promise<ImportedTable[]> {
  const sheets = await readSpreadsheet(file);
  const tables = sheets.map(importSheet).filter((sheet) => sheet.table.headers.length > 0);
  if (tables.length === 0) throw new SpreadsheetImportError("This file has no data to import.");
  return tables;
}

/**
 * Reads a CSV/TSV or .xlsx file into raw sheets: the text of every cell, with
 * none of the table editor's cleanup or size limits. Used where each row is a
 * record, as in bulk document generation.
 */
export async function readSpreadsheet(file: File): Promise<RawSheet[]> {
  if (file.size > LIMITS.maxFileBytes) {
    throw new SpreadsheetImportError(
      `This file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${LIMITS.maxFileBytes / 1024 / 1024} MB.`,
    );
  }
  if (/\.xls$/i.test(file.name)) {
    throw new SpreadsheetImportError("Old .xls files can't be read. Save the file as .xlsx or .csv and try again.");
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (/\.(xlsx|xlsm)$/i.test(file.name) || isZip(bytes)) {
    return readXlsx(buffer);
  }
  const { text, notes } = decodeCsvBytes(bytes);
  const rows = parseCsv(text, detectDelimiter(text, file.name));
  return [{ name: file.name, rows, merges: [], notes }];
}

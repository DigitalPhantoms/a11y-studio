import { SpreadsheetImportError, type ImportIssue } from "./types";

const DELIMITERS = [",", ";", "\t"] as const;

/** Picks the delimiter that appears most in the first non-empty line, outside quotes. */
export function detectDelimiter(text: string, fileName = ""): string {
  if (/\.tsv$/i.test(fileName)) return "\t";
  const firstLine = text.split(/\r\n|\n|\r/).find((line) => line.trim()) ?? "";
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let inQuotes = false;
  for (const char of firstLine) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && counts.has(char)) counts.set(char, counts.get(char)! + 1);
  }
  let best = ",";
  for (const d of DELIMITERS) if (counts.get(d)! > counts.get(best)!) best = d;
  return best;
}

/** RFC 4180 parser: quoted fields, doubled quotes, embedded newlines, CRLF/LF/CR. */
export function parseCsv(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let sawAnything = false;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    sawAnything = true;
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      inQuotes = true;
    } else if (char === delimiter) {
      endField();
    } else if (char === "\r") {
      if (text[i + 1] === "\n") i++;
      endRow();
      sawAnything = false;
    } else if (char === "\n") {
      endRow();
      sawAnything = false;
    } else {
      field += char;
    }
  }
  if (inQuotes) {
    throw new SpreadsheetImportError(
      "This CSV has a quoted value that never closes, so it can't be read reliably. Check the file for a stray quotation mark.",
    );
  }
  if (sawAnything || field !== "" || row.length > 0) endRow();
  return rows;
}

/** Decodes CSV bytes: UTF-8 (BOM stripped) first, Windows-1252 if that is not valid UTF-8. */
export function decodeCsvBytes(bytes: Uint8Array): { text: string; notes: ImportIssue[] } {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    return { text: text.replace(/^﻿/, ""), notes: [] };
  } catch {
    return {
      text: new TextDecoder("windows-1252").decode(bytes),
      notes: [
        {
          severity: "warning",
          message:
            "The file is not UTF-8, so it was read as Windows-1252. Check accented letters and symbols in the preview.",
        },
      ],
    };
  }
}

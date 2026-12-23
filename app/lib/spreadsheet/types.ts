import type { TableData, TableHeadings } from "../../types/template";

/** "fixed" = the importer changed something; "warning" = the user should review it. */
export type ImportIssueSeverity = "fixed" | "warning";

export type ImportIssue = {
  severity: ImportIssueSeverity;
  message: string;
  /** Where to look, in the user's terms (a spreadsheet range or a table row/column). */
  location?: string;
  /** Lets the dialog re-evaluate caption notes as the user edits the caption. */
  code?: "caption-draft" | "caption-missing" | "rows-cut" | "columns-cut";
};

export type ImportedTable = {
  sheetName: string;
  table: TableData;
  issues: ImportIssue[];
  /** Rows in the source after cleanup, before the row cap was applied. */
  totalRows: number;
  /**
   * Set when the sheet can be read with or without grouped column headings
   * (merged cells over several columns, or a CSV laid out that way). The
   * fields above are the `grouped` reading when `groupedByDefault` is true,
   * otherwise the `plain` one.
   */
  headingChoice?: HeadingChoice;
  /** The sheet read with its top row as ordinary cells, for first-column headings. */
  topRowAsData?: ImportedTable;
  /** Which cells look like headings: "both" when the first column labels rows of figures. */
  suggestedHeadings?: TableHeadings;
};

export type HeadingChoice = {
  grouped: ImportedTable;
  plain: ImportedTable;
  /** True when the file had merged heading cells; false when grouping is only a guess. */
  groupedByDefault: boolean;
};

/** A merged range, by position in the reader's `rows`. */
export type MergedRange = {
  /** A1-style range in the source (e.g. "B2:C2"), for messages. */
  ref: string;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
};

/**
 * What a reader (CSV, xlsx, or a library adapter) hands to the normalizer:
 * a rectangular grid of display text plus the merged ranges it already split.
 */
export type RawSheet = {
  name: string;
  rows: string[][];
  /** Merged ranges whose value was repeated into every cell. */
  merges: MergedRange[];
  /** "row,col" keys (indexes into `rows`) of cells that only hold a repeated merged value. */
  copiedCells?: string[];
  /** Reader-level notes (e.g. "file was not UTF-8"). */
  notes?: ImportIssue[];
  /**
   * Where `rows[0]` is in the source sheet, counting from 0. An .xlsx grid
   * starts at its first used row; a CSV starts at its first line (0).
   */
  firstRow?: number;
};

export class SpreadsheetImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpreadsheetImportError";
  }
}

export const LIMITS = {
  maxFileBytes: 5 * 1024 * 1024,
  /**
   * The table editor mounts one Tiptap editor (with a toolbar) per cell, so a
   * big import can freeze the page. maxCells is a guess, not a measurement:
   * raise or lower it after trying a large import in the real editor.
   */
  maxCells: 600,
  maxRows: 200,
  maxColumns: 20,
  /** More columns than this rarely fits portrait A4. */
  wideColumns: 7,
} as const;

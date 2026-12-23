import { openZip } from "./zip";
import { SpreadsheetImportError, type RawSheet } from "./types";

/**
 * Dependency-free .xlsx reader. It returns the text a person would see, as far
 * as the file records it: shared/inline strings, dates rendered as ISO text,
 * percentages, decimals, thousands separators and simple currency symbols.
 * Anything fancier falls back to the stored value. To use a library instead
 * (SheetJS, exceljs), return RawSheet[] from it and leave the rest unchanged.
 */

const MAX_NON_EMPTY_CELLS = 200_000;
const MAX_GRID_CELLS = 500_000;
const MAX_MERGE_CELLS = 10_000;

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

function decodeXml(text: string): string {
  return text
    .replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(lt|gt|quot|apos|amp));/g, (_m, hex, dec, named) =>
      named ? ENTITIES[named] : String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)),
    )
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_m, code) => String.fromCharCode(parseInt(code, 16)));
}

function attributes(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/([\w:]+)="([^"]*)"/g)) out[m[1]] = decodeXml(m[2]);
  return out;
}

function textRuns(xml: string): string {
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of withoutPhonetic.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) out += decodeXml(m[1]);
  return out;
}

export function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function columnLetters(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function parseRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref);
  return m ? { col: columnIndex(m[1]), row: Number(m[2]) - 1 } : null;
}

// ---- number formats --------------------------------------------------------

const BUILTIN_CODES: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
};
const BUILTIN_DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

function stripLiterals(code: string): string {
  return code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
}

function isDateFormat(id: number, code: string | undefined): boolean {
  if (code === undefined) return BUILTIN_DATE_IDS.has(id);
  return /[ymdhs]/i.test(stripLiterals(code.split(";")[0]));
}

function tidyNumber(n: number): string {
  return String(parseFloat(n.toPrecision(15)));
}

function formatDate(serial: number, code: string | undefined, date1904: boolean): string {
  const stripped = stripLiterals((code ?? "").split(";")[0]);
  const hasTime = code === undefined ? false : /[hs]/i.test(stripped);
  const hasDate = code === undefined ? true : /[yd]/i.test(stripped) || (/m/i.test(stripped) && !hasTime);
  const days = Math.floor(serial);
  const base = date1904 ? Date.UTC(1904, 0, 1) : days >= 61 ? Date.UTC(1899, 11, 30) : Date.UTC(1899, 11, 31);
  const ms = base + days * 86_400_000 + Math.round((serial - days) * 86_400) * 1000;
  const iso = new Date(ms).toISOString();
  const date = iso.slice(0, 10);
  const time = /s/i.test(stripped) ? iso.slice(11, 19) : iso.slice(11, 16);
  if (hasDate && hasTime) return `${date} ${time}`;
  return hasTime && !hasDate ? time : date;
}

function formatNumber(raw: string, id: number, code: string | undefined, date1904: boolean): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (isDateFormat(id, code)) return formatDate(n, code, date1904);
  if (!code || /^general$/i.test(code)) return tidyNumber(n);

  const section = code.split(";")[0];
  const stripped = stripLiterals(section);
  if (/e[+-]/i.test(stripped) || !/[0#?]/.test(stripped)) return tidyNumber(n);

  if (stripped.includes("%")) {
    const decimals = /\.([0#?]+)/.exec(stripped)?.[1].length ?? 0;
    return `${(n * 100).toFixed(decimals)}%`;
  }
  const decimals = /\.([0#?]+)/.exec(stripped)?.[1].length ?? 0;
  const grouped = /[0#?],[0#?]/.test(stripped);
  const symbol =
    /\[\$([^\-\]]*)(?:-[^\]]*)?\]/.exec(section)?.[1] || /"([$€£¥])"/.exec(section)?.[1] || /[$€£¥]/.exec(section.replace(/"[^"]*"/g, ""))?.[0] || "";
  const body = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: grouped,
  });
  return `${n < 0 ? "-" : ""}${symbol}${body}`;
}

// ---- workbook --------------------------------------------------------------

type StyleInfo = { formatIds: number[]; codes: Map<number, string> };

function parseStyles(xml: string | null): StyleInfo {
  const codes = new Map<number, string>();
  const formatIds: number[] = [];
  if (!xml) return { formatIds, codes };
  for (const m of xml.matchAll(/<numFmt\b([^>]*?)\/?>/g)) {
    const a = attributes(m[1]);
    if (a.numFmtId && a.formatCode !== undefined) codes.set(Number(a.numFmtId), a.formatCode);
  }
  const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  for (const m of block.matchAll(/<xf\b([^>]*?)\/?>/g)) formatIds.push(Number(attributes(m[1]).numFmtId ?? 0));
  return { formatIds, codes };
}

function resolveTarget(target: string): string {
  return target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
}

export async function readXlsx(buffer: ArrayBuffer): Promise<RawSheet[]> {
  const zip = openZip(buffer);
  const workbookXml = await zip.readText("xl/workbook.xml");
  const relsXml = await zip.readText("xl/_rels/workbook.xml.rels");
  if (!workbookXml || !relsXml) {
    throw new SpreadsheetImportError("This doesn't look like a valid .xlsx file (no workbook found).");
  }

  const date1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(workbookXml);

  const sharedXml = await zip.readText("xl/sharedStrings.xml");
  const shared: string[] = [];
  if (sharedXml) {
    for (const m of sharedXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) shared.push(textRuns(m[1] ?? ""));
  }
  const styles = parseStyles(await zip.readText("xl/styles.xml"));

  const rels = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = attributes(m[1]);
    if (a.Id && a.Target && /\/worksheet$/.test(a.Type ?? "")) rels.set(a.Id, resolveTarget(a.Target));
  }

  const sheets: RawSheet[] = [];
  for (const m of workbookXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const a = attributes(m[1]);
    if (a.state === "hidden" || a.state === "veryHidden") continue;
    const path = rels.get(a["r:id"]);
    if (!path) continue;
    const sheetXml = await zip.readText(path);
    if (!sheetXml) continue;
    sheets.push(readSheet(a.name ?? "Sheet", sheetXml, shared, styles, date1904));
  }
  if (sheets.length === 0) throw new SpreadsheetImportError("This workbook has no visible sheets.");
  return sheets;
}

function readSheet(
  name: string,
  xml: string,
  shared: string[],
  styles: StyleInfo,
  date1904: boolean,
): RawSheet {
  const cells = new Map<number, Map<number, string>>();
  let count = 0;
  const put = (row: number, col: number, value: string) => {
    let r = cells.get(row);
    if (!r) cells.set(row, (r = new Map()));
    r.set(col, value);
  };

  let rowCursor = -1;
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowAttrs = attributes(rowMatch[1]);
    rowCursor = rowAttrs.r ? Number(rowAttrs.r) - 1 : rowCursor + 1;
    let colCursor = -1;
    for (const cm of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attributes(cm[1]);
      const ref = a.r ? parseRef(a.r) : null;
      const col = ref ? ref.col : colCursor + 1;
      const row = ref ? ref.row : rowCursor;
      colCursor = col;

      const inner = cm[2] ?? "";
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let text = "";
      switch (a.t) {
        case "s":
          text = v === undefined ? "" : (shared[Number(v)] ?? "");
          break;
        case "inlineStr":
          text = textRuns(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? "");
          break;
        case "str":
        case "d":
        case "e":
          text = v === undefined ? "" : decodeXml(v);
          break;
        case "b":
          text = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
          break;
        default: {
          if (v === undefined) break;
          const id = styles.formatIds[Number(a.s ?? 0)] ?? 0;
          text = formatNumber(decodeXml(v), id, styles.codes.get(id) ?? BUILTIN_CODES[id], date1904);
        }
      }
      if (text.trim() === "") continue;
      if (++count > MAX_NON_EMPTY_CELLS) {
        throw new SpreadsheetImportError(`Sheet "${name}" has more than ${MAX_NON_EMPTY_CELLS.toLocaleString()} filled cells. Split it into smaller files.`);
      }
      put(row, col, text);
    }
  }

  // Split merged ranges by repeating the top-left value into every cell.
  const mergedAbsolute: Array<{ ref: string; row: number; col: number; rowSpan: number; colSpan: number }> = [];
  const copiedAbsolute: [number, number][] = [];
  for (const mm of xml.matchAll(/<mergeCell\b([^>]*?)\/?>/g)) {
    const ref = attributes(mm[1]).ref;
    const [from, to] = (ref ?? "").split(":");
    const a = from ? parseRef(from) : null;
    const b = to ? parseRef(to) : null;
    if (!a || !b) continue;
    const value = cells.get(a.row)?.get(a.col);
    if (!value) continue;
    if ((b.row - a.row + 1) * (b.col - a.col + 1) > MAX_MERGE_CELLS) continue;
    for (let r = a.row; r <= b.row; r++)
      for (let c = a.col; c <= b.col; c++)
        if (!cells.get(r)?.get(c)) {
          put(r, c, value);
          copiedAbsolute.push([r, c]);
        }
    mergedAbsolute.push({ ref, row: a.row, col: a.col, rowSpan: b.row - a.row + 1, colSpan: b.col - a.col + 1 });
  }

  if (cells.size === 0) return { name, rows: [], merges: [], copiedCells: [] };
  const rowIds = [...cells.keys()];
  const minRow = Math.min(...rowIds);
  const maxRow = Math.max(...rowIds);
  let minCol = Infinity;
  let maxCol = -1;
  for (const r of cells.values())
    for (const c of r.keys()) {
      minCol = Math.min(minCol, c);
      maxCol = Math.max(maxCol, c);
    }
  if ((maxRow - minRow + 1) * (maxCol - minCol + 1) > MAX_GRID_CELLS) {
    throw new SpreadsheetImportError(`Sheet "${name}" has data scattered over too large an area. Move the table to the top left and try again.`);
  }
  const rows: string[][] = [];
  for (let r = minRow; r <= maxRow; r++) {
    const rowCells = cells.get(r);
    const line: string[] = [];
    for (let c = minCol; c <= maxCol; c++) line.push(rowCells?.get(c) ?? "");
    rows.push(line);
  }
  const copiedCells = copiedAbsolute.map(([r, c]) => `${r - minRow},${c - minCol}`);
  const merges = mergedAbsolute.map((m) => ({ ...m, row: m.row - minRow, col: m.col - minCol }));
  return { name, rows, merges, copiedCells, firstRow: minRow };
}

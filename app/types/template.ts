import type { BlockStyle, PageLayout } from "../lib/pdf-layout";

export type BlockType =
  | "heading"
  | "paragraph"
  | "list"
  | "columns"
  | "table"
  | "image"
  | "page-break"
  | "header"
  | "footer"
  | "callout"
  | "form-field"
  | "toc"
  | "divider";

export type ListStyle = "bulleted" | "numbered" | "lettered";

export interface ListData {
  style: ListStyle;
  items: string[];
  /**
   * Nesting level of each item, parallel to `items` (0 = top level, up to 3,
   * so four levels in total). Missing means every item is top level, which is
   * how lists saved before sub-items existed are read.
   */
  levels?: number[];
}

export interface ColumnData {
  id: string;
  widthRatio: number; // e.g., 50 for 50%
  content: string;
}

export interface TableCell {
  id: string;
  content: string;
  isHeader?: boolean;
}

/** One cell of a heading group row: a label over `span` neighbouring columns. */
export interface TableHeaderGroup {
  /** Rich text, like column headings. Blank means no group over these columns. */
  text: string;
  /** Number of columns covered, at least 1. */
  span: number;
}

export type TableHeadings = "first-row" | "first-column" | "both";

export interface TableData {
  caption: string;
  /**
   * Heading rows above `headers`, top row first, for grouped column headings
   * ("Q1" over "Jan", "Feb", "Mar"). Each row's spans add up to the number of
   * columns. Where a group cell is blank, the heading below it reaches up into
   * that space, so `headers` always holds every column's own heading. Missing
   * means a single heading row, which is how older saves are read.
   */
  headerGroups?: TableHeaderGroup[][];
  /**
   * Which cells are headings: the first row (column headings), the first
   * column (row headings), or both. Missing means the first row, which is how
   * older saves are read. Without first-row headings, `headers` is the table's
   * top row of ordinary cells and `headerGroups` is not used.
   */
  headings?: TableHeadings;
  headers: string[];
  rows: string[][];
  /**
   * Which body cells are fillable form fields, parallel to `rows` (the header
   * row is never fillable). Each cell is "text" or "checkbox" for a field and
   * false for plain content. Missing means no cell is fillable, which is how
   * tables saved before this option existed are read.
   */
  fillable?: Array<Array<boolean | "text" | "checkbox">>;
  /**
   * Legacy: one type for every fillable cell, used only to read a `true` in
   * `fillable` from older saves. New saves write the type into each cell.
   */
  fillableType?: "text" | "checkbox";
}

export interface ImageData {
  src: string;
  altText: string;
  caption?: string;
  width?: string;
  /** Image width as a percentage of the printable page width (10-100). */
  widthPercent?: number;
  /** Horizontal placement of the image (and its caption) on the page. */
  alignment?: "left" | "center" | "right";
}

export interface logoData {
  src: string;
  altText: string;
  everyPage: boolean;
}

/** Heading levels a block can use. H1 is reserved for the document title. */
export type HeadingLevel = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

/** The deepest heading level a table of contents includes (it always starts at H2). */
export type TocMaxLevel = Exclude<HeadingLevel, "h1">;

export const HEADING_LEVELS: readonly HeadingLevel[] = ["h1", "h2", "h3", "h4", "h5", "h6"];
export const TOC_MAX_LEVELS: readonly TocMaxLevel[] = ["h2", "h3", "h4", "h5", "h6"];

export interface TemplateBlock {
  id: string;
  type: BlockType;
  headingLevel?: HeadingLevel;
  textContent?: string;
  listData?: ListData;
  columns?: ColumnData[];
  tableData?: TableData;
  imageData?: ImageData;
  calloutData?: { title: string; content: string };
  fieldData?: {
    fieldType: "text" | "textarea" | "checkbox" | "select" | "signature";
    label: string;
    helperText: string;
    required: boolean;
    options?: string[];
  };
  tocData?: { title: string; maxLevel: TocMaxLevel };
  lang?: string;
  /** Optional per-block text size, weight, alignment and spacing for the PDF. */
  style?: BlockStyle;
}

export type PageOrientation = "portrait" | "landscape";

export interface Template {
  id: string;
  title: string;
  titleAlignment?: "left" | "center" | "right";
  language: string;
  pageOrientation?: PageOrientation;
  /** PDF margins, header/footer position and text sizes. Missing values use the defaults. */
  layout?: Partial<PageLayout>;
  /** PDF style id (see PDF_STYLES in lib/pdf-theme). Missing or unknown uses Classic. */
  themeStyle?: string;
  /** PDF color palette id (see PDF_PALETTES in lib/pdf-theme). Missing or unknown uses Black. */
  themeColor?: string;
  headerEnabled?: boolean;
  header?: string;
  headerAlignment?: "left" | "center" | "right";
  logo?: logoData;
  logoEnabled?: boolean;
  logoAlignment?: "left" | "center" | "right";
  logoLocation?: "header" | "footer";
  footerEnabled?: boolean;
  footer?: string;
  footerAlignment?: "left" | "center" | "right";
  pageNumbersEnabled?: boolean;
  pageNumberAlignment?: "left" | "center" | "right";
  blocks: TemplateBlock[];
}

export interface DocumentAddition {
  block: TemplateBlock;
  position: number;
}

export interface SavedDocumentDraft {
  templateId: string;
  documentId: string;
  templateSnapshot: string;
  blocks: TemplateBlock[];
  additions: DocumentAddition[];
  values: Record<string, string>;
  /**
   * When the author last pressed "Save draft" (ISO date). Autosaves keep it.
   * In a document made without a template, every save sets it.
   * Drafts that have it are listed as unfinished in the Document Library.
   */
  savedAt?: string;
}
/**
 * The box tree: the document as styled boxes, before any measuring. It is
 * built from the template by build.ts and laid out by blocks.ts.
 */
import type { BulletShape, DividerStyle, TableStyle } from "../../pdf-theme";
import type { ImageAsset } from "../images";
import type { StructElem } from "../struct";
import type { Paragraph, Rgb, TextStyle } from "../text/inline";
import type { FieldSpec } from "./paint";

export type Align = "left" | "center" | "right";

export type BoxStyle = {
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  paddingTop: number;
  paddingBottom: number;
  paddingLeft: number;
  paddingRight: number;
  borderTop: number;
  borderBottom: number;
  borderLeft: number;
  borderRight: number;
  borderColor?: Rgb;
  background?: Rgb;
  /** Rounded corners. The border is then drawn as one stroke of width borderTop on every side. */
  radius?: number;
  avoidInside?: boolean;
  breakBefore?: "page";
  breakAfter?: "avoid";
};

export const NO_STYLE: BoxStyle = {
  marginTop: 0,
  marginBottom: 0,
  marginLeft: 0,
  paddingTop: 0,
  paddingBottom: 0,
  paddingLeft: 0,
  paddingRight: 0,
  borderTop: 0,
  borderBottom: 0,
  borderLeft: 0,
  borderRight: 0,
};

export const boxStyle = (style: Partial<BoxStyle>): BoxStyle => ({ ...NO_STYLE, ...style });

export type Marker =
  | { kind: "text"; text: string; style: TextStyle; owner: StructElem }
  | { kind: "bullet"; shape: BulletShape; style: TextStyle; owner: StructElem };

export type TextBox = {
  kind: "text";
  style: BoxStyle;
  para: Paragraph;
  align: Align;
  orphans: number;
  widows: number;
  marker?: Marker;
  /** Named destination at the first line (headings). */
  anchor?: string;
};

export type FieldBox = {
  kind: "field";
  style: BoxStyle;
  /** Border-box height. */
  height: number;
  /** Fixed border-box width (checkboxes); otherwise the box fills the line. */
  width?: number;
  minWidth?: number;
  /** Sits in a line box on the baseline (a checkbox wrapped in a link). */
  inline?: TextStyle;
  field?: FieldSpec;
  owner?: StructElem;
};

/** A checkbox and its label side by side, centred on each other (a flex row). */
export type CheckRowBox = {
  kind: "check-row";
  style: BoxStyle;
  box: FieldBox;
  gap: number;
  label?: TextBox;
  labelMin: number;
  labelMax: number;
};

export type Cell = {
  boxes: Box[];
  header: boolean;
  /** Padding on every side (.55em of the cell's font size). */
  padding: number;
  valign: "top" | "middle";
  /** Columns the cell covers (a grouped heading). Missing means 1. */
  span?: number;
  /**
   * The rest of a heading cell that started in a row above (one that spans
   * rows): it has no content, and no line is drawn between them.
   */
  joinAbove?: boolean;
};

export type TableBox = {
  kind: "table";
  style: BoxStyle;
  caption?: TextBox;
  /** Heading rows, top first: group rows, then the column headings. */
  header: Cell[][];
  rows: Cell[][];
  padding: number;
  /** How lines and fills are drawn (see TableStyle in lib/pdf-theme). Geometry is the same for every style. */
  tableStyle: TableStyle;
  borderColor: Rgb;
  headerBackground: Rgb;
  /** Fill of every second body row ("striped"). */
  stripeBackground: Rgb;
  /** The heavy rules of the "rules" style, and the rule above a total row. */
  ruleColor: Rgb;
  /** The last body row is a total: a light fill and a heavy rule above it. */
  totalRow: boolean;
  totalBackground: Rgb;
};

export type Box =
  | { kind: "block"; style: BoxStyle; children: Box[] }
  | TextBox
  | {
      kind: "image";
      style: BoxStyle;
      asset: ImageAsset;
      widthPercent: number;
      align: Align;
      maxHeight: number;
      owner?: StructElem;
    }
  | {
      kind: "logo";
      style: BoxStyle;
      asset: ImageAsset;
      /** The block's height (the page's top margin); the logo sits below paddingTop. */
      height: number;
      size: number;
      align: Align;
      /** Horizontal inset from the content edge, and the logo's offset from the block top. */
      inset: number;
      top: number;
      owner?: StructElem;
    }
  | FieldBox
  | CheckRowBox
  | {
      kind: "rule";
      style: BoxStyle;
      height: number;
      color: Rgb;
      /** How the rule is drawn inside its height (see DividerStyle). Missing is "line". */
      pattern?: DividerStyle;
    }
  | TableBox
  | { kind: "columns"; style: BoxStyle; columns: Box[][]; gap: number }
  | { kind: "page-break" };

/**
 * What a leaf draws. Coordinates are CSS px: x from the left edge of the
 * flow, y from the top of the leaf. The PDF writer turns them into page
 * content, marked either as tagged content of a structure element or as an
 * artifact.
 */
import type { Line, Rgb } from "../text/inline";
import type { StructElem } from "../struct";
import type { ImageAsset } from "../images";

export type Artifact = {
  type?: "Pagination" | "Layout";
  subtype?: "Header" | "Footer";
};

export type FieldSpec = {
  name: string;
  fieldType: "text" | "textarea" | "checkbox" | "select" | "signature";
  tooltip: string;
  required: boolean;
  options: string[];
};

export type Paint =
  | {
      kind: "text";
      x: number;
      /** Top of the line box. */
      y: number;
      line: Line;
      /** Text with no structure owner (running matter, repeated headers). */
      artifact?: Artifact;
      /** Owner of runs whose inline box has no tag of its own. */
      owner?: StructElem;
    }
  | { kind: "rect"; x: number; y: number; w: number; h: number; color: Rgb; artifact?: Artifact }
  | {
      kind: "frame";
      x: number;
      y: number;
      w: number;
      h: number;
      lineWidth: number;
      color: Rgb;
      fill?: Rgb;
      artifact?: Artifact;
    }
  | {
      /** A rectangle with rounded corners, filled and/or stroked inside its bounds. */
      kind: "roundrect";
      x: number;
      y: number;
      w: number;
      h: number;
      radius: number;
      /** Round the top corners (false where a box continues from the previous page). */
      roundTop: boolean;
      /** Round the bottom corners (false where a box continues on the next page). */
      roundBottom: boolean;
      fill?: Rgb;
      stroke?: Rgb;
      lineWidth: number;
      artifact?: Artifact;
    }
  | {
      kind: "bullet";
      shape: "disc" | "circle" | "square" | "dash";
      x: number;
      y: number;
      size: number;
      color: Rgb;
      owner?: StructElem;
      artifact?: Artifact;
    }
  | {
      kind: "image";
      image: ImageAsset;
      x: number;
      y: number;
      w: number;
      h: number;
      owner?: StructElem;
      artifact?: Artifact;
    }
  | { kind: "widget"; field: FieldSpec; x: number; y: number; w: number; h: number; owner: StructElem }
  | { kind: "anchor"; id: string; x: number; y: number };

/** Moves paint items by (dx, dy). */
export function offsetPaint(items: Paint[], dx: number, dy: number): Paint[] {
  if (!dx && !dy) return items;
  return items.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy }));
}

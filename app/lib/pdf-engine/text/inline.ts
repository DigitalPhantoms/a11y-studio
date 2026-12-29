/**
 * Inline layout: turns styled text into positioned glyph lines, following
 * the rules Chromium's LayoutNG uses for print, so lines break and stack the
 * same way the old Puppeteer output did.
 *
 *   1. Collapse white space (white-space: normal) across inline boxes.
 *   2. Resolve bidi levels (paragraph direction is always LTR, as in HTML).
 *   3. Split into runs by inline box, bidi level and fallback font.
 *   4. Shape each run with HarfBuzz.
 *   5. Break lines greedily at UAX #14 opportunities (plus dictionary word
 *      boundaries for Thai, Lao, Khmer and Myanmar), and anywhere inside a
 *      word that would overflow (overflow-wrap: anywhere).
 *   6. Reorder each line visually and compute the line box from the inline
 *      boxes on it (ascent/descent rounded to pixels, half-leading floored).
 */
import { LineBreaker } from "linebreak";
import bidiFactory from "bidi-js";
import type { FontStore } from "../fonts/font-store";
import { shape } from "../fonts/font-store";
import {
  chooseFace,
  familyForCluster,
  familyInfo,
  type FaceChoice,
  type FaceInfo,
  type PrimaryFamily,
} from "../fonts/registry";
import { layoutUnit } from "../units";

export type Rgb = readonly [number, number, number];

export type TextStyle = {
  sizePx: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  /** Unitless line-height multiplier. */
  lineHeight: number;
  color: Rgb;
  /** Effective language, used for CJK font choice and shaping. */
  lang: string;
  underline: boolean;
  strike: boolean;
  /** white-space: pre (for <pre>): keep spaces and newlines, never wrap. */
  pre?: boolean;
  /** overflow-wrap: anywhere (false means break-word, as on th). */
  wrapAnywhere: boolean;
};

/**
 * An inline box: the paragraph itself (the root, which provides the strut)
 * or an element inside it such as <strong>, <a> or <sub>. `tag` is opaque to
 * layout; the painter uses it to attach content to the structure tree.
 */
export type InlineBox = {
  style: TextStyle;
  parent?: InlineBox;
  verticalAlign?: "sub" | "super";
  tag?: unknown;
  link?: string;
};

export type InlineItem =
  | { kind: "text"; text: string; box: InlineBox }
  | { kind: "break"; box: InlineBox };

export type Paragraph = {
  root: InlineBox;
  items: InlineItem[];
};

export type PositionedGlyph = {
  gid: number;
  /** Pen position relative to the run start, px. */
  x: number;
  /** Vertical offset, px, positive up. */
  y: number;
  /** Text this glyph stands for (empty for later glyphs of a cluster). */
  text: string;
};

export type GlyphRun = {
  face: FaceChoice;
  sizePx: number;
  /** Left edge, px from the line's left edge (after alignment). */
  x: number;
  width: number;
  /** Baseline offset from the line's baseline, px, positive up. */
  shift: number;
  glyphs: PositionedGlyph[];
  box: InlineBox;
  /** Logical text of the run, for the structure tree / ActualText. */
  text: string;
  rtl: boolean;
};

export type Decoration = {
  x: number;
  width: number;
  /** Top of the line, px relative to the baseline (positive down). */
  top: number;
  thickness: number;
  color: Rgb;
};

export type Line = {
  /** Width of the content without hanging spaces. */
  width: number;
  height: number;
  /** Baseline offset from the top of the line box (may be fractional). */
  baseline: number;
  runs: GlyphRun[];
  decorations: Decoration[];
};

const bidi = bidiFactory();

/* ---------- font metrics ---------- */

export function primaryFamily(style: TextStyle): PrimaryFamily {
  return style.mono ? "mono" : "sans";
}

export function primaryFace(style: TextStyle): FaceChoice {
  return chooseFace(primaryFamily(style), style.bold, style.italic);
}

/** Ascent and descent in whole pixels, as Chromium's FontMetrics rounds them. */
export function fontHeight(info: FaceInfo, sizePx: number) {
  return {
    ascent: Math.round((info.ascent / info.upem) * sizePx),
    descent: Math.round((info.descent / info.upem) * sizePx),
  };
}

export function lineHeightPx(style: TextStyle) {
  return layoutUnit(style.sizePx * style.lineHeight);
}

/** The box an inline box contributes to the line box, relative to the baseline. */
function inlineBoxExtent(box: InlineBox) {
  const { ascent, descent } = fontHeight(primaryFace(box.style).info, box.style.sizePx);
  const leading = lineHeightPx(box.style) - (ascent + descent);
  const ascentLeading = Math.floor(leading / 2);
  return { ascent: ascent + ascentLeading, descent: descent + (leading - ascentLeading) };
}

/** The strut of a style alone: an empty line box (used for list markers on empty items). */
export function strutLine(style: TextStyle): Line {
  const extent = inlineBoxExtent({ style });
  return { width: 0, height: extent.ascent + extent.descent, baseline: extent.ascent, runs: [], decorations: [] };
}

/** Ascent and descent of a style's strut, including half-leading. */
export function strutExtent(style: TextStyle) {
  return inlineBoxExtent({ style });
}

/** Baseline shift of an inline box relative to the root, px, positive up. */
export function baselineShift(box: InlineBox): number {
  let shift = 0;
  for (let current: InlineBox | undefined = box; current?.parent; current = current.parent) {
    const parentSize = current.parent.style.sizePx;
    if (current.verticalAlign === "super") shift += parentSize / 3 + 1;
    else if (current.verticalAlign === "sub") shift -= parentSize / 5 + 1;
  }
  return shift;
}

/* ---------- preparation (no fonts needed) ---------- */

type Run = {
  start: number;
  end: number;
  item: number;
  level: number;
  face: FaceChoice;
  glyphs?: { gid: number; cluster: number; advance: number; dx: number; dy: number }[];
};

export type PreparedParagraph = {
  paragraph: Paragraph;
  text: string;
  /** Item index of each UTF-16 code unit. */
  owners: Int32Array;
  levels: Uint8Array;
  runs: Run[];
  /** Grapheme boundaries (sorted, including 0 and text.length). */
  graphemes: number[];
  /** Advance of each code unit's cluster, px (0 for later units of a cluster). */
  advances?: Float64Array;
  prefix?: Float64Array;
  breaks?: { position: number; required: boolean }[];
};

const COMMON = /^[\p{Script=Common}\p{Script=Inherited}]+$/u;
const SPACE_RUN = /[\t\n\r\f ]+/g;
const COMPLEX_CONTEXT = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function itemStyle(paragraph: Paragraph, index: number) {
  return paragraph.items[index].box.style;
}

/** Collapses white space, resolves bidi and splits text into font runs. */
export function prepareParagraph(paragraph: Paragraph): PreparedParagraph {
  let text = "";
  const owners: number[] = [];
  let afterSpace = true;
  paragraph.items.forEach((item, index) => {
    if (item.kind === "break") {
      // A trailing collapsible space before a forced break hangs; drop it.
      text += "\n";
      owners.push(index);
      afterSpace = true;
      return;
    }
    let value: string;
    if (item.box.style.pre) {
      value = item.text.replace(/\r\n?/g, "\n").replace(/\t/g, "        ");
      afterSpace = false;
    } else {
      value = item.text.replace(SPACE_RUN, " ");
      if (afterSpace && value.startsWith(" ")) value = value.slice(1);
      if (value) afterSpace = value.endsWith(" ");
    }
    text += value;
    for (let i = 0; i < value.length; i += 1) owners.push(index);
  });

  const levels = text ? bidi.getEmbeddingLevels(text, "ltr").levels : new Uint8Array(0);
  const graphemes = [0];
  const runs: Run[] = [];
  let current: Run | undefined;
  for (const { segment, index } of graphemeSegmenter.segment(text)) {
    const end = index + segment.length;
    graphemes.push(end);
    const item = owners[index];
    const level = levels[index];
    const style = itemStyle(paragraph, item);
    const primary = primaryFamily(style);
    let family: string;
    if (segment === "\n") family = current?.face.familyId ?? primary;
    else if (
      current &&
      current.item === item &&
      current.level === level &&
      COMMON.test(segment) &&
      familyCovers(current.face.familyId, segment)
    ) {
      family = current.face.familyId;
    } else family = familyForCluster(segment, primary, style.lang);
    const forcedBoundary = segment === "\n" || (current && text[current.end - 1] === "\n");
    if (
      current &&
      !forcedBoundary &&
      current.item === item &&
      current.level === level &&
      current.face.familyId === family
    ) {
      current.end = end;
    } else {
      current = { start: index, end, item, level, face: chooseFace(family, style.bold, style.italic) };
      runs.push(current);
    }
  }
  return { paragraph, text, owners: Int32Array.from(owners), levels, runs, graphemes };
}

function familyCovers(familyId: string, segment: string) {
  return familyForCluster(segment, familyId as PrimaryFamily) === familyId;
}

/** Every face a paragraph will draw with (including each inline box's primary face). */
export function paragraphFaces(prepared: PreparedParagraph): FaceInfo[] {
  const faces = new Set<FaceInfo>(prepared.runs.map((run) => run.face.info));
  const addBox = (box: InlineBox | undefined) => {
    for (let current = box; current; current = current.parent) faces.add(primaryFace(current.style).info);
  };
  addBox(prepared.paragraph.root);
  for (const item of prepared.paragraph.items) addBox(item.box);
  return Array.from(faces);
}

/* ---------- shaping and measuring ---------- */

const SYNTHETIC_BOLD_OFFSET_PX = 1;

/** Shapes every run once; later line breaking at any width reuses the result. */
export function shapeParagraph(prepared: PreparedParagraph, fonts: FontStore) {
  if (prepared.advances) return;
  const { text, runs, paragraph } = prepared;
  const advances = new Float64Array(text.length);
  for (const run of runs) {
    const style = itemStyle(paragraph, run.item);
    if (text[run.start] === "\n") {
      run.glyphs = [];
      continue;
    }
    const font = fonts.get(run.face.info.file);
    const scale = style.sizePx / run.face.info.upem;
    const extra = run.face.syntheticBold ? SYNTHETIC_BOLD_OFFSET_PX : 0;
    const glyphs = shape(font, text, run.start, run.end, { rtl: run.level % 2 === 1, lang: style.lang });
    run.glyphs = glyphs.map((glyph) => ({
      gid: glyph.gid,
      cluster: glyph.cluster,
      advance: glyph.advance * scale + extra,
      dx: glyph.dx * scale,
      dy: glyph.dy * scale,
    }));
    for (const glyph of run.glyphs) advances[glyph.cluster] += glyph.advance;
  }
  const prefix = new Float64Array(text.length + 1);
  for (let i = 0; i < text.length; i += 1) prefix[i + 1] = prefix[i] + advances[i];
  prepared.advances = advances;
  prepared.prefix = prefix;
  prepared.breaks = breakOpportunities(prepared);
}

function breakOpportunities(prepared: PreparedParagraph) {
  const { text } = prepared;
  const result = new Map<number, boolean>();
  const breaker = new LineBreaker(text);
  for (let next = breaker.nextBreak(); next; next = breaker.nextBreak()) {
    result.set(next.position, next.required || text[next.position - 1] === "\n");
  }
  // UAX #14 treats Thai, Lao, Khmer and Myanmar as unbreakable runs; browsers
  // use a dictionary. Intl.Segmenter's word boundaries stand in for it.
  if (COMPLEX_CONTEXT.test(text)) {
    const words = new Intl.Segmenter(undefined, { granularity: "word" });
    for (const { index } of words.segment(text)) {
      if (index > 0 && COMPLEX_CONTEXT.test(text[index - 1]) && COMPLEX_CONTEXT.test(text[index] ?? "")) {
        if (!result.has(index)) result.set(index, false);
      }
    }
  }
  // Preformatted text only breaks at newlines.
  for (const [position, required] of result) {
    const owner = prepared.owners[Math.max(0, position - 1)];
    if (!required && itemStyle(prepared.paragraph, owner)?.pre) result.delete(position);
  }
  return Array.from(result, ([position, required]) => ({ position, required })).sort(
    (a, b) => a.position - b.position,
  );
}

function isHangingSpace(prepared: PreparedParagraph, index: number) {
  const char = prepared.text[index];
  if (char === "\n") return true;
  return char === " " && !itemStyle(prepared.paragraph, prepared.owners[index]).pre;
}

/** End index with trailing collapsible spaces (and a forced break) removed. */
function trimEnd(prepared: PreparedParagraph, start: number, end: number) {
  while (end > start && isHangingSpace(prepared, end - 1)) end -= 1;
  return end;
}

function width(prepared: PreparedParagraph, start: number, end: number) {
  return prepared.prefix![end] - prepared.prefix![start];
}

/**
 * The widest unbreakable piece, and the widest forced line (CSS min/max-content).
 * `word` is the widest piece when words are kept whole, even where the text may
 * wrap anywhere.
 */
export function intrinsicWidths(prepared: PreparedParagraph) {
  const breaks = prepared.breaks!;
  let min = 0;
  let word = 0;
  let max = 0;
  let lineStart = 0;
  let pieceStart = 0;
  for (const { position, required } of breaks) {
    const pieceEnd = trimEnd(prepared, pieceStart, position);
    const anywhere = rangeWrapsAnywhere(prepared, pieceStart, pieceEnd);
    word = Math.max(word, width(prepared, pieceStart, pieceEnd));
    if (anywhere) {
      for (let g = 0; g + 1 < prepared.graphemes.length; g += 1) {
        const a = prepared.graphemes[g];
        const b = prepared.graphemes[g + 1];
        if (a >= pieceStart && b <= pieceEnd) min = Math.max(min, width(prepared, a, b));
      }
    } else min = Math.max(min, width(prepared, pieceStart, pieceEnd));
    pieceStart = position;
    if (required || position === prepared.text.length) {
      max = Math.max(max, width(prepared, lineStart, trimEnd(prepared, lineStart, position)));
      lineStart = position;
    }
  }
  return { min, word, max };
}

function rangeWrapsAnywhere(prepared: PreparedParagraph, start: number, end: number) {
  for (let i = start; i < end; i += 1) {
    if (!itemStyle(prepared.paragraph, prepared.owners[i]).wrapAnywhere) return false;
  }
  return end > start;
}

/** Greedy line breaking. Returns [start, end) ranges in logical order. */
export function breakLines(prepared: PreparedParagraph, available: number): Array<[number, number]> {
  const { text } = prepared;
  const breaks = prepared.breaks!;
  const lines: Array<[number, number]> = [];
  let start = 0;
  let index = 0;
  const epsilon = 1 / 128;
  while (start < text.length) {
    const pre = itemStyle(prepared.paragraph, prepared.owners[start]).pre;
    let chosen = -1;
    for (; index < breaks.length; index += 1) {
      const { position, required } = breaks[index];
      if (position <= start) continue;
      const fits = width(prepared, start, trimEnd(prepared, start, position)) <= available + epsilon;
      if (!fits && !pre) break;
      chosen = position;
      if (required) {
        index += 1;
        break;
      }
    }
    if (chosen === -1) {
      // The next word does not fit on an empty line: break inside it.
      const next = breaks[index]?.position ?? text.length;
      chosen = breakInsideWord(prepared, start, next, available);
    }
    lines.push([start, chosen]);
    start = chosen;
  }
  return lines;
}

function breakInsideWord(prepared: PreparedParagraph, start: number, limit: number, available: number) {
  const end = trimEnd(prepared, start, limit);
  if (!rangeWrapsAnywhere(prepared, start, end) && !breakWordAllowed(prepared, start)) return limit;
  let best = -1;
  for (const boundary of prepared.graphemes) {
    if (boundary <= start) continue;
    if (boundary >= end) break;
    if (width(prepared, start, boundary) <= available + 1 / 128) best = boundary;
    else break;
  }
  if (best === -1) {
    best = prepared.graphemes.find((boundary) => boundary > start) ?? limit;
  }
  return best >= end ? limit : best;
}

/** overflow-wrap: break-word also breaks an overflowing word, but does not lower min-content. */
function breakWordAllowed(prepared: PreparedParagraph, start: number) {
  return !itemStyle(prepared.paragraph, prepared.owners[start]).pre;
}

/* ---------- building lines ---------- */

export type LayoutOptions = {
  available: number;
  align: "left" | "center" | "right";
};

export function layoutParagraph(prepared: PreparedParagraph, options: LayoutOptions): Line[] {
  if (!prepared.text) return [];
  return breakLines(prepared, options.available).map(([start, end]) => buildLine(prepared, start, end, options));
}

function buildLine(prepared: PreparedParagraph, start: number, end: number, options: LayoutOptions): Line {
  const { text, paragraph } = prepared;
  const contentEnd = trimEnd(prepared, start, end);
  // Rule L1: trailing white space takes the paragraph level, so it never
  // moves into the middle of a right-to-left line.
  type Piece = { run: Run; start: number; end: number; level: number };
  const pieces: Piece[] = [];
  for (const run of prepared.runs) {
    const a = Math.max(run.start, start);
    const b = Math.min(run.end, contentEnd);
    if (a < b) pieces.push({ run, start: a, end: b, level: run.level });
  }
  // L2: reverse any contiguous sequence at or above each odd level.
  const maxLevel = pieces.reduce((max, piece) => Math.max(max, piece.level), 0);
  let lowestOdd = maxLevel;
  for (const piece of pieces) if (piece.level % 2 === 1) lowestOdd = Math.min(lowestOdd, piece.level);
  for (let level = maxLevel; level >= lowestOdd && level > 0; level -= 1) {
    for (let i = 0; i < pieces.length; ) {
      if (pieces[i].level >= level) {
        let j = i;
        while (j < pieces.length && pieces[j].level >= level) j += 1;
        pieces.splice(i, j - i, ...pieces.slice(i, j).reverse());
        i = j;
      } else i += 1;
    }
  }

  const runs: GlyphRun[] = [];
  let x = 0;
  for (const piece of pieces) {
    const item = paragraph.items[piece.run.item];
    const style = item.box.style;
    const glyphs: PositionedGlyph[] = [];
    let pen = 0;
    // Each cluster's characters are shared out over its glyphs (the last
    // glyph takes any remainder), so copied text and ToUnicode maps stay as
    // complete as a glyph-based font allows.
    const clusterGlyphs = new Map<number, number>();
    for (const glyph of piece.run.glyphs ?? []) {
      if (glyph.cluster < piece.start || glyph.cluster >= piece.end) continue;
      clusterGlyphs.set(glyph.cluster, (clusterGlyphs.get(glyph.cluster) ?? 0) + 1);
    }
    const handed = new Map<number, number>();
    for (const glyph of piece.run.glyphs ?? []) {
      if (glyph.cluster < piece.start || glyph.cluster >= piece.end) continue;
      const chars = Array.from(text.slice(glyph.cluster, clusterEnd(piece.run, glyph.cluster, piece.end)));
      const count = clusterGlyphs.get(glyph.cluster)!;
      const index = handed.get(glyph.cluster) ?? 0;
      handed.set(glyph.cluster, index + 1);
      const clusterText =
        index >= chars.length ? "" : index === count - 1 ? chars.slice(index).join("") : chars[index];
      glyphs.push({ gid: glyph.gid, x: pen + glyph.dx, y: glyph.dy, text: clusterText });
      pen += glyph.advance;
    }
    runs.push({
      face: piece.run.face,
      sizePx: style.sizePx,
      x,
      width: pen,
      shift: baselineShift(item.box),
      glyphs,
      box: item.box,
      text: text.slice(piece.start, piece.end),
      rtl: piece.level % 2 === 1,
    });
    x += pen;
  }
  const lineWidth = x;
  const offset =
    options.align === "right"
      ? options.available - lineWidth
      : options.align === "center"
        ? (options.available - lineWidth) / 2
        : 0;
  if (offset) for (const run of runs) run.x += offset;

  // The line box: the root's strut plus every inline box with content here.
  const boxes = new Set<InlineBox>([paragraph.root]);
  for (const run of runs) for (let box: InlineBox | undefined = run.box; box; box = box.parent) boxes.add(box);
  let ascent = 0;
  let descent = 0;
  for (const box of boxes) {
    const extent = inlineBoxExtent(box);
    const shift = baselineShift(box);
    ascent = Math.max(ascent, extent.ascent + shift);
    descent = Math.max(descent, extent.descent - shift);
  }
  return {
    width: lineWidth,
    height: ascent + descent,
    baseline: ascent,
    runs,
    decorations: decorationsFor(runs),
  };
}

/** End of the cluster that starts at `cluster` within a run (logical order). */
function clusterEnd(run: Run, cluster: number, limit: number) {
  let end = limit;
  for (const glyph of run.glyphs ?? []) if (glyph.cluster > cluster && glyph.cluster < end) end = glyph.cluster;
  return end;
}

function decorationsFor(runs: GlyphRun[]): Decoration[] {
  const decorations: Decoration[] = [];
  for (const run of runs) {
    const style = run.box.style;
    if (!style.underline && !style.strike) continue;
    const info = primaryFace(style).info;
    const scale = style.sizePx / info.upem;
    const thickness = Math.max(1, info.underlineThickness * scale);
    if (style.underline) {
      const gap = Math.max(1, Math.trunc(-info.underlinePosition * scale));
      decorations.push({ x: run.x, width: run.width, top: gap - run.shift, thickness, color: style.color });
    }
    if (style.strike) {
      const top = -(info.strikeoutPosition * scale) - thickness - run.shift;
      decorations.push({ x: run.x, width: run.width, top, thickness, color: style.color });
    }
  }
  return decorations;
}

/** The family manifest entry, re-exported for callers that only import inline. */
export { familyInfo };

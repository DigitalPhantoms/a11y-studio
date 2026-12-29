/**
 * Block layout: resolves widths and turns the box tree into flow events
 * (see flow.ts). Text is shaped and broken into lines here; tables get
 * Chromium's automatic column widths; rows and columns become parallel
 * leaves so they can break across pages lane by lane.
 */
import type { FontStore } from "../fonts/font-store";
import type { FaceInfo } from "../fonts/registry";
import {
  fontHeight,
  intrinsicWidths,
  layoutParagraph,
  paragraphFaces,
  prepareParagraph,
  primaryFace,
  shapeParagraph,
  strutExtent,
  strutLine,
  type InlineBox,
  type Line,
  type Paragraph,
  type PreparedParagraph,
  type Rgb,
} from "../text/inline";
import type { Box, BoxStyle, Cell, CheckRowBox, FieldBox, Marker, TableBox, TextBox } from "./boxes";
import { COLORS } from "./build";
import type { Container, FlowEvent, Lane, ParallelLeaf, SimpleLeaf } from "./flow";
import type { Paint } from "./paint";

/** Shapes each paragraph once and reuses it for every width it is laid out at. */
export class TextMeasurer {
  private prepared = new Map<Paragraph, PreparedParagraph>();
  private markers = new Map<Marker, Paragraph>();

  constructor(private readonly fonts: FontStore) {}

  prepare(paragraph: Paragraph) {
    let prepared = this.prepared.get(paragraph);
    if (!prepared) {
      prepared = prepareParagraph(paragraph);
      this.prepared.set(paragraph, prepared);
    }
    return prepared;
  }

  shaped(paragraph: Paragraph) {
    const prepared = this.prepare(paragraph);
    shapeParagraph(prepared, this.fonts);
    return prepared;
  }

  /** The marker text ("1. ") as a paragraph in the list item's font. */
  markerParagraph(marker: Extract<Marker, { kind: "text" }>) {
    let paragraph = this.markers.get(marker);
    if (!paragraph) {
      const root: InlineBox = { style: { ...marker.style, wrapAnywhere: false }, tag: marker.owner };
      paragraph = { root, items: [{ kind: "text", text: `${marker.text} `, box: root }] };
      this.markers.set(marker, paragraph);
    }
    return paragraph;
  }

  /** Every font face the box tree will draw with. */
  collectFaces(root: Box): FaceInfo[] {
    const faces = new Set<FaceInfo>();
    const visitText = (box: TextBox) => {
      for (const face of paragraphFaces(this.prepare(box.para))) faces.add(face);
      if (box.marker?.kind === "text") {
        for (const face of paragraphFaces(this.prepare(this.markerParagraph(box.marker)))) faces.add(face);
      } else if (box.marker) faces.add(primaryFace(box.marker.style).info);
    };
    const visit = (box: Box) => {
      switch (box.kind) {
        case "block":
          box.children.forEach(visit);
          break;
        case "text":
          visitText(box);
          break;
        case "check-row":
          if (box.label) visitText(box.label);
          break;
        case "field":
          if (box.inline) faces.add(primaryFace(box.inline).info);
          break;
        case "table":
          if (box.caption) visitText(box.caption);
          for (const cell of [...box.header.flat(), ...box.rows.flat()]) cell.boxes.forEach(visit);
          break;
        case "columns":
          box.columns.flat().forEach(visit);
          break;
        default:
          break;
      }
    };
    visit(root);
    return Array.from(faces);
  }
}

/** A divider or <hr>, drawn inside its box height (all artifacts). */
function rulePaint(box: Extract<Box, { kind: "rule" }>, x: number, width: number): Paint[] {
  const { height, color } = box;
  const rect = (rx: number, ry: number, w: number, h: number): Paint => ({ kind: "rect", x: rx, y: ry, w, h, color, artifact: {} });
  switch (box.pattern) {
    case "double":
      return [rect(x, 0, width, 1), rect(x, height - 1, width, 1)];
    case "dashed": {
      const dash = 8;
      const gap = 5;
      const paint: Paint[] = [];
      for (let dx = 0; dx < width; dx += dash + gap) paint.push(rect(x + dx, 0, Math.min(dash, width - dx), height));
      return paint;
    }
    case "short": {
      const w = Math.min(width, Math.max(48, width * 0.2));
      return [rect(x + (width - w) / 2, 0, w, height)];
    }
    case "dots": {
      const gap = height * 3;
      const middle = x + width / 2 - height / 2;
      return [-1, 0, 1].map(
        (step): Paint => ({ kind: "bullet", shape: "disc", x: middle + step * gap, y: 0, size: height, color, artifact: {} }),
      );
    }
    default:
      return [rect(x, 0, width, height)];
  }
}

const hasDecoration = (style: BoxStyle) =>
  Boolean(style.background || style.borderTop || style.borderBottom || style.borderLeft || style.borderRight);

export class BlockLayout {
  constructor(private readonly text: TextMeasurer) {}

  /** Lays out a list of boxes at x with the given content width. */
  boxes(boxes: Box[], x: number, width: number): FlowEvent[] {
    const events: FlowEvent[] = [];
    for (const box of boxes) this.box(box, x, width, events);
    return events;
  }

  private container(style: BoxStyle, x: number, width: number): Container {
    const container: Container = {
      marginTop: style.marginTop,
      marginBottom: style.marginBottom,
      fixedTop: style.borderTop + style.paddingTop,
      fixedBottom: style.paddingBottom + style.borderBottom,
      avoidInside: style.avoidInside,
      breakBefore: style.breakBefore,
      breakAfter: style.breakAfter,
    };
    if (hasDecoration(style)) {
      const left = x + style.marginLeft;
      const boxWidth = width - style.marginLeft;
      container.decorate = (top, bottom, { first, last }) => {
        const height = bottom - top;
        if (style.radius) {
          return [
            {
              kind: "roundrect",
              x: left,
              y: top,
              w: boxWidth,
              h: height,
              radius: style.radius,
              roundTop: first,
              roundBottom: last,
              fill: style.background,
              stroke: style.borderTop ? (style.borderColor ?? COLORS.BLACK) : undefined,
              lineWidth: style.borderTop,
              artifact: {},
            },
          ];
        }
        const paint: Paint[] = [];
        if (style.background) paint.push({ kind: "rect", x: left, y: top, w: boxWidth, h: height, color: style.background, artifact: {} });
        const color = style.borderColor ?? COLORS.BLACK;
        if (first && style.borderTop) paint.push({ kind: "rect", x: left, y: top, w: boxWidth, h: style.borderTop, color, artifact: {} });
        if (last && style.borderBottom)
          paint.push({ kind: "rect", x: left, y: bottom - style.borderBottom, w: boxWidth, h: style.borderBottom, color, artifact: {} });
        if (style.borderLeft) paint.push({ kind: "rect", x: left, y: top, w: style.borderLeft, h: height, color, artifact: {} });
        if (style.borderRight)
          paint.push({ kind: "rect", x: left + boxWidth - style.borderRight, y: top, w: style.borderRight, h: height, color, artifact: {} });
        return paint;
      };
    }
    return container;
  }

  /** Content box of a block: x and width inside margin, border and padding. */
  private inner(style: BoxStyle, x: number, width: number) {
    const left = style.marginLeft + style.borderLeft + style.paddingLeft;
    return { x: x + left, width: Math.max(0, width - left - style.paddingRight - style.borderRight) };
  }

  private box(box: Box, x: number, width: number, events: FlowEvent[]) {
    switch (box.kind) {
      case "page-break": {
        const container: Container = { marginTop: 0, marginBottom: 0, fixedTop: 0, fixedBottom: 0, breakBefore: "page" };
        events.push({ kind: "open", container });
        events.push({ kind: "leaf", leaf: { kind: "simple", height: 0, paint: [] } });
        events.push({ kind: "close", container });
        return;
      }
      case "block": {
        const container = this.container(box.style, x, width);
        const inner = this.inner(box.style, x, width);
        events.push({ kind: "open", container });
        for (const child of box.children) this.box(child, inner.x, inner.width, events);
        events.push({ kind: "close", container });
        return;
      }
      case "text":
        return this.textBox(box, x, width, events);
      case "rule": {
        const container = this.container(box.style, x, width);
        events.push({ kind: "open", container });
        events.push({ kind: "leaf", leaf: { kind: "simple", height: box.height, paint: rulePaint(box, x, width) } });
        events.push({ kind: "close", container });
        return;
      }
      case "image": {
        const container = this.container(box.style, x, width);
        const boxWidth = (width * box.widthPercent) / 100;
        const natural = boxWidth * (box.asset.height / box.asset.width);
        const boxHeight = Math.min(natural, box.maxHeight);
        const boxX = x + (box.align === "center" ? (width - boxWidth) / 2 : box.align === "right" ? width - boxWidth : 0);
        // object-fit: contain, object-position: <alignment> top.
        const scale = Math.min(boxWidth / box.asset.width, boxHeight / box.asset.height);
        const drawWidth = box.asset.width * scale;
        const drawHeight = box.asset.height * scale;
        const free = boxWidth - drawWidth;
        const drawX = boxX + (box.align === "center" ? free / 2 : box.align === "right" ? free : 0);
        events.push({ kind: "open", container });
        events.push({
          kind: "leaf",
          leaf: {
            kind: "simple",
            height: boxHeight,
            paint: [{ kind: "image", image: box.asset, x: drawX, y: 0, w: drawWidth, h: drawHeight, owner: box.owner }],
          },
        });
        events.push({ kind: "close", container });
        return;
      }
      case "logo": {
        const scale = Math.min(box.size / box.asset.width, box.size / box.asset.height);
        const left =
          box.align === "right" ? x + width - box.inset - box.size : box.align === "center" ? x + (width - box.size) / 2 : x + box.inset;
        events.push({
          kind: "leaf",
          leaf: {
            kind: "simple",
            height: box.height,
            paint: [
              {
                kind: "image",
                image: box.asset,
                x: left,
                y: box.top,
                w: box.asset.width * scale,
                h: box.asset.height * scale,
                owner: box.owner,
              },
            ],
          },
        });
        return;
      }
      case "field":
        return this.fieldBox(box, x, width, events);
      case "check-row":
        return this.checkRow(box, x, width, events);
      case "table":
        return this.table(box, x, width, events);
      case "columns": {
        const container = this.container(box.style, x, width);
        const count = Math.max(1, box.columns.length);
        const columnWidth = Math.max(0, (width - box.gap * (count - 1)) / count);
        const lanes: Lane[] = box.columns.map((boxes, index) => ({
          events: this.boxes(boxes, 0, columnWidth),
          start: { index: 0, stack: [], keepTopMargins: true },
          x: x + index * (columnWidth + box.gap),
          insetTop: 0,
          insetBottom: 0,
          align: "top",
        }));
        const leaf: ParallelLeaf = { kind: "parallel", lanes, avoidInside: false, decorate: () => [] };
        events.push({ kind: "open", container });
        events.push({ kind: "leaf", leaf });
        events.push({ kind: "close", container });
        return;
      }
    }
  }

  /* ---------- text ---------- */

  lines(box: TextBox, width: number): Line[] {
    const prepared = this.text.shaped(box.para);
    const lines = layoutParagraph(prepared, { available: width, align: box.align });
    if (lines.length === 0 && box.marker) return [strutLine(box.para.root.style)];
    return lines;
  }

  private textBox(box: TextBox, x: number, width: number, events: FlowEvent[]) {
    const container = this.container(box.style, x, width);
    const inner = this.inner(box.style, x, width);
    const lines = this.lines(box, inner.width);
    events.push({ kind: "open", container });
    lines.forEach((line, index) => {
      const paint: Paint[] = [{ kind: "text", x: inner.x, y: 0, line, owner: box.para.root.tag as never }];
      if (index === 0) {
        if (box.anchor) paint.push({ kind: "anchor", id: box.anchor, x: inner.x, y: 0 });
        if (box.marker) paint.unshift(...this.markerPaint(box.marker, inner.x, line));
      }
      const leaf: SimpleLeaf = {
        kind: "simple",
        height: line.height,
        paint,
        para: { key: box, index, count: lines.length, orphans: box.orphans, widows: box.widows },
      };
      events.push({ kind: "leaf", leaf });
    });
    events.push({ kind: "close", container });
  }

  /** An outside list marker, aligned with the first line's baseline. */
  private markerPaint(marker: Marker, contentX: number, line: Line): Paint[] {
    if (marker.kind === "text") {
      const markerLines = layoutParagraph(this.text.shaped(this.text.markerParagraph(marker)), {
        available: Infinity,
        align: "left",
      });
      const markerLine = markerLines[0];
      if (!markerLine) return [];
      return [
        {
          kind: "text",
          x: contentX - markerLine.width,
          y: line.baseline - markerLine.baseline,
          line: markerLine,
          owner: marker.owner,
        },
      ];
    }
    // Chromium draws list bullets as shapes: about two thirds of the ascent wide.
    const ascent = fontHeight(primaryFace(marker.style).info, marker.style.sizePx).ascent;
    const size = Math.floor((Math.floor((ascent * 2) / 3) + 1) / 2);
    return [
      {
        kind: "bullet",
        shape: marker.shape,
        x: contentX - size - 11,
        y: line.baseline - size - 2,
        size,
        color: marker.style.color,
        owner: marker.owner,
      },
    ];
  }

  /* ---------- form fields ---------- */

  private fieldPaint(box: FieldBox, x: number, y: number, width: number): Paint[] {
    const paint: Paint[] = [
      { kind: "frame", x, y, w: width, h: box.height, lineWidth: 1, color: COLORS.BLACK, fill: COLORS.WHITE, artifact: {} },
    ];
    if (box.field && box.owner) paint.push({ kind: "widget", field: box.field, x, y, w: width, h: box.height, owner: box.owner });
    return paint;
  }

  private fieldBox(box: FieldBox, x: number, width: number, events: FlowEvent[]) {
    const boxWidth = box.width ?? Math.max(width, box.minWidth ?? 0);
    if (box.inline) {
      // An inline-block on the baseline of an otherwise empty line.
      const strut = strutExtent(box.inline);
      const ascent = Math.max(strut.ascent, box.height);
      const height = ascent + strut.descent;
      events.push({
        kind: "leaf",
        leaf: { kind: "simple", height, paint: this.fieldPaint(box, x, ascent - box.height, boxWidth) },
      });
      return;
    }
    events.push({ kind: "leaf", leaf: { kind: "simple", height: box.height, paint: this.fieldPaint(box, x, 0, boxWidth) } });
  }

  private checkRowLabelWidth(box: CheckRowBox, width: number) {
    const boxWidth = box.box.width ?? 0;
    return Math.min(box.labelMax, Math.max(box.labelMin, width - boxWidth - box.gap));
  }

  private checkRow(box: CheckRowBox, x: number, width: number, events: FlowEvent[]) {
    const boxWidth = box.box.width ?? 0;
    const labelWidth = box.label ? this.checkRowLabelWidth(box, width) : 0;
    const lines = box.label ? this.lines(box.label, labelWidth) : [];
    const labelHeight = lines.reduce((sum, line) => sum + line.height, 0);
    const height = Math.max(box.box.height, labelHeight);
    const paint: Paint[] = this.fieldPaint(box.box, x, (height - box.box.height) / 2, boxWidth);
    let y = (height - labelHeight) / 2;
    for (const line of lines) {
      paint.push({ kind: "text", x: x + boxWidth + box.gap, y, line, owner: box.label!.para.root.tag as never });
      y += line.height;
    }
    events.push({ kind: "leaf", leaf: { kind: "simple", height, paint } });
  }

  /* ---------- intrinsic sizes ---------- */

  /** `word` is the least width that breaks no word; `min` may break them (see intrinsicWidths). */
  intrinsic(box: Box): { min: number; word: number; max: number } {
    switch (box.kind) {
      case "text": {
        const { min, word, max } = intrinsicWidths(this.text.shaped(box.para));
        const extra = box.style.marginLeft + box.style.paddingLeft + box.style.paddingRight + box.style.borderLeft + box.style.borderRight;
        return { min: min + extra, word: word + extra, max: max + extra };
      }
      case "block": {
        const extra = box.style.marginLeft + box.style.paddingLeft + box.style.paddingRight + box.style.borderLeft + box.style.borderRight;
        let min = 0;
        let word = 0;
        let max = 0;
        for (const child of box.children) {
          const size = this.intrinsic(child);
          min = Math.max(min, size.min);
          word = Math.max(word, size.word);
          max = Math.max(max, size.max);
        }
        return { min: min + extra, word: word + extra, max: max + extra };
      }
      case "field": {
        const size = box.width ?? box.minWidth ?? 0;
        return { min: size, word: size, max: size };
      }
      case "check-row": {
        const boxWidth = box.box.width ?? 0;
        const label = box.label ? intrinsicWidths(this.text.shaped(box.label.para)) : { min: 0, word: 0, max: 0 };
        const clamp = (value: number) => Math.min(box.labelMax, Math.max(box.labelMin, value));
        const fixed = boxWidth + (box.label ? box.gap : 0);
        return box.label
          ? { min: fixed + clamp(label.min), word: fixed + clamp(label.word), max: fixed + clamp(label.max) }
          : { min: boxWidth, word: boxWidth, max: boxWidth };
      }
      case "rule":
        return { min: 0, word: 0, max: 0 };
      default:
        return { min: 0, word: 0, max: 0 };
    }
  }

  /* ---------- tables ---------- */

  /**
   * border-collapse tables with 1px borders: grid lines sit at the column
   * edges, each cell's content starts 1px + padding after its left line.
   */
  private table(box: TableBox, x: number, width: number, events: FlowEvent[]) {
    const span = (cell: Cell) => cell.span ?? 1;
    const rowWidth = (row: Cell[]) => row.reduce((sum, cell) => sum + span(cell), 0);
    const columns = Math.max(0, ...box.header.map(rowWidth), ...box.rows.map((row) => row.length));
    const padding = (cell: Cell) => cell.padding;
    const mins = new Array<number>(columns).fill(0);
    const words = new Array<number>(columns).fill(0);
    const maxs = new Array<number>(columns).fill(0);
    const measure = (cell: Cell) => {
      let min = 0;
      let word = 0;
      let max = 0;
      for (const child of cell.boxes) {
        const size = this.intrinsic(child);
        min = Math.max(min, size.min);
        word = Math.max(word, size.word);
        max = Math.max(max, size.max);
      }
      const extra = 2 * padding(cell) + 1;
      return { min: min + extra, word: word + extra, max: max + extra };
    };
    // One-column cells first; a cell over several columns then shares out
    // whatever more it needs evenly among them.
    const spanned: Array<{ cell: Cell; col: number }> = [];
    for (const row of [...box.header, ...box.rows]) {
      let col = 0;
      for (const cell of row) {
        if (span(cell) > 1) spanned.push({ cell, col });
        else if (cell.boxes.length > 0) {
          const size = measure(cell);
          mins[col] = Math.max(mins[col], size.min);
          words[col] = Math.max(words[col], size.word);
          maxs[col] = Math.max(maxs[col], size.max);
        }
        col += span(cell);
      }
    }
    for (const { cell, col } of spanned) {
      const size = measure(cell);
      const cols = Array.from({ length: Math.min(span(cell), columns - col) }, (_, i) => col + i);
      for (const [list, need] of [
        [mins, size.min],
        [maxs, size.max],
      ] as const) {
        const short = need - cols.reduce((sum, c) => sum + list[c], 0);
        if (short > 0) for (const c of cols) list[c] += short / cols.length;
      }
    }
    const available = width - 1;
    const sumMin = mins.reduce((a, b) => a + b, 0);
    const sumMax = maxs.reduce((a, b) => a + b, 0);
    let widths: number[];
    if (sumMax <= available) {
      widths = sumMax > 0 ? maxs.map((max) => (max * available) / sumMax) : maxs.map(() => available / columns);
    } else if (sumMin <= available) {
      widths = keepWordsWhole(
        mins.map((min, col) => min + ((maxs[col] - min) * (available - sumMin)) / (sumMax - sumMin)),
        mins,
        words,
        available,
      );
    } else widths = mins;
    const lines = [0];
    for (const columnWidth of widths) lines.push(lines[lines.length - 1] + columnWidth);
    const tableWidth = lines[lines.length - 1] + 1;

    const style = box.tableStyle;
    // Lines sit in the 1px slots the column widths leave for them, so every
    // style has the same geometry; only what is painted changes.
    const HEAVY = 2;
    const fullWidth = (y: number, h: number, color: Rgb): Paint => ({ kind: "rect", x, y, w: tableWidth, h, color, artifact: {} });

    /** Each cell's first column. */
    const startColumns = (cells: Cell[]) => {
      let col = 0;
      return cells.map((cell) => {
        const at = col;
        col += span(cell);
        return at;
      });
    };

    type HeaderPosition = { first: boolean; last: boolean };
    const row = (cells: Cell[], header: HeaderPosition | null, bodyIndex = -1): ParallelLeaf => {
      const at = startColumns(cells);
      const right = (i: number) => Math.min(columns, at[i] + span(cells[i]));
      const lanes: Lane[] = [];
      cells.forEach((cell, i) => {
        if (cell.boxes.length === 0) return;
        const pad = padding(cell);
        const contentWidth = Math.max(0, lines[right(i)] - lines[at[i]] - 1 - 2 * pad);
        lanes.push({
          events: this.boxes(cell.boxes, 0, contentWidth),
          start: { index: 0, stack: [], keepTopMargins: true },
          x: x + lines[at[i]] + 1 + pad,
          insetTop: 1 + pad,
          insetBottom: pad,
          align: cell.valign,
        });
      });
      const joined = cells.some((cell) => cell.joinAbove);
      const total = !header && box.totalRow && bodyIndex === box.rows.length - 1;
      // The 1px line at the top of the row, left out above a cell that started a row higher.
      const topLines = (color: Rgb, artifact = {}): Paint[] =>
        !joined
          ? [fullWidth(0, 1, color)]
          : cells.flatMap((cell, i): Paint[] =>
              cell.joinAbove
                ? []
                : [{ kind: "rect", x: x + lines[at[i]], y: 0, w: lines[right(i)] - lines[at[i]] + 1, h: 1, color, artifact }],
            );
      // The heading fill behind one cell: every cell of a heading row, or a
      // row heading (the first cell of a body row) in a body row.
      const cellFill = (i: number, height: number): Paint => ({
        kind: "rect",
        x: x + lines[at[i]] + 1,
        y: 0,
        w: lines[right(i)] - lines[at[i]] - 1,
        h: height + 1,
        color: box.headerBackground,
        artifact: {},
      });
      const rowHeadingFills = (height: number) =>
        header ? [] : cells.flatMap((cell, i) => (cell.header ? [cellFill(i, height)] : []));
      return {
        kind: "parallel",
        lanes,
        // tr { break-inside: avoid }. Heading rows stay together and with the
        // first body row: headings alone at the foot of a page describe nothing.
        avoidInside: true,
        breakAfter: header ? "avoid" : undefined,
        decorate: (height) => {
          // A total row: filled, under a heavy rule (drawn last, over the row's own top line).
          const totalFill = total ? [fullWidth(0, height + 1, box.totalBackground)] : [];
          const totalRule = total ? [fullWidth(0, HEAVY, box.ruleColor)] : [];
          if (style === "striped") {
            const paint: Paint[] = [...totalFill];
            if (header) paint.push(fullWidth(0, height + 1, box.headerBackground));
            else if (!total && bodyIndex % 2 === 1) paint.push(fullWidth(0, height + 1, box.stripeBackground));
            paint.push(...rowHeadingFills(height));
            paint.push(...topLines(box.borderColor));
            return [...paint, ...totalRule];
          }
          if (style === "rules") {
            // All horizontal rules share one colour, so the thin line at the top
            // of the row after the header merges into the header's heavy rule.
            if (!header) return [...totalFill, total ? totalRule[0] : fullWidth(0, 1, box.ruleColor)];
            const paint: Paint[] = header.first ? [fullWidth(0, HEAVY, box.ruleColor)] : topLines(box.ruleColor);
            if (header.last) paint.push(fullWidth(height - 1, HEAVY, box.ruleColor));
            return paint;
          }
          const paint: Paint[] = [...totalFill, ...(header ? cells.map((_, i) => cellFill(i, height)) : rowHeadingFills(height))];
          const edges = new Set([...at, columns]);
          for (let col = 0; col <= columns; col += 1) {
            if (!edges.has(col)) continue;
            paint.push({ kind: "rect", x: x + lines[col], y: 0, w: 1, h: height + 1, color: box.borderColor, artifact: {} });
          }
          cells.forEach((cell, i) => {
            if (cell.joinAbove) return;
            paint.push({
              kind: "rect",
              x: x + lines[at[i]],
              y: 0,
              w: lines[right(i)] - lines[at[i]] + 1,
              h: 1,
              color: box.borderColor,
              artifact: {},
            });
          });
          return [...paint, ...totalRule];
        },
      };
    };

    const headerRows = box.header
      .filter((cells) => cells.length > 0)
      .map((cells, i, all) => row(cells, { first: i === 0, last: i === all.length - 1 }));
    const container: Container = {
      marginTop: box.style.marginTop,
      marginBottom: box.style.marginBottom,
      fixedTop: 0,
      // The bottom grid line, 1px under the last row.
      fixedBottom: 1,
      repeatHeader: headerRows.length > 0 ? headerRows : undefined,
      decorate: (_top, bottom, { last }) =>
        style === "rules"
          ? [fullWidth(last ? bottom - HEAVY : bottom, HEAVY, box.ruleColor)]
          : [{ kind: "rect", x, y: last ? bottom - 1 : bottom, w: tableWidth, h: 1, color: box.borderColor, artifact: {} }],
    };
    events.push({ kind: "open", container });
    if (box.caption) this.textBox(box.caption, x, tableWidth, events);
    for (const headerRow of headerRows) events.push({ kind: "leaf", leaf: headerRow });
    box.rows.forEach((cells, index) => events.push({ kind: "leaf", leaf: row(cells, null, index) }));
    events.push({ kind: "close", container });
  }
}

/**
 * Column widths, changed only if a column is too narrow for its longest word.
 * That column is widened, and the others give up what they have beyond their
 * own longest word. When the words can't all fit, the longest ones (a web
 * address, say) are the ones that break: the limit on a column's claim is
 * lowered until the table fits, so short words and amounts stay whole.
 */
export function keepWordsWhole(widths: number[], mins: number[], words: number[], available: number) {
  if (widths.every((width, col) => width >= words[col])) return widths;
  const total = (list: number[]) => list.reduce((sum, value) => sum + value, 0);
  const claims = (limit: number) => words.map((word, col) => Math.max(mins[col], Math.min(word, limit)));
  let needs = claims(Infinity);
  if (total(needs) > available) {
    let low = 0;
    let high = available;
    for (let i = 0; i < 40; i += 1) {
      const middle = (low + high) / 2;
      if (total(claims(middle)) > available) high = middle;
      else low = middle;
    }
    needs = claims(low);
  }
  const short = total(needs.map((need, col) => Math.max(0, need - widths[col])));
  const spare = total(needs.map((need, col) => Math.max(0, widths[col] - need)));
  const kept = spare > 0 ? Math.max(0, 1 - short / spare) : 0;
  return needs.map((need, col) => need + Math.max(0, widths[col] - need) * kept);
}

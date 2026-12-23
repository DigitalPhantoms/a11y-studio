"use client";
/**
 * Dragging rows and columns in the table editor.
 *
 * The drag library moves one element freely, pinned with position: fixed.
 * Here rows only move up and down and columns only sideways; the dragged item
 * is clipped to the dialog's scroll area (being fixed, nothing else clips it)
 * and keeps up with that area when it scrolls during the drag. A column's
 * heading is the library's item, so the rest of the column follows it.
 */
import type { CSSProperties } from "react";
import type { DraggingStyle, NotDraggingStyle } from "@hello-pangea/dnd";

export type DragKind = "row" | "column";

/** A drag in progress, measured just before the item was lifted (viewport pixels). */
export type DragFrame = {
  id: string;
  kind: DragKind;
  /** The dragged column's index, for its cells. */
  col: number;
  /** The item's own box (a wide row's cells can run past it). */
  item: { left: number; right: number; top: number; bottom: number };
  /** The visible part of the scroll area. */
  area: { left: number; right: number; top: number; bottom: number };
  scroll: { left: number; top: number };
  /** Where each column's cells sat before the lift, by column index. */
  cellOrigins: Map<number, number>;
  /** The library's latest offset for the item, before locking. */
  raw: [number, number];
};

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * The offsets in a `translate()`. Firefox reads `translate(5px, 0px)` back from
 * an element's style as `translate(5px)`, so a missing second offset is 0.
 */
export function translateOf(transform: string | undefined | null): [number, number] | null {
  const match = /translate\((-?[\d.]+)px(?:,\s*(-?[\d.]+)px)?\)/.exec(transform ?? "");
  return match ? [Number(match[1]), Number(match[2] ?? 0)] : null;
}

/**
 * Measures a drag about to start. `scroller` is the dialog's scroll area;
 * `cells` holds the table's cells, each marked with data-table-col.
 */
export function measureDrag(
  id: string,
  kind: DragKind,
  col: number,
  item: HTMLElement,
  scroller: HTMLElement,
  cells: HTMLElement | null,
): DragFrame {
  const cellOrigins = new Map<number, number>();
  for (const cell of cells?.querySelectorAll<HTMLElement>("[data-table-col]") ?? []) {
    const index = Number(cell.dataset.tableCol);
    if (!cellOrigins.has(index)) cellOrigins.set(index, cell.getBoundingClientRect().left);
  }
  const box = item.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const left = view.left + scroller.clientLeft;
  const top = view.top + scroller.clientTop;
  return {
    id,
    kind,
    col,
    item: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
    area: { left, right: left + scroller.clientWidth, top, bottom: top + scroller.clientHeight },
    scroll: { left: scroller.scrollLeft, top: scroller.scrollTop },
    cellOrigins,
    raw: [0, 0],
  };
}

/**
 * Where the dragged item goes for the library's offset `raw`: locked to its
 * axis, kept inside the scroll area, and moved with it when it scrolls.
 */
export function placeDragged(frame: DragFrame, raw: [number, number], scroller: HTMLElement | null) {
  const scrolledLeft = (scroller?.scrollLeft ?? frame.scroll.left) - frame.scroll.left;
  const scrolledTop = (scroller?.scrollTop ?? frame.scroll.top) - frame.scroll.top;
  const { item, area } = frame;
  let [x, y] = raw;
  if (frame.kind === "row") {
    x = -scrolledLeft;
    y = clamp(y, area.top - item.top, area.bottom - item.bottom);
  } else {
    y = -scrolledTop;
    x = clamp(x, area.left - item.left, area.right - item.right);
  }
  // inset() is measured from the element's own box; a negative inset reaches
  // past it, so a wide row's overflowing cells show up to the area's edge.
  const box = { left: item.left + x, right: item.right + x, top: item.top + y, bottom: item.bottom + y };
  return {
    transform: `translate(${x}px, ${y}px)`,
    clipPath: `inset(${area.top - box.top}px ${box.right - area.right}px ${box.bottom - area.bottom}px ${area.left - box.left}px)`,
  };
}

/** The style for a row or column item, locked to its axis (see placeDragged for the dragged one). */
export function lockedStyle(
  style: DraggingStyle | NotDraggingStyle | undefined,
  kind: DragKind,
  frame: DragFrame | null,
  scroller: HTMLElement | null,
): CSSProperties {
  const base = (style ?? {}) as CSSProperties;
  const raw = translateOf(base.transform as string | undefined);
  if (!raw) return base;
  if (frame) {
    frame.raw = raw;
    const placed = placeDragged(frame, raw, scroller);
    return { ...base, transform: placed.transform, clipPath: placed.clipPath };
  }
  const [x, y] = raw;
  return { ...base, transform: kind === "row" ? `translate(0px, ${y}px)` : `translate(${x}px, 0px)` };
}

/**
 * Moves the cells of column `col` sideways by `offset` pixels.
 *
 * Firefox measures to about 1/60 of a pixel, so the same target can come out
 * a hair different from one frame to the next. Such a change is ignored:
 * setting it would cut short the slide the cells are in.
 */
function moveColumnCells(root: HTMLElement, col: number, offset: number, transition: string, dragging: boolean) {
  for (const cell of root.querySelectorAll<HTMLElement>(`[data-table-col="${col}"]`)) {
    const current = parseFloat(cell.style.transform.replace("translateX(", "")) || 0;
    if (Math.abs(current - offset) >= 0.1) {
      cell.style.transition = transition;
      cell.style.transform = offset ? `translateX(${offset}px)` : "";
    }
    cell.toggleAttribute("data-column-dragging", dragging);
  }
}

/** Puts the cells of column `col` back in place at once. */
function resetColumnCells(root: HTMLElement, col: number) {
  for (const cell of root.querySelectorAll<HTMLElement>(`[data-table-col="${col}"]`)) {
    cell.style.transition = "";
    cell.style.transform = "";
    cell.removeAttribute("data-column-dragging");
  }
}

/**
 * The transition a heading's transform moves with, if any. The drag library
 * sets transitions in its own stylesheet, so this reads the computed style.
 */
function transformTransition(style: CSSStyleDeclaration) {
  const properties = style.transitionProperty.split(",").map((part) => part.trim());
  const durations = style.transitionDuration.split(",").map((part) => part.trim());
  // Timing functions can hold commas inside their brackets.
  const timings = style.transitionTimingFunction.split(/,(?![^(]*\))/).map((part) => part.trim());
  const index = properties.findIndex((property) => property === "transform" || property === "all");
  if (index < 0) return "";
  const duration = durations[index % durations.length];
  return parseFloat(duration) ? `transform ${duration} ${timings[index % timings.length]}` : "";
}

/**
 * Keeps every column's cells under its heading while column `frame.col` is
 * dragged. Whenever the drag library sets a heading's transform, the cells
 * get the same target and the same transition in the same frame, so they move
 * together: the lift, the neighbours making way, the dragged heading and the
 * drop animation. A heading that moves only because the row reflowed jumps,
 * so its cells jump too. Scrolling during the drag is followed as well.
 *
 * Returns `release`, which stops following and puts the cells back. Call it
 * in the same task as the drop's reorder is rendered, so no frame is drawn
 * with the new headings over cells still offset for the old order.
 */
export function followColumns(frame: DragFrame, headings: HTMLElement, cells: HTMLElement, scroller: HTMLElement) {
  const moved = new Set<number>();
  const lastTransform = new Map<number, string>();
  const sync = () => {
    const scrolled = scroller.scrollLeft - frame.scroll.left;
    for (const heading of headings.querySelectorAll<HTMLElement>(":scope > [data-rfd-draggable-id]")) {
      const id = heading.dataset.rfdDraggableId ?? "";
      const col = Number(id.slice(id.lastIndexOf("-") + 1));
      const origin = frame.cellOrigins.get(col);
      if (origin === undefined) continue;
      // Where the heading is heading to: its drawn place, less the part of a
      // transition still under way, plus the transform it was given.
      const computed = getComputedStyle(heading);
      const drawnShift = new DOMMatrixReadOnly(computed.transform).m41;
      const target = heading.getBoundingClientRect().left - drawnShift + (translateOf(heading.style.transform)?.[0] ?? 0);
      // The cells scroll with the area; their origin is where they started.
      const offset = Math.round((target - (origin - scrolled)) * 100) / 100;
      const restyled = lastTransform.get(col) !== heading.style.transform;
      lastTransform.set(col, heading.style.transform);
      const transition = restyled ? transformTransition(computed) : "";
      moveColumnCells(cells, col, offset, transition, col === frame.col);
      moved.add(col);
    }
  };
  const observer = new MutationObserver(sync);
  observer.observe(headings, { attributes: true, attributeFilter: ["style"], childList: true, subtree: true });
  scroller.addEventListener("scroll", sync);
  return function release() {
    observer.disconnect();
    scroller.removeEventListener("scroll", sync);
    for (const col of moved) resetColumnCells(cells, col);
  };
}

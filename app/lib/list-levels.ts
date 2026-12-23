import type { ListData, ListStyle } from "../types/template";

/**
 * Deepest allowed nesting. Level 0 is the top of the list, so 3 means a list
 * can be four levels deep in total.
 */
export const MAX_LIST_LEVEL = 3;

export type ListEdit = { items: string[]; levels: number[] };

/**
 * One nesting level per item, always repaired into a well-formed outline: the
 * first item is top level, no item sits more than one level below the item
 * before it, and nothing is deeper than MAX_LIST_LEVEL. Missing or invalid
 * values count as top level, so lists saved before sub-items existed still
 * load as flat lists.
 */
export function getListItemLevels(
  list: Pick<ListData, "items" | "levels">,
): number[] {
  const levels: number[] = [];
  list.items.forEach((_, index) => {
    const stored = list.levels?.[index];
    const wanted =
      typeof stored === "number" && Number.isFinite(stored)
        ? Math.trunc(stored)
        : 0;
    const deepest =
      index === 0 ? 0 : Math.min(MAX_LIST_LEVEL, levels[index - 1] + 1);
    levels.push(Math.max(0, Math.min(wanted, deepest)));
  });
  return levels;
}

/** Index just past the item's last sub-item (exclusive end of its subtree). */
function subtreeEnd(levels: number[], index: number) {
  let end = index + 1;
  while (end < levels.length && levels[end] > levels[index]) end += 1;
  return end;
}

/** Shift an item and all of its sub-items by the same number of levels. */
function shiftSubtree(levels: number[], index: number, delta: number) {
  const end = subtreeEnd(levels, index);
  return levels.map((level, i) => (i >= index && i < end ? level + delta : level));
}

/**
 * An item can move one level deeper when the item above it is at the same
 * level or deeper, and its whole subtree still fits within MAX_LIST_LEVEL.
 */
export function canIndentListItem(levels: number[], index: number) {
  if (index <= 0 || index >= levels.length) return false;
  if (levels[index] > levels[index - 1]) return false;
  const end = subtreeEnd(levels, index);
  return Math.max(...levels.slice(index, end)) < MAX_LIST_LEVEL;
}

export function canOutdentListItem(levels: number[], index: number) {
  return index >= 0 && index < levels.length && levels[index] > 0;
}

/** Make an item (and its sub-items) one level deeper. No-op when not allowed. */
export function indentListItem(list: ListData, index: number): ListEdit {
  const levels = getListItemLevels(list);
  return {
    items: list.items,
    levels: canIndentListItem(levels, index)
      ? shiftSubtree(levels, index, 1)
      : levels,
  };
}

/** Make an item (and its sub-items) one level shallower. No-op at top level. */
export function outdentListItem(list: ListData, index: number): ListEdit {
  const levels = getListItemLevels(list);
  return {
    items: list.items,
    levels: canOutdentListItem(levels, index)
      ? shiftSubtree(levels, index, -1)
      : levels,
  };
}

/** Add an empty item at the end, at the same level as the current last item. */
export function addListItem(list: ListData): ListEdit {
  const levels = getListItemLevels(list);
  return {
    items: [...list.items, ""],
    levels: [...levels, levels[levels.length - 1] ?? 0],
  };
}

/** Remove an item. Its sub-items move up a level so they keep their place. */
export function removeListItem(list: ListData, index: number): ListEdit {
  const levels = getListItemLevels(list);
  const end = subtreeEnd(levels, index);
  return {
    items: list.items.filter((_, i) => i !== index),
    levels: levels
      .map((level, i) => (i > index && i < end ? level - 1 : level))
      .filter((_, i) => i !== index),
  };
}

/** Replace the content of one item, keeping the outline as it is. */
export function setListItemContent(
  list: ListData,
  index: number,
  content: string,
): ListEdit {
  return {
    items: list.items.map((item, i) => (i === index ? content : item)),
    levels: getListItemLevels(list),
  };
}

/** Apply an edit to a list. `levels` is only stored when something is nested. */
export function withListEdit(list: ListData, edit: ListEdit): ListData {
  const { levels: _previous, ...rest } = list;
  return edit.levels.some((level) => level > 0)
    ? { ...rest, items: edit.items, levels: edit.levels }
    : { ...rest, items: edit.items };
}

/**
 * The marker type used at each depth (as in HTML's <ol type>). Bulleted lists
 * use disc, circle and square shapes; numbered and lettered lists cycle
 * through number, letter and roman numeral styles, like a word-processor
 * outline.
 */
export const ORDERED_TYPES: Record<Exclude<ListStyle, "bulleted">, readonly string[]> = {
  numbered: ["1", "a", "i", "1"],
  lettered: ["a", "i", "1", "a"],
};

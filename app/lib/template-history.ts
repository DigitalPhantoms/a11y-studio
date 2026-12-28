/**
 * Undo and redo for the Template Builder and the document editor.
 *
 * The history lives in memory for as long as the editor is open. It is never
 * written to storage: the draft itself is saved as before, and leaving the
 * page discards the history.
 *
 * Edits arrive one keystroke at a time, so a run of edits to the same block or
 * the same document field, each within COALESCE_MS of the last, is one undo
 * step. Anything else (adding, removing or moving blocks, starting a new
 * template, changing several things at once) is always a step of its own.
 */
import type { Template } from "../types/template";

/**
 * Equality as the draft is stored. The builder sets unused fields to
 * undefined and storage (JSON) drops them, so a key holding undefined counts
 * the same as a missing key.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameData(item, b[index]));
  }
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(aRecord), ...Object.keys(bRecord)]);
  for (const key of keys) {
    if (!sameData(aRecord[key], bRecord[key])) return false;
  }
  return true;
}

/** The most undo steps kept. The oldest are dropped first. */
export const HISTORY_LIMIT = 100;

/** Edits to the same thing closer together than this are one undo step. */
export const COALESCE_MS = 1000;

export type HistoryEntry<T extends Template = Template> = {
  template: T;
  /** What the change did, for the screen reader announcement. */
  label: string;
};

export type TemplateHistory<T extends Template = Template> = {
  past: HistoryEntry<T>[];
  future: HistoryEntry<T>[];
  /**
   * The template as the history last left it. If the draft no longer matches
   * (another tab changed it), the history is out of date and is dropped
   * rather than undoing over that change.
   */
  present: T | null;
  /** What the last edit changed, when it can be merged with the next one. */
  lastKey: string | null;
  lastAt: number;
};

export const emptyHistory: TemplateHistory<never> = {
  past: [],
  future: [],
  present: null,
  lastKey: null,
  lastAt: 0,
};

type Change = {
  /** Set when the edit touched one block or one field, so it can merge. */
  key: string | null;
  label: string;
};

const FIELD_LABELS: Record<string, string> = {
  title: "document title",
  language: "document language",
  header: "header text",
  footer: "footer text",
  logo: "logo",
  layout: "page layout",
  themeStyle: "theme style",
  themeColor: "theme color",
  values: "filled-in details",
};

function blockName(type: string, index: number) {
  return `${type.replace(/-/g, " ")} block ${index + 1}`;
}

/** Describes what changed between two versions of the template. */
export function describeChange(previous: Template, next: Template): Change {
  const before = previous.blocks;
  const after = next.blocks;

  if (!sameData(before, after)) {
    const beforeIds = before.map((block) => block.id);
    const afterIds = after.map((block) => block.id);
    const sameOrder =
      beforeIds.length === afterIds.length &&
      beforeIds.every((id, index) => id === afterIds[index]);
    const restUnchanged = sameData(
      { ...previous, blocks: [] },
      { ...next, blocks: [] },
    );

    if (sameOrder && restUnchanged) {
      const changed = after
        .map((block, index) => ({ block, index }))
        .filter(({ block, index }) => !sameData(block, before[index]));
      if (changed.length === 1) {
        const { block, index } = changed[0];
        return { key: `block:${block.id}`, label: `edit to ${blockName(block.type, index)}` };
      }
      return { key: null, label: "edit to several blocks" };
    }

    if (!restUnchanged) return { key: null, label: "template change" };
    if (afterIds.length > beforeIds.length) {
      const index = afterIds.findIndex((id) => !beforeIds.includes(id));
      const added = after[index];
      return { key: null, label: added ? `added ${blockName(added.type, index)}` : "added block" };
    }
    if (afterIds.length < beforeIds.length) {
      const index = beforeIds.findIndex((id) => !afterIds.includes(id));
      const removed = before[index];
      return {
        key: null,
        label: removed ? `removed ${blockName(removed.type, index)}` : "removed block",
      };
    }
    return { key: null, label: "block move" };
  }

  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  const changedKeys = [...keys].filter(
    (key) =>
      !sameData(previous[key as keyof Template], next[key as keyof Template]),
  );
  if (changedKeys.length === 1) {
    const [key] = changedKeys;
    return { key: `field:${key}`, label: `change to ${FIELD_LABELS[key] ?? "document settings"}` };
  }
  return { key: null, label: "change to document settings" };
}

/**
 * Records an edit from `previous` to `next`. Returns the history unchanged when
 * the edit changed nothing.
 */
export function recordEdit<T extends Template>(
  history: TemplateHistory<T>,
  previous: T,
  next: T,
  now: number,
): TemplateHistory<T> {
  if (sameData(previous, next)) return history;

  // Changed somewhere else since the history last saw it: start again from here.
  const base =
    history.present && !sameData(history.present, previous) ? emptyHistory : history;

  const change = describeChange(previous, next);
  const merges =
    change.key !== null &&
    change.key === base.lastKey &&
    now - base.lastAt < COALESCE_MS &&
    base.past.length > 0;

  // A merged edit keeps the step that holds the state from before the run
  // began, so one undo takes back the whole run.
  const past = merges
    ? base.past
    : [...base.past, { template: previous, label: change.label }].slice(-HISTORY_LIMIT);

  return { past, future: [], present: next, lastKey: change.key, lastAt: now };
}

export type HistoryMove<T extends Template = Template> = {
  history: TemplateHistory<T>;
  /** The template to show, or null when there was nothing to move to. */
  template: T | null;
  label: string;
  /** True when the draft was changed in another tab, so the history was dropped. */
  stale?: boolean;
};

function isStale(history: TemplateHistory, current: Template) {
  return history.present !== null && !sameData(history.present, current);
}

export function undo<T extends Template>(
  history: TemplateHistory<T>,
  current: T,
): HistoryMove<T> {
  if (isStale(history, current)) {
    return {
      history: { ...emptyHistory, present: current },
      template: null,
      label: "",
      stale: true,
    };
  }
  const entry = history.past.at(-1);
  if (!entry) return { history, template: null, label: "" };
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, { template: current, label: entry.label }],
      present: entry.template,
      lastKey: null,
      lastAt: 0,
    },
    template: entry.template,
    label: entry.label,
  };
}

export function redo<T extends Template>(
  history: TemplateHistory<T>,
  current: T,
): HistoryMove<T> {
  if (isStale(history, current)) {
    return {
      history: { ...emptyHistory, present: current },
      template: null,
      label: "",
      stale: true,
    };
  }
  const entry = history.future.at(-1);
  if (!entry) return { history, template: null, label: "" };
  return {
    history: {
      past: [...history.past, { template: current, label: entry.label }],
      future: history.future.slice(0, -1),
      present: entry.template,
      lastKey: null,
      lastAt: 0,
    },
    template: entry.template,
    label: entry.label,
  };
}

/**
 * Which key presses are undo and redo: Ctrl (Command on a Mac) with Z, with
 * Shift+Z or Y for redo.
 */
export function historyShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): "undo" | "redo" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

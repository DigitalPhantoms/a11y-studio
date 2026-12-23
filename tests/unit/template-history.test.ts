import { describe, expect, it } from "vitest";
import {
  COALESCE_MS,
  HISTORY_LIMIT,
  emptyHistory,
  historyShortcut,
  recordEdit,
  redo,
  undo,
  type TemplateHistory,
} from "../../app/lib/template-history";
import type { Template } from "../../app/types/template";

const base: Template = {
  id: "t",
  title: "Report",
  language: "en",
  blocks: [
    { id: "a", type: "paragraph", textContent: "One" },
    { id: "b", type: "heading", headingLevel: "h2", textContent: "Two" },
  ],
};

const withText = (template: Template, id: string, textContent: string): Template => ({
  ...template,
  blocks: template.blocks.map((block) => (block.id === id ? { ...block, textContent } : block)),
});

/** Applies edits in order, `gap` ms apart, and returns the history and final template. */
function edits(steps: ((t: Template) => Template)[], gap: number, start = base) {
  let history: TemplateHistory = emptyHistory;
  let template = start;
  steps.forEach((step, index) => {
    const next = step(template);
    history = recordEdit(history, template, next, 1_000_000 + index * gap);
    template = next;
  });
  return { history, template };
}

describe("template history", () => {
  it("undoes and redoes an edit", () => {
    const { history, template } = edits([(t) => ({ ...t, title: "Annual report" })], 0);
    const undone = undo(history, template);
    expect(undone.template?.title).toBe("Report");
    expect(undone.label).toBe("change to document title");

    const redone = redo(undone.history, undone.template!);
    expect(redone.template?.title).toBe("Annual report");
    expect(redone.history.past).toHaveLength(1);
    expect(redone.history.future).toHaveLength(0);
  });

  it("ignores edits that change nothing", () => {
    const history = recordEdit(emptyHistory, base, structuredClone(base), 1);
    expect(history).toBe(emptyHistory);
  });

  it("merges a quick run of typing in one block into one step", () => {
    const { history, template } = edits(
      [(t) => withText(t, "a", "On"), (t) => withText(t, "a", "O"), (t) => withText(t, "a", "Ok")],
      100,
    );
    expect(history.past).toHaveLength(1);
    const undone = undo(history, template);
    expect(undone.template?.blocks[0].textContent).toBe("One");
    expect(undone.label).toBe("edit to paragraph block 1");
  });

  it("keeps edits apart when they are slow or touch different things", () => {
    const slow = edits([(t) => withText(t, "a", "A"), (t) => withText(t, "a", "B")], COALESCE_MS);
    expect(slow.history.past).toHaveLength(2);

    const different = edits([(t) => withText(t, "a", "A"), (t) => withText(t, "b", "B")], 10);
    expect(different.history.past).toHaveLength(2);
  });

  it("never merges structural changes", () => {
    const remove = (t: Template) => ({ ...t, blocks: t.blocks.slice(1) });
    const { history, template } = edits([(t) => withText(t, "a", "A"), remove], 10);
    expect(history.past.map((entry) => entry.label)).toEqual([
      "edit to paragraph block 1",
      "removed paragraph block 1",
    ]);
    expect(undo(history, template).template?.blocks).toHaveLength(2);
  });

  it("names moves and additions", () => {
    const moved = edits([(t) => ({ ...t, blocks: [...t.blocks].reverse() })], 0);
    expect(moved.history.past[0].label).toBe("block move");

    const added = edits(
      [(t) => ({ ...t, blocks: [...t.blocks, { id: "c", type: "page-break" }] })],
      0,
    );
    expect(added.history.past[0].label).toBe("added page break block 3");
  });

  it("starts a new run after an undo, so the next edit is its own step", () => {
    const first = edits([(t) => withText(t, "a", "A"), (t) => withText(t, "a", "AB")], COALESCE_MS);
    const undone = undo(first.history, first.template);
    const after = recordEdit(undone.history, undone.template!, withText(undone.template!, "a", "AC"), 1);
    expect(after.past).toHaveLength(2);
    expect(after.future).toHaveLength(0);
  });

  it("keeps at most HISTORY_LIMIT steps", () => {
    const steps = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => (t: Template) => ({
      ...t,
      blocks: [...t.blocks, { id: `x${i}`, type: "divider" as const }],
    }));
    const { history } = edits(steps, 0);
    expect(history.past).toHaveLength(HISTORY_LIMIT);
    expect(history.past[0].template.blocks).toHaveLength(base.blocks.length + 5);
  });

  it("drops the history instead of undoing over a change made in another tab", () => {
    const { history, template } = edits([(t) => ({ ...t, title: "Mine" })], 0);
    const elsewhere = { ...template, title: "Theirs" };
    const undone = undo(history, elsewhere);
    expect(undone.template).toBeNull();
    expect(undone.stale).toBe(true);
    expect(undone.history.past).toHaveLength(0);
  });

  it("treats fields set to undefined like missing fields, as storage does", () => {
    // The builder sets unused fields to undefined; JSON drops them.
    expect(recordEdit(emptyHistory, base, { ...base, logo: undefined }, 1)).toBe(emptyHistory);

    const { history, template } = edits([(t) => ({ ...t, title: "Mine", header: undefined })], 0);
    const reread = JSON.parse(JSON.stringify(template)) as Template;
    expect("header" in reread).toBe(false);
    const undone = undo(history, reread);
    expect(undone.stale).toBeUndefined();
    expect(undone.template?.title).toBe("Report");
  });

  it("works with a draft re-read from storage", () => {
    const { history, template } = edits([(t) => ({ ...t, title: "Mine" })], 0);
    const reread = JSON.parse(JSON.stringify(template)) as Template;
    expect(undo(history, reread).template?.title).toBe("Report");
  });
});

describe("historyShortcut", () => {
  const key = (k: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>> = {}) => ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it("reads Ctrl and Command shortcuts", () => {
    expect(historyShortcut(key("z", { ctrlKey: true }))).toBe("undo");
    expect(historyShortcut(key("z", { metaKey: true }))).toBe("undo");
    expect(historyShortcut(key("Z", { ctrlKey: true, shiftKey: true }))).toBe("redo");
    expect(historyShortcut(key("y", { ctrlKey: true }))).toBe("redo");
  });

  it("ignores other keys", () => {
    expect(historyShortcut(key("z"))).toBeNull();
    expect(historyShortcut(key("z", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(historyShortcut(key("s", { ctrlKey: true }))).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  composeDocumentBlocks,
  currentDocumentParts,
  splitDocumentBlocks,
} from "../../app/lib/document-blocks";
import type { SavedDocumentDraft, TemplateBlock } from "../../app/types/template";

const block = (id: string, textContent = id): TemplateBlock => ({
  id,
  type: "paragraph",
  textContent,
});
const template = [block("a"), block("b"), block("c")];
const snapshot = (blocks: TemplateBlock[]) =>
  JSON.stringify({ id: "t", title: "T", language: "en", blocks });

/** A draft of `template` holding these blocks, in this order. */
const draftOf = (...ids: string[]): SavedDocumentDraft => ({
  templateId: "t",
  documentId: "d",
  templateSnapshot: snapshot(template),
  values: {},
  ...splitDocumentBlocks(ids.map((id) => block(id)), template),
});
const idsOf = (parts: Pick<SavedDocumentDraft, "blocks" | "additions">) =>
  composeDocumentBlocks(parts).map(({ id }) => id);
const refresh = (draft: SavedDocumentDraft, blocks: TemplateBlock[]) =>
  currentDocumentParts(draft, snapshot(blocks), blocks);

describe("document blocks", () => {
  it.each([
    [["a", "b", "c"]],
    [["x", "c", "y", "z", "a", "b", "w"]],
    [["b", "x"]],
    [["x"]],
    [[]],
  ])("keeps the order of %j when split and joined", (ids) => {
    expect(idsOf(draftOf(...ids))).toEqual(ids);
  });

  it("keeps template blocks and added blocks apart", () => {
    const parts = draftOf("c", "x", "a");
    expect(parts.blocks.map(({ id }) => id)).toEqual(["c", "a"]);
    expect(parts.additions).toEqual([{ block: block("x"), position: 1 }]);
  });

  it("leaves a draft of an unchanged template alone", () => {
    expect(idsOf(refresh(draftOf("c", "x", "a"), template))).toEqual(["c", "x", "a"]);
  });

  it("brings a stray addition back into the document", () => {
    const draft = { ...draftOf("a"), additions: [{ block: block("x"), position: 9 }] };
    expect(idsOf(refresh(draft, template))).toEqual(["a", "x"]);
  });
});

describe("a document whose template changed", () => {
  it("follows the template when nothing was moved or removed", () => {
    const next = [block("c", "New text"), block("a"), block("n"), block("b")];
    const parts = refresh(draftOf("a", "x", "b", "c"), next);
    expect(idsOf(parts)).toEqual(["c", "x", "a", "n", "b"]);
    expect(parts.blocks[0].textContent).toBe("New text");
  });

  it("keeps moved blocks where they are, with the template's new content", () => {
    const parts = refresh(draftOf("c", "x", "a", "b"), [block("a", "New text"), block("b"), block("c")]);
    expect(idsOf(parts)).toEqual(["c", "x", "a", "b"]);
    expect(parts.blocks.find(({ id }) => id === "a")?.textContent).toBe("New text");
  });

  it("does not bring removed blocks back", () => {
    expect(idsOf(refresh(draftOf("a", "x", "c"), [...template, block("n")]))).toEqual([
      "a", "x", "c", "n",
    ]);
  });

  it("puts new template blocks after the block they follow", () => {
    const next = [block("first"), block("a"), block("n1"), block("n2"), block("b"), block("c")];
    expect(idsOf(refresh(draftOf("c", "a"), next))).toEqual(["first", "c", "a", "n1", "n2"]);
  });

  it("drops blocks the template no longer has", () => {
    expect(idsOf(refresh(draftOf("c", "x", "b", "a"), [block("a"), block("c")]))).toEqual([
      "c", "x", "a",
    ]);
  });

  it("follows the template when the old snapshot can't be read", () => {
    const draft = { ...draftOf("c", "a"), templateSnapshot: "not JSON" };
    expect(idsOf(refresh(draft, template))).toEqual(["a", "b", "c"]);
  });
});

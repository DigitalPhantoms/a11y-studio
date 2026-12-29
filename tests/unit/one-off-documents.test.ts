import { describe, expect, it } from "vitest";
import {
  createOneOffDocument,
  draftKeyOf,
  findOneOffProblems,
  NO_TEMPLATE_ID,
  oneOffFromSaved,
  readOneOffDraft,
  toOneOffDraft,
  withLiteralBraces,
} from "../../app/lib/one-off-documents";
import { validatePdfTemplate } from "../../app/lib/pdf-validation";
import type { SavedDocument } from "../../app/lib/saved-documents";
import type { Template } from "../../app/types/template";

const NOW = "2026-01-01T00:00:00.000Z";
const letter: Template = {
  ...createOneOffDocument("d1"),
  title: "Letter to {{name}}",
  footerEnabled: true,
  footer: "Page foot",
  blocks: [
    { id: "a", type: "paragraph", textContent: "Dear {{ name }}," },
    { id: "b", type: "paragraph", textContent: "a11y-rich-text:<p>Hi <strong>{{name}}</strong></p>" },
  ],
};
const saved: SavedDocument = {
  id: "copy", templateId: NO_TEMPLATE_ID, templateTitle: "", title: letter.title, language: "en",
  createdAt: NOW, updatedAt: NOW, values: {}, document: letter,
};

describe("one-off document drafts", () => {
  it("keeps the whole document through storage", () => {
    const stored = JSON.parse(JSON.stringify(toOneOffDraft(letter, NOW)));
    expect(readOneOffDraft(stored)).toEqual(JSON.parse(JSON.stringify(letter)));
    expect(stored.savedAt).toBe(NOW);
  });

  it("stores the blocks, and so the images in them, only once", () => {
    expect(JSON.parse(toOneOffDraft(letter, NOW).templateSnapshot).blocks).toEqual([]);
  });

  it("gives each document a key of its own", () => {
    expect(toOneOffDraft(letter, NOW).templateId).not.toBe(
      toOneOffDraft({ ...letter, id: "d2" }, NOW).templateId,
    );
  });

  it("leaves drafts of templates and unreadable drafts alone", () => {
    const draft = toOneOffDraft(letter, NOW);
    expect(readOneOffDraft({ ...draft, templateId: "some-template" })).toBeNull();
    expect(readOneOffDraft({ ...draft, templateSnapshot: "not JSON" })).toBeNull();
    expect(readOneOffDraft({ ...draft, templateSnapshot: "{}" })).toBeNull();
    expect(readOneOffDraft(undefined)).toBeNull();
  });
});

describe("finished one-off documents", () => {
  it("can be edited again from the finished copy, under its own id", () => {
    const document = oneOffFromSaved(saved);
    expect(document?.id).toBe("copy");
    expect(document?.title).toBe(letter.title);
    expect(document?.blocks).toEqual(letter.blocks);
    expect(oneOffFromSaved({ ...saved, templateId: "some-template" })).toBeNull();
  });

  it("finds the draft of either kind of document", () => {
    expect(draftKeyOf(saved)).toBe(toOneOffDraft({ ...letter, id: "copy" }, NOW).templateId);
    expect(draftKeyOf({ id: "copy", templateId: "some-template" })).toBe("some-template");
  });
});

describe("text in double braces", () => {
  it("is printed as text and doesn't block the PDF", () => {
    expect(validatePdfTemplate(letter)).not.toEqual([]);
    const printed = withLiteralBraces(letter);
    expect(validatePdfTemplate(printed)).toEqual([]);
    const text = JSON.stringify(printed).replaceAll("\u2060", "");
    expect(text).toContain("Letter to {{name}}");
    expect(text).toContain("<strong>{{name}}</strong>");
  });
});

describe("problems before export", () => {
  it("asks for a title and content", () => {
    expect(findOneOffProblems(createOneOffDocument("d")).map(({ message }) => message)).toEqual([
      "Document title is empty",
      "The document has no content. Add at least one block.",
    ]);
    expect(findOneOffProblems(letter)).toEqual([]);
  });

  it("includes the problems every document is checked for", () => {
    const image = { id: "i", type: "image" as const, imageData: { src: "", altText: "", caption: "" } };
    expect(findOneOffProblems({ ...letter, blocks: [image] })).toHaveLength(1);
  });
});

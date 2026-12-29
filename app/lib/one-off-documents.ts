/**
 * Documents made on the Create a Document page, without a template.
 *
 * Each one is stored as an ordinary document draft under a key of its own, so
 * drafts, sync and the Document Library need no second store. Where a template
 * document's draft holds a snapshot of its template, this one holds the
 * document's own title and settings, with the blocks kept apart in `blocks`.
 */
import type { SavedDocumentDraft, Template } from "../types/template";
import type { SavedDocument } from "./saved-documents";
import { fillTemplate, getTemplateFields } from "./template-output";
import {
  findTemplateSaveProblems,
  isTemplate,
  normalizeTemplate,
  type TemplateSaveProblem,
} from "./template-validation";

/** The `templateId` of every finished document that was made without a template. */
export const NO_TEMPLATE_ID = "no-template";

export const NO_TEMPLATE_LABEL = "Created without a template";

const DRAFT_KEY_PREFIX = "one-off-";

/** The key a document's draft is stored under, in place of a template id. */
export function oneOffDraftKey(documentId: string) {
  return `${DRAFT_KEY_PREFIX}${documentId}`;
}

export function createDocumentHref(documentId: string) {
  return `/create-document?documentId=${encodeURIComponent(documentId)}`;
}

/** The key of a finished document's draft, whichever way the document was made. */
export function draftKeyOf({ id, templateId }: Pick<SavedDocument, "id" | "templateId">) {
  return templateId === NO_TEMPLATE_ID ? oneOffDraftKey(id) : templateId;
}

/** An empty document. Normalized like every stored template, so saving it doesn't change it. */
export function createOneOffDocument(documentId: string): Template {
  return normalizeTemplate({
    id: documentId,
    title: "",
    language: "en",
    logoEnabled: false,
    blocks: [],
  });
}

export function toOneOffDraft(document: Template, savedAt: string): SavedDocumentDraft {
  return {
    templateId: oneOffDraftKey(document.id),
    documentId: document.id,
    templateSnapshot: JSON.stringify({ ...document, blocks: [] }),
    blocks: document.blocks,
    additions: [],
    values: {},
    savedAt,
  };
}

// The store hands out the same draft object until it changes, so each is parsed once.
const parsedDrafts = new WeakMap<SavedDocumentDraft, Template | null>();

/** The document in a draft, or null when the draft belongs to a template or can't be read. */
export function readOneOffDraft(draft: SavedDocumentDraft | undefined): Template | null {
  if (!draft || draft.templateId !== oneOffDraftKey(draft.documentId)) return null;
  const known = parsedDrafts.get(draft);
  if (known !== undefined) return known;
  let document: Template | null = null;
  try {
    const setup: unknown = JSON.parse(draft.templateSnapshot);
    if (isTemplate(setup)) document = { ...setup, id: draft.documentId, blocks: draft.blocks };
  } catch {
    // Left null: shown as a draft that can't be found.
  }
  parsedDrafts.set(draft, document);
  return document;
}

/** The document to edit again when only its finished copy is left, as after an import. */
export function oneOffFromSaved(saved: SavedDocument | undefined): Template | null {
  if (!saved || saved.templateId !== NO_TEMPLATE_ID) return null;
  return normalizeTemplate({ ...saved.document, id: saved.id });
}

/**
 * The document as it goes into the PDF. These documents have no fields, so
 * "{{name}}" is text, but the PDF step refuses anything that looks like an
 * unfilled field. An invisible word joiner between the braces keeps the text
 * as typed, as in the review report.
 */
export function withLiteralBraces(document: Template): Template {
  const fields = getTemplateFields(document);
  if (fields.length === 0) return document;
  return fillTemplate(
    document,
    Object.fromEntries(fields.map(({ key }) => [key, `{\u2060{${key}}\u2060}`])),
  );
}

/** Everything to fix before checking and exporting, starting with an empty title or document. */
export function findOneOffProblems(document: Template): TemplateSaveProblem[] {
  const problems: TemplateSaveProblem[] = [];
  if (!document.title.trim()) {
    problems.push({ fieldId: "document-title", message: "Document title is empty" });
  }
  if (document.blocks.length === 0) {
    problems.push({ message: "The document has no content. Add at least one block." });
  }
  return [...problems, ...findTemplateSaveProblems(document)];
}

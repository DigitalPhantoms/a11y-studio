import { isTemplate } from "./template-validation";
import { CACHE_KEYS, onExternalChange, readCache, writeCache } from "./platform/local-cache";
import type { Template } from "../types/template";

const STORAGE_KEY = CACHE_KEYS.documents;
const DOCUMENTS_EVENT = "a11y-studio-documents-change";

export const DOCUMENT_EXPORT_FORMAT = "a11y-studio-document";

/**
 * One document that was created from a template and downloaded as a PDF.
 * It carries its own copy of the final content, so it still exists (and still
 * exports to JSON) after the template is edited or removed.
 */
export type SavedDocument = {
  /** The same id the workspace uses for the draft (`documentId`). */
  id: string;
  templateId: string;
  templateTitle: string;
  /** Title after placeholders were filled in. */
  title: string;
  language: string;
  createdAt: string;
  updatedAt: string;
  /** The placeholder values the user typed in. */
  values: Record<string, string>;
  /** The final, filled-in content that was exported to PDF. */
  document: Template;
};

export type SavedDocumentInput = Omit<SavedDocument, "createdAt" | "updatedAt">;

export type SavedDocumentsState = {
  documents: SavedDocument[];
  error: boolean;
};

export const serverDocumentsSnapshot = JSON.stringify({
  documents: [],
  error: false,
} satisfies SavedDocumentsState);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isSavedDocument(value: unknown): value is SavedDocument {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.templateId === "string" &&
    typeof value.templateTitle === "string" &&
    typeof value.title === "string" &&
    typeof value.language === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string" &&
    isRecord(value.values) &&
    Object.values(value.values).every((item) => typeof item === "string") &&
    isTemplate(value.document)
  );
}

function readStore(): SavedDocumentsState {
  try {
    const raw = readCache(STORAGE_KEY);
    if (!raw) return { documents: [], error: false };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.documents)) {
      return { documents: [], error: true };
    }
    const documents = parsed.documents.filter(isSavedDocument);
    return { documents, error: documents.length !== parsed.documents.length };
  } catch {
    return { documents: [], error: true };
  }
}

function writeDocuments(documents: SavedDocument[]) {
  try {
    writeCache(STORAGE_KEY, JSON.stringify({ documents }));
    window.dispatchEvent(new Event(DOCUMENTS_EVENT));
    return true;
  } catch {
    // Most likely the browser's storage quota (embedded images are large).
    return false;
  }
}

export function subscribeDocuments(listener: () => void) {
  const stopExternal = onExternalChange(STORAGE_KEY, listener);
  window.addEventListener(DOCUMENTS_EVENT, listener);
  return () => {
    stopExternal();
    window.removeEventListener(DOCUMENTS_EVENT, listener);
  };
}

/** A string snapshot, so useSyncExternalStore can compare it by value. */
export function getDocumentsSnapshot() {
  return JSON.stringify(readStore());
}

/** Insert or update a document. Newest first. Returns false if it could not be stored. */
export function saveDocument(input: SavedDocumentInput) {
  const { documents } = readStore();
  const now = new Date().toISOString();
  const existing = documents.find((item) => item.id === input.id);
  const next: SavedDocument = {
    ...input,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  return writeDocuments([next, ...documents.filter((item) => item.id !== input.id)]);
}

export function removeSavedDocument(id: string) {
  const { documents } = readStore();
  return writeDocuments(documents.filter((item) => item.id !== id));
}

/**
 * Puts a removed document back where it was, unchanged, so a removal can be
 * undone. Returns false if it could not be stored.
 */
export function restoreSavedDocument(document: SavedDocument, index: number) {
  const { documents } = readStore();
  const others = documents.filter((item) => item.id !== document.id);
  const at = Math.min(Math.max(index, 0), others.length);
  return writeDocuments([...others.slice(0, at), document, ...others.slice(at)]);
}

/** The JSON that gets downloaded, mirroring the template export wrapper. */
export function serializeSavedDocument(document: SavedDocument) {
  return `${JSON.stringify(
    { format: DOCUMENT_EXPORT_FORMAT, version: 1, savedDocument: document },
    null,
    2,
  )}\n`;
}

/** Accepts either the wrapped export or a bare saved document. */
export function parseImportedDocument(parsed: unknown): SavedDocument | null {
  const candidate =
    isRecord(parsed) && parsed.format === DOCUMENT_EXPORT_FORMAT
      ? parsed.savedDocument
      : parsed;
  return isSavedDocument(candidate) ? candidate : null;
}
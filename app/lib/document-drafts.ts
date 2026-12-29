import { isTemplate } from "./template-validation";
import { currentDocumentParts } from "./document-blocks";
import { readOneOffDraft } from "./one-off-documents";
import { CACHE_KEYS, onExternalChange, readCache, writeCache } from "./platform/local-cache";
import type { DocumentAddition, SavedDocumentDraft, TemplateBlock } from "../types/template";

const STORAGE_KEY = CACHE_KEYS.drafts;
const DOCUMENT_DRAFTS_EVENT = "a11y-studio-document-drafts-change";

export type TemplateDocumentDrafts = {
  latestDocumentId: string;
  documents: Record<string, SavedDocumentDraft>;
};

type DocumentDraftStore = Record<string, TemplateDocumentDrafts>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTemplateBlock(value: unknown): value is TemplateBlock {
  return isTemplate({
    id: "document-draft-check",
    title: "",
    language: "en",
    blocks: [value],
  });
}

function isDocumentAddition(value: unknown): value is DocumentAddition {
  return isRecord(value) &&
    isTemplateBlock(value.block) &&
    typeof value.position === "number" &&
    Number.isInteger(value.position) &&
    value.position >= 0;
}

function isSavedDocumentDraft(
  value: unknown,
  templateId: string,
  documentId: string,
): value is SavedDocumentDraft {
  return isRecord(value) &&
    value.templateId === templateId &&
    value.documentId === documentId &&
    typeof value.templateSnapshot === "string" &&
    Array.isArray(value.blocks) &&
    value.blocks.every(isTemplateBlock) &&
    Array.isArray(value.additions) &&
    value.additions.every(isDocumentAddition) &&
    isRecord(value.values) &&
    Object.values(value.values).every((item) => typeof item === "string");
}

function isTemplateDocumentDrafts(value: unknown, templateId: string): value is TemplateDocumentDrafts {
  if (!isRecord(value) || typeof value.latestDocumentId !== "string" || !isRecord(value.documents)) {
    return false;
  }
  return Object.entries(value.documents).every(([documentId, draft]) =>
    isSavedDocumentDraft(draft, templateId, documentId),
  ) && Object.hasOwn(value.documents, value.latestDocumentId);
}

function isDocumentDraftStore(value: unknown): value is DocumentDraftStore {
  return isRecord(value) &&
    Object.entries(value).every(([templateId, drafts]) =>
      isTemplateDocumentDrafts(drafts, templateId),
    );
}

type StoreRead = { store: DocumentDraftStore; error: boolean };

/*
 * The store is kept in memory and written to localStorage in the background.
 *
 * Drafts hold whole documents, images included (as data URLs), so the stored
 * text can run to megabytes. Reading, parsing and writing all of it on every
 * keystroke made typing lag. Instead:
 * - Reads use the in-memory copy. It is re-read from localStorage only when
 *   another tab changes it (the "storage" event).
 * - Saves update the in-memory copy at once, and localStorage a moment after
 *   typing stops, when the page is hidden, and before it unloads.
 */

/** The current store. Shared with callers: never mutate it. */
let cache: StoreRead | undefined;
/** Drafts saved in memory but not yet in localStorage, by template and document id. */
const pendingDrafts = new Map<string, SavedDocumentDraft>();
let flushTimer: number | undefined;
/** The last write to localStorage failed (usually because storage is full). */
let writeFailed = false;
const FLUSH_DELAY_MS = 400;

function withDraft(store: DocumentDraftStore, draft: SavedDocumentDraft): DocumentDraftStore {
  return {
    ...store,
    [draft.templateId]: {
      latestDocumentId: draft.documentId,
      documents: {
        ...store[draft.templateId]?.documents,
        [draft.documentId]: draft,
      },
    },
  };
}

function readStore(): StoreRead {
  if (cache) return cache;
  let read: StoreRead;
  try {
    const raw = readCache(STORAGE_KEY);
    if (!raw) {
      read = { store: {}, error: false };
    } else {
      const parsed: unknown = JSON.parse(raw);
      read = isDocumentDraftStore(parsed)
        ? { store: parsed, error: false }
        : { store: {}, error: true };
    }
  } catch {
    read = { store: {}, error: true };
  }
  // Re-read after another tab saved: keep this tab's unsaved drafts on top.
  if (!read.error) {
    for (const draft of pendingDrafts.values()) {
      read = { store: withDraft(read.store, draft), error: false };
    }
  }
  cache = read;
  return read;
}

function notify() {
  snapshotCache = undefined;
  window.dispatchEvent(new Event(DOCUMENT_DRAFTS_EVENT));
}

/** Writes drafts saved in memory to localStorage now. */
function flushDrafts() {
  if (flushTimer !== undefined) {
    window.clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  if (pendingDrafts.size === 0) return;
  const { store, error } = readStore();
  if (error) return;
  const failedBefore = writeFailed;
  try {
    writeCache(STORAGE_KEY, JSON.stringify(store));
    pendingDrafts.clear();
    writeFailed = false;
  } catch {
    // Kept pending, so the next save tries again.
    writeFailed = true;
  }
  if (writeFailed !== failedBefore) notify();
}

if (typeof window !== "undefined") {
  // Added when this module loads, before any subscriber, so the cache is
  // dropped before subscribers read the new snapshot.
  // Another tab saved, or the sync engine pulled a newer copy.
  onExternalChange(STORAGE_KEY, () => {
    cache = undefined;
    snapshotCache = undefined;
  });
  window.addEventListener("pagehide", flushDrafts);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushDrafts();
  });
}

/** The last draft snapshot, reused while the store and the arguments are unchanged. */
let snapshotCache:
  | {
      read: StoreRead;
      templateId: string;
      templateSnapshot: string;
      templateBlocks: TemplateBlock[];
      mode: "new" | "resume";
      requestedDocumentId: string | undefined;
      result: string;
    }
  | undefined;

export function subscribeDocumentDrafts(listener: () => void) {
  const stopExternal = onExternalChange(STORAGE_KEY, listener);
  window.addEventListener(DOCUMENT_DRAFTS_EVENT, listener);
  return () => {
    stopExternal();
    window.removeEventListener(DOCUMENT_DRAFTS_EVENT, listener);
  };
}

/**
 * Writes drafts that are still only in memory, so the sync engine reads the
 * latest copy before it pushes. Safe to call at any time.
 */
export function flushPendingDocumentDrafts() {
  flushDrafts();
}

export function getLatestDocumentIdsSnapshot(templateIds: string[]) {
  const { store, error } = readStore();
  const documentIds = Object.fromEntries(
    templateIds.flatMap((templateId) => {
      const documentId = store[templateId]?.latestDocumentId;
      return documentId ? [[templateId, documentId]] : [];
    }),
  );
  return JSON.stringify({ documentIds, error });
}

export function getDocumentDraftSnapshot(
  templateId: string,
  templateSnapshot: string,
  templateBlocks: TemplateBlock[],
  mode: "new" | "resume",
  requestedDocumentId?: string,
) {
  const read = readStore();
  if (
    snapshotCache &&
    snapshotCache.read === read &&
    snapshotCache.templateId === templateId &&
    snapshotCache.templateSnapshot === templateSnapshot &&
    snapshotCache.templateBlocks === templateBlocks &&
    snapshotCache.mode === mode &&
    snapshotCache.requestedDocumentId === requestedDocumentId
  ) {
    return snapshotCache.result;
  }
  const { store, error } = read;
  const documentId = requestedDocumentId ??
    (mode === "resume" ? store[templateId]?.latestDocumentId : undefined) ??
    "new";
  // readStore already validated every saved draft in the store.
  const storedDraft: SavedDocumentDraft | null =
    store[templateId]?.documents[documentId] ?? null;
  const templateWasUpdated = Boolean(
    storedDraft && storedDraft.templateSnapshot !== templateSnapshot,
  );
  const draft: SavedDocumentDraft | null = templateSnapshot
    ? storedDraft
      ? {
          ...storedDraft,
          ...currentDocumentParts(storedDraft, templateSnapshot, templateBlocks),
          templateSnapshot,
        }
      : {
          templateId,
          documentId,
          templateSnapshot,
          blocks: templateBlocks,
          additions: [],
          values: {},
        }
    : null;

  const result = JSON.stringify({
    documentId,
    draft,
    // A failed background write is shown like an unreadable store: the
    // workspace warns that changes may not be saved.
    error: error || writeFailed,
    resumeUnavailable: mode === "resume" && !storedDraft,
    templateWasUpdated,
  });
  snapshotCache = {
    read,
    templateId,
    templateSnapshot,
    templateBlocks,
    mode,
    requestedDocumentId,
    result,
  };
  return result;
}

/**
 * Saves a draft. It is in memory (and in every snapshot) at once, and in
 * localStorage shortly after; see the note above readStore. Returns false if
 * the store cannot be read or the last write to localStorage failed.
 */
export function saveDocumentDraft(draft: SavedDocumentDraft) {
  const { store, error } = readStore();
  if (error) return false;
  cache = { store: withDraft(store, draft), error: false };
  pendingDrafts.set(`${draft.templateId}\u0000${draft.documentId}`, draft);
  if (flushTimer !== undefined) window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(flushDrafts, FLUSH_DELAY_MS);
  notify();
  return !writeFailed;
}

/**
 * The "Save draft" button: saves a draft right away instead of a moment later,
 * and marks it so the Document Library lists it. Nothing is checked, so
 * unfinished work can be kept. Returns false if it could not be stored.
 */
export function saveDocumentDraftNow(draft: SavedDocumentDraft) {
  if (readStore().error) return false;
  saveDocumentDraft({ ...draft, savedAt: new Date().toISOString() });
  flushDrafts();
  return !writeFailed;
}

/** A draft the author saved with "Save draft", without its content blocks. */
export type SavedDraftSummary = {
  templateId: string;
  documentId: string;
  savedAt: string;
  values: Record<string, string>;
  /** The title of a document made without a template; undefined for the others. */
  oneOffTitle?: string;
};

/** Drafts saved with "Save draft", newest first, as a string snapshot for useSyncExternalStore. */
export function getSavedDraftsSnapshot() {
  const drafts = Object.values(readStore().store)
    .flatMap((item) => Object.values(item.documents))
    .flatMap((draft): SavedDraftSummary[] => {
      const { templateId, documentId, savedAt, values } = draft;
      if (typeof savedAt !== "string") return [];
      return [
        { templateId, documentId, savedAt, values, oneOffTitle: readOneOffDraft(draft)?.title },
      ];
    })
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return JSON.stringify(drafts);
}

/** True when drafts can't be read, or the last one could not be stored. */
export function getDocumentDraftsError() {
  return readStore().error || writeFailed;
}

/**
 * One document's draft: to edit a document made without a template, or read
 * before removing it so the removal can be undone. The same object is returned
 * until the draft changes.
 */
export function getDocumentDraft(templateId: string, documentId: string) {
  return readStore().store[templateId]?.documents[documentId];
}

/**
 * Puts back a draft that removeDocumentDraft took away, unchanged. Stored right
 * away: the removal already was, so leaving the page during the usual delay
 * would lose the draft. Returns false if it could not be stored.
 */
export function restoreDocumentDraft(draft: SavedDocumentDraft) {
  if (readStore().error) return false;
  saveDocumentDraft(draft);
  flushDrafts();
  return !writeFailed;
}

/** Removes one document's draft and keeps the template's others. Returns false if that could not be stored. */
export function removeDocumentDraft(templateId: string, documentId: string) {
  flushDrafts();
  const { store, error } = readStore();
  if (error) return false;
  const current = store[templateId];
  if (!current?.documents[documentId]) return true;
  const documents = { ...current.documents };
  delete documents[documentId];
  const remaining = Object.keys(documents);
  const next = { ...store };
  if (remaining.length === 0) {
    delete next[templateId];
  } else {
    next[templateId] = {
      latestDocumentId:
        current.latestDocumentId === documentId
          ? remaining[remaining.length - 1]
          : current.latestDocumentId,
      documents,
    };
  }
  try {
    writeCache(STORAGE_KEY, JSON.stringify(next));
    pendingDrafts.clear();
    writeFailed = false;
    cache = { store: next, error: false };
    notify();
    return true;
  } catch {
    return false;
  }
}

/** One template's saved drafts, read before removing them so the removal can be undone. */
export function getTemplateDocumentDrafts(templateId: string): TemplateDocumentDrafts | undefined {
  flushDrafts();
  return readStore().store[templateId];
}

/** Puts back drafts that removeDocumentDrafts took away. Returns false if they could not be stored. */
export function restoreDocumentDrafts(templateId: string, drafts: TemplateDocumentDrafts) {
  flushDrafts();
  const { store, error } = readStore();
  if (error) return false;
  try {
    const next = { ...store, [templateId]: drafts };
    writeCache(STORAGE_KEY, JSON.stringify(next));
    pendingDrafts.clear();
    writeFailed = false;
    cache = { store: next, error: false };
    notify();
    return true;
  } catch {
    return false;
  }
}

export function removeDocumentDrafts(templateId: string) {
  flushDrafts();
  const { store, error } = readStore();
  if (error || store[templateId] === undefined) return !error;
  try {
    // A copy: the cached store is shared with earlier snapshots.
    const next = { ...store };
    delete next[templateId];
    writeCache(STORAGE_KEY, JSON.stringify(next));
    // That wrote every pending draft too (and dropped this template's).
    pendingDrafts.clear();
    writeFailed = false;
    cache = { store: next, error: false };
    notify();
    return true;
  } catch {
    return false;
  }
}

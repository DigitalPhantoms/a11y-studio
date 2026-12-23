"use client";

import { useMemo, useSyncExternalStore, type SetStateAction } from "react";
import { getPremadeEntry } from "../lib/premade-templates";
import { isTemplate, normalizeTemplate } from "../lib/template-validation";
import {
  CACHE_KEYS,
  isCacheReady,
  onExternalChange,
  readCache,
  writeCache,
} from "../lib/platform/local-cache";
import type { Template } from "../types/template";

const STORAGE_KEY = CACHE_KEYS.library;

// Normalized like every stored template, so saving it doesn't change it.
export const starterTemplate: Template = normalizeTemplate({
  id: "starter-template",
  title: "A guide to {{topic}}",
  language: "en",
  logoEnabled: false,
  logo: undefined,
  blocks: [
    {
      id: "starter-intro",
      type: "paragraph",
      textContent:
        "Welcome, {{reader_name}}. Use this introduction to explain what readers will learn about {{topic}}.",
    },
    {
      id: "starter-section",
      type: "heading",
      headingLevel: "h2",
      textContent: "Getting started",
    },
    {
      id: "starter-details",
      type: "paragraph",
      textContent:
        "Add clear, useful information here. Replace the example text with content that helps your readers.",
    },
  ],
});

export type TemplateStore = {
  draft: Template;
  templates: Template[];
  storageError: boolean;
};

const initialStore: TemplateStore = {
  draft: starterTemplate,
  templates: [],
  storageError: false,
};
const serverSnapshot = JSON.stringify(initialStore);
// "Hydrated" means the browser copy has loaded, not just that React has.
const getHydratedSnapshot = isCacheReady;
const getServerHydratedSnapshot = () => false;
let memoryStore = initialStore;
const listeners = new Set<() => void>();

function loadStore(): TemplateStore {
  try {
    const raw = readCache(STORAGE_KEY);
    if (!raw) return memoryStore;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && "templates" in parsed && Array.isArray(parsed.templates)) {
      const draftCandidate = "draft" in parsed ? parsed.draft : undefined;
      const validTemplates = parsed.templates.filter(isTemplate);
      const droppedCount = parsed.templates.length - validTemplates.length;
      const draftIsValid = isTemplate(draftCandidate);
      // No draft at all is not damage: the sync engine leaves it out after the
      // account's data was deleted, and the builder starts over.
      const draftIsBroken = !draftIsValid && draftCandidate !== undefined;
      if (droppedCount > 0 || draftIsBroken) {
        console.warn("Some saved templates failed validation.", { droppedCount, draftIsValid });
      }
      return {
        draft: draftIsValid ? normalizeTemplate(draftCandidate) : starterTemplate,
        templates: validTemplates.map(normalizeTemplate),
        storageError: droppedCount > 0 || draftIsBroken,
      };
    }

    const legacy = readCache(CACHE_KEYS.legacyDraft);
    if (legacy) {
      const legacyTemplate: unknown = JSON.parse(legacy);
      if (isTemplate(legacyTemplate)) {
        const migrated = { ...initialStore, draft: normalizeTemplate(legacyTemplate) };
        writeStore(migrated);
        return migrated;
      }
    }
    return { ...memoryStore, storageError: true };
  } catch {
    return { ...memoryStore, storageError: true };
  }
}

/**
 * The library as last loaded, and its snapshot. Snapshots are read on every
 * render, and the stored library (images included) can run to megabytes, so
 * it is loaded again only after this tab writes it or another tab changes it
 * (the "storage" event). The store is shared: never mutate it.
 */
let storeCache: { store: TemplateStore; snapshot: string } | undefined;

if (typeof window !== "undefined") {
  // Added when this module loads, before any subscriber, so the cache is
  // dropped before subscribers read the new snapshot. Fires for other tabs
  // and for changes the sync engine pulls from a remote store.
  onExternalChange(STORAGE_KEY, () => {
    storeCache = undefined;
    try {
      // The saved library was cleared (wiped, or signed out): don't bring it back from memory.
      if (readCache(STORAGE_KEY) === null) memoryStore = initialStore;
    } catch {
      // Storage unavailable: memory is the only copy, so keep it.
    }
  });
}

function getStore() {
  if (!storeCache) {
    const store = loadStore();
    storeCache = { store, snapshot: JSON.stringify(store) };
  }
  return storeCache;
}

function readStore(): TemplateStore {
  return getStore().store;
}

function getSnapshot() {
  return getStore().snapshot;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const stopExternal = onExternalChange(STORAGE_KEY, listener);
  return () => {
    listeners.delete(listener);
    stopExternal();
  };
}

function writeStore(next: TemplateStore) {
  memoryStore = next;
  storeCache = undefined;
  try {
    writeCache(
      STORAGE_KEY,
      JSON.stringify({ draft: next.draft, templates: next.templates }),
    );
  } catch {
    memoryStore = { ...next, storageError: true };
  }
  listeners.forEach((listener) => listener());
}

function updateDraft(action: SetStateAction<Template>) {
  const current = readStore();
  const draft = typeof action === "function" ? action(current.draft) : action;
  writeStore({ ...current, draft, storageError: false });
}

export function saveTemplate(template: Template) {
  const current = readStore();
  const templates = current.templates.some((item) => item.id === template.id)
    ? current.templates.map((item) => (item.id === template.id ? template : item))
    : [template, ...current.templates];
  writeStore({ ...current, templates, storageError: false });
  return !memoryStore.storageError;
}

export function removeTemplate(id: string) {
  const current = readStore();
  writeStore({
    ...current,
    templates: current.templates.filter((template) => template.id !== id),
    storageError: false,
  });
}

/** Puts a removed template back at its old place in the list, so a removal can be undone. */
export function restoreTemplate(template: Template, index: number) {
  const current = readStore();
  const others = current.templates.filter((item) => item.id !== template.id);
  const at = Math.min(Math.max(index, 0), others.length);
  writeStore({
    ...current,
    templates: [...others.slice(0, at), template, ...others.slice(at)],
    storageError: false,
  });
  return !memoryStore.storageError;
}

/**
 * Finds a template by id: a premade template first, then the visitor's own
 * library. The workspace, the checker and the Document Library all use this, so
 * a premade template behaves like any other once it has been picked.
 */
export function findTemplate(templates: Template[], id: string | undefined) {
  if (!id) return undefined;
  return getPremadeEntry(id)?.template ?? templates.find((item) => item.id === id);
}

export function useTemplate() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => serverSnapshot);
  const isHydrated = useSyncExternalStore(
    subscribe,
    getHydratedSnapshot,
    getServerHydratedSnapshot,
  );
  const store = useMemo(() => JSON.parse(snapshot) as TemplateStore, [snapshot]);
  return {
    template: store.draft,
    setTemplate: updateDraft,
    templates: store.templates,
    storageError: store.storageError,
    isHydrated,
  };
}

export function useTemplateLibrary() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => serverSnapshot);
  return useMemo(() => JSON.parse(snapshot) as TemplateStore, [snapshot]);
}
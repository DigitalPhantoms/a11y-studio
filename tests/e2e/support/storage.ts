/**
 * Puts templates and document drafts straight into localStorage, the same
 * shape the app writes, so tests skip the editor clicks they are not about.
 * The app moves them into IndexedDB on the next page load (as it does for
 * work saved by earlier versions), so seed, then navigate.
 */
import type { Page } from "@playwright/test";
import type { DocumentAddition, Template } from "../../../app/types/template";

const LIBRARY_KEY = "a11y-studio-library-v1";
const DRAFTS_KEY = "a11y-studio-document-drafts-v1";

async function setStorage(page: Page, entries: Record<string, unknown>) {
  // Storage is per origin, so load a light page of the app first.
  if (!page.url().startsWith("http")) await page.goto("/about");
  await page.evaluate((items) => {
    for (const [key, value] of Object.entries(items)) {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  }, entries);
}

/** Sets the template builder draft (used by /preview and /template-builder). */
export async function seedBuilderDraft(page: Page, draft: Template, templates: Template[] = []) {
  await setStorage(page, { [LIBRARY_KEY]: { draft, templates } });
}

/**
 * Saves `template` in the library and a document draft for it, then returns
 * the ids the document workspace and the checker need.
 */
export async function seedDocument(
  page: Page,
  template: Template,
  options: { documentId?: string; values?: Record<string, string>; additions?: DocumentAddition[] } = {},
) {
  const documentId = options.documentId ?? `${template.id}-doc`;
  await setStorage(page, {
    [LIBRARY_KEY]: { draft: template, templates: [template] },
    [DRAFTS_KEY]: {
      [template.id]: {
        latestDocumentId: documentId,
        documents: {
          [documentId]: {
            templateId: template.id,
            documentId,
            templateSnapshot: JSON.stringify(template),
            blocks: template.blocks,
            additions: options.additions ?? [],
            values: options.values ?? {},
          },
        },
      },
    },
  });
  return {
    documentId,
    workspaceUrl: `/template-library/${encodeURIComponent(template.id)}?mode=resume&documentId=${encodeURIComponent(documentId)}`,
    checkerUrl: `/checker?templateId=${encodeURIComponent(template.id)}&documentId=${encodeURIComponent(documentId)}`,
  };
}

/**
 * Reads what the app saved under `key`: from IndexedDB (where the app keeps
 * work), or from localStorage if it is still there. Null if nothing is saved.
 */
export async function readStoredValue(page: Page, key: string): Promise<string | null> {
  return page.evaluate(async (name) => {
    const legacy = window.localStorage.getItem(name);
    if (legacy !== null) return legacy;
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      const open = indexedDB.open("a11y-studio", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("cache");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
    });
    if (!db) return null;
    const value = await new Promise<unknown>((resolve) => {
      const get = db.transaction("cache", "readonly").objectStore("cache").get(name);
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => resolve(null);
    });
    db.close();
    return typeof value === "string" ? value : null;
  }, key);
}

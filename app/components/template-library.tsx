"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { findTemplateSaveProblems, isTemplate, normalizeTemplate } from "../lib/template-validation";
import {
  getLatestDocumentIdsSnapshot,
  getTemplateDocumentDrafts,
  removeDocumentDrafts,
  restoreDocumentDrafts,
  subscribeDocumentDrafts,
} from "../lib/document-drafts";
import { compareText, matchesQuery } from "../lib/library-filter";
import UndoNotice, { type UndoAction } from "./undo-notice";
import { removeTemplate, restoreTemplate, saveTemplate, useTemplate, useTemplateLibrary } from "./use-template";
import { createStarterTemplate } from "./template-studio/modes";
import { ShareButton } from "./org/share-dialog";
import LibrarySearch from "./library-search";

const UNSET = "__unset__";

export default function TemplateLibrary() {
  const { templates, storageError } = useTemplateLibrary();
  const { setTemplate } = useTemplate();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<UndoAction>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [languageFilter, setLanguageFilter] = useState("all");
  const [sort, setSort] = useState("saved");

  const languageOptions = useMemo(
    () =>
      [...new Set(templates.map((template) => template.language))]
        .sort(compareText)
        .map((language) => ({
          value: language || UNSET,
          label: language || "Not set",
        })),
    [templates],
  );
  // If the last template in a language is removed, fall back to "all".
  const activeLanguage =
    languageFilter === "all" ||
    languageOptions.some((option) => option.value === languageFilter)
      ? languageFilter
      : "all";
  const visibleTemplates = useMemo(() => {
    const filtered = templates.filter(
      (template) =>
        (activeLanguage === "all" ||
          (template.language || UNSET) === activeLanguage) &&
        matchesQuery(query, [template.title, template.language]),
    );
    if (sort === "az") {
      return [...filtered].sort((a, b) => compareText(a.title, b.title));
    }
    if (sort === "za") {
      return [...filtered].sort((a, b) => compareText(b.title, a.title));
    }
    return filtered; // saved order: newest first
  }, [activeLanguage, query, sort, templates]);

  function clearFilters() {
    setQuery("");
    setLanguageFilter("all");
  }

  const getDocumentIdsSnapshot = useCallback(
    () => getLatestDocumentIdsSnapshot(templates.map((template) => template.id)),
    [templates],
  );
  const documentIdsSnapshot = useSyncExternalStore(
    subscribeDocumentDrafts,
    getDocumentIdsSnapshot,
    () => JSON.stringify({ documentIds: {}, error: false }),
  );
  const { documentIds: latestDocumentIds, error: documentDraftReadError } = useMemo(
    () => JSON.parse(documentIdsSnapshot) as {
      documentIds: Record<string, string>;
      error: boolean;
    },
    [documentIdsSnapshot],
  );

  useEffect(() => {
    const getOpenMenus = () =>
      document.querySelectorAll<HTMLDetailsElement>("details.dropdown[open]");

    function closeMenusOutside(target: EventTarget | null) {
      getOpenMenus().forEach((menu) => {
        if (!(target instanceof Node) || !menu.contains(target)) {
          menu.open = false;
        }
      });
    }

    const handlePointerDown = (event: PointerEvent) => closeMenusOutside(event.target);
    const handleFocusIn = (event: FocusEvent) => {
      // Safari doesn't focus a link when it is pressed with a mouse, so focus
      // falls back to the nearest focusable ancestor (the page's <main>).
      // That isn't leaving the menu; closing here would swallow the click.
      const target = event.target;
      getOpenMenus().forEach((menu) => {
        if (target instanceof Node && (menu.contains(target) || target.contains(menu))) return;
        menu.open = false;
      });
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      getOpenMenus().forEach((menu) => {
        const focusWasInside = menu.contains(document.activeElement);
        menu.open = false;
        // Return focus to the toggle so keyboard users don't lose their place
        if (focusWasInside) menu.querySelector("summary")?.focus();
      });
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  async function importFile(file?: File) {
    setMessage("");
    setUndo(undefined);
    setError("");
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const candidate =
        typeof parsed === "object" && parsed !== null && "template" in parsed
          ? parsed.template
          : parsed;
      if (!isTemplate(candidate)) {
        throw new Error("This file doesn’t look like an A11y Studio template JSON template file.");
      }
      const imported = {
        ...normalizeTemplate(candidate),
        id: window.crypto.randomUUID(),
      };
      if (!saveTemplate(imported)) {
        throw new Error("The template couldn’t be saved in this browser. Download a backup JSON template file.");
      }
      setUndo(undefined);
      setMessage(`“${imported.title}” was added to your Template Library.`);
      if (fileInput.current) fileInput.current.value = "";
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The template file could not be imported.");
    }
  }

  return (
    <main className="workspace-page" id="main-content" tabIndex={-1}>
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">YOUR LOCAL TEMPLATE LIBRARY</p>
          <h1>Template Library</h1>
          <p className="workspace-intro">Choose a reusable template, or import a template file you saved earlier.</p>
        </div>
        <div className="workspace-actions">
          <input
            accept="application/json,.json"
            aria-hidden="true"
            className="sr-only"
            id="template-import"
            onChange={(event) => void importFile(event.target.files?.[0])}
            ref={fileInput}
            tabIndex={-1}
            type="file"
          />
          <button className="button button-secondary" type="button" onClick={() => fileInput.current?.click()}>
            Import JSON template file
          </button>
          <Link className="button button-secondary" href="/template-builder">Resume current template</Link>
          <Link
            className="button button-primary"
            href="/template-builder"
            onClick={() =>
              setTemplate(createStarterTemplate())
            }
          >
            Build a new template <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>

      {storageError && (
        <p className="storage-alert" role="status">
          Browser storage is unavailable or the saved library could not be read. Import or download a JSON backup to keep your templates.
        </p>
      )}
      {documentDraftReadError && (
        <p className="storage-alert" role="status">
          Saved document drafts could not be read from this browser. You can still start a new document.
        </p>
      )}
      <UndoNotice message={message} undo={undo} />
      {error && <p className="storage-alert" role="alert">{error}</p>}

      {templates.length === 0 ? (
        <section className="empty-library">
          <span className="checker-empty-icon" aria-hidden="true">▤</span>
          <h2>No Saved Templates Yet</h2>
          <p>Build a reusable template and save it to your Template Library. You can also download a file as a backup.</p>
          <Link
            className="button button-primary"
            href="/template-builder"
            onClick={() =>
              setTemplate(createStarterTemplate())
            }
          >
            Create your first template <span aria-hidden="true">→</span>
          </Link>
        </section>
      ) : (
        <>
          <LibrarySearch
            filters={[
              {
                id: "language",
                label: "Language",
                allLabel: "All languages",
                value: activeLanguage,
                onChange: setLanguageFilter,
                options: languageOptions,
              },
            ]}
            noun="template"
            onClear={clearFilters}
            onQueryChange={setQuery}
            query={query}
            resultCount={visibleTemplates.length}
            searchHint="Searches template titles and language codes."
            searchLabel="Search templates"
            sort={{
              value: sort,
              onChange: setSort,
              options: [
                { value: "saved", label: "Recently saved" },
                { value: "az", label: "Title A to Z" },
                { value: "za", label: "Title Z to A" },
              ],
            }}
            totalCount={templates.length}
          />

          {visibleTemplates.length === 0 ? (
            <section className="empty-library">
              <span className="checker-empty-icon" aria-hidden="true">▤</span>
              <h2>No Templates Match</h2>
              <p>Try different words, or clear your search and filters.</p>
              <button className="button button-secondary" onClick={clearFilters} type="button">
                Clear search and filters
              </button>
            </section>
          ) : (
            <section className="template-grid" aria-label="Saved templates">
              {visibleTemplates.map((template) => {
                const toFix = findTemplateSaveProblems(template).length;
                return (
                <article className="template-card" key={template.id}>
                  <div className="template-card-top">
                    <span className="template-card-icon" aria-hidden="true">▤</span>
                    <span className="template-language">Language: {template.language || "not set"}</span>
                  </div>
                  <h2>{template.title || "Untitled template"}</h2>
                  <p>{template.blocks.length} content {template.blocks.length === 1 ? "block" : "blocks"} · Fill in its fields to create a document.</p>
                  {toFix > 0 && (
                    <p className="template-card-status">
                      <strong>Unfinished:</strong> {toFix} {toFix === 1 ? "thing" : "things"} to fix before a PDF can be downloaded.
                    </p>
                  )}
                  <div className="template-card-actions">
                    <div className="template-card-primary-actions">
                      <details className="dropdown">
                        <summary className="button button-primary button-small">
                          Use template <span aria-hidden="true">⌄</span>
                        </summary>
                        <div className="template-use-options">
                          <button
                            onClick={() => router.push(
                              `/template-library/${encodeURIComponent(template.id)}?mode=new&documentId=${window.crypto.randomUUID()}`,
                            )}
                            type="button"
                          >
                            Use on a new document
                          </button>
                          {latestDocumentIds[template.id] ? (
                            <Link
                              href={`/template-library/${encodeURIComponent(template.id)}?mode=resume&documentId=${encodeURIComponent(latestDocumentIds[template.id])}`}
                            >
                              Resume previous document
                            </Link>
                          ) : (
                            <button disabled type="button">
                              Resume previous document · no saved draft
                            </button>
                          )}
                          <Link href={`/template-library/${encodeURIComponent(template.id)}/bulk`}>
                            Generate many from a spreadsheet
                          </Link>
                        </div>
                      </details>
                      <Link
                        className="button button-secondary button-small"
                        href="/template-builder"
                        onClick={() => setTemplate(template)}
                      >
                        Edit template
                      </Link>
                      <ShareButton kind="template" recordId={template.id} title={template.title} />
                    </div>
                    <button
                      aria-label={`Remove ${template.title || "untitled template"}`}
                      className="remove-template-button"
                      onClick={() => {
                        const index = templates.findIndex((item) => item.id === template.id);
                        const drafts = getTemplateDocumentDrafts(template.id);
                        const name = template.title || "untitled template";
                        removeTemplate(template.id);
                        const draftsRemoved = removeDocumentDrafts(template.id);
                        setMessage(`“${name}” removed from this browser. Select Undo to put it back.`);
                        setError("");
                        setUndo({
                          label: `Undo removing ${name}`,
                          run: () => {
                            const restored =
                              restoreTemplate(template, index) &&
                              (!drafts || restoreDocumentDrafts(template.id, drafts));
                            setUndo(undefined);
                            if (restored) {
                              setMessage(`“${name}” and its document drafts are back in your Template Library.`);
                            } else {
                              setMessage("");
                              setError(`“${name}” couldn’t be put back in this browser’s storage. Import its JSON file to restore it.`);
                            }
                          },
                        });
                        if (!draftsRemoved) {
                          setError("The template was removed, but its saved document drafts could not be cleared from this browser.");
                        }
                      }}
                      type="button"
                    >
                      Remove
                    </button>
                  </div>
                </article>
                );
              })}
            </section>
          )}
        </>
      )}
      <p className="library-storage-note">
        Templates in this list are stored in this browser only. Download each JSON template file and keep it somewhere safe to move or reuse it on another device.
      </p>
    </main>
  );
}

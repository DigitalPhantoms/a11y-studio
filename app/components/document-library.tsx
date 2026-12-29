"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  getDocumentDraft,
  getSavedDraftsSnapshot,
  removeDocumentDraft,
  restoreDocumentDraft,
  subscribeDocumentDrafts,
  type SavedDraftSummary,
} from "../lib/document-drafts";
import { compareText, matchesQuery } from "../lib/library-filter";
import {
  createDocumentHref,
  draftKeyOf,
  NO_TEMPLATE_ID,
  NO_TEMPLATE_LABEL,
} from "../lib/one-off-documents";
import { isPremadeTemplateId } from "../lib/premade-templates";
import { richTextPlainText } from "../lib/rich-text";
import { downloadTextFile, fillTemplate, safeFilename } from "../lib/template-output";
import {
  parseImportedDocument,
  removeSavedDocument,
  restoreSavedDocument,
  saveDocument,
  serializeSavedDocument,
  type SavedDocument,
} from "../lib/saved-documents";
import LibrarySearch from "./library-search";
import { ShareButton } from "./org/share-dialog";
import UndoNotice, { type UndoAction } from "./undo-notice";
import { useSavedDocuments } from "./use-saved-documents";
import { findTemplate, useTemplateLibrary } from "./use-template";

const UNSET = "__unset__";

function formatDate(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "unknown date"
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const resumeHref = (templateId: string, documentId: string) =>
  `/template-library/${encodeURIComponent(templateId)}?mode=resume&documentId=${encodeURIComponent(documentId)}`;

export default function DocumentLibrary() {
  const { documents, error: readError } = useSavedDocuments();
  const { templates } = useTemplateLibrary();
  const draftsSnapshot = useSyncExternalStore(
    subscribeDocumentDrafts,
    getSavedDraftsSnapshot,
    () => "[]",
  );
  // A document that was already downloaded has its own card, with "Edit again".
  const unfinished = useMemo(() => {
    const finishedIds = new Set(documents.map((item) => item.id));
    return (JSON.parse(draftsSnapshot) as SavedDraftSummary[]).flatMap((draft) => {
      if (finishedIds.has(draft.documentId)) return [];
      if (draft.oneOffTitle !== undefined) {
        return [
          {
            ...draft,
            origin: NO_TEMPLATE_LABEL,
            href: createDocumentHref(draft.documentId),
            title: draft.oneOffTitle || "Untitled document",
          },
        ];
      }
      const template = findTemplate(templates, draft.templateId);
      if (!template) return [];
      return [
        {
          ...draft,
          origin: `From template “${template.title || "Untitled template"}”`,
          href: resumeHref(draft.templateId, draft.documentId),
          title: fillTemplate({ ...template, blocks: [] }, draft.values).title || "Untitled document",
        },
      ];
    });
  }, [documents, draftsSnapshot, templates]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<UndoAction>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [templateFilter, setTemplateFilter] = useState("all");
  const [languageFilter, setLanguageFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState("newest");

  // "Edit again" is offered when the source template still exists: one of the
  // visitor's own, or a premade one (those are always available). A document
  // made without a template needs only its own copy.
  const templateIds = new Set(templates.map((template) => template.id));
  const canEditAgain = (templateId: string) =>
    templateId === NO_TEMPLATE_ID ||
    templateIds.has(templateId) ||
    isPremadeTemplateId(templateId);

  const templateOptions = useMemo(() => {
    const labels = new Map<string, string>();
    for (const item of documents) {
      if (!labels.has(item.templateId)) {
        labels.set(
          item.templateId,
          item.templateId === NO_TEMPLATE_ID
            ? "No template"
            : item.templateTitle || "Untitled template",
        );
      }
    }
    return [...labels]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => compareText(a.label, b.label));
  }, [documents]);
  const languageOptions = useMemo(
    () =>
      [...new Set(documents.map((item) => item.language))]
        .sort(compareText)
        .map((language) => ({
          value: language || UNSET,
          label: language || "Not set",
        })),
    [documents],
  );
  // If the last matching document is removed, fall back to "all".
  const activeTemplate =
    templateFilter === "all" ||
    templateOptions.some((option) => option.value === templateFilter)
      ? templateFilter
      : "all";
  const activeLanguage =
    languageFilter === "all" ||
    languageOptions.some((option) => option.value === languageFilter)
      ? languageFilter
      : "all";

  const visibleDocuments = useMemo(() => {
    // Whole days in the visitor's local time zone, both ends inclusive.
    const rangeStart = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const rangeEnd = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    const filtered = documents.filter((item) => {
      const saved = new Date(item.updatedAt).getTime();
      return (
        (rangeStart === null || saved >= rangeStart) &&
        (rangeEnd === null || saved <= rangeEnd)
      );
    }).filter(
      (item) =>
        (activeTemplate === "all" || item.templateId === activeTemplate) &&
        (activeLanguage === "all" || (item.language || UNSET) === activeLanguage) &&
        matchesQuery(query, [
          item.title,
          item.templateTitle,
          item.language,
          // Also search what was typed into the placeholders (case numbers, names…).
          ...Object.values(item.values).map(richTextPlainText),
        ]),
    );
    const sorted = [...filtered];
    if (sort === "oldest") {
      sorted.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    } else if (sort === "az") {
      sorted.sort((a, b) => compareText(a.title, b.title));
    } else if (sort === "za") {
      sorted.sort((a, b) => compareText(b.title, a.title));
    } else {
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return sorted;
  }, [activeLanguage, activeTemplate, dateFrom, dateTo, documents, query, sort]);

  function clearFilters() {
    setQuery("");
    setTemplateFilter("all");
    setLanguageFilter("all");
    setDateFrom("");
    setDateTo("");
  }

  async function importFile(file?: File) {
    setMessage("");
    setUndo(undefined);
    setError("");
    if (!file) return;
    try {
      const imported = parseImportedDocument(JSON.parse(await file.text()));
      if (!imported) {
        throw new Error(
          "This file doesn’t look like an A11y Studio document JSON file.",
        );
      }
      // Keep the original id so importing the same file twice updates the
      // existing entry instead of creating a duplicate.
      const { createdAt: _createdAt, updatedAt: _updatedAt, ...input } = imported;
      if (!saveDocument(input)) {
        throw new Error(
          "The document couldn’t be saved in this browser. Keep the JSON file as a backup.",
        );
      }
      setUndo(undefined);
      setMessage(`“${imported.title || "Untitled document"}” was added to your Document Library.`);
      if (fileInput.current) fileInput.current.value = "";
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The document file could not be imported.",
      );
    }
  }

  function downloadJson(savedDocument: SavedDocument) {
    downloadTextFile(
      safeFilename(savedDocument.title, "json"),
      serializeSavedDocument(savedDocument),
      "application/json;charset=utf-8",
    );
    setError("");
    setUndo(undefined);
    setMessage(`JSON file for “${savedDocument.title || "Untitled document"}” downloaded.`);
  }

  function removeUnfinished({ templateId, documentId, title }: (typeof unfinished)[number]) {
    const draft = getDocumentDraft(templateId, documentId);
    if (!draft || !removeDocumentDraft(templateId, documentId)) {
      setMessage("");
      setUndo(undefined);
      setError("The draft couldn’t be removed from this browser’s storage.");
      return;
    }
    setError("");
    setMessage(`“${title}” removed from this browser. Select Undo to put it back.`);
    setUndo({
      label: `Undo removing ${title}`,
      run: () => {
        setUndo(undefined);
        if (restoreDocumentDraft(draft)) {
          setMessage(`“${title}” is back in your unfinished documents.`);
        } else {
          setMessage("");
          setError(`“${title}” couldn’t be put back in this browser’s storage.`);
        }
      },
    });
  }

  function remove(savedDocument: SavedDocument) {
    const index = documents.findIndex((item) => item.id === savedDocument.id);
    const name = savedDocument.title || "Untitled document";
    // Its draft goes too, or the document would come back as an unfinished one.
    const draft = getDocumentDraft(draftKeyOf(savedDocument), savedDocument.id);
    if (!removeSavedDocument(savedDocument.id)) {
      setMessage("");
      setUndo(undefined);
      setError("The document couldn’t be removed from this browser’s storage.");
      return;
    }
    const draftRemoved = removeDocumentDraft(draftKeyOf(savedDocument), savedDocument.id);
    setError(
      draftRemoved
        ? ""
        : "The document was removed, but its saved draft could not be cleared from this browser.",
    );
    setMessage(`“${name}” removed from this browser. Select Undo to put it back.`);
    setUndo({
      label: `Undo removing ${name}`,
      run: () => {
        setUndo(undefined);
        const draftRestored = !draft || restoreDocumentDraft(draft);
        if (restoreSavedDocument(savedDocument, index) && draftRestored) {
          setMessage(`“${name}” is back in your Document Library.`);
        } else {
          setMessage("");
          setError(`“${name}” couldn’t be put back in this browser’s storage. Import its JSON file to restore it.`);
        }
      },
    });
  }

  return (
    <main className="workspace-page" id="main-content" tabIndex={-1}>
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">YOUR LOCAL DOCUMENT LIBRARY</p>
          <h1>Document Library</h1>
          <p className="workspace-intro">
            Documents you haven’t finished, documents you downloaded as PDFs, and document files you imported.
          </p>
        </div>
        <div className="workspace-actions">
          <input
            accept="application/json,.json"
            aria-hidden="true"
            className="sr-only"
            id="document-import"
            onChange={(event) => void importFile(event.target.files?.[0])}
            ref={fileInput}
            tabIndex={-1}
            type="file"
          />
          <button
            className="button button-secondary"
            type="button"
            onClick={() => fileInput.current?.click()}
          >
            Import JSON document file
          </button>
          <Link className="button button-secondary" href="/template-library">
            Choose a template
          </Link>
          <Link className="button button-primary" href="/create-document">
            Create a document <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>

      {readError && (
        <p className="storage-alert" role="status">
          Browser storage is unavailable or some saved documents could not be read. Import a JSON backup to restore them.
        </p>
      )}
      <UndoNotice message={message} undo={undo} />
      {error && <p className="storage-alert" role="alert">{error}</p>}

      {unfinished.length > 0 && (
        <section aria-labelledby="unfinished-title" className="unfinished-documents">
          <h2 id="unfinished-title">Unfinished Documents</h2>
          <p className="field-hint">
            Drafts you saved, and documents you started without a template. The PDF can be downloaded once every check passes.
          </p>
          <div className="template-grid">
            {unfinished.map((draft) => (
              <article className="template-card" key={draft.documentId}>
                <h3>{draft.title}</h3>
                <p>
                  {draft.origin} · Draft saved {formatDate(draft.savedAt)}
                </p>
                <div className="template-card-actions">
                  <Link
                    aria-label={`Continue editing ${draft.title}`}
                    className="button button-primary button-small"
                    href={draft.href}
                  >
                    Continue editing
                  </Link>
                  <button
                    aria-label={`Remove draft ${draft.title}`}
                    className="remove-template-button"
                    onClick={() => removeUnfinished(draft)}
                    type="button"
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {documents.length === 0 ? unfinished.length === 0 && (
        <section className="empty-library">
          <span className="checker-empty-icon" aria-hidden="true">▤</span>
          <h2>No Saved Documents Yet</h2>
          <p>
            Documents appear here when you start one without a template, select Save draft, or download a PDF. You can also import a document JSON file.
          </p>
          <Link className="button button-primary" href="/create-document">
            Create your first document <span aria-hidden="true">→</span>
          </Link>
        </section>
      ) : (
        <>
          <LibrarySearch
            filters={[
              {
                id: "template",
                label: "Template",
                allLabel: "All templates",
                value: activeTemplate,
                onChange: setTemplateFilter,
                options: templateOptions,
              },
              {
                id: "language",
                label: "Language",
                allLabel: "All languages",
                value: activeLanguage,
                onChange: setLanguageFilter,
                options: languageOptions,
              },
            ]}
            dateRange={{
              label: "Date saved",
              fromLabel: "Saved from",
              toLabel: "Saved to",
              from: dateFrom,
              to: dateTo,
              onFromChange: setDateFrom,
              onToChange: setDateTo,
            }}
            noun="document"
            onClear={clearFilters}
            onQueryChange={setQuery}
            query={query}
            resultCount={visibleDocuments.length}
            searchHint="Searches document titles, template names and the details you filled in."
            searchLabel="Search documents"
            sort={{
              value: sort,
              onChange: setSort,
              options: [
                { value: "newest", label: "Newest first" },
                { value: "oldest", label: "Oldest first" },
                { value: "az", label: "Title A to Z" },
                { value: "za", label: "Title Z to A" },
              ],
            }}
            totalCount={documents.length}
          />

          {visibleDocuments.length === 0 ? (
            <section className="empty-library">
              <span className="checker-empty-icon" aria-hidden="true">▤</span>
              <h2>No Documents Match</h2>
              <p>Try different words, or clear your search and filters.</p>
              <button className="button button-secondary" onClick={clearFilters} type="button">
                Clear search and filters
              </button>
            </section>
          ) : (
            <section className="template-grid" aria-label="Saved documents">
              {visibleDocuments.map((savedDocument) => (
                <article className="template-card" key={savedDocument.id}>
                  <div className="template-card-top">
                    <span className="template-card-icon" aria-hidden="true">▤</span>
                    <span className="template-language">
                      Language: {savedDocument.language || "not set"}
                    </span>
                  </div>
                  <h2>{savedDocument.title || "Untitled document"}</h2>
                  <p>
                    {savedDocument.templateId === NO_TEMPLATE_ID
                      ? NO_TEMPLATE_LABEL
                      : `From template “${savedDocument.templateTitle || "Untitled template"}”`}{" "}
                    · Saved{" "}
                    {formatDate(savedDocument.updatedAt)}
                  </p>
                  <div className="template-card-actions">
                    <div className="template-card-primary-actions">
                      {canEditAgain(savedDocument.templateId) && (
                        <Link
                          className="button button-primary button-small"
                          href={
                            savedDocument.templateId === NO_TEMPLATE_ID
                              ? createDocumentHref(savedDocument.id)
                              : resumeHref(savedDocument.templateId, savedDocument.id)
                          }
                        >
                          Edit again
                        </Link>
                      )}
                      <button
                        className="button button-secondary button-small"
                        onClick={() => downloadJson(savedDocument)}
                        type="button"
                      >
                        Download JSON <span aria-hidden="true">↓</span>
                      </button>
                      <ShareButton kind="document" recordId={savedDocument.id} title={savedDocument.title} />
                    </div>
                    <button
                      aria-label={`Remove ${savedDocument.title || "untitled document"}`}
                      className="remove-template-button"
                      onClick={() => remove(savedDocument)}
                      type="button"
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </section>
          )}
        </>
      )}
      <p className="library-storage-note">
        Documents in this list are stored in this browser only. Download each JSON file and keep it somewhere safe to move or reuse it on another device.
      </p>
    </main>
  );
}

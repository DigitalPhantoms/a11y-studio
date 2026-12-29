"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { fillTemplate, getTemplateFields } from "../lib/template-output";
import {
  getDocumentDraftSnapshot,
  saveDocumentDraft,
  saveDocumentDraftNow,
  subscribeDocumentDrafts,
} from "../lib/document-drafts";
import { richTextPlainText } from "../lib/rich-text";
import { findTemplateSaveProblems, type TemplateSaveProblem } from "../lib/template-validation";
import { composeDocumentBlocks, splitDocumentBlocks } from "../lib/document-blocks";
import type { SavedDocumentDraft, Template, TemplateBlock } from "../types/template";
import DocumentContentEditor from "./document-content-editor";
import DocumentPreview from "./document-preview";
import { focusBlockWhenReady } from "./template-studio/block-focus";
import { HistoryButtons, useAnnouncement, useEditHistory } from "./template-studio/edit-history";
import { RichTextEditor } from "./template-studio/blocks/rich-text";
import WorkspaceTabs from "./template-studio/workspace-tabs";
import { getPremadeEntry, PREMADE_PAGES } from "../lib/premade-templates";
import { findTemplate, useTemplate, useTemplateLibrary } from "./use-template";
import TemplateProblemsAlert from "./template-problems-alert";

type DocumentTab = "fields" | "content";

type DraftSnapshot = {
  documentId: string;
  draft: SavedDocumentDraft | null;
  error: boolean;
  resumeUnavailable: boolean;
  templateWasUpdated: boolean;
};

/**
 * The "Check & export" step. The checker is given the same two ids this page
 * uses. If your checker route is different, change it here (one place).
 */
const checkerHref = (templateId: string, documentId: string) =>
  `/checker?templateId=${encodeURIComponent(templateId)}&documentId=${encodeURIComponent(documentId)}`;

/** What undo and redo go back to: the document's blocks and its filled-in values. */
type DocumentState = Template & { values: Record<string, string> };

/**
 * One placeholder field. Memoized with a stable onChange, so typing in one
 * field does not re-render the rich text editors of all the others.
 */
const PlaceholderField = memo(function PlaceholderField({
  fieldKey,
  label,
  value,
  onChange,
  onFocus,
}: {
  fieldKey: string;
  label: string;
  value: string;
  onChange: (key: string, value: string) => void;
  onFocus: (key: string) => void;
}) {
  return (
    <div className="placeholder-field" onFocus={() => onFocus(fieldKey)}>
      <label className="field-label" htmlFor={`field-${fieldKey}`} id={`field-${fieldKey}-label`}>
        {label}
      </label>
      <RichTextEditor
        id={`field-${fieldKey}`}
        value={value}
        onChange={(next) => onChange(fieldKey, next)}
        placeholder={`Enter ${label.toLowerCase()}`}
        collapsibleToolbar
      />
    </div>
  );
});

export default function TemplateUseWorkspace({
  templateId,
  mode,
  documentId,
}: {
  templateId: string;
  mode: "new" | "resume";
  documentId?: string;
}) {
  const router = useRouter();
  const { isHydrated } = useTemplate();
  const { templates, storageError } = useTemplateLibrary();
  const template = findTemplate(templates, templateId);
  const templateSnapshot = template ? JSON.stringify(template) : "";
  const templateBlocks = template?.blocks;
  // A premade template sends the visitor back to its own category page.
  const premadeEntry = getPremadeEntry(templateId);
  const libraryHref = premadeEntry
    ? PREMADE_PAGES[premadeEntry.category].href
    : "/template-library";
  const libraryLabel = premadeEntry
    ? PREMADE_PAGES[premadeEntry.category].title
    : "Template Library";

  const getDraftSnapshot = useCallback(
    () =>
      getDocumentDraftSnapshot(
        templateId,
        templateSnapshot,
        templateBlocks ?? [],
        mode,
        documentId,
      ),
    [documentId, mode, templateBlocks, templateId, templateSnapshot],
  );
  const draftSnapshot = useSyncExternalStore(
    subscribeDocumentDrafts,
    getDraftSnapshot,
    () =>
      JSON.stringify({
        documentId: documentId ?? "",
        draft: null,
        error: false,
        resumeUnavailable: false,
        templateWasUpdated: false,
      } satisfies DraftSnapshot),
  );
  const state = useMemo(
    () => JSON.parse(draftSnapshot) as DraftSnapshot,
    [draftSnapshot],
  );
  const draft = state.draft;

  const [saveFailed, setSaveFailed] = useState(false);
  // Confirms "Save draft". It goes away with the next edit.
  const [savedNotice, setSavedNotice] = useState("");
  // Null until the visitor picks one: the fields, or the content when there are none.
  const [chosenTab, setChosenTab] = useState<DocumentTab | null>(null);
  const [openBlock, setOpenBlock] = useState<{ id: string | null }>();
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [tableDialogId, setTableDialogId] = useState<string | null>(null);
  const blockElements = useRef(new Map<string, HTMLElement>());
  // Which "Check & export" button last found problems, so the alert shows
  // beside it. Null until one is pressed with something to fix.
  const [problemsShownAt, setProblemsShownAt] = useState<
    "top" | "bottom" | null
  >(null);

  // A new document opened without an id gets one, so drafts never collide.
  const needsDocumentId = mode === "new" && !documentId;
  useEffect(() => {
    if (!needsDocumentId) return;
    router.replace(
      `/template-library/${encodeURIComponent(templateId)}?mode=new&documentId=${window.crypto.randomUUID()}`,
    );
  }, [needsDocumentId, router, templateId]);

  const documentTemplate = useMemo<Template | null>(
    () =>
      template && draft ? { ...template, blocks: composeDocumentBlocks(draft) } : null,
    [template, draft],
  );
  const fields = useMemo(
    () => (documentTemplate ? getTemplateFields(documentTemplate) : []),
    [documentTemplate],
  );
  // Which fields each block uses, to tie a field to its place in the preview.
  const blockFields = useMemo(
    () =>
      (documentTemplate?.blocks ?? []).map((block) => ({
        id: block.id,
        keys: getTemplateFields({ id: "", title: "", language: "", blocks: [block] }).map(
          (field) => field.key,
        ),
      })),
    [documentTemplate],
  );
  const completedTemplate = useMemo(
    () =>
      documentTemplate && draft
        ? fillTemplate(documentTemplate, draft.values)
        : null,
    [documentTemplate, draft],
  );
  // Checked on the filled-in document, so alt text or labels that come from a
  // placeholder count once they are filled in. Memoized: the page also
  // re-renders as the preview follows the block being edited.
  const problems = useMemo(
    () =>
      completedTemplate
        ? findTemplateSaveProblems(completedTemplate, {
            idPrefix: "document-",
            logoEditable: false,
          })
        : [],
    [completedTemplate],
  );
  const completeCount = useMemo(
    () =>
      draft
        ? fields.filter((field) =>
            richTextPlainText(draft.values[field.key] ?? ""),
          ).length
        : 0,
    [draft, fields],
  );

  const { announcement, announce } = useAnnouncement();
  const documentState = useMemo<DocumentState | null>(
    () => (documentTemplate && draft ? { ...documentTemplate, values: draft.values } : null),
    [documentTemplate, draft],
  );
  const history = useEditHistory({
    subject: "document",
    current: documentState,
    onRestore: storeDocument,
    announce,
  });

  // The document as last saved. Kept up to date between renders too, so two
  // edits in a row never start from the same copy.
  const latestDocument = useRef(documentState);
  useLayoutEffect(() => {
    latestDocument.current = documentState;
  });

  function storeDocument(next: DocumentState) {
    if (!draft || !templateBlocks) return;
    latestDocument.current = next;
    setSavedNotice("");
    setSaveFailed(
      !saveDocumentDraft({
        ...draft,
        ...splitDocumentBlocks(next.blocks, templateBlocks),
        values: next.values,
      }),
    );
  }

  function editDocument(update: (current: DocumentState) => DocumentState) {
    const current = latestDocument.current;
    if (!current) return;
    const next = update(current);
    history.record(current, next);
    storeDocument(next);
  }

  function updateBlocks(update: (blocks: TemplateBlock[]) => TemplateBlock[]) {
    editDocument((current) => ({ ...current, blocks: update(current.blocks) }));
  }

  /** Keeps the document as it is, finished or not. Exporting still needs every check to pass. */
  function saveDraftNow() {
    if (!draft) return;
    const saved = saveDocumentDraftNow(draft);
    setSaveFailed(!saved);
    // The time makes each save a new message, so screen readers announce it.
    setSavedNotice(
      saved
        ? `Draft saved at ${new Date().toLocaleTimeString()}. Open it again from your Document Library.`
        : "",
    );
  }

  // Fields call this through a ref to the latest edit function, so it keeps its
  // identity and the memoized fields that did not change skip rendering.
  const latestEdit = useRef(editDocument);
  useLayoutEffect(() => {
    latestEdit.current = editDocument;
  });
  const setFieldValue = useCallback((key: string, value: string) => {
    latestEdit.current((current) => ({
      ...current,
      values: { ...current.values, [key]: value },
    }));
  }, []);

  function startNewDocument() {
    router.push(
      `/template-library/${encodeURIComponent(templateId)}?mode=new&documentId=${window.crypto.randomUUID()}`,
    );
  }

  if (!isHydrated || needsDocumentId) {
    return (
      <main className="workspace-page" id="main-content" tabIndex={-1}>
        <p className="workspace-intro" role="status">
          Loading your template…
        </p>
      </main>
    );
  }

  if (!template) {
    return (
      <main className="workspace-page" id="main-content" tabIndex={-1}>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">USE A TEMPLATE</p>
            <h1>Template Not Found</h1>
            <p className="workspace-intro">
              This template is not in your current browser library. Import its
              JSON template file to continue.
            </p>
          </div>
          <Link className="button button-primary" href="/template-library">
            Go to Template Library <span aria-hidden="true">→</span>
          </Link>
        </div>
        {storageError && (
          <p className="storage-alert" role="status">
            Saved template data couldn’t be read from this browser.
          </p>
        )}
      </main>
    );
  }

  if (!draft || state.resumeUnavailable || !completedTemplate) {
    return (
      <main className="workspace-page" id="main-content" tabIndex={-1}>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">USE A TEMPLATE</p>
            <h1>Document Draft Not Found</h1>
            <p className="workspace-intro">
              There is no saved draft for this document in this browser. You can
              start a new document from “{template.title || "Untitled template"}”.
            </p>
          </div>
          <div className="workspace-actions">
            <button
              className="button button-primary"
              onClick={startNewDocument}
              type="button"
            >
              Start a new document <span aria-hidden="true">→</span>
            </button>
            <Link className="button button-secondary" href={libraryHref}>
              {libraryLabel}
            </Link>
          </div>
        </div>
        {state.error && (
          <p className="storage-alert" role="status">
            Saved document data couldn’t be read from this browser.
          </p>
        )}
      </main>
    );
  }

  // Once shown, the problem list keeps up as fields are fixed and disappears
  // when nothing is left.
  const shownProblems = problemsShownAt ? problems : [];
  const stopIfProblems =
    (at: "top" | "bottom") => (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (problems.length === 0) return;
      event.preventDefault();
      setProblemsShownAt(at);
    };
  const problemsAction = "checking and exporting this document";

  const blocks = documentTemplate?.blocks ?? [];
  const tab = chosenTab ?? (fields.length > 0 ? "fields" : "content");
  const openBlockId = openBlock ? openBlock.id : (blocks[0]?.id ?? null);
  // The preview follows the field being filled in, or the block being edited.
  const previewBlockId =
    tab === "content"
      ? openBlockId
      : blockFields.find(({ keys }) => focusedField !== null && keys.includes(focusedField))?.id;

  /** Opens a block, whichever tab is showing, and moves focus into it. */
  function goToBlock(id: string) {
    setChosenTab("content");
    setOpenBlock({ id });
    focusBlockWhenReady(blockElements, id);
  }

  /**
   * A block picked in the preview. While filling in, one that holds a field goes
   * to that field; any other opens for editing.
   */
  function editFromPreview(id: string) {
    const block = blocks.find((item) => item.id === id);
    if (!block) return;
    const fieldKey = blockFields.find((item) => item.id === id)?.keys[0];
    const field = fieldKey ? document.getElementById(`field-${fieldKey}`) : null;
    if (tab === "fields" && field) {
      field.scrollIntoView({ block: "center" });
      field.focus({ preventScroll: true });
    } else if (block.type === "table" && block.tableData) {
      setChosenTab("content");
      setOpenBlock({ id });
      setTableDialogId(id);
    } else {
      goToBlock(id);
    }
  }

  function revealProblem(problem: TemplateSaveProblem) {
    const block = blocks.find((item) => problem.fieldId?.endsWith(item.id));
    if (!block) return;
    setChosenTab("content");
    setOpenBlock({ id: block.id });
  }

  const fieldsPanel = (
    <>
      <div className="panel-heading">
        <h2>Fill In Your Details</h2>
        <span aria-live="polite" className="panel-count">
          {fields.length === 0 ? "No fields" : `${completeCount} of ${fields.length} complete`}
        </span>
      </div>
      {fields.length === 0 ? (
        <p className="placeholder-help">
          This document has nothing to fill in. Use Edit Content to change its blocks.
        </p>
      ) : (
        fields.map((field) => (
          <PlaceholderField
            fieldKey={field.key}
            key={field.key}
            label={field.label}
            onChange={setFieldValue}
            onFocus={setFocusedField}
            value={draft.values[field.key] ?? ""}
          />
        ))
      )}
      <div className="fields-next-step">
        <Link
          className="button button-primary button-small"
          href={checkerHref(template.id, draft.documentId)}
          onClick={stopIfProblems("bottom")}
        >
          Check &amp; export <span aria-hidden="true">→</span>
        </Link>
        <p className="field-hint">Next: review the accessibility checks and download your PDF.</p>
      </div>
      {problemsShownAt === "bottom" && (
        <TemplateProblemsAlert
          action={problemsAction}
          onReveal={revealProblem}
          problems={shownProblems}
        />
      )}
    </>
  );

  return (
    <main className="workspace-page workspace-editor" id="main-content" tabIndex={-1}>
      <div className="workspace-bar">
        <div className="workspace-bar-row">
          <div className="workspace-bar-title">
            <h1>Fill In Your Template</h1>
            <span className="workspace-bar-subtitle">
              From “{template.title || "Untitled template"}”
            </span>
            <span className="save-indicator">
              <span />{" "}
              {saveFailed || state.error
                ? "Changes may not be saved"
                : "Autosaved in this browser"}
            </span>
          </div>
          <div className="workspace-actions">
            <Link className="button button-quiet button-small" href={libraryHref}>
              Back to {libraryLabel}
            </Link>
            <HistoryButtons
              canRedo={history.canRedo}
              canUndo={history.canUndo}
              onStep={history.step}
            />
            <button
              className="button button-secondary button-small"
              onClick={saveDraftNow}
              type="button"
            >
              Save draft
            </button>
            <Link
              className="button button-primary button-small"
              href={checkerHref(template.id, draft.documentId)}
              onClick={stopIfProblems("top")}
            >
              Check &amp; export <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
        <div className="workspace-bar-messages">
          {problemsShownAt === "top" && (
            <TemplateProblemsAlert
              action={problemsAction}
              onReveal={revealProblem}
              problems={shownProblems}
            />
          )}
          <div role="status">
            {savedNotice && <p className="success-alert">{savedNotice}</p>}
          </div>
        </div>
      </div>

      <div aria-live="polite" className="sr-only" role="status">
        {announcement}
      </div>

      {storageError && (
        <p className="storage-alert" role="status">
          Saved template data couldn’t be read from this browser.
        </p>
      )}
      {(state.error || saveFailed) && (
        <p className="storage-alert" role="alert">
          Your browser couldn’t save this document draft. Download your PDF
          before leaving this page.
        </p>
      )}
      {state.templateWasUpdated && (
        <p className="storage-alert" role="status">
          The template changed after this draft was saved. The template content
          was refreshed; your filled-in values, added blocks, and any blocks you
          moved or removed were kept that way.
        </p>
      )}

      <div className="builder-layout">
        <div className="editor-panel">
          <WorkspaceTabs
            active={tab}
            idPrefix="document-"
            label="Document editor"
            onChange={setChosenTab}
            tabs={[
              { id: "fields", label: "Fill In", content: fieldsPanel },
              {
                id: "content",
                label: "Edit Content",
                content: (
                  <DocumentContentEditor
                    blocks={blocks}
                    elements={blockElements}
                    onAnnounce={announce}
                    onChange={updateBlocks}
                    onGoTo={goToBlock}
                    onOpenBlockChange={(id) => setOpenBlock({ id })}
                    onTableDialogClose={() => setTableDialogId(null)}
                    openBlockId={openBlockId}
                    tableDialogId={tableDialogId}
                    templateBlocks={template.blocks}
                  />
                ),
              },
            ]}
          />
        </div>

        <section
          className="builder-preview-panel"
          aria-labelledby="preview-title"
        >
          <div className="builder-preview-heading">
            <h2 id="preview-title">Live Preview</h2>
          </div>
          <DocumentPreview
            activeBlockId={previewBlockId ?? undefined}
            blocks={completedTemplate.blocks}
            footer={completedTemplate.footer}
            footerAlignment={completedTemplate.footerAlignment}
            footerEnabled={completedTemplate.footerEnabled}
            header={completedTemplate.header}
            headerAlignment={completedTemplate.headerAlignment}
            headerEnabled={completedTemplate.headerEnabled}
            language={completedTemplate.language}
            logo={completedTemplate.logo}
            logoAlignment={completedTemplate.logoAlignment}
            logoEnabled={completedTemplate.logoEnabled}
            logoLocation={completedTemplate.logoLocation}
            layout={completedTemplate.layout}
            onEditBlock={editFromPreview}
            pageNumberAlignment={completedTemplate.pageNumberAlignment}
            pageNumbersEnabled={completedTemplate.pageNumbersEnabled}
            pageOrientation={completedTemplate.pageOrientation}
            themeStyle={completedTemplate.themeStyle}
            themeColor={completedTemplate.themeColor}
            title={completedTemplate.title}
            titleAlignment={completedTemplate.titleAlignment}
          />
          <p className="preview-footnote">
            Select a block on the page to edit it. Always review the final PDF with assistive
            technology.
          </p>
        </section>
      </div>
    </main>
  );
}

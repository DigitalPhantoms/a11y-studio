"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  flushPendingDocumentDrafts,
  getDocumentDraft,
  getDocumentDraftsError,
  saveDocumentDraft,
  saveDocumentDraftNow,
  subscribeDocumentDrafts,
} from "../lib/document-drafts";
import {
  createOneOffDocument,
  findOneOffProblems,
  oneOffDraftKey,
  oneOffFromSaved,
  readOneOffDraft,
  toOneOffDraft,
} from "../lib/one-off-documents";
import { applyAlignmentRules, getTemplateFields } from "../lib/template-output";
import type { TemplateSaveProblem } from "../lib/template-validation";
import type { Template, TemplateBlock } from "../types/template";
import DocumentPreview from "./document-preview";
import TemplateProblemsAlert from "./template-problems-alert";
import { focusBlockWhenReady } from "./template-studio/block-focus";
import BlockListEditor from "./template-studio/block-list-editor";
import { TableEditorDialog } from "./template-studio/blocks/table-editor-dialog";
import { HistoryButtons, useAnnouncement, useEditHistory } from "./template-studio/edit-history";
import PageSetupPanel from "./template-studio/page-setup-panel";
import ToolbarDropdown from "./template-studio/toolbar-dropdown";
import WorkspaceTabs from "./template-studio/workspace-tabs";
import { useSavedDocuments } from "./use-saved-documents";
import { saveTemplate, useTemplate } from "./use-template";

type EditorTab = "content" | "setup";
type Notice = { text: string; href?: string; linkLabel?: string };

/** Writes one document without a template: the builder's editor, saved as a document draft. */
export default function CreateDocumentWorkspace({
  documentId,
  isNew,
}: {
  documentId?: string;
  /** False for a link to an existing document, which must be found. */
  isNew: boolean;
}) {
  const router = useRouter();
  const { isHydrated } = useTemplate();
  const { documents } = useSavedDocuments();
  const draft = useSyncExternalStore(
    subscribeDocumentDrafts,
    () => (documentId ? getDocumentDraft(oneOffDraftKey(documentId), documentId) : undefined),
    () => undefined,
  );
  const storageError = useSyncExternalStore(
    subscribeDocumentDrafts,
    getDocumentDraftsError,
    () => false,
  );

  // Opened without an id, it gets one, so documents never overwrite each other.
  useEffect(() => {
    if (documentId) return;
    router.replace(`/create-document?mode=new&documentId=${window.crypto.randomUUID()}`);
  }, [documentId, router]);

  const document = useMemo<Template | null>(() => {
    if (!documentId) return null;
    return (
      readOneOffDraft(draft) ??
      oneOffFromSaved(documents.find((item) => item.id === documentId)) ??
      (isNew ? createOneOffDocument(documentId) : null)
    );
  }, [documentId, documents, draft, isNew]);

  if (!isHydrated || !documentId) {
    return (
      <main className="workspace-page" id="main-content" tabIndex={-1}>
        <p className="workspace-intro" role="status">
          Loading your document…
        </p>
      </main>
    );
  }

  if (!document) {
    return (
      <main className="workspace-page" id="main-content" tabIndex={-1}>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">CREATE A DOCUMENT</p>
            <h1>Document Not Found</h1>
            <p className="workspace-intro">
              This document isn’t saved in this browser. Import its JSON file in your Document
              Library, or start a new one.
            </p>
          </div>
          <div className="workspace-actions">
            <Link className="button button-primary" href="/create-document">
              Create a document <span aria-hidden="true">→</span>
            </Link>
            <Link className="button button-secondary" href="/doc-library">
              Document Library
            </Link>
          </div>
        </div>
        {storageError && (
          <p className="storage-alert" role="status">
            Saved document data couldn’t be read from this browser.
          </p>
        )}
      </main>
    );
  }

  return <DocumentEditor document={document} hasDraft={Boolean(draft)} storageError={storageError} />;
}

function DocumentEditor({
  document,
  hasDraft,
  storageError,
}: {
  document: Template;
  /** False until the first edit, or while only the finished copy exists. */
  hasDraft: boolean;
  storageError: boolean;
}) {
  const router = useRouter();
  const { announcement, announce } = useAnnouncement();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [actionError, setActionError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const [tab, setTab] = useState<EditorTab>("content");
  const [openBlock, setOpenBlock] = useState<{ id: string | null }>();
  const [tableDialogId, setTableDialogId] = useState<string | null>(null);
  const blockElements = useRef(new Map<string, HTMLElement>());

  const problems = useMemo(() => findOneOffProblems(document), [document]);
  const openBlockId = openBlock ? openBlock.id : (document.blocks[0]?.id ?? null);
  const dialogBlock = document.blocks.find((block) => block.id === tableDialogId);
  const notSaved = saveFailed || storageError;

  const history = useEditHistory({
    subject: "document",
    current: document,
    onRestore: storeDocument,
    announce,
  });

  // Kept up to date between renders too, so two edits in a row never start
  // from the same copy.
  const latestDocument = useRef(document);
  useLayoutEffect(() => {
    latestDocument.current = document;
  });

  // Autosave waits a moment after typing. Leaving the editor doesn't, because a
  // new document has no other copy yet.
  useEffect(() => flushPendingDocumentDrafts, []);

  function storeDocument(next: Template) {
    latestDocument.current = next;
    setNotice(null);
    setActionError("");
    setSaveFailed(!saveDocumentDraft(toOneOffDraft(next, new Date().toISOString())));
  }

  function editDocument(update: (current: Template) => Template) {
    const current = latestDocument.current;
    // The alignment rules keep the logo, header, footer and page numbers out
    // of each other's place, as in the Template Builder.
    const next = applyAlignmentRules(update(current));
    history.record(current, next);
    storeDocument(next);
  }

  function updateBlocks(update: (blocks: TemplateBlock[]) => TemplateBlock[]) {
    editDocument((current) => ({ ...current, blocks: update(current.blocks) }));
  }

  function updateBlock(id: string, updates: Partial<TemplateBlock>) {
    updateBlocks((blocks) =>
      blocks.map((block) => (block.id === id ? { ...block, ...updates } : block)),
    );
  }

  /** Stores the document at once. Returns whether that worked. */
  function saveNow() {
    const saved = saveDocumentDraftNow(toOneOffDraft(document, new Date().toISOString()));
    setSaveFailed(!saved);
    return saved;
  }

  function saveDraft() {
    setActionError("");
    // The time makes each save a new message, so screen readers announce it.
    setNotice(
      saveNow()
        ? {
            text: `Draft saved at ${new Date().toLocaleTimeString()}. Open it again from your Document Library.`,
          }
        : null,
    );
  }

  /** Puts a copy in the Template Library. Returns its id, or null if it could not be stored. */
  function copyToTemplates() {
    const id = window.crypto.randomUUID();
    if (saveTemplate({ ...document, id })) {
      setActionError("");
      return id;
    }
    setNotice(null);
    setActionError("Browser storage is unavailable, so the template could not be saved.");
    return null;
  }

  function saveAsTemplate() {
    if (!copyToTemplates()) return;
    const fieldCount = getTemplateFields(document).length;
    setNotice({
      text: `A copy was saved to your Template Library at ${new Date().toLocaleTimeString()}. This document stays as it is.${
        fieldCount > 0
          ? ` Text in double braces became ${fieldCount} ${fieldCount === 1 ? "field" : "fields"} to fill in.`
          : ""
      }`,
      href: "/template-library",
      linkLabel: "Open Template Library",
    });
  }

  function createInBulk() {
    if (getTemplateFields(document).length === 0) {
      setNotice(null);
      setActionError(
        "To create documents in bulk, first type a name in double braces, such as {{client_name}}, wherever the text should come from your spreadsheet.",
      );
      return;
    }
    const id = copyToTemplates();
    if (id) router.push(`/template-library/${encodeURIComponent(id)}/bulk`);
  }

  function checkAndExport(event: React.MouseEvent<HTMLAnchorElement>) {
    if (problems.length > 0) {
      event.preventDefault();
      setShowProblems(true);
      return;
    }
    // The checker reads the draft, and a document from the library may have none yet.
    if (!hasDraft && !saveNow()) event.preventDefault();
  }

  /** Opens a block, wherever the author is in the editor, and moves focus into it. */
  function goToBlock(id: string) {
    setTab("content");
    setOpenBlock({ id });
    focusBlockWhenReady(blockElements, id);
  }

  function editFromPreview(id: string) {
    const block = document.blocks.find((item) => item.id === id);
    if (block?.type === "table" && block.tableData) {
      setTab("content");
      setOpenBlock({ id });
      setTableDialogId(id);
    } else if (block) {
      goToBlock(id);
    }
  }

  /** Shows the tab and block that hold a problem's field. */
  function revealProblem(problem: TemplateSaveProblem) {
    const block = document.blocks.find((item) => problem.fieldId?.endsWith(item.id));
    setTab(block || problem.fieldId === "document-title" ? "content" : "setup");
    if (block) setOpenBlock({ id: block.id });
  }

  const contentPanel = (
    <>
      <div className="document-title-field">
        <label className="field-label document-title-label" htmlFor="document-title">
          Document title{" "}
          <span className="heading-level-indicator" aria-hidden="true">
            H1
          </span>
        </label>
        <input
          className="text-input"
          id="document-title"
          onChange={(event) => {
            const title = event.target.value;
            editDocument((current) => ({ ...current, title }));
          }}
          placeholder="Give your document a clear title"
          value={document.title}
        />
      </div>

      <div className="panel-heading">
        <h2>Content Blocks</h2>
        <span className="panel-count">
          {document.blocks.length} {document.blocks.length === 1 ? "block" : "blocks"}
        </span>
      </div>
      <BlockListEditor
        blocks={document.blocks}
        elements={blockElements}
        label="Content blocks in reading order"
        onAnnounce={announce}
        onChange={updateBlocks}
        onGoTo={goToBlock}
        onOpenBlockChange={(id) => setOpenBlock({ id })}
        openBlockId={openBlockId}
      />
    </>
  );

  return (
    <main className="workspace-page workspace-editor" id="main-content" tabIndex={-1}>
      <div className="workspace-bar">
        <div className="workspace-bar-row">
          <div className="workspace-bar-title">
            <h1>Create a Document</h1>
            <span className="save-indicator">
              <span /> {notSaved ? "Changes may not be saved" : "Autosaved in this browser"}
            </span>
          </div>
          <div className="workspace-actions">
            <HistoryButtons
              canRedo={history.canRedo}
              canUndo={history.canUndo}
              onStep={history.step}
            />
            <button
              className="button button-secondary button-small"
              onClick={saveDraft}
              type="button"
            >
              Save draft
            </button>
            <ToolbarDropdown label="More" toggleClassName="button button-secondary button-small">
              <button
                className="workspace-menu-item"
                data-close-menu
                onClick={() => router.push("/create-document")}
                type="button"
              >
                New document
              </button>
              <button
                className="workspace-menu-item"
                data-close-menu
                onClick={saveAsTemplate}
                type="button"
              >
                Save as template
              </button>
              <button
                className="workspace-menu-item"
                data-close-menu
                onClick={createInBulk}
                type="button"
              >
                Create in bulk from a spreadsheet
              </button>
            </ToolbarDropdown>
            <Link className="button button-secondary button-small" href="/doc-library">
              Document Library
            </Link>
            <Link
              className="button button-primary button-small"
              href={`/checker?documentId=${encodeURIComponent(document.id)}`}
              onClick={checkAndExport}
            >
              Check &amp; export <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
        <div className="workspace-bar-messages">
          {showProblems && (
            <TemplateProblemsAlert
              action="checking and exporting this document"
              onReveal={revealProblem}
              problems={problems}
            />
          )}
          {actionError && (
            <p className="storage-alert" role="alert">
              {actionError}
            </p>
          )}
          {notSaved && (
            <p className="storage-alert" role="alert">
              Your browser couldn’t save this document. Download your PDF before leaving this page.
            </p>
          )}
          <div role="status">
            {notice && (
              <p className="success-alert">
                {notice.text}
                {notice.href && (
                  <>
                    {" "}
                    <Link href={notice.href}>{notice.linkLabel}</Link>
                  </>
                )}
              </p>
            )}
          </div>
        </div>
      </div>
      <div aria-live="polite" className="sr-only" role="status">
        {announcement}
      </div>

      {dialogBlock?.tableData && (
        <TableEditorDialog
          block={dialogBlock}
          blockId={dialogBlock.id}
          idPrefix="preview-edit-"
          key={dialogBlock.id}
          onBlockChange={(updates) => updateBlock(dialogBlock.id, updates)}
          onChange={(tableData) => updateBlock(dialogBlock.id, { tableData })}
          onClose={() => setTableDialogId(null)}
          table={dialogBlock.tableData}
        />
      )}

      <div className="builder-layout">
        <div className="editor-panel">
          <WorkspaceTabs
            active={tab}
            idPrefix="builder-"
            label="Document editor"
            onChange={setTab}
            tabs={[
              { id: "content", label: "Content", content: contentPanel },
              {
                id: "setup",
                label: "Document Setup",
                content: <PageSetupPanel setTemplate={editDocument} template={document} />,
              },
            ]}
          />
        </div>

        <section className="builder-preview-panel" aria-labelledby="preview-title">
          <div className="builder-preview-heading">
            <h2 id="preview-title">Live Preview</h2>
          </div>
          <DocumentPreview
            activeBlockId={tab === "content" ? (openBlockId ?? undefined) : undefined}
            blocks={document.blocks}
            footer={document.footer}
            footerAlignment={document.footerAlignment}
            footerEnabled={document.footerEnabled}
            header={document.header}
            headerAlignment={document.headerAlignment}
            headerEnabled={document.headerEnabled}
            language={document.language}
            layout={document.layout}
            logo={document.logo}
            logoAlignment={document.logoAlignment}
            logoEnabled={document.logoEnabled}
            logoLocation={document.logoLocation}
            onEditBlock={editFromPreview}
            pageNumberAlignment={document.pageNumberAlignment}
            pageNumbersEnabled={document.pageNumbersEnabled}
            pageOrientation={document.pageOrientation}
            themeColor={document.themeColor}
            themeStyle={document.themeStyle}
            title={document.title}
            titleAlignment={document.titleAlignment}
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

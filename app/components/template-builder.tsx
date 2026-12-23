"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import type { DropResult } from "@hello-pangea/dnd";
import { applyAlignmentRules, downloadTextFile, safeFilename } from "../lib/template-output";
import {
  emptyHistory,
  historyShortcut,
  recordEdit,
  redo,
  undo,
  type TemplateHistory,
} from "../lib/template-history";
import {
  findTemplateSaveProblems,
  type TemplateSaveProblem,
} from "../lib/template-validation";
import { saveTemplate, useTemplate } from "./use-template";
import TemplateProblemsAlert from "./template-problems-alert";
import type { BlockType, Template, TemplateBlock } from "../types/template";
import DocumentPreview from "./document-preview";
import BlockCard from "./template-studio/block-card";
import { focusBlockToggle, focusBlockWhenReady } from "./template-studio/block-focus";
import BlockInserter, { BlockPalette } from "./template-studio/block-inserter";
import BlockNavigator from "./template-studio/block-navigator";
import { getBlockDefinition } from "./template-studio/blocks";
import { TableEditorDialog } from "./template-studio/blocks/table-editor-dialog";
import { createStarterTemplate } from "./template-studio/modes";
import PageSetupPanel from "./template-studio/page-setup-panel";
import ToolbarDropdown from "./template-studio/toolbar-dropdown";
import WorkspaceTabs from "./template-studio/workspace-tabs";

type BuilderTab = "content" | "setup";

const NON_TEXT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/**
 * Text fields keep Ctrl+Z for undoing their own typing, and dialogs hold
 * edits of their own, so the template history leaves both alone.
 */
function handlesOwnUndo(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('dialog, [role="dialog"]')) return true;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

export default function TemplateBuilder() {
  const { template, setTemplate: setTemplateRaw, storageError } = useTemplate();
  // Undo history, in memory only. The ref is read by the updater below; the
  // state copy re-renders the Undo and Redo buttons.
  const historyRef = useRef<TemplateHistory>(emptyHistory);
  const [history, setHistory] = useState<TemplateHistory>(emptyHistory);
  const commitHistory = (next: TemplateHistory) => {
    historyRef.current = next;
    setHistory(next);
  };
  // Every update is passed through the alignment rules, so the logo, header
  // text, footer text and page numbers can never end up in the same slot.
  const setTemplate = (update: Template | ((current: Template) => Template)) =>
    setTemplateRaw((current) => {
      const next = applyAlignmentRules(
        typeof update === "function" ? update(current) : update,
      );
      commitHistory(recordEdit(historyRef.current, current, next, Date.now()));
      return next;
    });
  // What the last action in the bar did. It goes away with the next edit.
  const [notice, setNotice] = useState<{ text: string; snapshot: string } | null>(null);
  const [templateSaveError, setTemplateSaveError] = useState("");
  const [saveProblems, setSaveProblems] = useState<TemplateSaveProblem[]>([]);
  // Once shown, the list keeps up as fields are fixed, so fixed problems drop
  // out and the alert disappears when nothing is left.
  const stillOpenProblems =
    saveProblems.length > 0 ? findTemplateSaveProblems(template) : [];
  const [reorderAnnouncement, setReorderAnnouncement] = useState("");
  const [tab, setTab] = useState<BuilderTab>("content");
  // One block is open at a time, the first one to begin with. The preview shows
  // and highlights the same block.
  const [openBlock, setOpenBlock] = useState<{ id: string | null }>();
  const openBlockId = openBlock ? openBlock.id : (template.blocks[0]?.id ?? null);
  const blockElements = useRef(new Map<string, HTMLElement>());
  const previousBlockPositions = useRef<Map<string, number> | null>(null);
  const templateSnapshot = JSON.stringify(template);

  // A table picked in the preview opens straight into its dialog.
  const [tableDialogId, setTableDialogId] = useState<string | null>(null);
  const dialogBlock = template.blocks.find((block) => block.id === tableDialogId);

  /** Opens a block, wherever the author is in the editor, and moves focus into it. */
  function goToBlock(id: string) {
    setTab("content");
    setOpenBlock({ id });
    focusBlockWhenReady(blockElements, id);
  }

  function editFromPreview(id: string) {
    const block = template.blocks.find((item) => item.id === id);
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
    const block = template.blocks.find((item) => problem.fieldId?.endsWith(item.id));
    setTab(block ? "content" : "setup");
    if (block) setOpenBlock({ id: block.id });
  }

  useLayoutEffect(() => {
    const previousPositions = previousBlockPositions.current;
    previousBlockPositions.current = null;
    if (
      !previousPositions ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    for (const [id, element] of blockElements.current) {
      const previousTop = previousPositions.get(id);
      if (previousTop === undefined) continue;

      const offset = previousTop - element.getBoundingClientRect().top;
      if (offset === 0) continue;

      element.animate(
        [
          { transform: `translateY(${offset}px)` },
          { transform: "translateY(0)" },
        ],
        { duration: 240, easing: "ease-in-out" },
      );
    }
  }, [template.blocks]);

  function handleDragEnd(result: DropResult) {
    const { destination, source } = result;
    if (!destination || destination.index === source.index) return;

    setTemplate((current) => {
      const blocks = [...current.blocks];
      const [movedBlock] = blocks.splice(source.index, 1);
      if (!movedBlock) return current;
      blocks.splice(destination.index, 0, movedBlock);
      return { ...current, blocks };
    });
  }

  function moveBlock(fromIndex: number, toIndex: number) {
    const block = template.blocks[fromIndex];
    if (!block || toIndex < 0 || toIndex >= template.blocks.length) return;

    previousBlockPositions.current = new Map(
      [...blockElements.current].map(([id, element]) => [
        id,
        element.getBoundingClientRect().top,
      ]),
    );
    setTemplate((current) => {
      const blocks = [...current.blocks];
      const [movedBlock] = blocks.splice(fromIndex, 1);
      if (!movedBlock) return current;
      blocks.splice(toIndex, 0, movedBlock);
      return { ...current, blocks };
    });
    setReorderAnnouncement(
      `Moved ${getBlockDefinition(block.type).label.toLowerCase()} block to position ${toIndex + 1} of ${template.blocks.length}.`,
    );
  }

  // A repeated message is changed slightly so screen readers say it again.
  function announce(message: string) {
    setReorderAnnouncement((previous) =>
      previous === message ? `${message} ` : message,
    );
  }

  function stepHistory(direction: "undo" | "redo") {
    const move = (direction === "undo" ? undo : redo)(
      historyRef.current,
      template,
    );
    commitHistory(move.history);
    if (move.template) {
      setTemplateRaw(move.template);
      announce(`${direction === "undo" ? "Undid" : "Redid"} ${move.label}.`);
    } else if (move.stale) {
      announce(
        `The template was changed in another tab, so there is nothing to ${direction}.`,
      );
    } else {
      announce(`Nothing to ${direction}.`);
    }
  }

  // The shortcut listener is added once and calls the latest handler.
  const stepHistoryRef = useRef(stepHistory);
  useLayoutEffect(() => {
    stepHistoryRef.current = stepHistory;
  });
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      const direction = historyShortcut(event);
      if (!direction || handlesOwnUndo(event.target)) return;
      event.preventDefault();
      stepHistoryRef.current(direction);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  function updateBlock(id: string, updates: Partial<TemplateBlock>) {
    setTemplate((current) => ({
      ...current,
      blocks: current.blocks.map((block) =>
        block.id === id ? { ...block, ...updates } : block,
      ),
    }));
  }

  function addBlock(type: BlockType, index: number) {
    const newBlock = getBlockDefinition(type).create();
    setTemplate((current) => ({
      ...current,
      blocks: [...current.blocks.slice(0, index), newBlock, ...current.blocks.slice(index)],
    }));
    announce(`Added ${getBlockDefinition(type).label.toLowerCase()} block ${index + 1}.`);
    goToBlock(newBlock.id);
  }

  function removeBlock(index: number) {
    const { blocks } = template;
    const removed = blocks[index];
    setTemplate((current) => ({
      ...current,
      blocks: current.blocks.filter((block) => block.id !== removed.id),
    }));
    setOpenBlock({ id: null });
    announce(
      `Removed ${getBlockDefinition(removed.type).label.toLowerCase()} block ${index + 1}. Select Undo to put it back.`,
    );
    // The Remove button is gone, so focus goes to the block that took its place.
    focusBlockToggle(blockElements, (blocks[index + 1] ?? blocks[index - 1])?.id);
  }

  function startNewTemplate() {
    const next = createStarterTemplate();
    setTemplate(next);
    setTab("content");
    setOpenBlock(undefined);
    setSaveProblems([]);
    setTemplateSaveError("");
    setNotice({
      text: "Started a new template. Select Undo to go back to the last one.",
      snapshot: JSON.stringify(next),
    });
  }

  /** Lists anything that must be fixed first. Returns whether the template can go ahead. */
  function passesChecks() {
    const problems = findTemplateSaveProblems(template);
    setSaveProblems(problems);
    setNotice(null);
    setTemplateSaveError("");
    return problems.length === 0;
  }

  function downloadTemplateJson() {
    if (!passesChecks()) return;
    const exported = {
      format: "a11y-studio-template",
      version: 1,
      template,
    };
    downloadTextFile(
      safeFilename(template.title, "json"),
      `${JSON.stringify(exported, null, 2)}\n`,
      "application/json;charset=utf-8",
    );
    setNotice({ text: "Backup file downloaded.", snapshot: templateSnapshot });
  }

  function storeTemplate(message: string) {
    if (!saveTemplate(template)) {
      setNotice(null);
      setTemplateSaveError(
        "Browser storage is unavailable, so the template could not be saved to your Template Library. Open More and download a backup file to keep your work.",
      );
      return;
    }
    setTemplateSaveError("");
    setNotice({ text: message, snapshot: templateSnapshot });
  }

  function saveTemplateToLibrary() {
    if (passesChecks()) storeTemplate("Saved to your Template Library.");
  }

  /**
   * Keeps unfinished work in the library without checking it. PDFs stay safe:
   * the checker and the spreadsheet page run every check before exporting.
   */
  function saveTemplateDraft() {
    const toFix = findTemplateSaveProblems(template).length;
    // The time makes each save a new message, so screen readers announce it.
    const time = new Date().toLocaleTimeString();
    storeTemplate(
      `Draft saved to your Template Library at ${time}.${
        toFix > 0
          ? ` ${toFix} ${toFix === 1 ? "thing" : "things"} to fix before a PDF can be downloaded.`
          : ""
      }`,
    );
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
          id="document-title"
          className="text-input"
          value={template.title}
          onChange={(event) =>
            setTemplate((current) => ({ ...current, title: event.target.value }))
          }
          placeholder="Give your document a clear title"
        />
      </div>

      <div className="panel-heading">
        <h2>Content Blocks</h2>
        <span className="panel-count">
          {template.blocks.length} {template.blocks.length === 1 ? "block" : "blocks"}
        </span>
      </div>
      <p className="placeholder-help">
        Type a placeholder such as <code>{"{{event_name}}"}</code> anywhere, and it becomes a field
        to fill in each time the template is used.
      </p>
      <BlockNavigator
        blocks={template.blocks}
        elements={blockElements}
        idPrefix="builder-"
        onGoTo={goToBlock}
      />
      <DragDropContext
        dragHandleUsageInstructions="Press Space to start reordering this block. Use the arrow keys to move it, Space to drop, or Escape to cancel."
        enableDefaultSensors
        onDragEnd={handleDragEnd}
      >
        <Droppable droppableId="content-blocks">
          {(provided) => (
            <div
              {...provided.droppableProps}
              aria-label="Content blocks in reading order"
              className="block-list"
              ref={provided.innerRef}
              role="list"
            >
              {template.blocks.map((block, index) => {
                const label = getBlockDefinition(
                  block.type,
                ).label.toLowerCase();
                return (
                  <Draggable
                    disableInteractiveElementBlocking
                    draggableId={block.id}
                    index={index}
                    key={block.id}
                  >
                    {(draggableProvided, snapshot) => (
                      <BlockCard
                        handle={
                          <button
                            {...draggableProvided.dragHandleProps}
                            aria-label={`Reorder ${label} block ${index + 1}`}
                            className="reorder-handle"
                            title="Drag to reorder"
                            type="button"
                          >
                            <span aria-hidden="true">⠿</span>
                          </button>
                        }
                        actions={
                          <>
                            <button
                              aria-label={`Move up ${label} block ${index + 1}`}
                              className="block-action"
                              disabled={index === 0}
                              onClick={() => moveBlock(index, index - 1)}
                              type="button"
                            >
                              Move up
                            </button>
                            <button
                              aria-label={`Move down ${label} block ${index + 1}`}
                              className="block-action"
                              disabled={index === template.blocks.length - 1}
                              onClick={() => moveBlock(index, index + 1)}
                              type="button"
                            >
                              Move down
                            </button>
                            <button
                              aria-label={`Remove ${label} block ${index + 1}`}
                              className="block-action block-action-danger"
                              onClick={() => removeBlock(index)}
                              type="button"
                            >
                              Remove
                            </button>
                          </>
                        }
                        articleProps={{
                          ...draggableProvided.draggableProps,
                          style: draggableProvided.draggableProps.style,
                        }}
                        block={block}
                        cardRef={(element) => {
                          draggableProvided.innerRef(element);
                          if (element) blockElements.current.set(block.id, element);
                          else blockElements.current.delete(block.id);
                        }}
                        dragging={snapshot.isDragging}
                        footer={
                          index < template.blocks.length - 1 && (
                            <BlockInserter onAdd={(type) => addBlock(type, index + 1)} />
                          )
                        }
                        idPrefix=""
                        index={index}
                        onChange={(updates) => updateBlock(block.id, updates)}
                        onToggle={(byPointer) => {
                          if (openBlockId === block.id) setOpenBlock({ id: null });
                          else if (byPointer) goToBlock(block.id);
                          else setOpenBlock({ id: block.id });
                        }}
                        open={openBlockId === block.id}
                      />
                    )}
                  </Draggable>
                );
              })}
              {provided.placeholder}
            </div>
          )}
        </Droppable>
      </DragDropContext>
      <section aria-labelledby="add-block-title" className="add-block-section">
        <h3 id="add-block-title">Add a Block at the End</h3>
        <BlockPalette onAdd={(type) => addBlock(type, template.blocks.length)} />
      </section>
    </>
  );

  return (
    <main className="workspace-page workspace-editor" id="main-content" tabIndex={-1}>
      <div className="workspace-bar">
        <div className="workspace-bar-row">
          <div className="workspace-bar-title">
            <h1>Template Builder</h1>
            <span className="save-indicator">
              <span />{" "}
              {storageError ? "Changes may not be saved" : "Autosaved in this browser"}
            </span>
          </div>
          <div className="workspace-actions">
            <div className="history-actions" role="group" aria-label="Edit history">
              {/* aria-disabled, not disabled, so focus stays on the button when the history runs out. */}
              <button
                aria-disabled={history.past.length === 0}
                aria-keyshortcuts="Control+Z Meta+Z"
                className="button button-quiet button-small"
                onClick={() => stepHistory("undo")}
                type="button"
              >
                Undo
              </button>
              <button
                aria-disabled={history.future.length === 0}
                aria-keyshortcuts="Control+Shift+Z Control+Y Meta+Shift+Z"
                className="button button-quiet button-small"
                onClick={() => stepHistory("redo")}
                type="button"
              >
                Redo
              </button>
            </div>
            <button
              className="button button-secondary button-small"
              onClick={saveTemplateDraft}
              type="button"
            >
              Save draft
            </button>
            <ToolbarDropdown label="More" toggleClassName="button button-secondary button-small">
              <button
                className="workspace-menu-item"
                data-close-menu
                onClick={startNewTemplate}
                type="button"
              >
                New template
              </button>
              <button
                className="workspace-menu-item"
                data-close-menu
                onClick={downloadTemplateJson}
                type="button"
              >
                Download backup file (JSON)
              </button>
            </ToolbarDropdown>
            <Link className="button button-secondary button-small" href="/template-library">
              Template Library
            </Link>
            <button
              className="button button-primary button-small"
              onClick={saveTemplateToLibrary}
              type="button"
            >
              Save template
            </button>
          </div>
        </div>
        <div className="workspace-bar-messages">
          <TemplateProblemsAlert
            action="saving or downloading this template"
            onReveal={revealProblem}
            problems={stillOpenProblems}
          />
          {templateSaveError && (
            <p className="storage-alert" role="alert">
              {templateSaveError}
            </p>
          )}
          {storageError && (
            <p className="storage-alert" role="status">
              Your browser couldn’t save this template. Changes will remain available until you
              leave this page.
            </p>
          )}
          <div role="status">
            {notice?.snapshot === templateSnapshot && (
              <p className="success-alert">{notice.text}</p>
            )}
          </div>
        </div>
      </div>
      <div aria-live="polite" className="sr-only" role="status">
        {reorderAnnouncement}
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
            label="Template editor"
            onChange={setTab}
            tabs={[
              { id: "content", label: "Content", content: contentPanel },
              {
                id: "setup",
                label: "Document Setup",
                content: <PageSetupPanel setTemplate={setTemplate} template={template} />,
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
            <Link className="text-link" href="/preview">
              Full preview <span aria-hidden="true">↗</span>
            </Link>
          </div>
          <DocumentPreview
            activeBlockId={tab === "content" ? (openBlockId ?? undefined) : undefined}
            onEditBlock={editFromPreview}
            title={template.title}
            titleAlignment={template.titleAlignment}
            language={template.language}
            pageOrientation={template.pageOrientation}
            header={template.header}
            headerEnabled={template.headerEnabled}
            headerAlignment={template.headerAlignment}
            logo={template.logo}
            logoEnabled={template.logoEnabled}
            logoLocation={template.logoLocation}
            logoAlignment={template.logoAlignment}
            footer={template.footer}
            footerEnabled={template.footerEnabled}
            footerAlignment={template.footerAlignment}
            pageNumbersEnabled={template.pageNumbersEnabled}
            pageNumberAlignment={template.pageNumberAlignment}
            layout={template.layout}
            themeStyle={template.themeStyle}
            themeColor={template.themeColor}
            blocks={template.blocks}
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
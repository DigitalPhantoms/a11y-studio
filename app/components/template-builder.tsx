"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { applyAlignmentRules, downloadTextFile, safeFilename } from "../lib/template-output";
import {
  findTemplateSaveProblems,
  type TemplateSaveProblem,
} from "../lib/template-validation";
import { saveTemplate, useTemplate } from "./use-template";
import TemplateProblemsAlert from "./template-problems-alert";
import type { Template, TemplateBlock } from "../types/template";
import DocumentPreview from "./document-preview";
import { focusBlockWhenReady } from "./template-studio/block-focus";
import BlockListEditor from "./template-studio/block-list-editor";
import { TableEditorDialog } from "./template-studio/blocks/table-editor-dialog";
import { HistoryButtons, useAnnouncement, useEditHistory } from "./template-studio/edit-history";
import { createStarterTemplate } from "./template-studio/modes";
import PageSetupPanel from "./template-studio/page-setup-panel";
import ToolbarDropdown from "./template-studio/toolbar-dropdown";
import WorkspaceTabs from "./template-studio/workspace-tabs";

type BuilderTab = "content" | "setup";

export default function TemplateBuilder() {
  const { template, setTemplate: setTemplateRaw, storageError } = useTemplate();
  const { announcement, announce } = useAnnouncement();
  const history = useEditHistory({
    subject: "template",
    current: template,
    onRestore: setTemplateRaw,
    announce,
  });
  // Every update is passed through the alignment rules, so the logo, header
  // text, footer text and page numbers can never end up in the same slot.
  const setTemplate = (update: Template | ((current: Template) => Template)) =>
    setTemplateRaw((current) => {
      const next = applyAlignmentRules(
        typeof update === "function" ? update(current) : update,
      );
      history.record(current, next);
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
  const [tab, setTab] = useState<BuilderTab>("content");
  // One block is open at a time, the first one to begin with. The preview shows
  // and highlights the same block.
  const [openBlock, setOpenBlock] = useState<{ id: string | null }>();
  const openBlockId = openBlock ? openBlock.id : (template.blocks[0]?.id ?? null);
  const blockElements = useRef(new Map<string, HTMLElement>());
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

  function updateBlock(id: string, updates: Partial<TemplateBlock>) {
    setTemplate((current) => ({
      ...current,
      blocks: current.blocks.map((block) =>
        block.id === id ? { ...block, ...updates } : block,
      ),
    }));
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
      <BlockListEditor
        blocks={template.blocks}
        elements={blockElements}
        label="Content blocks in reading order"
        onAnnounce={announce}
        onChange={(update) =>
          setTemplate((current) => ({ ...current, blocks: update(current.blocks) }))
        }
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
            <h1>Template Builder</h1>
            <span className="save-indicator">
              <span />{" "}
              {storageError ? "Changes may not be saved" : "Autosaved in this browser"}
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
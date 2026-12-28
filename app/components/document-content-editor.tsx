"use client";

import type { TemplateBlock } from "../types/template";
import BlockListEditor from "./template-studio/block-list-editor";
import { TableEditorDialog } from "./template-studio/blocks/table-editor-dialog";

/** The Template Builder's block list, for the blocks of one document. */
export default function DocumentContentEditor({
  blocks,
  templateBlocks,
  onChange,
  elements,
  openBlockId,
  onOpenBlockChange,
  onGoTo,
  onAnnounce,
  tableDialogId,
  onTableDialogClose,
}: {
  blocks: TemplateBlock[];
  /** The saved template's blocks, to tell which ones were added to this document. */
  templateBlocks: TemplateBlock[];
  onChange: (update: (blocks: TemplateBlock[]) => TemplateBlock[]) => void;
  /** The block cards, by block id. */
  elements: { current: Map<string, HTMLElement> };
  openBlockId: string | null;
  onOpenBlockChange: (blockId: string | null) => void;
  /** Opens a block and moves focus into it. */
  onGoTo: (blockId: string) => void;
  onAnnounce: (message: string) => void;
  /** Table opened straight in its dialog (set by clicking it in the preview). */
  tableDialogId: string | null;
  onTableDialogClose: () => void;
}) {
  const templateIds = new Set(templateBlocks.map((block) => block.id));
  const dialogBlock = blocks.find((block) => block.id === tableDialogId);
  const updateDialogBlock = (id: string, updates: Partial<TemplateBlock>) =>
    onChange((current) =>
      current.map((block) => (block.id === id ? { ...block, ...updates } : block)),
    );

  return (
    <section className="document-content-editor" aria-labelledby="document-content-title">
      <div className="panel-heading">
        <h2 id="document-content-title">Edit This Document</h2>
        <span className="panel-count">
          {blocks.length} {blocks.length === 1 ? "block" : "blocks"}
        </span>
      </div>
      <p className="placeholder-help">
        Add, edit, move, or remove any block. Changes here apply only to this document, not to the
        saved template.
      </p>

      <BlockListEditor
        blockHint={(block) =>
          templateIds.has(block.id) ? undefined : "Added to this document only."
        }
        blocks={blocks}
        elements={elements}
        idPrefix="document-"
        label="Document blocks in reading order"
        onAnnounce={onAnnounce}
        onChange={onChange}
        onGoTo={onGoTo}
        onOpenBlockChange={onOpenBlockChange}
        openBlockId={openBlockId}
      />

      {dialogBlock?.tableData && (
        <TableEditorDialog
          block={dialogBlock}
          blockId={dialogBlock.id}
          idPrefix="preview-edit-"
          key={dialogBlock.id}
          onBlockChange={(updates) => updateDialogBlock(dialogBlock.id, updates)}
          onChange={(tableData) => updateDialogBlock(dialogBlock.id, { tableData })}
          onClose={onTableDialogClose}
          table={dialogBlock.tableData}
        />
      )}
    </section>
  );
}

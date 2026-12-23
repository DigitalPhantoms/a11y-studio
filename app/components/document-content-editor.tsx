"use client";

import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { deepEqual } from "../lib/deep-equal";
import type { BlockType, DocumentAddition, TemplateBlock } from "../types/template";
import BlockCard from "./template-studio/block-card";
import BlockInserter, { BlockPalette } from "./template-studio/block-inserter";
import BlockNavigator from "./template-studio/block-navigator";
import UndoNotice, { type UndoAction } from "./undo-notice";
import { getBlockDefinition } from "./template-studio/blocks";
import { TableEditorDialog } from "./template-studio/blocks/table-editor-dialog";

type EditableDocumentBlock = {
  block: TemplateBlock;
  position: number;
  isAddition: boolean;
};

/** Callbacks that keep their identity across renders, so unchanged cards can skip rendering. */
type BlockHandlers = {
  update: (id: string, updates: Partial<TemplateBlock>) => void;
  move: (id: string, direction: -1 | 1) => void;
  remove: (id: string) => void;
  toggle: (id: string, byPointer: boolean) => void;
  insert: (type: BlockType, index: number) => void;
  register: (id: string, element: HTMLElement | null) => void;
};

type DocumentBlockItemProps = EditableDocumentBlock & {
  index: number;
  open: boolean;
  isLast: boolean;
  lastPosition: number;
  handlers: BlockHandlers;
};

/**
 * One block card. Typing anywhere re-renders the workspace, and every block
 * arrives as a new (but equal) object because drafts are re-read from storage.
 * Comparing by content lets the other cards, each with its own rich text
 * editors and toolbars, skip rendering, which made typing lag in long documents.
 */
const DocumentBlockItem = memo(
  function DocumentBlockItem({
    block,
    position,
    isAddition,
    index,
    open,
    isLast,
    lastPosition,
    handlers,
  }: DocumentBlockItemProps) {
    const label = getBlockDefinition(block.type).label.toLowerCase();
    return (
      <BlockCard
        actions={
          isAddition ? (
            <>
              <button
                aria-label={`Move ${label} block ${index + 1} earlier`}
                className="block-action"
                disabled={position === 0}
                onClick={() => handlers.move(block.id, -1)}
                type="button"
              >
                Move earlier
              </button>
              <button
                aria-label={`Move ${label} block ${index + 1} later`}
                className="block-action"
                disabled={position === lastPosition}
                onClick={() => handlers.move(block.id, 1)}
                type="button"
              >
                Move later
              </button>
              <button
                aria-label={`Remove ${label} block ${index + 1}`}
                className="block-action block-action-danger"
                onClick={() => handlers.remove(block.id)}
                type="button"
              >
                Remove
              </button>
            </>
          ) : undefined
        }
        block={block}
        cardRef={(element) => handlers.register(block.id, element)}
        footer={
          !isLast && <BlockInserter onAdd={(type) => handlers.insert(type, index + 1)} />
        }
        hint={isAddition ? "Added to this document only." : undefined}
        idPrefix="document-"
        index={index}
        onChange={(updates) => handlers.update(block.id, updates)}
        onToggle={(byPointer) => handlers.toggle(block.id, byPointer)}
        open={open}
      />
    );
  },
  (previous, next) =>
    previous.position === next.position &&
    previous.isAddition === next.isAddition &&
    previous.index === next.index &&
    previous.open === next.open &&
    previous.isLast === next.isLast &&
    previous.lastPosition === next.lastPosition &&
    previous.handlers === next.handlers &&
    deepEqual(previous.block, next.block),
);

export default function DocumentContentEditor({
  templateBlocks,
  onTemplateBlocksChange,
  additions,
  onChange,
  elements,
  openBlockId,
  onOpenBlockChange,
  onGoTo,
  tableDialogId,
  onTableDialogClose,
}: {
  templateBlocks: TemplateBlock[];
  onTemplateBlocksChange: (blocks: TemplateBlock[]) => void;
  additions: DocumentAddition[];
  onChange: (additions: DocumentAddition[]) => void;
  /** The block cards, by block id. */
  elements: { current: Map<string, HTMLElement> };
  openBlockId: string | null;
  onOpenBlockChange: (blockId: string | null) => void;
  /** Opens a block and moves focus into it. */
  onGoTo: (blockId: string) => void;
  /** Table opened straight in its dialog (set by clicking it in the preview). */
  tableDialogId: string | null;
  onTableDialogClose: () => void;
}) {
  // Template blocks in order, with each addition slotted in before its position.
  const orderedAdditions = [...additions].sort((a, b) => a.position - b.position);
  const editableBlocks: EditableDocumentBlock[] = Array.from(
    { length: templateBlocks.length + 1 },
    (_, position) => [
      ...orderedAdditions
        .filter((addition) => addition.position === position)
        .map(({ block }) => ({ block, position, isAddition: true })),
      ...(position < templateBlocks.length
        ? [{ block: templateBlocks[position], position, isAddition: false }]
        : []),
    ],
  ).flat();
  const dialogBlock = editableBlocks.find(({ block }) => block.id === tableDialogId)?.block;

  function updateBlock(id: string, updates: Partial<TemplateBlock>) {
    if (templateBlocks.some((block) => block.id === id)) {
      onTemplateBlocksChange(
        templateBlocks.map((block) => (block.id === id ? { ...block, ...updates } : block)),
      );
      return;
    }
    onChange(
      additions.map((addition) =>
        addition.block.id === id
          ? { ...addition, block: { ...addition.block, ...updates } }
          : addition,
      ),
    );
  }

  /** Adds a block at this place in the list. Additions sit before the template block at their position. */
  function addBlock(type: BlockType, index: number) {
    const block = getBlockDefinition(type).create();
    const next = editableBlocks[index];
    const addition = { block, position: next?.position ?? templateBlocks.length };
    // Additions at the same position keep their array order, so go in front of the next one.
    const before = next?.isAddition
      ? additions.findIndex((item) => item.block.id === next.block.id)
      : additions.length;
    onChange([...additions.slice(0, before), addition, ...additions.slice(before)]);
    onGoTo(block.id);
  }

  function moveAddition(id: string, direction: -1 | 1) {
    onChange(
      additions.map((addition) =>
        addition.block.id === id
          ? {
              ...addition,
              position: Math.max(
                0,
                Math.min(templateBlocks.length, addition.position + direction),
              ),
            }
          : addition,
      ),
    );
  }

  // Removing an added block can be undone (ATAG 2.0 A.4.1.1).
  const [removal, setRemoval] = useState<{ message: string; undo: UndoAction }>();
  const latestAdditions = useRef(additions);
  useLayoutEffect(() => {
    latestAdditions.current = additions;
  });

  function removeAddition(id: string) {
    const index = additions.findIndex((item) => item.block.id === id);
    if (index < 0) return;
    const removed = additions[index];
    const name = `${getBlockDefinition(removed.block.type).label} block`;
    onChange(additions.filter((item) => item.block.id !== id));
    setRemoval({
      message: `Removed the added ${name.toLowerCase()}.`,
      undo: {
        label: `Undo removing the added ${name.toLowerCase()}`,
        run: () => {
          const current = latestAdditions.current;
          onChange([...current.slice(0, index), removed, ...current.slice(index)]);
          setRemoval(undefined);
        },
      },
    });
  }

  function toggleBlock(id: string, byPointer: boolean) {
    if (openBlockId === id) onOpenBlockChange(null);
    else if (byPointer) onGoTo(id);
    else onOpenBlockChange(id);
  }

  // The cards call the latest handlers through a ref, so the handlers object
  // itself never changes and does not make every card re-render.
  const latestHandlers = useRef({ updateBlock, moveAddition, removeAddition, addBlock, toggleBlock });
  useLayoutEffect(() => {
    latestHandlers.current = { updateBlock, moveAddition, removeAddition, addBlock, toggleBlock };
  });
  const handlers = useMemo<BlockHandlers>(
    () => ({
      update: (id, updates) => latestHandlers.current.updateBlock(id, updates),
      move: (id, direction) => latestHandlers.current.moveAddition(id, direction),
      remove: (id) => latestHandlers.current.removeAddition(id),
      toggle: (id, byPointer) => latestHandlers.current.toggleBlock(id, byPointer),
      insert: (type, index) => latestHandlers.current.addBlock(type, index),
      register: (id, element) => {
        if (element) elements.current.set(id, element);
        else elements.current.delete(id);
      },
    }),
    [elements],
  );

  return (
    <section className="document-content-editor" aria-labelledby="document-content-title">
      <div className="panel-heading">
        <h2 id="document-content-title">Edit This Document</h2>
        <span className="panel-count">
          {editableBlocks.length} {editableBlocks.length === 1 ? "block" : "blocks"}
        </span>
      </div>
      <p className="placeholder-help">
        Changes here apply only to this document, not to the saved template. Blocks from the
        template can be edited but not removed.
      </p>

      {removal && <UndoNotice message={removal.message} undo={removal.undo} />}

      <BlockNavigator
        blocks={editableBlocks.map(({ block }) => block)}
        elements={elements}
        idPrefix="document-"
        onGoTo={onGoTo}
      />

      {editableBlocks.length > 0 && (
        <div className="block-list" role="list" aria-label="Editable document content">
          {editableBlocks.map(({ block, position, isAddition }, index) => (
            <DocumentBlockItem
              block={block}
              handlers={handlers}
              index={index}
              isAddition={isAddition}
              isLast={index === editableBlocks.length - 1}
              key={block.id}
              lastPosition={templateBlocks.length}
              open={openBlockId === block.id}
              position={position}
            />
          ))}
        </div>
      )}

      <section aria-labelledby="document-add-block-title" className="add-block-section">
        <h3 id="document-add-block-title">Add a Block at the End</h3>
        <BlockPalette onAdd={(type) => addBlock(type, editableBlocks.length)} />
      </section>

      {dialogBlock?.tableData && (
        <TableEditorDialog
          block={dialogBlock}
          blockId={dialogBlock.id}
          idPrefix="preview-edit-"
          key={dialogBlock.id}
          onBlockChange={(updates) => updateBlock(dialogBlock.id, updates)}
          onChange={(tableData) => updateBlock(dialogBlock.id, { tableData })}
          onClose={onTableDialogClose}
          table={dialogBlock.tableData}
        />
      )}
    </section>
  );
}

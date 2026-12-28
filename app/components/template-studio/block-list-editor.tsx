"use client";

import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import type { DropResult } from "@hello-pangea/dnd";
import { deepEqual } from "../../lib/deep-equal";
import type { BlockType, TemplateBlock } from "../../types/template";
import BlockCard from "./block-card";
import { focusBlockToggle } from "./block-focus";
import BlockInserter, { BlockPalette } from "./block-inserter";
import BlockNavigator from "./block-navigator";
import { getBlockDefinition } from "./blocks";

/** Callbacks that keep their identity across renders, so unchanged cards can skip rendering. */
type BlockHandlers = {
  update: (id: string, updates: Partial<TemplateBlock>) => void;
  move: (fromIndex: number, toIndex: number) => void;
  remove: (index: number) => void;
  toggle: (id: string, byPointer: boolean) => void;
  insert: (type: BlockType, index: number) => void;
  register: (id: string, element: HTMLElement | null) => void;
};

type BlockItemProps = {
  block: TemplateBlock;
  index: number;
  isLast: boolean;
  open: boolean;
  hint?: string;
  idPrefix: string;
  handlers: BlockHandlers;
};

/**
 * One block card. Typing anywhere re-renders the page, and blocks can arrive
 * as new (but equal) objects because drafts are re-read from storage.
 * Comparing by content lets the other cards skip rendering, which made typing
 * lag in long documents.
 */
const BlockItem = memo(
  function BlockItem({ block, index, isLast, open, hint, idPrefix, handlers }: BlockItemProps) {
    const label = getBlockDefinition(block.type).label.toLowerCase();
    return (
      <Draggable disableInteractiveElementBlocking draggableId={block.id} index={index}>
        {(provided, snapshot) => (
          <BlockCard
            handle={
              <button
                {...provided.dragHandleProps}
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
                  onClick={() => handlers.move(index, index - 1)}
                  type="button"
                >
                  Move up
                </button>
                <button
                  aria-label={`Move down ${label} block ${index + 1}`}
                  className="block-action"
                  disabled={isLast}
                  onClick={() => handlers.move(index, index + 1)}
                  type="button"
                >
                  Move down
                </button>
                <button
                  aria-label={`Remove ${label} block ${index + 1}`}
                  className="block-action block-action-danger"
                  onClick={() => handlers.remove(index)}
                  type="button"
                >
                  Remove
                </button>
              </>
            }
            articleProps={{
              ...provided.draggableProps,
              style: provided.draggableProps.style,
            }}
            block={block}
            cardRef={(element) => {
              provided.innerRef(element);
              handlers.register(block.id, element);
            }}
            dragging={snapshot.isDragging}
            footer={
              !isLast && <BlockInserter onAdd={(type) => handlers.insert(type, index + 1)} />
            }
            hint={hint}
            idPrefix={idPrefix}
            index={index}
            onChange={(updates) => handlers.update(block.id, updates)}
            onToggle={(byPointer) => handlers.toggle(block.id, byPointer)}
            open={open}
          />
        )}
      </Draggable>
    );
  },
  (previous, next) =>
    previous.index === next.index &&
    previous.isLast === next.isLast &&
    previous.open === next.open &&
    previous.hint === next.hint &&
    previous.idPrefix === next.idPrefix &&
    previous.handlers === next.handlers &&
    deepEqual(previous.block, next.block),
);

/**
 * The list of blocks with everything that can be done to it: open, edit, add,
 * drag, move and remove. The Template Builder and the document editor both use
 * it, so that editing a document works just like editing a template.
 */
export default function BlockListEditor({
  blocks,
  onChange,
  elements,
  openBlockId,
  onOpenBlockChange,
  onGoTo,
  onAnnounce,
  label,
  idPrefix = "",
  blockHint,
}: {
  blocks: TemplateBlock[];
  onChange: (update: (blocks: TemplateBlock[]) => TemplateBlock[]) => void;
  /** The block cards, by block id. */
  elements: { current: Map<string, HTMLElement> };
  openBlockId: string | null;
  onOpenBlockChange: (blockId: string | null) => void;
  /** Opens a block and moves focus into it. */
  onGoTo: (blockId: string) => void;
  /** Tells screen readers what an action did. */
  onAnnounce: (message: string) => void;
  /** Names the list for assistive technology. */
  label: string;
  /** Put before each block input's id. */
  idPrefix?: string;
  /** A note shown in an open block. */
  blockHint?: (block: TemplateBlock) => string | undefined;
}) {
  const previousPositions = useRef<Map<string, number> | null>(null);
  const addSection = useRef<HTMLElement>(null);
  const addTitleId = `${idPrefix}add-block-title`;
  const nameOf = (block: TemplateBlock) => getBlockDefinition(block.type).label.toLowerCase();

  // Blocks slide to their new places after Move up and Move down.
  useLayoutEffect(() => {
    const previous = previousPositions.current;
    previousPositions.current = null;
    if (!previous || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    for (const [id, element] of elements.current) {
      const previousTop = previous.get(id);
      if (previousTop === undefined) continue;

      const offset = previousTop - element.getBoundingClientRect().top;
      if (offset === 0) continue;

      element.animate(
        [{ transform: `translateY(${offset}px)` }, { transform: "translateY(0)" }],
        { duration: 240, easing: "ease-in-out" },
      );
    }
  }, [blocks, elements]);

  function reorder(fromIndex: number, toIndex: number) {
    // Until the author opens a block, the first one is open. Name it, so that
    // moving it doesn't open whichever block becomes first instead.
    onOpenBlockChange(openBlockId);
    onChange((current) => {
      const next = [...current];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return current;
      next.splice(toIndex, 0, moved);
      return next;
    });
  }

  function handleDragEnd({ destination, source }: DropResult) {
    if (destination && destination.index !== source.index) {
      reorder(source.index, destination.index);
    }
  }

  function move(fromIndex: number, toIndex: number) {
    const block = blocks[fromIndex];
    if (!block || toIndex < 0 || toIndex >= blocks.length) return;
    previousPositions.current = new Map(
      [...elements.current].map(([id, element]) => [id, element.getBoundingClientRect().top]),
    );
    reorder(fromIndex, toIndex);
    onAnnounce(`Moved ${nameOf(block)} block to position ${toIndex + 1} of ${blocks.length}.`);
  }

  function update(id: string, updates: Partial<TemplateBlock>) {
    onChange((current) =>
      current.map((block) => (block.id === id ? { ...block, ...updates } : block)),
    );
  }

  function insert(type: BlockType, index: number) {
    const block = getBlockDefinition(type).create();
    onChange((current) => [...current.slice(0, index), block, ...current.slice(index)]);
    onAnnounce(`Added ${nameOf(block)} block ${index + 1}.`);
    onGoTo(block.id);
  }

  function remove(index: number) {
    const removed = blocks[index];
    if (!removed) return;
    onChange((current) => current.filter((block) => block.id !== removed.id));
    onOpenBlockChange(null);
    onAnnounce(`Removed ${nameOf(removed)} block ${index + 1}. Select Undo to put it back.`);
    // The Remove button is gone, so focus goes to the block that took its
    // place, or to the buttons that add one when none are left.
    const neighbor = blocks[index + 1] ?? blocks[index - 1];
    if (neighbor) focusBlockToggle(elements, neighbor.id);
    else addSection.current?.querySelector("button")?.focus();
  }

  function toggle(id: string, byPointer: boolean) {
    if (openBlockId === id) onOpenBlockChange(null);
    else if (byPointer) onGoTo(id);
    else onOpenBlockChange(id);
  }

  // The cards call the latest handlers through a ref, so the handlers object
  // itself never changes and does not make every card re-render.
  const latest = useRef({ update, move, remove, toggle, insert });
  useLayoutEffect(() => {
    latest.current = { update, move, remove, toggle, insert };
  });
  const handlers = useMemo<BlockHandlers>(
    () => ({
      update: (id, updates) => latest.current.update(id, updates),
      move: (fromIndex, toIndex) => latest.current.move(fromIndex, toIndex),
      remove: (index) => latest.current.remove(index),
      toggle: (id, byPointer) => latest.current.toggle(id, byPointer),
      insert: (type, index) => latest.current.insert(type, index),
      register: (id, element) => {
        if (element) elements.current.set(id, element);
        else elements.current.delete(id);
      },
    }),
    [elements],
  );

  return (
    <>
      <BlockNavigator
        blocks={blocks}
        elements={elements}
        idPrefix={idPrefix || "builder-"}
        onGoTo={onGoTo}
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
              aria-label={label}
              className="block-list"
              ref={provided.innerRef}
              role="list"
            >
              {blocks.map((block, index) => (
                <BlockItem
                  block={block}
                  handlers={handlers}
                  hint={blockHint?.(block)}
                  idPrefix={idPrefix}
                  index={index}
                  isLast={index === blocks.length - 1}
                  key={block.id}
                  open={openBlockId === block.id}
                />
              ))}
              {provided.placeholder}
            </div>
          )}
        </Droppable>
      </DragDropContext>
      <section aria-labelledby={addTitleId} className="add-block-section" ref={addSection}>
        <h3 id={addTitleId}>Add a Block at the End</h3>
        <BlockPalette onAdd={(type) => insert(type, blocks.length)} />
      </section>
    </>
  );
}

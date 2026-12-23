"use client";

import { useId, useLayoutEffect, useRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
import type { TemplateBlock } from "../../types/template";
import { blockText, getBlockDefinition } from "./blocks";
import BlockOptions from "./block-options";

/**
 * One block in the list. Closed, it is a single row showing what the block
 * says; open, it holds the block's editor. Only the open block mounts its
 * editor, which keeps long documents short on screen and quick to type in.
 *
 * Blocks open only when the author asks (by selecting the row, the preview, or
 * a shortcut), never on scroll (ATAG 2.0 A.3.2.3).
 */
export default function BlockCard({
  block,
  index,
  idPrefix,
  open,
  dragging = false,
  hint,
  handle,
  actions,
  footer,
  articleProps,
  cardRef,
  onToggle,
  onChange,
}: {
  block: TemplateBlock;
  index: number;
  idPrefix: string;
  open: boolean;
  dragging?: boolean;
  hint?: ReactNode;
  /** Drag handle, always shown. */
  handle?: ReactNode;
  /** Move and remove buttons, shown while the block is open. */
  actions?: ReactNode;
  /** Shown under the open block's editor. */
  footer?: ReactNode;
  articleProps?: ComponentPropsWithoutRef<"article">; // drag-and-drop props in the builder
  cardRef: (element: HTMLElement | null) => void;
  /** `byPointer` is false when the button was pressed from the keyboard or a screen reader. */
  onToggle: (byPointer: boolean) => void;
  onChange: (updates: Partial<TemplateBlock>) => void;
}) {
  const { label, Editor } = getBlockDefinition(block.type);
  const bodyId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const topBeforeToggle = useRef<number | null>(null);

  // Opening a block closes the one that was open. If that one was above, this
  // row would jump up the page, so scroll by the difference to keep it still.
  useLayoutEffect(() => {
    const before = topBeforeToggle.current;
    topBeforeToggle.current = null;
    if (before === null || !toggleRef.current) return;
    const shift = toggleRef.current.getBoundingClientRect().top - before;
    if (Math.abs(shift) > 1) window.scrollBy({ top: shift, behavior: "instant" });
  }, [open]);

  return (
    <article
      {...articleProps}
      aria-label={`${label} block ${index + 1}`}
      // The block highlighted in the preview, for assistive technology too (ATAG 2.0 A.2.2.1).
      aria-current={open ? "true" : undefined}
      className={`editor-block${dragging ? " is-dragging" : ""}${open ? " is-open" : ""}`}
      data-block-id={block.id}
      ref={cardRef}
      role="listitem"
    >
      <div className="editor-block-top">
        {handle}
        <button
          aria-controls={open ? bodyId : undefined}
          aria-expanded={open}
          className="block-toggle"
          onClick={(event) => {
            topBeforeToggle.current = event.currentTarget.getBoundingClientRect().top;
            onToggle(event.detail > 0);
          }}
          ref={toggleRef}
          type="button"
        >
          <span className="block-kind">
            {label}
            {block.type === "heading" && ` ${(block.headingLevel ?? "h2").toUpperCase()}`}
          </span>{" "}
          {!open && (
            <span className="block-text" lang={block.lang || undefined}>
              {blockText(block)}
            </span>
          )}
        </button>
        {open && actions && <div className="block-actions">{actions}</div>}
      </div>
      {open && (
        <div className="editor-block-body" id={bodyId}>
          {hint && <p className="field-hint block-hint">{hint}</p>}
          <Editor block={block} idPrefix={idPrefix} onChange={onChange} />
          <BlockOptions block={block} idPrefix={idPrefix} onChange={onChange} />
          {footer}
        </div>
      )}
    </article>
  );
}

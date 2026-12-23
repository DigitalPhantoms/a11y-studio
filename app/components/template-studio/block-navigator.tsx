"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TemplateBlock } from "../../types/template";
import { describeBlock, getBlockDefinition } from "./blocks";

/**
 * Keyboard navigation by structure (ATAG 2.0 A.3.4.1): an outline of the
 * blocks that moves focus to the chosen block's editor, and Alt+Page Down /
 * Alt+Page Up to go to the next or previous block from anywhere on the page.
 */

/** Alt+Page Down goes to the next block, Alt+Page Up to the previous one. */
export function blockNavigationShortcut(event: {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): "next" | "previous" | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.key === "PageDown") return "next";
  if (event.key === "PageUp") return "previous";
  return null;
}

export default function BlockNavigator({
  blocks,
  elements,
  idPrefix,
  onGoTo,
}: {
  blocks: TemplateBlock[];
  /** The block cards, by block id, in any order. */
  elements: { current: Map<string, HTMLElement> };
  idPrefix: string;
  /** Opens the block and moves focus into it. */
  onGoTo: (id: string) => void;
}) {
  const [announcement, setAnnouncement] = useState("");
  const titleId = `${idPrefix}block-outline-title`;

  function announce(message: string) {
    // A repeated message is changed slightly so screen readers say it again.
    setAnnouncement((previous) => (previous === message ? `${message} ` : message));
  }

  function goTo(index: number) {
    const block = blocks[index];
    if (!block) return;
    onGoTo(block.id);
    announce(`${getBlockDefinition(block.type).label} block ${index + 1} of ${blocks.length}.`);
  }

  // The listener is added once and calls the latest handler.
  const step = useRef((direction: "next" | "previous") => void direction);
  useLayoutEffect(() => {
    step.current = (direction) => {
      if (blocks.length === 0) return;
      const focused = document.activeElement;
      const current = blocks.findIndex((block) =>
        Boolean(focused && elements.current.get(block.id)?.contains(focused)),
      );
      if (current < 0) {
        goTo(direction === "next" ? 0 : blocks.length - 1);
      } else if (direction === "next" && current === blocks.length - 1) {
        announce("This is the last block.");
      } else if (direction === "previous" && current === 0) {
        announce("This is the first block.");
      } else {
        goTo(current + (direction === "next" ? 1 : -1));
      }
    };
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      const direction = blockNavigationShortcut(event);
      // A modal dialog keeps focus inside it, so leave its keys alone.
      if (!direction || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      step.current(direction);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <nav aria-labelledby={titleId} className="block-outline">
      <details className="disclosure">
        <summary id={titleId}>
          Go to a block <span className="optional-label">({blocks.length})</span>
        </summary>
        <p className="field-hint">
          Press Alt+Page Down for the next block and Alt+Page Up for the previous one
          (Option+Fn+Down and Option+Fn+Up on a Mac).{" "}
          <Link href="/how-to-use#keyboard-shortcuts">All keyboard shortcuts</Link>
        </p>
        {blocks.length === 0 ? (
          <p className="field-hint">There are no blocks yet.</p>
        ) : (
          <ol className="block-outline-list">
            {blocks.map((block, index) => {
              const level = block.type === "heading" ? Number((block.headingLevel ?? "h2").slice(1)) : 0;
              return (
                <li
                  className={level ? `block-outline-heading block-outline-level-${level}` : undefined}
                  key={block.id}
                >
                  <button className="block-outline-button" onClick={() => goTo(index)} type="button">
                    {describeBlock(block)}
                    {level > 0 && <span className="sr-only">, level {level}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </details>
      <div aria-live="polite" className="sr-only" role="status">
        {announcement}
      </div>
    </nav>
  );
}

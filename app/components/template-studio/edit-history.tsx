"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  emptyHistory,
  historyShortcut,
  recordEdit,
  redo,
  undo,
  type TemplateHistory,
} from "../../lib/template-history";
import type { Template } from "../../types/template";

/** Undo and redo, the same in the Template Builder and the document editor. */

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
 * edits of their own, so the history leaves both alone.
 */
function handlesOwnUndo(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('dialog, [role="dialog"]')) return true;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

/** A live region's message, and a setter that has screen readers say repeats again. */
export function useAnnouncement() {
  const [announcement, setAnnouncement] = useState("");
  // A repeated message is changed slightly so screen readers say it again.
  const announce = (message: string) =>
    setAnnouncement((previous) => (previous === message ? `${message} ` : message));
  return { announcement, announce };
}

export function useEditHistory<T extends Template>({
  subject,
  current,
  onRestore,
  announce,
}: {
  subject: "template" | "document";
  /** Null while it is still loading. */
  current: T | null;
  onRestore: (state: T) => void;
  announce: (message: string) => void;
}) {
  // In memory only. The ref is read while recording, which can happen several
  // times between renders; the state copy re-renders the buttons.
  const historyRef = useRef<TemplateHistory<T>>(emptyHistory);
  const [history, setHistory] = useState<TemplateHistory<T>>(emptyHistory);
  const commit = (next: TemplateHistory<T>) => {
    historyRef.current = next;
    setHistory(next);
  };

  function record(previous: T, next: T) {
    commit(recordEdit(historyRef.current, previous, next, Date.now()));
  }

  function step(direction: "undo" | "redo") {
    if (!current) return;
    const move = (direction === "undo" ? undo : redo)(historyRef.current, current);
    commit(move.history);
    if (move.template) {
      onRestore(move.template);
      announce(`${direction === "undo" ? "Undid" : "Redid"} ${move.label}.`);
    } else if (move.stale) {
      announce(`The ${subject} was changed in another tab, so there is nothing to ${direction}.`);
    } else {
      announce(`Nothing to ${direction}.`);
    }
  }

  // The shortcut listener is added once and calls the latest handler.
  const latestStep = useRef(step);
  useLayoutEffect(() => {
    latestStep.current = step;
  });
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      const direction = historyShortcut(event);
      if (!direction || handlesOwnUndo(event.target)) return;
      event.preventDefault();
      latestStep.current(direction);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  return {
    record,
    step,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}

export function HistoryButtons({
  canUndo,
  canRedo,
  onStep,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onStep: (direction: "undo" | "redo") => void;
}) {
  return (
    <div className="history-actions" role="group" aria-label="Edit history">
      {/* aria-disabled, not disabled, so focus stays on the button when the history runs out. */}
      <button
        aria-disabled={!canUndo}
        aria-keyshortcuts="Control+Z Meta+Z"
        className="button button-quiet button-small"
        onClick={() => onStep("undo")}
        type="button"
      >
        Undo
      </button>
      <button
        aria-disabled={!canRedo}
        aria-keyshortcuts="Control+Shift+Z Control+Y Meta+Shift+Z"
        className="button button-quiet button-small"
        onClick={() => onStep("redo")}
        type="button"
      >
        Redo
      </button>
    </div>
  );
}

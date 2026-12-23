"use client";

import { useEffect, useRef } from "react";

export type UndoAction = {
  /** Read out with the button, e.g. "Undo removing Annual report". */
  label: string;
  run: () => void;
};

/**
 * A success message with an Undo button, for actions such as removing a saved
 * template (ATAG 2.0 A.4.1.1). The removed item's own button is gone, so
 * focus moves to Undo instead of being lost to the page.
 */
export default function UndoNotice({
  message,
  undo,
}: {
  message: string;
  undo?: UndoAction;
}) {
  const undoButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (undo) undoButton.current?.focus();
  }, [undo]);

  if (!message) return null;
  return (
    <div className="success-alert undo-notice" role="status">
      <p>{message}</p>
      {undo && (
        <button
          aria-label={undo.label}
          className="button button-secondary button-small"
          onClick={undo.run}
          ref={undoButton}
          type="button"
        >
          Undo
        </button>
      )}
    </div>
  );
}

"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * A destructive action in two steps: the first button shows a warning and the
 * button that does it, and moves focus there.
 */
export default function ConfirmAction({
  label,
  warning,
  confirmLabel,
  onConfirm,
}: {
  label: string;
  warning: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const warningId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) confirmRef.current?.focus();
    // Done or cancelled: the button that had focus is gone, so go back to the first one.
    else if (wasOpen.current) openRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  if (!open) {
    return (
      <button ref={openRef} type="button" className="button button-secondary" onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="settings-confirm" role="group" aria-label={label}>
      <p id={warningId}>{warning}</p>
      <div className="settings-actions">
        <button
          ref={confirmRef}
          type="button"
          className="button button-primary"
          aria-describedby={warningId}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              setBusy(false);
              setOpen(false);
            }
          }}
        >
          {confirmLabel}
        </button>
        <button type="button" className="button button-secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

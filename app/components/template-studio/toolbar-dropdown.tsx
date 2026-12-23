"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * A toggle button that opens a panel of controls, styled with the site's
 * .dropdown, .dropdown-toggle and .dropdown-menu classes. It keeps a crowded
 * rich text toolbar short: the fields live in the panel, not on the toolbar.
 *
 * This is a disclosure, not an ARIA menu: the panel holds form fields, so the
 * toggle only reports whether it is expanded. Escape closes it and returns focus
 * to the toggle; so does a click or Tab to anywhere outside it.
 */
export default function ToolbarDropdown({
  label,
  children,
  toggleClassName = "dropdown-toggle",
}: {
  label: string;
  /** Add data-close-menu to a button or link inside that should also close the panel. */
  children: ReactNode;
  toggleClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);

  return (
    <span
      className="dropdown"
      onBlur={(event) => {
        // relatedTarget is null when a button is clicked in Safari, so only
        // close when focus clearly moved somewhere outside the dropdown.
        const next = event.relatedTarget as Node | null;
        if (next && !rootRef.current?.contains(next)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // Stop Escape reaching a surrounding dialog, which would close it too.
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        toggleRef.current?.focus();
      }}
      ref={rootRef}
    >
      <button
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        className={toggleClassName}
        onClick={() => setOpen((current) => !current)}
        ref={toggleRef}
        type="button"
      >
        {label}
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div
          aria-label={label}
          className="dropdown-menu toolbar-dropdown-menu"
          id={menuId}
          onClick={(event) => {
            if (!(event.target as Element).closest("[data-close-menu]")) return;
            setOpen(false);
            toggleRef.current?.focus();
          }}
          role="group"
        >
          {children}
        </div>
      )}
    </span>
  );
}

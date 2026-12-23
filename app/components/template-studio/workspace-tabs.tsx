"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

export type WorkspaceTab<Id extends string> = { id: Id; label: string; content: ReactNode };

/**
 * Splits an editor into views with the ARIA tabs pattern: one tab stop, and the
 * arrow keys, Home and End move between tabs. Every panel stays mounted, so
 * switching keeps what was typed and which block is open.
 */
export default function WorkspaceTabs<Id extends string>({
  label,
  idPrefix,
  tabs,
  active,
  onChange,
  afterList,
  className,
}: {
  label: string;
  idPrefix: string;
  tabs: WorkspaceTab<Id>[];
  active: Id;
  onChange: (id: Id) => void;
  /** Shown between the tabs and the open panel, such as a status line for the panel's actions. */
  afterList?: ReactNode;
  className?: string;
}) {
  const buttons = useRef(new Map<Id, HTMLButtonElement>());

  function handleKeyDown(event: KeyboardEvent) {
    const index = tabs.findIndex((tab) => tab.id === active);
    const last = tabs.length - 1;
    const targets: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(tabs[next].id);
    buttons.current.get(tabs[next].id)?.focus();
  }

  return (
    <>
      <div aria-label={label} className={className ? `workspace-tabs ${className}` : "workspace-tabs"} onKeyDown={handleKeyDown} role="tablist">
        {tabs.map((tab) => (
          <button
            aria-controls={`${idPrefix}panel-${tab.id}`}
            aria-selected={tab.id === active}
            className="workspace-tab"
            id={`${idPrefix}tab-${tab.id}`}
            key={tab.id}
            onClick={() => onChange(tab.id)}
            ref={(element) => {
              if (element) buttons.current.set(tab.id, element);
              else buttons.current.delete(tab.id);
            }}
            role="tab"
            tabIndex={tab.id === active ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </div>
      {afterList}
      {tabs.map((tab) => (
        <div
          aria-labelledby={`${idPrefix}tab-${tab.id}`}
          className="workspace-tab-panel"
          hidden={tab.id !== active}
          id={`${idPrefix}panel-${tab.id}`}
          key={tab.id}
          role="tabpanel"
        >
          {tab.content}
        </div>
      ))}
    </>
  );
}

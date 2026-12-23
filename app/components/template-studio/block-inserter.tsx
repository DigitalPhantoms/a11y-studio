"use client";

import { useId, useState } from "react";
import type { BlockType } from "../../types/template";
import { getBlockDefinition } from "./blocks";
import { getPaletteGroups } from "./modes";

/** Every type of block, in small named groups so the right one is quick to find. */
export function BlockPalette({ onAdd }: { onAdd: (type: BlockType) => void }) {
  return (
    <div className="block-palette">
      {getPaletteGroups().map(({ label, types }) => (
        <div aria-label={label} className="block-palette-group" key={label} role="group">
          <span aria-hidden="true" className="block-palette-label">
            {label}
          </span>
          <div className="add-block-actions">
            {types.map((type) => (
              <button
                className="add-block-button"
                key={type}
                onClick={() => onAdd(type)}
                type="button"
              >
                <span aria-hidden="true">+</span> {getBlockDefinition(type).label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** "Add block below", under the open block: shows the palette and adds right there. */
export default function BlockInserter({ onAdd }: { onAdd: (type: BlockType) => void }) {
  const [open, setOpen] = useState(false);
  const paletteId = useId();

  return (
    <div className="block-inserter">
      <button
        aria-controls={open ? paletteId : undefined}
        aria-expanded={open}
        className="block-inserter-toggle"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span aria-hidden="true">{open ? "−" : "+"}</span> Add block below
      </button>
      {open && (
        <div id={paletteId}>
          <BlockPalette
            onAdd={(type) => {
              setOpen(false);
              onAdd(type);
            }}
          />
        </div>
      )}
    </div>
  );
}

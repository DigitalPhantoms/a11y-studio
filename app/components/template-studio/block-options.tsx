"use client";

import type { TemplateBlock } from "../../types/template";
import BlockLanguage from "./block-language";
import BlockStyleToolbar from "./block-style-toolbar";

/** Blocks with nothing to lay out or read aloud. */
const WITHOUT_OPTIONS = new Set<TemplateBlock["type"]>(["page-break", "divider"]);

/** Blocks whose text toolbar already has the alignment buttons. */
const ALIGNED_IN_TOOLBAR = new Set<TemplateBlock["type"]>(["paragraph", "heading", "callout"]);

/**
 * The settings most blocks never need: size, spacing, indent and language. They
 * stay behind one button, in the same place for every type of block, and the
 * button says when something in there was changed.
 *
 * A table keeps these in its own dialog, with the rest of its settings.
 */
export default function BlockOptions({
  block,
  idPrefix,
  onChange,
}: {
  block: TemplateBlock;
  idPrefix: string;
  onChange: (updates: Partial<TemplateBlock>) => void;
}) {
  if (WITHOUT_OPTIONS.has(block.type) || block.type === "table") return null;
  const changed = Boolean(block.style) || block.lang !== undefined;

  return (
    <details className="disclosure block-options">
      <summary>
        Spacing and language
        {changed && <span className="block-options-changed">Changed</span>}
      </summary>
      <div aria-label="Block layout" className="block-options-fields" role="group">
        <BlockStyleToolbar
          block={block}
          idPrefix={idPrefix}
          onChange={onChange}
          showAlign={block.type !== "image" && !ALIGNED_IN_TOOLBAR.has(block.type)}
          showSize={block.type !== "image"}
        />
      </div>
      <BlockLanguage block={block} idPrefix={idPrefix} onChange={onChange} />
    </details>
  );
}

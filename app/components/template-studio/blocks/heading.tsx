"use client";
import { richTextPlainText } from "../../../lib/rich-text";
import { RichTextEditor } from "./rich-text";
import { AlignmentButtons } from "../block-style-toolbar";
import type { TemplateBlock } from "../../../types/template";
import type { BlockDefinition, BlockEditorProps } from "./registry";

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  const levelId = `${idPrefix}heading-level-${block.id}`;
  const textId = `${idPrefix}heading-text-${block.id}`;
  return (
    <div className="heading-editor-fields">
      <label className="sr-only" htmlFor={levelId}>Heading level</label>
      <select
        id={levelId}
        className="level-select"
        data-skip-initial-focus
        value={block.headingLevel ?? "h2"}
        onChange={(e) =>
          onChange({ headingLevel: e.target.value as NonNullable<TemplateBlock["headingLevel"]> })
        }
      >
        <option value="h2">H2</option>
        <option value="h3">H3</option>
        <option value="h4">H4</option>
        <option value="h5">H5</option>
        <option value="h6">H6</option>
      </select>
      <label className="sr-only" htmlFor={textId}>Heading text</label>
      <RichTextEditor
        id={textId}
        inline
        value={block.textContent ?? ""}
        onChange={(textContent) => onChange({ textContent })}
        placeholder="Write a descriptive heading"
        toolbarEnd={<AlignmentButtons block={block} onChange={onChange} />}
      />
    </div>
  );
}

export const headingBlock: BlockDefinition = {
  type: "heading",
  label: "Heading",
  create: () => ({ id: crypto.randomUUID(), type: "heading", headingLevel: "h2", textContent: "" }),
  summary: (b) => richTextPlainText(b.textContent ?? ""),
  Editor,
};
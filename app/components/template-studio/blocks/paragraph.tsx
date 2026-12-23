"use client";
import { richTextPlainText } from "../../../lib/rich-text";
import { RichTextEditor } from "./rich-text";
import { AlignmentButtons } from "../block-style-toolbar";
import type { BlockDefinition, BlockEditorProps } from "./registry";

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  const id = `${idPrefix}paragraph-${block.id}`;
  return (
    <>
      <label className="sr-only" htmlFor={id}>Paragraph text</label>
      <RichTextEditor
        id={id}
        value={block.textContent ?? ""}
        onChange={(textContent) => onChange({ textContent })}
        placeholder="Write your paragraph"
        toolbarEnd={<AlignmentButtons block={block} onChange={onChange} />}
      />
    </>
  );
}

export const paragraphBlock: BlockDefinition = {
  type: "paragraph",
  label: "Paragraph",
  create: () => ({ id: crypto.randomUUID(), type: "paragraph", textContent: "" }),
  summary: (b) => richTextPlainText(b.textContent ?? ""),
  Editor,
};
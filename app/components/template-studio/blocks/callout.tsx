"use client";
import { richTextPlainText } from "../../../lib/rich-text";
import { RichTextEditor } from "./rich-text";
import { AlignmentButtons } from "../block-style-toolbar";
import type { BlockDefinition, BlockEditorProps } from "./registry";

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  const data = block.calloutData ?? { title: "", content: "" };
  const titleId = `${idPrefix}callout-title-${block.id}`;
  const bodyId = `${idPrefix}callout-body-${block.id}`;
  return (
    <div className="callout-editor-fields">
      <label className="field-label" htmlFor={titleId}>Callout title</label>
      <input
        id={titleId}
        className="text-input"
        value={data.title}
        onChange={(e) => onChange({ calloutData: { ...data, title: e.target.value } })}
        placeholder="Important note"
      />
      <label className="field-label" htmlFor={bodyId}>Callout text</label>
      <RichTextEditor
        id={bodyId}
        value={data.content}
        onChange={(content) => onChange({ calloutData: { ...data, content } })}
        placeholder="Write the callout text"
        toolbarEnd={<AlignmentButtons block={block} onChange={onChange} />}
      />
    </div>
  );
}

export const calloutBlock: BlockDefinition = {
  type: "callout",
  label: "Callout",
  create: () => ({
    id: crypto.randomUUID(),
    type: "callout",
    calloutData: { title: "Note", content: "" },
  }),
  summary: (b) => b.calloutData?.title || richTextPlainText(b.calloutData?.content ?? ""),
  Editor,
};
"use client";
import { richTextPlainText } from "../../../lib/rich-text";
import { RichTextEditor } from "./rich-text";
import type { BlockDefinition, BlockEditorProps } from "./registry";

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  if (!block.columns) return null;
  return (
    <div className="columns-editor-fields">
      {block.columns.map((column, i) => {
        const id = `${idPrefix}column-content-${column.id}`;
        return (
          <div key={column.id}>
            <label className="field-label" htmlFor={id}>Column {i + 1}</label>
            <RichTextEditor
              id={id}
              value={column.content}
              onChange={(content) =>
                onChange({
                  columns: block.columns!.map((c) => (c.id === column.id ? { ...c, content } : c)),
                })
              }
              placeholder={`Write content for column ${i + 1}`}
            />
          </div>
        );
      })}
    </div>
  );
}

export const columnsBlock: BlockDefinition = {
  type: "columns",
  label: "Columns",
  create: () => ({
    id: crypto.randomUUID(),
    type: "columns",
    columns: [
      { id: crypto.randomUUID(), widthRatio: 50, content: "" },
      { id: crypto.randomUUID(), widthRatio: 50, content: "" },
    ],
  }),
  summary: (b) => richTextPlainText(b.columns?.[0]?.content ?? ""),
  Editor,
};
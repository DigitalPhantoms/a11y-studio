"use client";
import { useRef, useState } from "react";
import { richTextPlainText } from "../../../lib/rich-text";
import { getFillableCells } from "../../../lib/table-fields";
import { TableEditorDialog } from "./table-editor-dialog";
import type { BlockDefinition, BlockEditorProps } from "./registry";

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  const table = block.tableData;
  const [editing, setEditing] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  if (!table) return null;

  const caption = richTextPlainText(table.caption).trim();
  const columns = table.headers.length;
  const rows = table.rows.length;
  const fillable = getFillableCells(table).length;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return (
    <div className="table-editor-fields">
      <p className="table-summary">
        <strong>{caption || "No caption yet"}</strong>
        <span>
          {plural(columns, "column")}, {plural(rows, "row")}
          {fillable > 0 ? `, ${plural(fillable, "fillable cell")}` : ""}
        </span>
      </p>
      <button
        ref={openerRef}
        id={`${idPrefix}table-edit-${block.id}`}
        className="add-block-button"
        aria-haspopup="dialog"
        onClick={() => setEditing(true)}
        type="button"
      >
        Edit table
      </button>
      {editing && (
        <TableEditorDialog
          blockId={block.id}
          block={block}
          onBlockChange={onChange}
          idPrefix={idPrefix}
          table={table}
          onChange={(tableData) => onChange({ tableData })}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

export const tableBlock: BlockDefinition = {
  type: "table",
  label: "Table",
  create: () => ({
    id: crypto.randomUUID(),
    type: "table",
    tableData: { caption: "", headers: ["Column 1", "Column 2"], rows: [["", ""]] },
  }),
  summary: (b) => richTextPlainText(b.tableData?.caption ?? ""),
  Editor,
};

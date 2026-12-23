"use client";
import { useState } from "react";
import { richTextPlainText } from "../../../lib/rich-text";
import {
  MAX_LIST_LEVEL,
  addListItem,
  canIndentListItem,
  canOutdentListItem,
  getListItemLevels,
  indentListItem,
  outdentListItem,
  removeListItem,
  setListItemContent,
  withListEdit,
  type ListEdit,
} from "../../../lib/list-levels";
import { RichTextEditor } from "./rich-text";
import type { TemplateBlock } from "../../../types/template";
import type { BlockDefinition, BlockEditorProps } from "./registry";

/** Horizontal indent per nesting level in the editor, so the outline is visible. */
const LEVEL_INDENT_REM = 1.5;

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  const [announcement, setAnnouncement] = useState("");
  const list = block.listData;
  if (!list) return null;
  const levels = getListItemLevels(list);
  const apply = (edit: ListEdit) => onChange({ listData: withListEdit(list, edit) });
  const styleId = `${idPrefix}list-style-${block.id}`;

  return (
    <div className="list-editor-fields">
      <label className="field-label" htmlFor={styleId}>List style</label>
      <select
        className="level-select"
        data-skip-initial-focus
        id={styleId}
        value={list.style}
        onChange={(e) =>
          onChange({
            listData: { ...list, style: e.target.value as NonNullable<TemplateBlock["listData"]>["style"] },
          })
        }
      >
        <option value="bulleted">Bulleted</option>
        <option value="numbered">Numbered</option>
        <option value="lettered">Lettered</option>
      </select>
      <p className="field-hint">
        Use Indent to make an item a sub-item, up to {MAX_LIST_LEVEL + 1} levels deep. Each
        level gets its own marker.
      </p>
      <div aria-live="polite" className="sr-only" role="status">
        {announcement}
      </div>

      {list.items.map((item, i) => {
        const itemId = `${idPrefix}list-item-${block.id}-${i}`;
        const level = levels[i];
        return (
          <div
            className="list-editor-row"
            key={`${block.id}-item-${i}`}
            style={{ paddingInlineStart: `${level * LEVEL_INDENT_REM}rem` }}
          >
            <div className="list-editor-item">
              <label className="field-label" htmlFor={itemId}>
                Item {i + 1}
                {level > 0 && ` (level ${level + 1})`}
              </label>
              <RichTextEditor
                id={itemId}
                inline
                value={item}
                onChange={(content) => apply(setListItemContent(list, i, content))}
                placeholder={`Write list item ${i + 1}`}
              />
            </div>
            <div className="list-editor-item-actions">
              <button
                aria-label={`Indent list item ${i + 1}`}
                className="reorder-button"
                disabled={!canIndentListItem(levels, i)}
                onClick={() => {
                  const edit = indentListItem(list, i);
                  apply(edit);
                  setAnnouncement(`Item ${i + 1} is now level ${edit.levels[i] + 1}.`);
                }}
                type="button"
              >
                Indent
              </button>
              <button
                aria-label={`Outdent list item ${i + 1}`}
                className="reorder-button"
                disabled={!canOutdentListItem(levels, i)}
                onClick={() => {
                  const edit = outdentListItem(list, i);
                  apply(edit);
                  setAnnouncement(`Item ${i + 1} is now level ${edit.levels[i] + 1}.`);
                }}
                type="button"
              >
                Outdent
              </button>
              <button
                aria-label={`Remove list item ${i + 1}`}
                className="remove-block"
                disabled={list.items.length <= 1}
                onClick={() => apply(removeListItem(list, i))}
                type="button"
              >
                Remove
              </button>
            </div>
          </div>
        );
      })}
      <button className="add-block-button" onClick={() => apply(addListItem(list))} type="button">
        <span aria-hidden="true">+</span> Add list item
      </button>
    </div>
  );
}

export const listBlock: BlockDefinition = {
  type: "list",
  label: "List",
  create: () => ({ id: crypto.randomUUID(), type: "list", listData: { style: "bulleted", items: [""] } }),
  summary: (b) => richTextPlainText(b.listData?.items[0] ?? ""),
  Editor,
};

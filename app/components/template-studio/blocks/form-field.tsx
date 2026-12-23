"use client";
import type { BlockDefinition, BlockEditorProps } from "./registry";

type FieldType = NonNullable<import("../../../types/template").TemplateBlock["fieldData"]>["fieldType"];

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  const field = block.fieldData ?? {
    fieldType: "text" as FieldType, label: "", helperText: "", required: false,
  };
  const p = `${idPrefix}field-`;
  const set = (patch: Partial<typeof field>) => onChange({ fieldData: { ...field, ...patch } });

  return (
    <div className="form-field-editor-fields">
      <label className="field-label" htmlFor={`${p}type-${block.id}`}>Field type</label>
      <select
        id={`${p}type-${block.id}`}
        className="level-select"
        data-skip-initial-focus
        value={field.fieldType}
        onChange={(e) => {
          const fieldType = e.target.value as FieldType;
          set({
            fieldType,
            options: fieldType === "select" ? (field.options ?? ["Option 1", "Option 2"]) : field.options,
          });
        }}
      >
        <option value="text">Text</option>
        <option value="textarea">Multi-line text</option>
        <option value="checkbox">Checkbox</option>
        <option value="select">Dropdown</option>
        <option value="signature">Signature</option>
      </select>

      <label className="field-label" htmlFor={`${p}label-${block.id}`}>Field label</label>
      <input
        id={`${p}label-${block.id}`}
        className="text-input"
        aria-required="true"
        value={field.label}
        onChange={(e) => set({ label: e.target.value })}
      />

      <label className="field-label" htmlFor={`${p}helper-${block.id}`}>
        Helper text <span className="optional-label">optional</span>
      </label>
      <input
        id={`${p}helper-${block.id}`}
        className="text-input"
        value={field.helperText}
        onChange={(e) => set({ helperText: e.target.value })}
      />

      {field.fieldType === "select" && (
        <>
          <label className="field-label" htmlFor={`${p}options-${block.id}`}>
            Dropdown options (one per line)
          </label>
          <textarea
            id={`${p}options-${block.id}`}
            className="text-input"
            rows={4}
            value={(field.options ?? []).join("\n")}
            onChange={(e) => set({ options: e.target.value.split("\n") })}
          />
        </>
      )}

      <label className="optional-document-toggle" htmlFor={`${p}required-${block.id}`}>
        <input
          id={`${p}required-${block.id}`}
          type="checkbox"
          checked={field.required}
          onChange={(e) => set({ required: e.target.checked })}
        />
        <span>Required field</span>
      </label>
    </div>
  );
}

export const formFieldBlock: BlockDefinition = {
  type: "form-field",
  label: "Form field",
  create: () => ({
    id: crypto.randomUUID(),
    type: "form-field",
    fieldData: { fieldType: "text", label: "Field label", helperText: "", required: false },
  }),
  summary: (b) => b.fieldData?.label ?? "",
  Editor,
};
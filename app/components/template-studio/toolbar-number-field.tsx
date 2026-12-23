"use client";

/** Empty or non-numeric text means "not set", so the default is used. */
export function parseNumber(raw: string): number | undefined {
  if (raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * A small labelled number input that fits inside a rich text toolbar group
 * (the `toolbarExtras` slot of RichTextEditor). Leave it empty to use the default.
 */
export default function ToolbarNumberField({
  id,
  label,
  value,
  placeholder = "Default",
  min,
  max,
  step = 1,
  hint,
  onChange,
}: {
  id: string;
  label: string;
  value: number | undefined;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Optional note shown beside the field, e.g. when the value had to be adjusted. */
  hint?: string;
  onChange: (value: number | undefined) => void;
}) {
  return (
    <span className="toolbar-field">
      <label htmlFor={id}>{label}</label>
      <input
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="text-input toolbar-number"
        id={id}
        inputMode="decimal"
        max={max}
        min={min}
        onChange={(event) => onChange(parseNumber(event.target.value))}
        placeholder={placeholder}
        step={step}
        type="number"
        value={value ?? ""}
      />
      {hint && (
        <span className="toolbar-field-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </span>
  );
}

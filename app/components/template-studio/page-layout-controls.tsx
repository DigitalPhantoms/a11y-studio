"use client";

import {
  DEFAULT_PAGE_LAYOUT,
  setLayoutValue,
  type PageLayout,
} from "../../lib/pdf-layout";
import { parseNumber } from "../template-studio/toolbar-number-field";

type Field = { key: keyof PageLayout; label: string; step: number };

// The header and footer distances live in the header and footer text editors.
const GROUPS: Array<{ legend: string; fields: Field[] }> = [
  {
    legend: "Page margins (mm)",
    fields: [
      { key: "marginTopMm", label: "Top", step: 1 },
      { key: "marginBottomMm", label: "Bottom", step: 1 },
      { key: "marginLeftMm", label: "Left", step: 1 },
      { key: "marginRightMm", label: "Right", step: 1 },
    ],
  },
  {
    legend: "Text size",
    fields: [
      { key: "bodyFontSizePt", label: "Body text (pt)", step: 0.5 },
      { key: "h1FontSizePt", label: "Heading 1 (pt)", step: 0.5 },
      { key: "h2FontSizePt", label: "Heading 2 (pt)", step: 0.5 },
      { key: "h3FontSizePt", label: "Heading 3 (pt)", step: 0.5 },
      { key: "h4FontSizePt", label: "Heading 4 (pt)", step: 0.5 },
      { key: "h5FontSizePt", label: "Heading 5 (pt)", step: 0.5 },
      { key: "h6FontSizePt", label: "Heading 6 (pt)", step: 0.5 },
      { key: "runningFontSizePx", label: "Header, footer and page numbers (px)", step: 0.5 },
      { key: "lineHeight", label: "Line spacing (multiple of text size)", step: 0.05 },
    ],
  },
];

/**
 * Template-level PDF layout settings: margins and text sizes. Mount it in the
 * document details panel:
 *
 *   <PageLayoutControls
 *     layout={template.layout}
 *     onChange={(layout) => setTemplate((current) => ({ ...current, layout }))}
 *   />
 *
 * Empty fields use the defaults. Values are clamped when the PDF is built
 * (see resolveLayout), so out-of-range numbers are safe.
 */
export default function PageLayoutControls({
  layout,
  onChange,
}: {
  layout: Partial<PageLayout> | undefined;
  onChange: (layout: Partial<PageLayout> | undefined) => void;
}) {
  return (
    <details className="disclosure optional-document-field page-layout-controls">
      <summary>Change margins and text sizes</summary>
      <p className="field-hint">
        Leave a field empty to use the default. Header and footer distances are
        set in the header and footer text editors.
      </p>
      {GROUPS.map((group) => (
        <fieldset key={group.legend}>
          <legend>{group.legend}</legend>
          {group.fields.map((field) => (
            <div key={field.key}>
              <label className="field-label" htmlFor={`layout-${field.key}`}>
                {field.label}
              </label>
              <input
                className="text-input"
                id={`layout-${field.key}`}
                onChange={(event) =>
                  onChange(
                    setLayoutValue(layout, field.key, parseNumber(event.target.value)),
                  )
                }
                placeholder={String(DEFAULT_PAGE_LAYOUT[field.key])}
                step={field.step}
                type="number"
                value={layout?.[field.key] ?? ""}
              />
            </div>
          ))}
        </fieldset>
      ))}
      <button
        className="button button-secondary button-small"
        disabled={!layout}
        onClick={() => onChange(undefined)}
        type="button"
      >
        Reset layout to defaults
      </button>
    </details>
  );
}

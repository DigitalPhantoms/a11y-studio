'use client'

import type { TemplateBlock, TocMaxLevel } from "../../../types/template";

export const tocBlock = {
  type: "toc" as const,
  label: "Table of contents",
  summary: (block: TemplateBlock) => block.tocData?.title ?? "Table of contents",
  create: (): TemplateBlock => ({
    id: crypto.randomUUID(),
    type: "toc",
    tocData: { title: "Table of contents", maxLevel: "h3" },
  }),
  Editor({ block, idPrefix, onChange }: {
    block: TemplateBlock; idPrefix: string;
    onChange: (u: Partial<TemplateBlock>) => void;
  }) {
    const data = block.tocData ?? { title: "Table of contents", maxLevel: "h3" as const };
    return (
      <>
        <label className="field-label" htmlFor={`${idPrefix}toc-title-${block.id}`}>Title</label>
        <input
          id={`${idPrefix}toc-title-${block.id}`}
          className="text-input"
          value={data.title}
          onChange={(e) => onChange({ tocData: { ...data, title: e.target.value } })}
        />
        <label className="field-label" htmlFor={`${idPrefix}toc-depth-${block.id}`}>Include headings down to</label>
        <select
          id={`${idPrefix}toc-depth-${block.id}`}
          className="text-input"
          value={data.maxLevel}
          onChange={(e) => onChange({ tocData: { ...data, maxLevel: e.target.value as TocMaxLevel } })}
        >
          <option value="h2">H2 only</option>
          <option value="h3">H2 and H3</option>
          <option value="h4">H2, H3 and H4</option>
          <option value="h5">H2 to H5</option>
          <option value="h6">H2 to H6</option>
        </select>
        <p className="field-hint">
          Entries are generated from your headings when the document is previewed or exported, and each one links to its heading.
        </p>
      </>
    );
  },
};
"use client";

import {
  mergeBlockStyle,
  type BlockStyle,
  type TextAlign,
} from "../../lib/pdf-layout";
import type { TemplateBlock } from "../../types/template";
import ToolbarNumberField from "./toolbar-number-field";

/** Each alignment with its icon: where four lines of text start and end. */
const ALIGNMENTS: Array<{ value: TextAlign; lines: Array<[number, number]> }> = [
  { value: "left", lines: [[2, 14], [2, 9], [2, 14], [2, 9]] },
  { value: "center", lines: [[2, 14], [5, 11], [2, 14], [5, 11]] },
  { value: "right", lines: [[2, 14], [7, 14], [2, 14], [7, 14]] },
];

type BlockStyleProps = {
  block: TemplateBlock;
  onChange: (updates: Partial<TemplateBlock>) => void;
};

/** Left, center and right buttons for one block's text. Nothing pressed means the default. */
export function AlignmentButtons({ block, onChange }: BlockStyleProps) {
  return (
    <span aria-label="Alignment" className="toolbar-field-group" role="group">
      {ALIGNMENTS.map(({ value, lines }) => (
        <button
          aria-label={`Align ${value}`}
          aria-pressed={block.style?.align === value}
          className="rich-text-tool rich-text-tool-icon"
          key={value}
          // Pressing the active alignment again goes back to the default.
          onClick={() =>
            onChange({
              style: mergeBlockStyle(block.style, {
                align: block.style?.align === value ? undefined : value,
              }),
            })
          }
          title={`Align ${value}`}
          type="button"
        >
          <svg aria-hidden="true" fill="none" height="16" viewBox="0 0 16 16" width="16">
            {lines.map(([from, to], line) => (
              <path
                d={`M${from} ${3.5 + line * 3}H${to}`}
                key={line}
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="1.5"
              />
            ))}
          </svg>
        </button>
      ))}
    </span>
  );
}

/**
 * Text size, alignment, spacing and indent for one block in the PDF.
 *
 * Empty fields use the default, and a block with nothing set stores no style.
 * Bold, italic and the rest stay in the editor's own formatting buttons.
 */
export default function BlockStyleToolbar({
  block,
  idPrefix,
  onChange,
  showSize = true,
  showAlign = true,
}: BlockStyleProps & {
  idPrefix: string;
  /** Set to false for blocks without text (images). */
  showSize?: boolean;
  /** Set to false when the block's text toolbar has the alignment buttons. */
  showAlign?: boolean;
}) {
  const style: BlockStyle = block.style ?? {};
  const id = (name: string) => `${idPrefix}${block.id}-style-${name}`;
  const update = (patch: Partial<BlockStyle>) =>
    onChange({ style: mergeBlockStyle(block.style, patch) });

  return (
    <>
      {showSize && (
        <ToolbarNumberField
          id={id("size")}
          label="Size (pt)"
          max={72}
          min={8}
          onChange={(fontSizePt) => update({ fontSizePt })}
          step={0.5}
          value={style.fontSizePt}
        />
      )}
      {showAlign && <AlignmentButtons block={block} onChange={onChange} />}
      <ToolbarNumberField
        id={id("before")}
        label="Space above (mm)"
        max={60}
        min={0}
        onChange={(spaceBeforeMm) => update({ spaceBeforeMm })}
        value={style.spaceBeforeMm}
      />
      <ToolbarNumberField
        id={id("after")}
        label="Space below (mm)"
        max={60}
        min={0}
        onChange={(spaceAfterMm) => update({ spaceAfterMm })}
        value={style.spaceAfterMm}
      />
      <ToolbarNumberField
        id={id("indent")}
        label="Indent from left (mm)"
        max={80}
        min={0}
        onChange={(indentMm) => update({ indentMm })}
        value={style.indentMm}
      />
      <button
        className="rich-text-tool"
        disabled={!block.style}
        onClick={() => onChange({ style: undefined })}
        type="button"
      >
        Reset layout
      </button>
    </>
  );
}

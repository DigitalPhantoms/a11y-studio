"use client";
import { useState } from "react";
import { richTextPlainText } from "../../../lib/rich-text";
import { readImageAsDataUrl } from "../../../lib/image-upload";
import {
  clampImageWidthPercent,
  DEFAULT_IMAGE_WIDTH_PERCENT,
  MAX_IMAGE_WIDTH_PERCENT,
  IMAGE_ALIGNMENTS,
  MIN_IMAGE_WIDTH_PERCENT,
  normalizeImageAlignment,
} from "../../../lib/template-output";
import { RichTextEditor } from "./rich-text";
import type { BlockDefinition, BlockEditorProps } from "./registry";

function Editor({ block, idPrefix, onChange }: BlockEditorProps) {
  const [uploadError, setUploadError] = useState("");
  const image = block.imageData ?? { src: "", altText: "", caption: "" };
  const widthPercent = clampImageWidthPercent(image.widthPercent);
  const alignment = normalizeImageAlignment(image.alignment);
  const p = `${idPrefix}image-`;

  async function upload(file?: File) {
    setUploadError("");
    if (!file) return;
    try {
      const src = await readImageAsDataUrl(file);
      onChange({ imageData: { ...image, src } });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "The image file could not be read.");
    }
  }

  return (
    <div className="image-editor-fields">
      <label className="field-label" htmlFor={`${p}alt-${block.id}`}>Alternative text</label>
      <input
        id={`${p}alt-${block.id}`}
        className="text-input"
        aria-required="true"
        value={image.altText}
        onChange={(e) => onChange({ imageData: { ...image, altText: e.target.value } })}
        placeholder="Describe the meaningful information in this image"
      />
      <label className="field-label" htmlFor={`${p}src-${block.id}`}>Image file for the tagged PDF</label>
      <input
        id={`${p}src-${block.id}`}
        className="text-input file-input"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => void upload(e.target.files?.[0])}
        type="file"
      />
      <p className="field-hint">
        Embed a PNG, JPEG, WebP, or GIF file up to 1 MB. Images are stored in your local template
        JSON; image URLs are not fetched by the PDF service.
      </p>
      {image.src && (
        <button
          className="remove-block"
          onClick={() => onChange({ imageData: { ...image, src: "" } })}
          type="button"
        >
          Remove image file
        </button>
      )}
      {uploadError && <p className="storage-alert" role="alert">{uploadError}</p>}
      <label className="field-label" htmlFor={`${p}size-${block.id}`}>
        Image size <span className="optional-label">{widthPercent}% of page width</span>
      </label>
      <input
        id={`${p}size-${block.id}`}
        className="text-input"
        type="range"
        min={MIN_IMAGE_WIDTH_PERCENT}
        max={MAX_IMAGE_WIDTH_PERCENT}
        step={5}
        value={widthPercent}
        onChange={(e) =>
          onChange({ imageData: { ...image, widthPercent: Number(e.target.value) } })
        }
        aria-valuetext={`${widthPercent} percent of the page width`}
      />
      <p className="field-hint">
        Resize the image between {MIN_IMAGE_WIDTH_PERCENT}% and {MAX_IMAGE_WIDTH_PERCENT}% of the page width.
        The image always stays on a single page; very tall images are scaled down to fit.
      </p>
      <label className="field-label" htmlFor={`${p}alignment-${block.id}`}>
        Image alignment
      </label>
      <select
        id={`${p}alignment-${block.id}`}
        className="text-input"
        value={alignment}
        onChange={(e) =>
          onChange({
            imageData: { ...image, alignment: normalizeImageAlignment(e.target.value) },
          })
        }
      >
        {IMAGE_ALIGNMENTS.map((option) => (
          <option key={option} value={option}>
            {option[0].toUpperCase() + option.slice(1)}
          </option>
        ))}
      </select>
      <p className="field-hint">The caption follows the image alignment.</p>
      <label className="field-label" htmlFor={`${p}caption-${block.id}`}>
        Image caption <span className="optional-label">optional</span>
      </label>
      <RichTextEditor
        id={`${p}caption-${block.id}`}
        inline
        value={image.caption ?? ""}
        onChange={(caption) => onChange({ imageData: { ...image, caption } })}
        placeholder="Add a short caption"
      />
    </div>
  );
}

export const imageBlock: BlockDefinition = {
  type: "image",
  label: "Image",
  create: () => ({
    id: crypto.randomUUID(),
    type: "image",
    imageData: { src: "", altText: "", caption: "", widthPercent: DEFAULT_IMAGE_WIDTH_PERCENT, alignment: "left" },
  }),
  summary: (b) => richTextPlainText(b.imageData?.caption || b.imageData?.altText || ""),
  Editor,
};
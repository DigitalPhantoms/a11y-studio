/**
 * The checks a document must pass before a PDF is made. They ran in the old
 * /api/pdf route; they now run in the browser before the PDF engine starts,
 * with the same messages.
 *
 * A downloaded (final) PDF must pass every check. A preview only needs its
 * embedded images to be usable, so drafts can still be previewed.
 */
import type { Template } from "../types/template";
import { isValidLanguageTag } from "./languages";
import { richTextPlainText } from "./rich-text";
import { hasFillableCells } from "./table-fields";
import { getTemplateFields, getTocEntries, hasTemplateTitleHeading } from "./template-output";

export const MAX_IMAGE_BYTES = 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 5 * 1024 * 1024;
const embeddedImagePattern = /^data:image\/(png|jpeg|webp|gif);base64,([a-z\d+/]+={0,2})$/i;

export const VALIDATION_SUMMARY = "Fix these document issues before PDF generation.";

/** Size of base64 data once decoded. */
function base64Bytes(base64: string) {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/** Logo and image checks shared by previews and downloads. */
function imageIssues(template: Template, issues: string[], requireAlt: boolean) {
  let totalImageBytes = 0;
  if (template.logo?.src) {
    if (requireAlt && !template.logo.altText.trim()) issues.push("Add alternative text to the logo.");
    const match = embeddedImagePattern.exec(template.logo.src);
    if (!match) {
      issues.push("Upload the logo as an image file. External image URLs are not fetched during PDF generation.");
    } else {
      const imageBytes = base64Bytes(match[2]);
      totalImageBytes += imageBytes;
      if (imageBytes > MAX_IMAGE_BYTES) issues.push("The logo must be 1 MB or smaller.");
    }
  }
  return totalImageBytes;
}

function blockImageIssues(src: string, issues: string[]) {
  const match = embeddedImagePattern.exec(src);
  if (!match) {
    issues.push(
      "Upload image files into the template. External image URLs are not fetched during PDF generation.",
    );
    return 0;
  }
  const imageBytes = base64Bytes(match[2]);
  if (imageBytes > MAX_IMAGE_BYTES) issues.push("Each embedded image must be 1 MB or smaller.");
  return imageBytes;
}

/** Every issue that blocks a final (downloaded) PDF. */
export function validatePdfTemplate(template: Template): string[] {
  const issues: string[] = [];
  if (!template.title.trim()) issues.push("Add a document title.");
  if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(template.language)) {
    issues.push("Set a valid document language, such as en or en-GB.");
  }
  if (getTemplateFields(template).length > 0) {
    issues.push("Fill in all template placeholders before creating a PDF.");
  }
  let totalImageBytes = imageIssues(template, issues, true);

  const headings = template.blocks
    .filter((block) => block.type === "heading")
    .map((block) => ({
      level: block.headingLevel ?? "h2",
      text: richTextPlainText(block.textContent ?? ""),
    }));
  if (!hasTemplateTitleHeading(template)) {
    headings.unshift({ level: "h1", text: richTextPlainText(template.title) });
  }
  const h1s = headings.filter((heading) => heading.level === "h1");
  if (h1s.length !== 1 || !h1s[0]?.text) {
    issues.push("Use exactly one non-empty H1 main heading.");
  }
  const headingOrderIsValid = headings.every((heading, index) => {
    if (index === 0) return heading.level === "h1";
    return Number(heading.level.slice(1)) <= Number(headings[index - 1].level.slice(1)) + 1;
  });
  if (!headingOrderIsValid) {
    issues.push("Review the heading order. Start with H1 and do not skip levels.");
  }

  for (const block of template.blocks) {
    if (block.lang !== undefined && !isValidLanguageTag(block.lang)) {
      issues.push(
        "Choose a valid language for every block marked as a different language, such as fr or es-MX.",
      );
    }
    if (block.type === "paragraph" && !richTextPlainText(block.textContent ?? "")) {
      issues.push("Remove empty paragraph blocks or add their content.");
    }
    if (
      block.type === "list" &&
      block.listData &&
      (block.listData.items.length === 0 || block.listData.items.some((item) => !richTextPlainText(item)))
    ) {
      issues.push("Remove empty list items or add content to every list item.");
    }
    if (block.type === "image") {
      if (!block.imageData?.altText.trim()) issues.push("Add alternative text to every image.");
      if (!block.imageData?.src) {
        issues.push("Upload an image file for every image block, or remove the empty image block.");
      } else {
        totalImageBytes += blockImageIssues(block.imageData.src, issues);
      }
    }
    if (block.type === "table" && block.tableData) {
      const { caption, headers, rows } = block.tableData;
      if (!richTextPlainText(caption) || headers.length === 0 || headers.some((header) => !richTextPlainText(header))) {
        issues.push("Give each table a caption and non-empty column headings.");
      }
      if (rows.some((row) => row.length !== headers.length)) {
        issues.push("Make sure every table row has one cell for each column.");
      }
    }
    if (block.type === "callout" && !richTextPlainText(block.calloutData?.content ?? "").trim()) {
      issues.push("Add text to every callout or remove it.");
    }
    if (block.type === "form-field") {
      const field = block.fieldData;
      if (!field?.label.trim()) issues.push("Give every form field a label.");
      if (field?.fieldType === "select" && !(field.options ?? []).some((option) => option.trim())) {
        issues.push("Add at least one option to every dropdown field.");
      }
    }
    if (block.type === "toc" && block.tocData) {
      if (getTocEntries(template.blocks, block.tocData.maxLevel).length === 0) {
        issues.push("Add at least one heading for the table of contents, or remove it.");
      }
    }
  }
  if (totalImageBytes > MAX_TOTAL_IMAGE_BYTES) {
    issues.push("The combined size of embedded images must be 5 MB or smaller.");
  }
  if (
    !template.blocks.some(
      (block) =>
        (block.type === "paragraph" && richTextPlainText(block.textContent ?? "")) ||
        (block.type === "list" && block.listData?.items.some((item) => richTextPlainText(item))) ||
        (block.type === "callout" && richTextPlainText(block.calloutData?.content ?? "")) ||
        (block.type === "table" &&
          (hasFillableCells(block.tableData) ||
            block.tableData?.rows.some((row) => row.some((cell) => richTextPlainText(cell))))) ||
        block.type === "form-field" ||
        block.type === "toc",
    )
  ) {
    issues.push("Add at least one non-empty paragraph, list item, callout, form field, or table of contents.");
  }
  return [...new Set(issues)];
}

/** Issues that stop even a preview: images that cannot be embedded. */
export function validatePdfPreviewResources(template: Template): string[] {
  const issues: string[] = [];
  let totalImageBytes = imageIssues(template, issues, false);
  for (const block of template.blocks) {
    if (block.type !== "image" || !block.imageData?.src) continue;
    totalImageBytes += blockImageIssues(block.imageData.src, issues);
  }
  if (totalImageBytes > MAX_TOTAL_IMAGE_BYTES) {
    issues.push("The combined size of embedded images must be 5 MB or smaller.");
  }
  return [...new Set(issues)];
}

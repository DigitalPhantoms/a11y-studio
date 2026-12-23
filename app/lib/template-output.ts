import type { Template, TemplateBlock, TocMaxLevel } from "../types/template";
import {
  encodeRichText,
  escapeHtml,
  isRichText,
  richTextInlineHtml,
  richTextPlainText,
} from "./rich-text";
import { isValidLanguageTag } from "./languages";
import { resolveLayout, type PageLayout } from "./pdf-layout";

export type TemplateField = {
  key: string;
  label: string;
};

const placeholderPattern = /\{\{\s*([a-zA-Z][a-zA-Z0-9_-]*)\s*\}\}/g;

function getTemplateStrings(template: Template): string[] {
  const strings = [
    template.title,
    template.header ?? "",
    template.footer ?? "",
  ];
  if (template.logo) strings.push(template.logo.altText);
  for (const block of template.blocks) {
    if (block.textContent) strings.push(block.textContent);
    if (block.imageData) {
      strings.push(block.imageData.altText, block.imageData.caption ?? "");
    }
    if (block.listData) strings.push(...block.listData.items);
    if (block.columns)
      strings.push(...block.columns.map((column) => column.content));
    if (block.tableData) {
      strings.push(
        block.tableData.caption,
        ...(block.tableData.headerGroups?.flat().map((group) => group.text) ?? []),
        ...block.tableData.headers,
        ...block.tableData.rows.flat(),
      );
    }
    if (block.calloutData) {
      strings.push(block.calloutData.title, block.calloutData.content);
    }
    if (block.fieldData) {
      strings.push(
        block.fieldData.label,
        block.fieldData.helperText,
        ...(block.fieldData.options ?? []),
      );
    }
    if (block.tocData) strings.push(block.tocData.title);
  }
  return strings;
}

export function getTemplateFields(template: Template): TemplateField[] {
  const keys = new Set<string>();
  for (const text of getTemplateStrings(template)) {
    for (const match of text.matchAll(placeholderPattern)) keys.add(match[1]);
  }
  return Array.from(keys, (key) => ({
    key,
    label: key
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase()),
  }));
}

export function hasTemplateTitleHeading(template: Template) {
  return template.blocks.some(
    (block) =>
      block.type === "heading" &&
      block.headingLevel === "h1" &&
      richTextPlainText(block.textContent ?? "") === template.title,
  );
}

export function tocAnchorId(blockId: string) {
  return `section-${blockId.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}

export type TocEntry = { id: string; level: number; text: string };

export function getTocEntries(
  blocks: TemplateBlock[],
  maxLevel: TocMaxLevel = "h3",
): TocEntry[] {
  const max = Number(maxLevel.slice(1));
  return blocks.flatMap((block) => {
    if (block.type !== "heading") return [];
    const level = Number((block.headingLevel ?? "h2").slice(1));
    const text = richTextPlainText(block.textContent ?? "").trim();
    return level >= 2 && level <= max && text
      ? [{ id: tocAnchorId(block.id), level, text }]
      : [];
  });
}

function fillText(
  text: string,
  values: Record<string, string>,
  preserveRichText = false,
) {
  const hasPlaceholders =
    Array.from(text.matchAll(placeholderPattern)).length > 0;
  const hasRichValues = Object.values(values).some(isRichText);
  if (isRichText(text)) {
    const html = text
      .slice("a11y-rich-text:".length)
      .replace(placeholderPattern, (_placeholder, key: string) => {
        const value = values[key] ?? "";
        return isRichText(value)
          ? richTextInlineHtml(value)
          : escapeHtml(value);
      });
    return encodeRichText(html);
  }
  if (preserveRichText && hasPlaceholders && hasRichValues) {
    const html = escapeHtml(text).replace(
      placeholderPattern,
      (_placeholder, key: string) => {
        const value = values[key] ?? "";
        return isRichText(value)
          ? richTextInlineHtml(value)
          : escapeHtml(value);
      },
    );
    return encodeRichText(`<p>${html}</p>`);
  }
  return text.replace(placeholderPattern, (_placeholder, key: string) =>
    richTextPlainText(values[key] ?? ""),
  );
}

function fillBlock(
  block: TemplateBlock,
  values: Record<string, string>,
): TemplateBlock {
  return {
    ...block,
    textContent: block.textContent
      ? fillText(block.textContent, values, true)
      : undefined,
    imageData: block.imageData
      ? {
          ...block.imageData,
          altText: fillText(block.imageData.altText, values),
          caption: block.imageData.caption
            ? fillText(block.imageData.caption, values, true)
            : undefined,
        }
      : undefined,
    listData: block.listData
      ? {
          ...block.listData,
          items: block.listData.items.map((item) =>
            fillText(item, values, true),
          ),
        }
      : undefined,
    columns: block.columns?.map((column) => ({
      ...column,
      content: fillText(column.content, values, true),
    })),
    tableData: block.tableData
      ? {
          ...block.tableData,
          caption: fillText(block.tableData.caption, values, true),
          ...(block.tableData.headerGroups
            ? {
                headerGroups: block.tableData.headerGroups.map((row) =>
                  row.map((group) => ({ ...group, text: fillText(group.text, values, true) })),
                ),
              }
            : {}),
          headers: block.tableData.headers.map((header) =>
            fillText(header, values, true),
          ),
          rows: block.tableData.rows.map((row) =>
            row.map((cell) => fillText(cell, values, true)),
          ),
        }
      : undefined,
    calloutData: block.calloutData
      ? {
          title: fillText(block.calloutData.title, values),
          content: fillText(block.calloutData.content, values, true),
        }
      : undefined,
    fieldData: block.fieldData
      ? {
          ...block.fieldData,
          label: fillText(block.fieldData.label, values),
          helperText: fillText(block.fieldData.helperText, values),
          options: block.fieldData.options?.map((option) =>
            fillText(option, values),
          ),
        }
      : undefined,
    tocData: block.tocData
      ? { ...block.tocData, title: fillText(block.tocData.title, values) }
      : undefined,
  };
}

export function fillTemplate(
  template: Template,
  values: Record<string, string>,
): Template {
  return {
    ...template,
    title: fillText(template.title, values),
    header: template.header
      ? fillText(template.header, values, true)
      : undefined,
    logo: template.logo
      ? { ...template.logo, altText: fillText(template.logo.altText, values) }
      : undefined,
    footer: template.footer
      ? fillText(template.footer, values, true)
      : undefined,
    blocks: template.blocks.map((block) => fillBlock(block, values)),
  };
}

export const MIN_IMAGE_WIDTH_PERCENT = 10;
export const MAX_IMAGE_WIDTH_PERCENT = 100;
export const DEFAULT_IMAGE_WIDTH_PERCENT = 100;

export function clampImageWidthPercent(value?: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_IMAGE_WIDTH_PERCENT;
  }
  return Math.min(
    MAX_IMAGE_WIDTH_PERCENT,
    Math.max(MIN_IMAGE_WIDTH_PERCENT, Math.round(value)),
  );
}

export const IMAGE_ALIGNMENTS = ["left", "center", "right"] as const;
export type ImageAlignment = (typeof IMAGE_ALIGNMENTS)[number];

export function normalizeImageAlignment(value?: string): ImageAlignment {
  return IMAGE_ALIGNMENTS.find((alignment) => alignment === value) ?? "left";
}

/** The language to mark on a block, or undefined when it just uses the document language. */
export function getBlockLanguageOverride(
  block: TemplateBlock,
  documentLanguage?: string,
): string | undefined {
  const lang = block.lang?.trim();
  if (!lang || !isValidLanguageTag(lang)) return undefined;
  if (block.type === "page-break" || block.type === "divider") return undefined;
  if (documentLanguage?.trim().toLowerCase() === lang.toLowerCase()) {
    return undefined;
  }
  return lang;
}

export type Alignment = "left" | "center" | "right";

export const LOGO_TOP_MM = 4;
/** The template's layout, with the header/footer kept inside their margins around a logo. */
export function getTemplateLayout(template: Template): PageLayout {
  const hasLogo = Boolean(template.logo?.src);
  const inFooter = template.logoLocation === "footer";
  return resolveLayout(template.layout, {
    headerHasLogo: hasLogo && !inFooter,
    footerHasLogo: hasLogo && inFooter,
  });
}

function firstFreeAlignment(
  preferred: Alignment,
  taken: Alignment[],
): Alignment {
  if (!taken.includes(preferred)) return preferred;
  const candidates: Alignment[] = ["left", "right", "center"];
  return (
    candidates.find((a) => a !== preferred && !taken.includes(a)) ?? preferred
  );
}

export function applyAlignmentRules(template: Template): Template {
  const logo = template.logo;
  const logoLocation = template.logoLocation === "footer" ? "footer" : "header";
  const logoAlignment: Alignment = template.logoAlignment ?? "left";
  const headerOn = template.headerEnabled ?? Boolean(template.header);
  const footerOn = template.footerEnabled ?? Boolean(template.footer);
  const pageNumbersOn = Boolean(template.pageNumbersEnabled);

  const headerTaken: Alignment[] =
    logo && logoLocation === "header" ? [logoAlignment] : [];
  const footerTaken: Alignment[] =
    logo && logoLocation === "footer" ? [logoAlignment] : [];

  const headerAlignment = headerOn
    ? firstFreeAlignment(template.headerAlignment ?? "left", headerTaken)
    : template.headerAlignment;
  const footerAlignment = footerOn
    ? firstFreeAlignment(template.footerAlignment ?? "left", footerTaken)
    : template.footerAlignment;
  const pageNumberAlignment = pageNumbersOn
    ? firstFreeAlignment(
        template.pageNumberAlignment ?? "right",
        footerOn ? [...footerTaken, footerAlignment ?? "left"] : footerTaken,
      )
    : template.pageNumberAlignment;
  const nextLogo = logo;

  if (
    headerAlignment === template.headerAlignment &&
    footerAlignment === template.footerAlignment &&
    pageNumberAlignment === template.pageNumberAlignment &&
    nextLogo === logo
  ) {
    return template;
  }
  return {
    ...template,
    headerAlignment,
    footerAlignment,
    pageNumberAlignment,
    logo: nextLogo,
  };
}

type RunningLogo = {
  src: string;
  location: "header" | "footer";
  everyPage: boolean;
  alignment: Alignment;
};

function getRunningLogo(template: Template): RunningLogo | null {
  const logo = template.logo;
  if (!logo?.src) return null;
  const location = template.logoLocation === "footer" ? "footer" : "header";
  return {
    src: logo.src,
    location,
    everyPage: Boolean(logo.everyPage),
    alignment: template.logoAlignment ?? "left",
  };
}

export function needsPdfHeaderFooter(template: Template): boolean {
  const logo = getRunningLogo(template);
  return Boolean(
    ((template.headerEnabled ?? Boolean(template.header)) &&
      richTextPlainText(template.header ?? "").trim()) ||
    ((template.footerEnabled ?? Boolean(template.footer)) &&
      richTextPlainText(template.footer ?? "").trim()) ||
    template.pageNumbersEnabled ||
    logo?.everyPage,
  );
}

export function downloadTextFile(
  filename: string,
  contents: string,
  type: string,
) {
  downloadBlob(new Blob([contents], { type }), filename);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFilename(title: string, extension: string) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
  return `${base || "document"}.${extension}`;
}
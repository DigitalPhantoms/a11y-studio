/**
 * Pages: page geometry, pagination of the document flow, running headers and
 * footers, and flattening every fragment into absolutely positioned paint
 * items per page.
 *
 * The running matter reproduces the header/footer templates the earlier
 * Puppeteer pipeline printed with: Chromium placed the header template's box 5.25 mm
 * below the top edge and the footer's 5.2 mm above the bottom edge (both
 * rounded to whole pixels); padding in the templates then moved the text.
 */
import type { Template } from "../../../types/template";
import {
  applyAlignmentRules,
  LOGO_TOP_MM,
  needsPdfHeaderFooter,
  type Alignment,
} from "../../template-output";
import {
  FOOTER_TEXT_INSET_MM,
  footerShiftMm,
  HEADER_TEXT_INSET_MM,
  headerShiftMm,
  runningLeftMm,
  runningRightMm,
  type PageLayout,
} from "../../pdf-layout";
import { richTextPlainText } from "../../rich-text";
import type { ImageAsset } from "../images";
import type { StructElem } from "../struct";
import { layoutParagraph, type InlineBox, type Line, type TextStyle } from "../text/inline";
import { mmToPx } from "../units";
import type { TextMeasurer } from "./blocks";
import { resolvePdfTheme } from "../../pdf-theme";
import { leafHeight, runFragment, startOf, type Fragment, type FlowEvent, type Placement, type Resume } from "./flow";
import type { Artifact, Paint } from "./paint";

const HEADER_TEMPLATE_OFFSET_MM = 5.25;
const FOOTER_TEMPLATE_OFFSET_MM = 5.2;
const LOGO_SIZE_MM = 12;

export type PageGeometry = {
  width: number;
  height: number;
  contentX: number;
  contentWidth: number;
  /** Top of the content area on a page (rounded to a pixel, as Chromium does). */
  originY(pageIndex: number): number;
  /** Block size available to content on a page. */
  limit(pageIndex: number): number;
};

export function pageGeometry(
  layout: PageLayout,
  orientation: "portrait" | "landscape",
  firstPageStartsAtEdge: boolean,
  /** Content starts no higher than this on page 1 / later pages (a tall running header). */
  minTop: { first: number; rest: number } = { first: 0, rest: 0 },
): PageGeometry {
  const portrait = { width: mmToPx(210), height: mmToPx(297) };
  const size = orientation === "landscape" ? { width: portrait.height, height: portrait.width } : portrait;
  const margin = mmToPx(layout.marginTopMm);
  // Page 1 at the edge: the first-page logo block holds the top space instead (build.ts).
  const topOf = (index: number) =>
    index === 0 ? (firstPageStartsAtEdge ? 0 : Math.max(margin, minTop.first)) : Math.max(margin, minTop.rest);
  const bottom = mmToPx(layout.marginBottomMm);
  const left = mmToPx(layout.marginLeftMm);
  const right = mmToPx(layout.marginRightMm);
  return {
    ...size,
    contentX: Math.round(left),
    contentWidth: size.width - left - right,
    originY: (index) => Math.round(topOf(index)),
    limit: (index) => size.height - bottom - topOf(index),
  };
}

export type PageContent = { items: Paint[] };

/** Splits the flow into pages and flattens each page into paint items. */
export function paginate(events: FlowEvent[], geometry: PageGeometry): PageContent[] {
  const pages: PageContent[] = [];
  let resume: Resume | null = startOf();
  for (let index = 0; resume && index < 5000; index += 1) {
    const fragment = runFragment(events, resume, geometry.limit(index));
    // Layout already ran at the content area's absolute x; only y is per page.
    pages.push({ items: flattenFragment(fragment, 0, geometry.originY(index)) });
    const next = fragment.next;
    if (next && next.index === resume.index && next.leaf === resume.leaf && !fragment.placedAny) break;
    resume = next;
  }
  if (pages.length === 0) pages.push({ items: [] });
  return pages;
}

function shift(items: Paint[], dx: number, dy: number, artifact?: Artifact): Paint[] {
  return items.map((item) => {
    const moved = { ...item, x: item.x + dx, y: item.y + dy } as Paint;
    if (artifact && moved.kind !== "anchor" && moved.kind !== "widget") {
      return { ...moved, artifact } as Paint;
    }
    return moved;
  });
}

/** Absolute paint items for a fragment whose top-left is at (x, y). */
function flattenFragment(fragment: Fragment, x: number, y: number, artifact?: Artifact): Paint[] {
  const items: Paint[] = [];
  for (const frag of fragment.containers) {
    const decorate = frag.container.decorate;
    if (decorate) items.push(...shift(decorate(frag.top, frag.bottom, frag), x, y, artifact));
  }
  for (const placement of fragment.placements) items.push(...flattenPlacement(placement, x, y, artifact));
  return items;
}

function flattenPlacement(placement: Placement, x: number, y: number, artifact?: Artifact): Paint[] {
  const top = y + placement.y;
  const repeated = artifact ?? (placement.repeated ? {} : undefined);
  if (placement.leaf.kind === "simple") {
    const items = shift(placement.leaf.paint, x, top, repeated);
    return repeated ? items.filter((item) => item.kind !== "anchor") : items;
  }
  const items = shift(placement.leaf.decorate(placement.height), x, top, repeated ?? {});
  for (const lane of placement.lanes ?? []) {
    items.push(...flattenFragment(lane.fragment, x + lane.x, top + lane.offsetY, repeated));
  }
  return repeated ? items.filter((item) => item.kind !== "anchor") : items;
}

/* ---------- running matter ---------- */

type RunningContext = {
  template: Template;
  layout: PageLayout;
  geometry: PageGeometry;
  measurer: TextMeasurer;
  images: Map<string, ImageAsset>;
};

export function runningStyle(template: Template, layout: PageLayout): TextStyle {
  return {
    sizePx: layout.runningFontSizePx,
    bold: false,
    italic: false,
    mono: false,
    lineHeight: 1.35,
    color: resolvePdfTheme(template).colors.running,
    lang: template.language,
    underline: false,
    strike: false,
    wrapAnywhere: false,
  };
}

/** Paragraphs the running matter will draw, so their fonts can be loaded first. */
export function runningParagraphs(template: Template, layout: PageLayout, pageCount = 9999) {
  const style = runningStyle(template, layout);
  const texts = [
    richTextPlainText(template.header ?? ""),
    richTextPlainText(template.footer ?? ""),
    `Page ${pageCount}`,
    "Page 0123456789",
  ];
  return texts.map((text) => textParagraph(text, style));
}

function textParagraph(text: string, style: TextStyle) {
  const root: InlineBox = { style };
  const items = text
    .split(/\r?\n/)
    .flatMap((line, index) => [
      ...(index > 0 ? [{ kind: "break" as const, box: root }] : []),
      { kind: "text" as const, text: line, box: root },
    ]);
  return { root, items };
}

function textLines(ctx: RunningContext, text: string, width: number, align: Alignment): Line[] {
  const paragraph = textParagraph(text, runningStyle(ctx.template, ctx.layout));
  return layoutParagraph(ctx.measurer.shaped(paragraph), { available: width, align });
}

function linesPaint(lines: Line[], x: number, y: number, artifact: Artifact): Paint[] {
  const items: Paint[] = [];
  for (const line of lines) {
    items.push({ kind: "text", x, y, line, artifact });
    y += line.height;
  }
  return items;
}

const heightOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.height, 0);

function logoPaint(asset: ImageAsset, x: number, y: number, size: number, artifact?: Artifact, owner?: StructElem): Paint {
  // object-fit: contain, centred in the 12 mm box.
  const scale = Math.min(size / asset.width, size / asset.height);
  const w = asset.width * scale;
  const h = asset.height * scale;
  return { kind: "image", image: asset, x: x + (size - w) / 2, y: y + (size - h) / 2, w, h, artifact, owner };
}

const LOGO_TEXT_GAP = 12;

/**
 * The horizontal span between `left` and `right` that header text with the
 * given alignment may wrap in without running into a logo at
 * [logoX, logoX + logoSize]. Centred text is inset equally on both sides so it
 * stays centred on the page.
 */
function clearOfLogo(left: number, right: number, logoX: number, logoSize: number, align: Alignment) {
  const logoStart = logoX - LOGO_TEXT_GAP;
  const logoEnd = logoX + logoSize + LOGO_TEXT_GAP;
  const logoOnLeft = logoX + logoSize / 2 < (left + right) / 2;
  let x = left;
  let end = right;
  if (align === "center") {
    const inset = Math.max(0, logoOnLeft ? logoEnd - left : right - logoStart);
    x = left + inset;
    end = right - inset;
  } else if (align === "left" && !logoOnLeft) {
    end = Math.min(right, logoStart);
  } else if (align === "right" && logoOnLeft) {
    x = Math.max(left, logoEnd);
  } else if (align === "left") {
    // A logo at the left edge with left-aligned text: start after it.
    x = Math.max(left, logoEnd);
  } else {
    end = Math.min(right, logoStart);
  }
  return { x, width: Math.max(end - x, logoSize) };
}

/**
 * The running header for one page: its paint items and the y of its lowest
 * edge (0 when there is no header). A header that wraps past the top margin
 * pushes the page's content down (see headerClearance).
 */
function headerMatter(ctx: RunningContext, template: Template, pageIndex: number): { items: Paint[]; bottom: number } {
  const { layout, geometry } = ctx;
  const items: Paint[] = [];
  let bottom = 0;
  const left = mmToPx(runningLeftMm(layout));
  const right = geometry.width - mmToPx(runningRightMm(layout));
  const width = right - left;
  const logoSize = mmToPx(LOGO_SIZE_MM);
  const logo = template.logo?.src ? ctx.images.get(template.logo.src) : undefined;
  const location = template.logoLocation === "footer" ? "footer" : "header";
  const logoAlignment: Alignment = template.logoAlignment ?? "left";
  const repeatedLogo = logo && template.logo?.everyPage ? logo : undefined;
  const header: Artifact = { type: "Pagination", subtype: "Header" };
  const headerText =
    (template.headerEnabled ?? Boolean(template.header)) ? richTextPlainText(template.header ?? "").trim() : "";
  const headerAlign: Alignment = template.headerAlignment ?? "left";
  const headerOrigin = Math.round(mmToPx(HEADER_TEMPLATE_OFFSET_MM));
  if (repeatedLogo && location === "header") {
    const bandTop = headerOrigin + mmToPx(LOGO_TOP_MM - HEADER_TEMPLATE_OFFSET_MM + headerShiftMm(layout));
    const logoX =
      logoAlignment === "right" ? right - logoSize : logoAlignment === "center" ? geometry.width / 2 - logoSize / 2 : left;
    items.push(logoPaint(repeatedLogo, logoX, bandTop, logoSize, header));
    bottom = bandTop + logoSize;
    if (headerText) {
      const area = clearOfLogo(left, right, logoX, logoSize, headerAlign);
      const lines = textLines(ctx, headerText, area.width, headerAlign);
      // Centred on the logo; text taller than the logo starts at its top and
      // grows downwards rather than off the top of the page.
      const top = bandTop + Math.max(0, (logoSize - heightOf(lines)) / 2);
      items.push(...linesPaint(lines, area.x, top, header));
      bottom = Math.max(bottom, top + heightOf(lines));
    }
  } else if (headerText) {
    const top = headerOrigin + mmToPx(layout.headerOffsetMm - HEADER_TEXT_INSET_MM);
    // Page 1's own header logo (see build.ts) sits in the top margin too.
    const firstPageLogo = pageIndex === 0 && logo && !template.logo?.everyPage && location === "header";
    let area = { x: left, width };
    if (firstPageLogo) {
      const areaLeft = mmToPx(layout.marginLeftMm);
      const areaRight = geometry.width - mmToPx(layout.marginRightMm);
      const inset = mmToPx(4);
      const logoX =
        logoAlignment === "right"
          ? areaRight - inset - logoSize
          : logoAlignment === "center"
            ? (areaLeft + areaRight - logoSize) / 2
            : areaLeft + inset;
      area = clearOfLogo(left, right, logoX, logoSize, headerAlign);
    }
    const lines = textLines(ctx, headerText, area.width, headerAlign);
    items.push(...linesPaint(lines, area.x, top, header));
    bottom = top + heightOf(lines);
  }
  return { items, bottom };
}

/** Space kept between a running header that overflows the top margin and the content below it. */
const HEADER_CONTENT_GAP_MM = 3;

/**
 * Where content must start on the first page and on later pages so a running
 * header never overlaps it: the header's lowest edge plus a small gap (0 when
 * the header has no text or logo).
 */
export function headerClearance(ctx: RunningContext): { first: number; rest: number } {
  const template = applyAlignmentRules(ctx.template);
  if (!needsPdfHeaderFooter(template)) return { first: 0, rest: 0 };
  const clearance = (pageIndex: number) => {
    const { bottom } = headerMatter(ctx, template, pageIndex);
    return bottom > 0 ? bottom + mmToPx(HEADER_CONTENT_GAP_MM) : 0;
  };
  return { first: clearance(0), rest: clearance(1) };
}

/** Header and footer paint items for one page (all artifacts). */
export function runningMatter(ctx: RunningContext, pageIndex: number): Paint[] {
  const template = applyAlignmentRules(ctx.template);
  if (!needsPdfHeaderFooter(template)) return [];
  const { layout, geometry } = ctx;
  // Chromium painted the footer template before the header template; the
  // same order keeps the extracted page text (and the preview's search and
  // click-to-edit mapping) unchanged.
  const headerItems = headerMatter(ctx, template, pageIndex).items;
  const footerItems: Paint[] = [];
  const left = mmToPx(runningLeftMm(layout));
  const right = geometry.width - mmToPx(runningRightMm(layout));
  const width = right - left;
  const logoSize = mmToPx(LOGO_SIZE_MM);
  const logo = template.logo?.src ? ctx.images.get(template.logo.src) : undefined;
  const location = template.logoLocation === "footer" ? "footer" : "header";
  const logoAlignment: Alignment = template.logoAlignment ?? "left";
  const repeatedLogo = logo && template.logo?.everyPage ? logo : undefined;

  // Footer: a three-column grid (left, centre, right) with 12px gaps.
  const footer: Artifact = { type: "Pagination", subtype: "Footer" };
  const footerText =
    (template.footerEnabled ?? Boolean(template.footer)) ? richTextPlainText(template.footer ?? "").trim() : "";
  const footerAlign: Alignment = template.footerAlignment ?? "left";
  const pageAlign: Alignment = template.pageNumberAlignment ?? "right";
  const gap = 12;
  const columnWidth = (width - 2 * gap) / 3;
  const columnX = (alignment: Alignment) =>
    left + (alignment === "left" ? 0 : alignment === "center" ? 1 : 2) * (columnWidth + gap);
  const cells: Array<{ lines: Line[]; alignment: Alignment }> = [];
  if (footerText) cells.push({ lines: textLines(ctx, footerText, columnWidth, footerAlign), alignment: footerAlign });
  if (template.pageNumbersEnabled) {
    cells.push({ lines: textLines(ctx, `Page ${pageIndex + 1}`, columnWidth, pageAlign), alignment: pageAlign });
  }
  const footerBottom = Math.round(geometry.height - mmToPx(FOOTER_TEMPLATE_OFFSET_MM));
  const footerLogo = repeatedLogo && location === "footer" ? repeatedLogo : undefined;
  if (footerLogo) {
    const bandBottom = footerBottom - mmToPx(LOGO_TOP_MM - FOOTER_TEMPLATE_OFFSET_MM + footerShiftMm(layout));
    const bandTop = bandBottom - logoSize;
    const cellX = columnX(logoAlignment);
    const logoX =
      logoAlignment === "left" ? cellX : logoAlignment === "center" ? cellX + (columnWidth - logoSize) / 2 : cellX + columnWidth - logoSize;
    footerItems.push(logoPaint(footerLogo, logoX, bandTop, logoSize, footer));
    for (const cell of cells) {
      footerItems.push(...linesPaint(cell.lines, columnX(cell.alignment), bandTop + (logoSize - heightOf(cell.lines)) / 2, footer));
    }
  } else if (cells.length > 0) {
    // Items in the same column stack in rows; rows align to the top.
    const rows: Array<typeof cells> = [];
    for (const cell of cells) {
      const row = rows.find((candidate) => candidate.every((other) => other.alignment !== cell.alignment));
      if (row) row.push(cell);
      else rows.push([cell]);
    }
    const rowHeights = rows.map((row) => Math.max(...row.map((cell) => heightOf(cell.lines))));
    const bottom = footerBottom - mmToPx(layout.footerOffsetMm - FOOTER_TEXT_INSET_MM);
    let top = bottom - rowHeights.reduce((sum, height) => sum + height, 0);
    rows.forEach((row, index) => {
      for (const cell of row) footerItems.push(...linesPaint(cell.lines, columnX(cell.alignment), top, footer));
      top += rowHeights[index];
    });
  }
  return [...footerItems, ...headerItems];
}

/** The first-page logo that sits in the footer area of page 1 (tagged as a figure). */
export function firstPageFooterLogoPaint(
  ctx: RunningContext,
  asset: ImageAsset,
  owner: StructElem,
): Paint {
  const { layout, geometry, template } = ctx;
  const size = mmToPx(LOGO_SIZE_MM);
  const top = geometry.height - mmToPx(LOGO_TOP_MM + LOGO_SIZE_MM + footerShiftMm(layout));
  const areaLeft = mmToPx(layout.marginLeftMm);
  const areaRight = geometry.width - mmToPx(layout.marginRightMm);
  const alignment = template.logoAlignment ?? "left";
  const x =
    alignment === "right"
      ? areaRight - mmToPx(4) - size
      : alignment === "center"
        ? (areaLeft + areaRight) / 2 - size / 2
        : areaLeft + mmToPx(4);
  return logoPaint(asset, x, top, size, undefined, owner);
}

export { leafHeight };

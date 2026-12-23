/**
 * One place for everything that decides how the PDF is laid out.
 *
 * Page-level settings live on `template.layout` (a Partial<PageLayout>).
 * Per-block overrides live on `block.style` (a BlockStyle).
 *
 * Every value is clamped here, because these numbers end up inside CSS strings
 * and the PDF route receives templates from the browser. Never interpolate a
 * raw template value into CSS; go through the helpers below.
 */

export type TextAlign = "left" | "center" | "right";

export type PageLayout = {
  /** Page margins. Body content lives inside these. */
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  /** Distance from the top edge of the page to the top of the header text. */
  headerOffsetMm: number;
  /** Distance from the bottom edge of the page to the bottom of the footer text. */
  footerOffsetMm: number;
  bodyFontSizePt: number;
  h1FontSizePt: number;
  h2FontSizePt: number;
  h3FontSizePt: number;
  h4FontSizePt: number;
  h5FontSizePt: number;
  h6FontSizePt: number;
  /** Header, footer and page-number text. */
  runningFontSizePx: number;
  lineHeight: number;
};

export type BlockStyle = {
  fontSizePt?: number;
  align?: TextAlign;
  spaceBeforeMm?: number;
  spaceAfterMm?: number;
  indentMm?: number;
};

/** Defaults reproduce the PDF as it was before layout settings existed. */
export const DEFAULT_PAGE_LAYOUT: PageLayout = {
  marginTopMm: 20,
  marginRightMm: 18,
  marginBottomMm: 20,
  marginLeftMm: 18,
  headerOffsetMm: 5.63,
  footerOffsetMm: 5.95,
  bodyFontSizePt: 11,
  h1FontSizePt: 22,
  h2FontSizePt: 17,
  h3FontSizePt: 14,
  h4FontSizePt: 12,
  h5FontSizePt: 11,
  h6FontSizePt: 10,
  runningFontSizePx: 11,
  lineHeight: 1.6,
};

/**
 * Chromium draws header and footer templates inside a box that is pinned to the
 * page edge with a built-in inset, whatever the page margins are. Measured in
 * Chrome 153: header text starts ~4.57mm below the top edge and footer text ends
 * ~4.89mm above the bottom edge when the template has no padding. Padding in the
 * template moves the text by exactly that many mm.
 */
export const HEADER_TEXT_INSET_MM = 4.57;
export const FOOTER_TEXT_INSET_MM = 4.89;

/** Height of a 12mm logo band as it affects how far the header/footer may move. */
const LOGO_BAND_CONTENT_MM = 10.5;

const LIMITS: Record<keyof PageLayout, readonly [number, number]> = {
  marginTopMm: [10, 60],
  marginRightMm: [10, 60],
  marginBottomMm: [10, 60],
  marginLeftMm: [10, 60],
  headerOffsetMm: [HEADER_TEXT_INSET_MM, 40],
  footerOffsetMm: [FOOTER_TEXT_INSET_MM, 40],
  bodyFontSizePt: [9, 24],
  h1FontSizePt: [12, 48],
  h2FontSizePt: [11, 40],
  h3FontSizePt: [10, 32],
  h4FontSizePt: [9, 28],
  h5FontSizePt: [9, 26],
  h6FontSizePt: [9, 24],
  runningFontSizePx: [8, 20],
  lineHeight: [1.2, 2.2],
};

export type LayoutContext = {
  /** Set when a logo sits in the header / footer, so it is kept inside the margin too. */
  headerHasLogo?: boolean;
  footerHasLogo?: boolean;
};

/** Turns whatever is on the template into a complete, safe layout. */
export function resolveLayout(
  input: unknown,
  context: LayoutContext = {},
): PageLayout {
  const source =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const layout: PageLayout = { ...DEFAULT_PAGE_LAYOUT };
  for (const key of Object.keys(DEFAULT_PAGE_LAYOUT) as Array<keyof PageLayout>) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      const [min, max] = LIMITS[key];
      layout[key] = Math.min(max, Math.max(min, value));
    }
  }
  // Keep header and footer inside their margin so they cannot run into the body.
  const lineMm = layout.runningFontSizePx * 1.35 * (25.4 / 96);
  const headerMm = context.headerHasLogo ? LOGO_BAND_CONTENT_MM : lineMm;
  const footerMm = context.footerHasLogo ? LOGO_BAND_CONTENT_MM : lineMm;
  layout.headerOffsetMm = Math.max(
    HEADER_TEXT_INSET_MM,
    Math.min(layout.headerOffsetMm, layout.marginTopMm - headerMm - 2),
  );
  layout.footerOffsetMm = Math.max(
    FOOTER_TEXT_INSET_MM,
    Math.min(layout.footerOffsetMm, layout.marginBottomMm - footerMm - 2),
  );
  return layout;
}

/* ---------- header and footer position ---------- */

/** Running content sits this far inside the page margins. */
const RUNNING_INSET_MM = 4;
export const runningLeftMm = (layout: PageLayout) =>
  layout.marginLeftMm + RUNNING_INSET_MM;
export const runningRightMm = (layout: PageLayout) =>
  layout.marginRightMm + RUNNING_INSET_MM;

/** How far the header is moved down from where it sat before layout settings. */
export const headerShiftMm = (layout: PageLayout) =>
  layout.headerOffsetMm - DEFAULT_PAGE_LAYOUT.headerOffsetMm;
/** How far the footer is moved up from where it sat before layout settings. */
export const footerShiftMm = (layout: PageLayout) =>
  layout.footerOffsetMm - DEFAULT_PAGE_LAYOUT.footerOffsetMm;

/* ---------- per-block styles ---------- */

const safeNumber = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : undefined;

/**
 * A block's style overrides, clamped to the ranges the editor offers. Bold
 * is not a block style: it is a formatting button in the rich text editor.
 * Returns undefined when the block has no overrides.
 */
export function resolveBlockStyle(style: BlockStyle | undefined) {
  if (typeof style !== "object" || style === null) return undefined;
  const resolved = {
    fontSizePt: safeNumber(style.fontSizePt, 8, 72),
    spaceBeforeMm: safeNumber(style.spaceBeforeMm, 0, 60) || undefined,
    spaceAfterMm: safeNumber(style.spaceAfterMm, 0, 60) || undefined,
    indentMm: safeNumber(style.indentMm, 0, 80) || undefined,
    align:
      style.align === "left" || style.align === "center" || style.align === "right"
        ? style.align
        : undefined,
  };
  return Object.values(resolved).some((value) => value !== undefined) ? resolved : undefined;
}

/* ---------- helpers for the editor controls ---------- */

/**
 * Applies a change to a block's style. Fields set to undefined are removed, and
 * a style with nothing left becomes undefined so the block stores no style at all.
 */
export function mergeBlockStyle(
  style: BlockStyle | undefined,
  patch: Partial<BlockStyle>,
): BlockStyle | undefined {
  const merged: Record<string, unknown> = { ...style, ...patch };
  const kept = Object.fromEntries(
    Object.entries(merged).filter(
      ([, value]) =>
        value !== undefined && !(typeof value === "number" && !Number.isFinite(value)),
    ),
  ) as BlockStyle;
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/** Sets or clears one page layout value; an empty layout becomes undefined. */
export function setLayoutValue(
  layout: Partial<PageLayout> | undefined,
  key: keyof PageLayout,
  value: number | undefined,
): Partial<PageLayout> | undefined {
  const next: Partial<PageLayout> = { ...layout };
  if (value !== undefined && Number.isFinite(value)) next[key] = value;
  else delete next[key];
  return Object.keys(next).length > 0 ? next : undefined;
}
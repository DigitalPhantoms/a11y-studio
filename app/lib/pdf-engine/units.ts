/**
 * Layout works in CSS pixels, like Chromium's print layout, and converts to
 * PDF points only when drawing. Keeping Chromium's unit and its rounding
 * rules is what keeps line and page breaks in the same places.
 */

export const PX_PER_MM = 96 / 25.4;
export const PX_PER_PT = 96 / 72;
export const PT_PER_PX = 72 / 96;

export const mmToPx = (mm: number) => mm * PX_PER_MM;
export const ptToPx = (pt: number) => pt * PX_PER_PT;
export const pxToPt = (px: number) => px * PT_PER_PX;

/** A4 in CSS pixels. */
export const A4_WIDTH_PX = mmToPx(210);
export const A4_HEIGHT_PX = mmToPx(297);

/**
 * Chromium stores layout positions as LayoutUnit: fixed point with 1/64 px
 * precision, rounded towards zero.
 */
export function layoutUnit(value: number) {
  return Math.trunc(value * 64) / 64;
}

/** Device-pixel snapping used when painting boxes, borders and rules. */
export function snap(value: number) {
  return Math.round(value);
}

/**
 * PDF themes: a style (how elements are drawn) combined with a color palette.
 * Any style works with any palette.
 *
 * A template stores only the two ids (`template.themeStyle` and
 * `template.themeColor`). Anything missing or unknown uses the defaults: the
 * Classic style in Black. Classic in Green reproduces the PDF exactly as it
 * was before themes existed.
 *
 * Every combination must stay accessible: tests/unit/pdf-theme.test.ts checks
 * that text meets WCAG 2.2 AA contrast (4.5:1) on every background it is drawn
 * on, and that rules, bars and bullets meet the 3:1 contrast for graphics.
 * Styles change only decoration (artifacts) and bullet shapes, never the text
 * or the order of the tagged structure.
 */

export type ThemeRgb = readonly [number, number, number];

/** How table borders and fills are drawn. */
export type TableStyle =
  /** Every cell boxed, header row filled. */
  | "grid"
  /** Horizontal lines only, header row filled, every second body row shaded. */
  | "striped"
  /** Horizontal lines only, heavy accent rules above and below the header and at the end. */
  | "rules";

/** How a callout box is drawn. */
export type CalloutStyle =
  /** Filled, with a thin border and a thick left bar. */
  | "boxed"
  /** A thick left bar only. */
  | "bar"
  /** Filled, with no border. */
  | "filled"
  /** A border on every side, no fill. */
  | "outlined"
  /** Filled, with rounded corners. */
  | "card"
  /** Filled, with rounded corners and an accent border. */
  | "card-outline"
  /** Heavy accent rules above and below, no fill, text in line with the body. */
  | "ruled";

/** Decoration on level 2 headings (and the title, when titleStyle is "heading"). */
export type HeadingStyle =
  | "plain"
  /** A thin accent line under the heading. */
  | "rule"
  /** A thick accent bar to the left of the heading. */
  | "bar"
  /** A light tinted band behind the heading. */
  | "band";

/** How the document title (the only level 1 heading) is drawn. */
export type TitleStyle =
  /** Like a level 2 heading (see HeadingStyle). */
  | "heading"
  /** Light text on a full-width dark band. */
  | "banner"
  /** A heavy accent rule above and a thin one below. */
  | "framed"
  /** A thick accent rule under the title. */
  | "underline";

/** How a divider block is drawn. */
export type DividerStyle =
  /** A thin full-width line. */
  | "line"
  /** Two thin full-width lines. */
  | "double"
  /** A dashed full-width line. */
  | "dashed"
  /** A short, thick line in the middle. */
  | "short"
  /** Three dots in the middle. */
  | "dots";

/** List bullet shapes. "dash" is a short horizontal bar. */
export type BulletShape = "disc" | "circle" | "square" | "dash";

/** Decoration drawn on every page, outside the text. */
export type PageDecoration =
  | "none"
  /** A band in the accent color along the top edge. */
  | "top-band"
  /** A stripe in the accent color down the left edge. */
  | "side-stripe";

/* ---------- palettes ---------- */

/** A color palette: a few tones that every style maps onto its elements. */
export type PdfPalette = {
  id: string;
  name: string;
  /** Body text, numbered list markers and table text. */
  text: ThemeRgb;
  /** A deep shade: colored headings, the title banner and dark table headers (under white text). */
  dark: ThemeRgb;
  /** The main color: rules, bars, bullets, dividers, page decoration and header/footer text. */
  accent: ThemeRgb;
  /** Table lines. */
  border: ThemeRgb;
  /** A light fill: callouts and light table headers (under body text). */
  tint: ThemeRgb;
  /** A lighter fill: shaded table rows. */
  faint: ThemeRgb;
};

const hex = (value: string): ThemeRgb => {
  const n = Number.parseInt(value.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const WHITE = hex("#ffffff");

export const DEFAULT_PDF_PALETTE: PdfPalette = {
  // Black text and lines; light grey only where a fill is part of the style.
  id: "black",
  name: "Black",
  text: hex("#000000"),
  dark: hex("#000000"),
  accent: hex("#000000"),
  border: hex("#000000"),
  tint: hex("#efefef"),
  faint: hex("#f7f7f7"),
};

export const PDF_PALETTES: readonly PdfPalette[] = [
  DEFAULT_PDF_PALETTE,
  {
    id: "purple",
    name: "Purple",
    text: hex("#000000"),
    dark: hex("#3b1f5c"),
    accent: hex("#5b3a8c"),
    border: hex("#8a78a6"),
    tint: hex("#efe9f6"),
    faint: hex("#f7f4fb"),
  },
  {
    id: "blue",
    name: "Blue",
    text: hex("#1a1a1a"),
    dark: hex("#1f3a5f"),
    accent: hex("#2b5c8a"),
    border: hex("#62778f"),
    tint: hex("#e6eff8"),
    faint: hex("#eef3f9"),
  },
  {
    // The colors the PDF used before themes existed.
    id: "green",
    name: "Green",
    text: hex("#000000"),
    dark: hex("#2c3e38"),
    accent: hex("#405951"),
    border: hex("#718079"),
    tint: hex("#edf3ec"),
    faint: hex("#f5f8f4"),
  },
  {
    id: "teal",
    name: "Teal",
    text: hex("#1a1a1a"),
    dark: hex("#134e4a"),
    accent: hex("#0f6b66"),
    border: hex("#5d8a86"),
    tint: hex("#e3f2f0"),
    faint: hex("#f0f8f7"),
  },
  {
    id: "berry",
    name: "Berry",
    text: hex("#222222"),
    dark: hex("#5b2245"),
    accent: hex("#8a3a63"),
    border: hex("#9e7489"),
    tint: hex("#f9edf3"),
    faint: hex("#fbf3f7"),
  },
  {
    id: "grey",
    name: "Grey",
    text: hex("#000000"),
    dark: hex("#222222"),
    accent: hex("#333333"),
    border: hex("#767676"),
    tint: hex("#f0f0f0"),
    faint: hex("#f6f6f6"),
  },
  {
    id: "orange",
    name: "Orange",
    text: hex("#1a1a1a"),
    dark: hex("#6b2c00"),
    accent: hex("#b34700"),
    border: hex("#a2765a"),
    tint: hex("#fcefe3"),
    faint: hex("#fdf6ef"),
  },
  {
    id: "red",
    name: "Red",
    text: hex("#1a1a1a"),
    dark: hex("#6e1414"),
    accent: hex("#b01e1e"),
    border: hex("#b07a7a"),
    tint: hex("#fbeaea"),
    faint: hex("#fdf4f4"),
  },
  {
    id: "brown",
    name: "Brown",
    text: hex("#1a1a1a"),
    dark: hex("#4a3420"),
    accent: hex("#7a5230"),
    border: hex("#9c8470"),
    tint: hex("#f5eee6"),
    faint: hex("#faf6f1"),
  },
];

/* ---------- styles ---------- */

/** A style: how each element is drawn, and which palette tone it uses. */
export type PdfStyle = {
  id: string;
  name: string;
  description: string;
  titleStyle: TitleStyle;
  headingStyle: HeadingStyle;
  /** Heading text in the body text color, or in the palette's dark shade. */
  headingColor: "text" | "dark";
  tableStyle: TableStyle;
  /** A light header row with body-colored text, or a dark one with white text ("grid" and "striped"). */
  tableHeader: "light" | "dark";
  calloutStyle: CalloutStyle;
  dividerStyle: DividerStyle;
  /** Bullet shape for each nesting level (top level first). */
  bullets: readonly [BulletShape, BulletShape, BulletShape, BulletShape];
  /** Bullets in the body text color, or in the accent color. */
  bulletColor: "text" | "accent";
  pageDecoration: PageDecoration;
  /** Right-align table columns whose filled cells are all numbers or amounts (header included). */
  alignNumbers?: boolean;
  /** Bold the last table row, with a heavy rule above and a light fill, when it starts with "Total", "Amount due"... */
  totalRow?: boolean;
};

export const DEFAULT_PDF_STYLE: PdfStyle = {
  id: "classic",
  name: "Classic",
  description: "Plain headings, boxed tables and boxed callouts.",
  titleStyle: "heading",
  headingStyle: "plain",
  headingColor: "text",
  tableStyle: "grid",
  tableHeader: "light",
  calloutStyle: "boxed",
  dividerStyle: "line",
  bullets: ["disc", "circle", "square", "disc"],
  bulletColor: "text",
  pageDecoration: "none",
};

export const PDF_STYLES: readonly PdfStyle[] = [
  DEFAULT_PDF_STYLE,
  {
    id: "modern",
    name: "Modern",
    description:
      "A title banner and a band across the top of each page, underlined headings, striped tables with a dark header, rounded callout cards and square bullets.",
    titleStyle: "banner",
    headingStyle: "rule",
    headingColor: "dark",
    tableStyle: "striped",
    tableHeader: "dark",
    calloutStyle: "card",
    dividerStyle: "short",
    bullets: ["square", "circle", "square", "circle"],
    bulletColor: "accent",
    pageDecoration: "top-band",
  },
  {
    id: "editorial",
    name: "Editorial",
    description:
      "A framed title, ruled tables and callouts, dash bullets and dotted dividers. Pair it with Grey for a black-and-white print look.",
    titleStyle: "framed",
    headingStyle: "plain",
    headingColor: "text",
    tableStyle: "rules",
    tableHeader: "light",
    calloutStyle: "ruled",
    dividerStyle: "dots",
    bullets: ["dash", "disc", "circle", "square"],
    bulletColor: "accent",
    pageDecoration: "none",
  },
  {
    id: "soft",
    name: "Soft",
    description:
      "Headings with a side bar, a stripe down each page, tables with a dark header, outlined rounded callouts, double-line dividers and colored bullets.",
    titleStyle: "heading",
    headingStyle: "bar",
    headingColor: "dark",
    tableStyle: "grid",
    tableHeader: "dark",
    calloutStyle: "card-outline",
    dividerStyle: "double",
    bullets: ["disc", "circle", "square", "disc"],
    bulletColor: "accent",
    pageDecoration: "side-stripe",
  },
  {
    id: "bold",
    name: "Bold",
    description:
      "A title banner, a stripe down each page, headings with a side bar, tables with a dark header, callouts with a thick bar, short dividers and square bullets.",
    titleStyle: "banner",
    headingStyle: "bar",
    headingColor: "dark",
    tableStyle: "grid",
    tableHeader: "dark",
    calloutStyle: "bar",
    dividerStyle: "short",
    bullets: ["square", "square", "disc", "disc"],
    bulletColor: "accent",
    pageDecoration: "side-stripe",
  },
  {
    id: "minimal",
    name: "Minimal",
    description: "Lots of white space: plain colored headings, lightly striped tables, outlined callouts, dashed dividers and small open bullets.",
    titleStyle: "heading",
    headingStyle: "plain",
    headingColor: "dark",
    tableStyle: "striped",
    tableHeader: "light",
    calloutStyle: "outlined",
    dividerStyle: "dashed",
    bullets: ["circle", "dash", "circle", "dash"],
    bulletColor: "accent",
    pageDecoration: "none",
  },
  {
    id: "report",
    name: "Report",
    description:
      "A formal look: a framed title, headings on a tinted band, a band across the top of each page, boxed tables, filled callouts and double-line dividers.",
    titleStyle: "framed",
    headingStyle: "band",
    headingColor: "dark",
    tableStyle: "grid",
    tableHeader: "light",
    calloutStyle: "filled",
    dividerStyle: "double",
    bullets: ["disc", "circle", "square", "disc"],
    bulletColor: "accent",
    pageDecoration: "top-band",
  },
  {
    id: "invoice",
    name: "Invoice",
    description:
      "Built for invoices and quotes: a band across the top of each page, a title with a thick rule under it, tables with a dark header, light row stripes, right-aligned amounts and a bold total row, and outlined callouts for payment details.",
    titleStyle: "underline",
    headingStyle: "plain",
    headingColor: "dark",
    tableStyle: "striped",
    tableHeader: "dark",
    calloutStyle: "outlined",
    dividerStyle: "line",
    bullets: ["dash", "disc", "circle", "square"],
    bulletColor: "text",
    pageDecoration: "top-band",
    alignNumbers: true,
    totalRow: true,
  },
];

/* ---------- the resolved theme the PDF engine draws with ---------- */

export type PdfTheme = {
  colors: {
    /** Body text, numbered list markers and table text. */
    text: ThemeRgb;
    /** Heading text. */
    heading: ThemeRgb;
    /** The band behind headings ("band"). */
    headingFill: ThemeRgb;
    /** Dividers, callout borders, heading decoration, heavy table rules and page decoration. */
    accent: ThemeRgb;
    /** Bullets (a graphic, so 3:1 is enough). */
    bullet: ThemeRgb;
    /** Header, footer and page-number text. */
    running: ThemeRgb;
    /** Table lines. */
    tableBorder: ThemeRgb;
    /** Table header row fill ("grid" and "striped"). */
    tableHeaderFill: ThemeRgb;
    /** Table header text ("grid" and "striped"). */
    tableHeaderText: ThemeRgb;
    /** Shaded body rows ("striped"). */
    tableStripeFill: ThemeRgb;
    /** Callout fill ("boxed", "filled", "card" and "card-outline"). */
    calloutFill: ThemeRgb;
    /** Title band ("banner"). */
    bannerFill: ThemeRgb;
    /** Title text on the band ("banner"). */
    bannerText: ThemeRgb;
    /** Fill of an emphasized total row (totalRow). */
    totalFill: ThemeRgb;
  };
  titleStyle: TitleStyle;
  headingStyle: HeadingStyle;
  tableStyle: TableStyle;
  calloutStyle: CalloutStyle;
  dividerStyle: DividerStyle;
  bullets: readonly [BulletShape, BulletShape, BulletShape, BulletShape];
  pageDecoration: PageDecoration;
  alignNumbers: boolean;
  totalRow: boolean;
};

export function resolvePdfStyle(id: unknown): PdfStyle {
  return PDF_STYLES.find((style) => style.id === id) ?? DEFAULT_PDF_STYLE;
}

export function resolvePdfPalette(id: unknown): PdfPalette {
  return PDF_PALETTES.find((palette) => palette.id === id) ?? DEFAULT_PDF_PALETTE;
}

/** A style in a palette. Missing or unknown ids use the defaults. */
export function combinePdfTheme(style: PdfStyle, palette: PdfPalette): PdfTheme {
  const darkHeader = style.tableHeader === "dark";
  return {
    colors: {
      text: palette.text,
      heading: style.headingColor === "dark" ? palette.dark : palette.text,
      headingFill: palette.tint,
      accent: palette.accent,
      bullet: style.bulletColor === "accent" ? palette.accent : palette.text,
      running: palette.accent,
      tableBorder: palette.border,
      tableHeaderFill: darkHeader ? palette.dark : palette.tint,
      tableHeaderText: darkHeader ? WHITE : palette.text,
      tableStripeFill: palette.faint,
      calloutFill: palette.tint,
      bannerFill: palette.dark,
      bannerText: WHITE,
      totalFill: palette.tint,
    },
    titleStyle: style.titleStyle,
    headingStyle: style.headingStyle,
    tableStyle: style.tableStyle,
    calloutStyle: style.calloutStyle,
    dividerStyle: style.dividerStyle,
    bullets: style.bullets,
    pageDecoration: style.pageDecoration,
    alignNumbers: Boolean(style.alignNumbers),
    totalRow: Boolean(style.totalRow),
  };
}

/** The theme a template uses, from its stored style and color ids. */
export function resolvePdfTheme(template: { themeStyle?: unknown; themeColor?: unknown }): PdfTheme {
  return combinePdfTheme(resolvePdfStyle(template.themeStyle), resolvePdfPalette(template.themeColor));
}

/* ---------- contrast (WCAG 2.2) ---------- */

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export function relativeLuminance([r, g, b]: ThemeRgb) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: ThemeRgb, b: ThemeRgb) {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

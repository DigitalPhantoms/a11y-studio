/**
 * Builds the box tree and the structure tree from a template. The styles
 * here are the print stylesheet that createPdfHtmlDocument used with
 * Chromium (template-output.ts), resolved to numbers: user-agent margins,
 * list indents and markers, table padding and borders, form field boxes,
 * the table of contents, callouts, columns, logos and per-block styles.
 */
import type { Template, TemplateBlock } from "../../../types/template";
import type { PageLayout } from "../../pdf-layout";
import type { BulletShape, DividerStyle, PdfTheme } from "../../pdf-theme";
import { getListItemLevels, ORDERED_TYPES } from "../../list-levels";
import { escapeHtml, richTextHtml, richTextInlineHtml, richTextPlainText } from "../../rich-text";
import { isValidLanguageTag } from "../../languages";
import { getCellFieldType, getTableFormFields } from "../../table-fields";
import { hasRowHeadings, headerLayout } from "../../table-headers";
import {
  clampImageWidthPercent,
  getBlockLanguageOverride,
  getTocEntries,
  hasTemplateTitleHeading,
  LOGO_TOP_MM,
  normalizeImageAlignment,
  tocAnchorId,
} from "../../template-output";
import { headerShiftMm, resolveBlockStyle } from "../../pdf-layout";
import { parseHtml, type HtmlElement, type HtmlNode } from "../html";
import type { ImageAsset } from "../images";
import { StructElem } from "../struct";
import type { InlineBox, InlineItem, Paragraph, Rgb, TextStyle } from "../text/inline";
import { mmToPx, ptToPx } from "../units";
import { boxStyle, NO_STYLE, type Align, type Box, type BoxStyle, type Cell, type Marker, type TextBox } from "./boxes";
import type { FieldSpec } from "./paint";

// Theme colours come from BuildOptions.theme; these stay fixed (form fields, default borders).
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

type Inherited = {
  sizePx: number;
  color: Rgb;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  lineHeight: number;
  lang: string;
  align: Align;
  wrapAnywhere: boolean;
  /** Font size forced by a styled block (applies to p, li, h1-h6, td, th, caption). */
  bsSizePx?: number;
  pre?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Depth of nested <ul> (for disc, circle, square). */
  ulDepth: number;
};

export type OutlineEntry = { title: string; level: number; anchor: string };

export type BuildOptions = {
  layout: PageLayout;
  fillableFields: boolean;
  images: Map<string, ImageAsset>;
  orientation: "portrait" | "landscape";
  theme: PdfTheme;
};

export type BuildResult = {
  root: Box;
  document: StructElem;
  outline: OutlineEntry[];
  /** A first-page logo that sits in the footer (absolutely positioned on page 1). */
  firstPageFooterLogo?: { asset: ImageAsset; owner: StructElem };
  /** Page 1 starts at the page's top edge (a first-page header logo fills the margin). */
  firstPageHeaderLogo: boolean;
  /** That logo's block, whose height is the space above page 1's content. */
  firstPageHeaderLogoBox?: Extract<Box, { kind: "logo" }>;
};

class Builder {
  readonly document: StructElem;
  readonly outline: OutlineEntry[] = [];
  /** Structure elements created directly under Document by the current block. */
  private topLevel: StructElem[] = [];

  constructor(
    private readonly template: Template,
    private readonly options: BuildOptions,
  ) {
    this.document = new StructElem("Document");
    this.document.lang = template.language;
    this.document.attached = true;
  }

  struct(role: string, parent: StructElem) {
    const elem = new StructElem(role, parent);
    if (parent === this.document) this.topLevel.push(elem);
    return elem;
  }

  get layout() {
    return this.options.layout;
  }

  get theme() {
    return this.options.theme;
  }

  baseInherited(): Inherited {
    return {
      sizePx: ptToPx(this.layout.bodyFontSizePt),
      color: this.theme.colors.text,
      bold: false,
      italic: false,
      mono: false,
      lineHeight: this.layout.lineHeight,
      lang: this.template.language,
      align: "left",
      wrapAnywhere: true,
      ulDepth: 0,
    };
  }

  textStyle(inh: Inherited): TextStyle {
    return {
      sizePx: inh.sizePx,
      bold: inh.bold,
      italic: inh.italic,
      mono: inh.mono,
      lineHeight: inh.lineHeight,
      color: inh.color,
      lang: inh.lang,
      underline: Boolean(inh.underline),
      strike: Boolean(inh.strike),
      pre: inh.pre,
      wrapAnywhere: inh.wrapAnywhere,
    };
  }

  /** The font size of an element: styled-block size wins for the elements it targets. */
  sizeFor(tag: string, inh: Inherited, own?: number) {
    if (inh.bsSizePx !== undefined && /^(p|li|h[1-6]|td|th|caption)$/.test(tag)) return inh.bsSizePx;
    return own ?? inh.sizePx;
  }

  headingSize(level: number) {
    const key = `h${level}FontSizePt` as keyof PageLayout;
    return ptToPx(this.layout[key]);
  }

  /* ---------- inline content ---------- */

  /**
   * Inline nodes into paragraph items. Links, code and phrases in another
   * language get their own structure elements: a phrase is a Span with its
   * own /Lang (PDF technique PDF19, WCAG 3.1.2).
   */
  inlineItems(nodes: HtmlNode[], box: InlineBox, owner: StructElem, items: InlineItem[]) {
    for (const node of nodes) {
      if (node.type === "text") {
        if (node.text) items.push({ kind: "text", text: node.text, box });
        continue;
      }
      const tag = node.tag;
      if (tag === "br") {
        items.push({ kind: "break", box });
        continue;
      }
      let style = box.style;
      let childOwner = owner;
      let verticalAlign: InlineBox["verticalAlign"];
      let link: string | undefined;
      if (tag === "b" || tag === "strong") style = { ...style, bold: true };
      else if (tag === "i" || tag === "em") style = { ...style, italic: true };
      else if (tag === "u") style = { ...style, underline: true };
      else if (tag === "s" || tag === "del") style = { ...style, strike: true };
      else if (tag === "code") {
        style = { ...style, mono: true };
        childOwner = this.struct("Code", owner);
      } else if (tag === "sub" || tag === "sup") {
        style = { ...style, sizePx: style.sizePx / 1.2 };
        verticalAlign = tag === "sub" ? "sub" : "super";
      } else if (tag === "a") {
        if (node.href) {
          style = { ...style, underline: true };
          link = node.href;
          childOwner = this.struct("Link", owner);
        }
      } else if (tag === "span" && node.lang && isValidLanguageTag(node.lang)) {
        // The language also picks fonts and shaping for the phrase (CJK, scripts).
        style = { ...style, lang: node.lang };
        childOwner = this.struct("Span", owner);
        childOwner.lang = node.lang;
      }
      const child: InlineBox = { style, parent: box, verticalAlign, tag: childOwner, link };
      this.inlineItems(node.children, child, childOwner, items);
    }
  }

  /** A block whose content is inline (p, h1-h6, li text, cell text, caption...). */
  textBox(
    nodes: HtmlNode[],
    inh: Inherited,
    owner: StructElem,
    style: Partial<TextBox["style"]>,
    options: { orphans?: number; marker?: Marker; anchor?: string; align?: Align } = {},
  ): TextBox {
    const root: InlineBox = { style: this.textStyle(inh), tag: owner };
    const items: InlineItem[] = [];
    this.inlineItems(nodes, root, owner, items);
    const lines = options.orphans ?? 2;
    return {
      kind: "text",
      style: boxStyle(style),
      para: { root, items } satisfies Paragraph,
      align: options.align ?? inh.align,
      orphans: lines,
      widows: lines,
      marker: options.marker,
      anchor: options.anchor,
    };
  }

  /* ---------- rich (block-level) content ---------- */

  /** Block-level HTML into boxes. Inline runs at block level get an anonymous block. */
  richBlocks(nodes: HtmlNode[], inh: Inherited, parent: StructElem, anonymousRole?: string): Box[] {
    const boxes: Box[] = [];
    let run: HtmlNode[] = [];
    const flush = () => {
      const hasContent = run.some((node) => node.type === "element" || node.text.trim() !== "");
      if (hasContent) {
        const owner = anonymousRole ? this.struct(anonymousRole, parent) : parent;
        boxes.push(this.textBox(run, inh, owner, {}));
      }
      run = [];
    };
    for (const node of nodes) {
      if (node.type === "element" && isBlockTag(node.tag)) {
        flush();
        boxes.push(...this.richBlock(node, inh, parent));
      } else run.push(node);
    }
    flush();
    return boxes;
  }

  richBlock(node: HtmlElement, inh: Inherited, parent: StructElem): Box[] {
    const tag = node.tag;
    if (tag === "p") {
      const size = this.sizeFor("p", inh);
      const pInh = { ...inh, sizePx: size };
      return [this.textBox(node.children, pInh, this.struct("P", parent), { marginTop: size, marginBottom: size }, { orphans: 1 })];
    }
    const heading = /^h([1-6])$/.exec(tag);
    if (heading) {
      const level = Number(heading[1]);
      return [this.headingBox(node.children, level, inh, parent)];
    }
    if (tag === "ul" || tag === "ol") {
      const items = node.children.filter((child): child is HtmlElement => child.type === "element" && child.tag === "li");
      return [
        this.listBox(
          items.map((item) => ({ nodes: item.children, sublists: [] })),
          tag === "ol" ? "decimal" : undefined,
          inh,
          parent,
          false,
        ),
      ];
    }
    if (tag === "blockquote") {
      const quote = this.struct("BlockQuote", parent);
      return [
        {
          kind: "block",
          style: boxStyle({ marginTop: inh.sizePx, marginBottom: inh.sizePx, marginLeft: 40, paddingRight: 40 }),
          children: this.richBlocks(node.children, inh, quote, "P"),
        },
      ];
    }
    if (tag === "pre") {
      const preInh: Inherited = { ...inh, mono: true, pre: true };
      return [
        this.textBox(node.children, preInh, this.struct("P", parent), {
          marginTop: inh.sizePx,
          marginBottom: inh.sizePx,
        }),
      ];
    }
    if (tag === "hr") {
      return [{ kind: "rule", style: boxStyle({ marginTop: inh.sizePx / 2, marginBottom: inh.sizePx / 2 }), height: 2, color: [128, 128, 128] }];
    }
    // li outside a list, or anything else block-level: lay it out as a paragraph.
    return [this.textBox(node.children, inh, this.struct("P", parent), {})];
  }

  headingBox(nodes: HtmlNode[], level: number, inh: Inherited, parent: StructElem, options: { align?: Align; anchor?: string; text?: string } = {}) {
    const size = this.sizeFor(`h${level}`, inh, this.headingSize(level));
    const margin = size * [0.67, 0.83, 1, 1.33, 1.67, 2.33][level - 1];
    const banner = level === 1 && this.theme.titleStyle === "banner";
    const color = banner ? this.theme.colors.bannerText : this.theme.colors.heading;
    const hInh: Inherited = { ...inh, sizePx: size, bold: true, lineHeight: 1.3, color };
    const owner = this.struct(`H${level}`, parent);
    const anchor = options.anchor ?? `heading-${this.outline.length + 1}`;
    const align = options.align ?? inh.align;
    const decoration =
      level === 1 && this.theme.titleStyle !== "heading"
        ? this.titleDecoration(size)
        : level <= 2
          ? this.headingDecoration(size, align)
          : {};
    const box = this.textBox(
      nodes,
      hInh,
      owner,
      { marginTop: margin, marginBottom: margin, breakAfter: "avoid", ...decoration },
      { anchor, align: options.align },
    );
    const title = options.text ?? plainText(nodes);
    this.outline.push({ title, level, anchor });
    return box;
  }

  /** The theme's band or rules around the document title (drawn as artifacts). */
  titleDecoration(sizePx: number): Partial<TextBox["style"]> {
    const { accent, bannerFill } = this.theme.colors;
    if (this.theme.titleStyle === "banner") {
      const block = sizePx * 0.4;
      const inline = sizePx * 0.55;
      return { background: bannerFill, paddingTop: block, paddingBottom: block, paddingLeft: inline, paddingRight: inline };
    }
    if (this.theme.titleStyle === "underline") {
      return { borderBottom: 4, paddingBottom: sizePx * 0.3, borderColor: accent };
    }
    return { borderTop: 4, borderBottom: 1, paddingTop: sizePx * 0.3, paddingBottom: sizePx * 0.3, borderColor: accent };
  }

  /** The theme's border and padding for a level 1 or 2 heading (drawn as artifacts). */
  headingDecoration(sizePx: number, align: Align): Partial<TextBox["style"]> {
    const accent = this.theme.colors.accent;
    switch (this.theme.headingStyle) {
      case "rule":
        return { borderBottom: 2, paddingBottom: sizePx * 0.2, borderColor: accent };
      case "bar":
        // A bar beside centred or right-aligned text would sit far from it.
        return align === "left" ? { borderLeft: 5, paddingLeft: sizePx * 0.45, borderColor: accent } : {};
      case "band": {
        const block = sizePx * 0.25;
        const inline = sizePx * 0.45;
        return {
          background: this.theme.colors.headingFill,
          paddingTop: block,
          paddingBottom: block,
          paddingLeft: inline,
          paddingRight: inline,
        };
      }
      default:
        return {};
    }
  }

  /**
   * A list. Items carry inline nodes plus nested sub-lists. Bullets change
   * shape with <ul> depth (disc, circle, square, disc); ordered lists use the
   * numbering style given for their level.
   */
  listBox(items: ListNode[], ordered: OrderedStyle | undefined, inh: Inherited, parent: StructElem, nested: boolean): Box {
    const list = this.struct("L", parent);
    const shape = this.theme.bullets[Math.min(inh.ulDepth, 3)];
    list.setAttribute("List", "ListNumbering", {
      name: ordered === "decimal" ? "Decimal" : ordered === "lower-alpha" ? "LowerAlpha" : ordered === "lower-roman" ? "LowerRoman" : BULLETS[shape].numbering,
    });
    const margin = nested ? inh.sizePx * 0.25 : inh.sizePx;
    const childInh: Inherited = { ...inh, ulDepth: ordered ? inh.ulDepth : inh.ulDepth + 1 };
    const children: Box[] = items.map((item, index) => {
      const li = this.struct("LI", list);
      const label = this.struct("Lbl", li);
      const body = this.struct("LBody", li);
      const size = this.sizeFor("li", inh);
      const liInh: Inherited = { ...childInh, sizePx: size };
      const markerStyle = this.textStyle({ ...liInh, ulDepth: 0 });
      let marker: Marker;
      if (ordered) {
        const text = `${orderedLabel(ordered, index + 1)}.`;
        label.actualText = text;
        marker = { kind: "text", text, style: markerStyle, owner: label };
      } else {
        label.actualText = BULLETS[shape].text;
        marker = { kind: "bullet", shape, style: { ...markerStyle, color: this.theme.colors.bullet }, owner: label };
      }
      const boxes = this.richBlocks(item.nodes, liInh, body);
      const first = boxes[0];
      if (first?.kind === "text" && !first.marker) first.marker = marker;
      else boxes.unshift(this.textBox([], liInh, body, {}, { marker }));
      for (const sub of item.sublists) boxes.push(this.listBox(sub.items, sub.ordered, liInh, body, true));
      return { kind: "block", style: NO_STYLE, children: boxes };
    });
    return {
      kind: "block",
      style: boxStyle({ marginTop: margin, marginBottom: margin, paddingLeft: inh.sizePx * 1.75 }),
      children,
    };
  }

  /* ---------- template blocks ---------- */

  build(): BuildResult {
    const template = this.template;
    const layout = this.layout;
    const inh = this.baseInherited();
    const children: Box[] = [];
    const contentBlocks = template.blocks.filter((block) => block.type !== "header" && block.type !== "footer");

    // A first-page logo comes first in reading order (it is first in the article).
    const logo = template.logo;
    const everyPage = Boolean(logo?.everyPage);
    const inFooter = template.logoLocation === "footer";
    let firstPageFooterLogo: BuildResult["firstPageFooterLogo"];
    let firstPageHeaderLogo = false;
    let firstPageHeaderLogoBox: BuildResult["firstPageHeaderLogoBox"];
    if (logo?.src && !everyPage) {
      const asset = this.options.images.get(logo.src);
      if (asset) {
        const owner = this.struct("Figure", this.document);
        owner.alt = logo.altText;
        owner.setAttribute("Layout", "Placement", { name: "Block" });
        if (inFooter) firstPageFooterLogo = { asset, owner };
        else {
          firstPageHeaderLogo = true;
          const align = template.logoAlignment ?? "left";
          firstPageHeaderLogoBox = {
            kind: "logo",
            style: NO_STYLE,
            asset,
            height: mmToPx(layout.marginTopMm),
            size: mmToPx(12),
            align,
            inset: mmToPx(4),
            top: mmToPx(LOGO_TOP_MM + headerShiftMm(layout)),
            owner,
          };
          children.push(firstPageHeaderLogoBox);
        }
      }
    }

    if (!hasTemplateTitleHeading(template)) {
      children.push(
        this.headingBox([{ type: "text", text: template.title }], 1, inh, this.document, {
          align: titleAlign(template.titleAlignment),
          anchor: "document-title",
          text: template.title,
        }),
      );
    }

    contentBlocks.forEach((block) => {
      const index = template.blocks.indexOf(block);
      this.topLevel = [];
      const boxes = this.blockBoxes(block, index, contentBlocks, inh);
      const lang = getBlockLanguageOverride(block, template.language);
      if (lang) for (const elem of this.topLevel) elem.lang = lang;
      children.push(...boxes);
    });

    return {
      root: { kind: "block", style: NO_STYLE, children },
      document: this.document,
      outline: this.outline,
      firstPageFooterLogo,
      firstPageHeaderLogo,
      firstPageHeaderLogoBox,
    };
  }

  blockBoxes(block: TemplateBlock, index: number, contentBlocks: TemplateBlock[], base: Inherited): Box[] {
    const lang = getBlockLanguageOverride(block, this.template.language);
    let inh: Inherited = lang ? { ...base, lang } : base;
    const style = resolveBlockStyle(block.style);
    const size = style?.fontSizePt;
    if (size !== undefined) inh = { ...inh, sizePx: ptToPx(size), bsSizePx: ptToPx(size) };
    if (style?.align) inh = { ...inh, align: style.align };

    const content = this.blockContent(block, index, contentBlocks, inh);
    if (!style || content.length === 0) return content;
    const before = style.spaceBeforeMm;
    const after = style.spaceAfterMm;
    const indent = style.indentMm;
    return [
      {
        kind: "block",
        style: boxStyle({
          paddingTop: before ? mmToPx(before) : 0,
          paddingBottom: after ? mmToPx(after) : 0,
          paddingLeft: indent ? mmToPx(indent) : 0,
        }),
        children: content,
      },
    ];
  }

  blockContent(block: TemplateBlock, index: number, contentBlocks: TemplateBlock[], inh: Inherited): Box[] {
    const doc = this.document;
    switch (block.type) {
      case "page-break":
        return [{ kind: "page-break" }];
      case "divider":
        return [
          {
            kind: "rule",
            style: boxStyle({ marginTop: inh.sizePx, marginBottom: inh.sizePx, avoidInside: true }),
            height: DIVIDER_HEIGHT[this.theme.dividerStyle],
            color: this.theme.colors.accent,
            pattern: this.theme.dividerStyle,
          },
        ];
      case "heading": {
        const level = Number((block.headingLevel ?? "h2").slice(1));
        const text = richTextPlainText(block.textContent ?? "");
        const isTitle = level === 1 && text === this.template.title;
        return [
          this.headingBox(parseHtml(richTextInlineHtml(block.textContent ?? "")), level, inh, doc, {
            anchor: tocAnchorId(block.id),
            align: isTitle ? titleAlign(this.template.titleAlignment) : undefined,
            text: text.trim(),
          }),
        ];
      }
      case "paragraph":
        return this.richBlocks(parseHtml(richTextHtml(block.textContent ?? "")), inh, doc, "P");
      case "list": {
        if (!block.listData || block.listData.items.length === 0) return [];
        return [this.templateList(block.listData, inh)];
      }
      case "image":
        return block.imageData ? this.imageBlock(block.imageData, inh) : [];
      case "table":
        return block.tableData ? [this.tableBlock(block, index, inh)] : [];
      case "columns": {
        if (!block.columns) return [];
        const columns = block.columns.map((column) => {
          const boxes = this.richBlocks(parseHtml(richTextHtml(column.content)), inh, doc, "P");
          zeroOuterMargins(boxes);
          return boxes;
        });
        return [{ kind: "columns", style: boxStyle({ marginTop: inh.sizePx, marginBottom: inh.sizePx }), columns, gap: mmToPx(8) }];
      }
      case "callout": {
        if (!block.calloutData) return [];
        const title = this.textBox(
          [{ type: "text", text: block.calloutData.title }],
          { ...inh, sizePx: this.sizeFor("p", inh), bold: true },
          this.struct("P", doc),
          { marginBottom: this.sizeFor("p", inh) * 0.3 },
          { orphans: 1 },
        );
        const body = this.richBlocks(parseHtml(richTextHtml(block.calloutData.content)), inh, doc, "P");
        const last = body[body.length - 1];
        if (last && last.kind !== "page-break") last.style = { ...last.style, marginBottom: 0 };
        const em = inh.sizePx;
        return [
          {
            kind: "block",
            style: boxStyle({
              marginTop: em,
              marginBottom: em,
              paddingTop: em * 0.6,
              paddingBottom: em * 0.6,
              paddingLeft: em * 0.9,
              paddingRight: em * 0.9,
              ...this.calloutDecoration(em),
              avoidInside: true,
            }),
            children: [title, ...body],
          },
        ];
      }
      case "form-field":
        return block.fieldData ? this.formField(block, index, inh) : [];
      case "toc":
        return block.tocData ? this.tocBlock(block.tocData, contentBlocks, inh) : [];
      default:
        return [];
    }
  }

  /** The theme's borders and fill for a callout. The bold title marks it whatever the style. */
  calloutDecoration(em: number): Partial<BoxStyle> {
    const { accent, calloutFill } = this.theme.colors;
    switch (this.theme.calloutStyle) {
      case "card":
        return { background: calloutFill, radius: em * 0.6 };
      case "card-outline":
        return { borderTop: 1, borderBottom: 1, borderLeft: 1, borderRight: 1, borderColor: accent, background: calloutFill, radius: em * 0.6 };
      case "ruled":
        // No sides, so the text lines up with the body text around it.
        return { borderTop: 3, borderBottom: 3, borderColor: accent, paddingLeft: 0, paddingRight: 0 };
      case "bar":
        return { borderLeft: 6, borderColor: accent };
      case "filled":
        return { background: calloutFill };
      case "outlined":
        return { borderTop: 1, borderBottom: 1, borderLeft: 1, borderRight: 1, borderColor: accent };
      default:
        return { borderTop: 1, borderBottom: 1, borderLeft: 6, borderRight: 1, borderColor: accent, background: calloutFill };
    }
  }

  templateList(listData: NonNullable<TemplateBlock["listData"]>, inh: Inherited): Box {
    const levels = getListItemLevels(listData);
    const typeFor = (level: number): OrderedStyle | undefined => {
      if (listData.style === "bulleted") return undefined;
      const types = ORDERED_TYPES[listData.style];
      const type = types[level];
      return type === "a" ? "lower-alpha" : type === "i" ? "lower-roman" : "decimal";
    };
    // Rebuild the outline: each item holds the sub-lists that follow it.
    const rootItems: ListNode[] = [];
    const stack: Array<{ items: ListNode[]; level: number }> = [{ items: rootItems, level: 0 }];
    listData.items.forEach((item, index) => {
      const level = levels[index];
      while (stack.length - 1 > level) stack.pop();
      while (stack.length - 1 < level) {
        const parentItems = stack[stack.length - 1].items;
        const owner = parentItems[parentItems.length - 1];
        const sub: SubList = { items: [], ordered: typeFor(stack.length) };
        owner.sublists.push(sub);
        stack.push({ items: sub.items, level: stack.length });
      }
      stack[stack.length - 1].items.push({ nodes: parseHtml(richTextInlineHtml(item)), sublists: [] });
    });
    return this.listBox(rootItems, typeFor(0), inh, this.document, false);
  }

  imageBlock(image: NonNullable<TemplateBlock["imageData"]>, inh: Inherited): Box[] {
    const alignment = normalizeImageAlignment(image.alignment);
    const children: Box[] = [];
    const figure = this.struct("Figure", this.document);
    figure.alt = image.altText;
    figure.setAttribute("Layout", "Placement", { name: "Block" });
    const asset = image.src ? this.options.images.get(image.src) : undefined;
    if (asset) {
      const pageHeightMm = this.options.orientation === "landscape" ? 210 : 297;
      const maxHeight = mmToPx(pageHeightMm - this.layout.marginTopMm - this.layout.marginBottomMm - 30);
      children.push({
        kind: "image",
        style: NO_STYLE,
        asset,
        widthPercent: clampImageWidthPercent(image.widthPercent),
        align: alignment,
        maxHeight,
        owner: figure,
      });
    } else {
      // A placeholder for an image that has not been uploaded yet (previews only).
      children.push(this.textBox([{ type: "text", text: "Image" }], inh, figure, {}));
    }
    if (image.caption) {
      const size = this.sizeFor("p", inh, ptToPx(10));
      children.push(
        this.textBox(
          parseHtml(richTextInlineHtml(image.caption)),
          { ...inh, sizePx: size },
          this.struct("P", this.document),
          { marginTop: size * 0.4, marginBottom: size },
          { orphans: 1, align: alignment },
        ),
      );
    }
    return [
      {
        kind: "block",
        style: boxStyle({ marginTop: inh.sizePx, marginBottom: inh.sizePx, avoidInside: true }),
        children,
      },
    ];
  }

  tableBlock(block: TemplateBlock, index: number, inh: Inherited): Box {
    const data = block.tableData!;
    const table = this.struct("Table", this.document);
    const captionSize = this.sizeFor("caption", inh);
    const caption = this.textBox(
      parseHtml(richTextInlineHtml(data.caption)),
      { ...inh, sizePx: captionSize, bold: true },
      this.struct("Caption", table),
      { marginBottom: captionSize * 0.5, breakAfter: "avoid" },
      { align: inh.align },
    );
    const fields = this.options.fillableFields
      ? new Map(getTableFormFields(block.id, data, `field_${index + 1}`).map((field) => [field.id, field]))
      : new Map();
    // Rows and cells stay in the tree even when empty, so every row has a cell
    // per column (an empty cell draws nothing, which would otherwise drop it).
    //
    // Heading rows: group rows (if any), then the column headings. A heading
    // that spans rows is tagged and drawn in its top row (text at the top, as
    // in every other cell); the rows below continue it without a line between.
    const layout = headerLayout(data);
    const headingRows = Array.from({ length: layout.rowCount }, () => {
      const tr = this.struct("TR", table);
      tr.keep = true;
      return tr;
    });
    const columnHeadings: StructElem[][] = data.headers.map(() => []);
    const cellAlign = inh.align;
    const rowHeadings = hasRowHeadings(data);
    // Invoice-style tables: amounts line up on the right (unless the block sets its own alignment),
    // and a closing "Total" row stands out.
    const numeric = this.theme.alignNumbers && cellAlign === "left" ? numericColumns(data, layout.rowCount === 0, rowHeadings) : new Set<number>();
    const alignFor = (col: number): Align => (numeric.has(col) ? "right" : cellAlign);
    const placed: Array<Array<{ col: number; cell: Cell }>> = headingRows.map(() => []);
    for (const spot of layout.cells) {
      const th = this.struct(spot.blank ? "TD" : "TH", headingRows[spot.row]);
      th.keep = true;
      const size = this.sizeFor("th", inh);
      const padding = size * 0.55;
      if (!spot.blank) {
        th.setAttribute("Table", "Scope", { name: "Column" });
        th.id = spot.leaf ? `th-${block.id}-${spot.col + 1}` : `th-${block.id}-g${spot.row + 1}-${spot.col + 1}`;
        for (let c = spot.col; c < spot.col + spot.colSpan; c++) columnHeadings[c]?.push(th);
      }
      if (spot.colSpan > 1) th.setAttribute("Table", "ColSpan", spot.colSpan);
      if (spot.rowSpan > 1) th.setAttribute("Table", "RowSpan", spot.rowSpan);
      // "rules" tables have no header fill, so their header keeps the body text colour.
      const color = this.theme.tableStyle === "rules" ? inh.color : this.theme.colors.tableHeaderText;
      const align = spot.leaf && spot.colSpan === 1 ? alignFor(spot.col) : cellAlign;
      const cellInh: Inherited = { ...inh, sizePx: size, bold: true, wrapAnywhere: false, align, color };
      placed[spot.row].push({
        col: spot.col,
        cell: { boxes: this.cellContent(spot.text, cellInh, th), header: true, valign: "top", padding, span: spot.colSpan },
      });
      for (let r = spot.row + 1; r < spot.row + spot.rowSpan; r++) {
        placed[r].push({ col: spot.col, cell: { boxes: [], header: true, valign: "top", padding, span: spot.colSpan, joinAbove: true } });
      }
    }
    const header: Cell[][] = placed.map((cells) => cells.sort((a, b) => a.col - b.col).map(({ cell }) => cell));
    // Without column headings (layout.rowCount 0) the top row is ordinary
    // cells, first of the body rows. It is never fillable (row -1).
    const bodyRows = [
      ...(layout.rowCount === 0 ? [{ cells: data.headers, r: -1 }] : []),
      ...data.rows.map((cells, r) => ({ cells, r })),
    ];
    const lastRow = bodyRows[bodyRows.length - 1];
    const totalRow = this.theme.totalRow && bodyRows.length > 1 && lastRow !== undefined && isTotalRow(lastRow.cells);
    const rows: Cell[][] = bodyRows.map(({ cells: row, r }, position) => {
      const tr = this.struct("TR", table);
      tr.keep = true;
      const bold = totalRow && position === bodyRows.length - 1;
      let rowHeading: StructElem | undefined;
      return row.map((text, c) => {
        if (c === 0 && rowHeadings) {
          // The row's heading, drawn and tagged like a column heading.
          const th = this.struct("TH", tr);
          th.keep = true;
          th.setAttribute("Table", "Scope", { name: "Row" });
          th.id = `th-${block.id}-row${position + 1}`;
          rowHeading = th;
          const size = this.sizeFor("th", inh);
          const color = this.theme.tableStyle === "rules" ? inh.color : this.theme.colors.tableHeaderText;
          const cellInh: Inherited = { ...inh, sizePx: size, bold: true, wrapAnywhere: false, align: cellAlign, color };
          return { boxes: this.cellContent(text, cellInh, th), header: true, valign: "top", padding: size * 0.55 };
        }
        const td = this.struct("TD", tr);
        td.keep = true;
        // The row heading, then group headings and the column's own, top to bottom.
        const refs = [...(rowHeading ? [rowHeading] : []), ...(columnHeadings[c] ?? [])];
        if (refs.length > 0) td.setAttribute("Table", "Headers", refs.map((ref) => ({ ref })));
        const size = this.sizeFor("td", inh);
        const cellInh: Inherited = { ...inh, sizePx: size, align: alignFor(c), bold: inh.bold || bold };
        const fieldType = getCellFieldType(data, r, c);
        const padding = size * 0.55;
        if (!fieldType) return { boxes: this.cellContent(text, cellInh, td), header: false, valign: "top", padding };
        const spec = fields.get(`${block.id}--r${r + 1}-c${c + 1}`);
        const field: FieldSpec | undefined = spec
          ? { name: spec.name, fieldType: spec.fieldType, tooltip: spec.label, required: false, options: [] }
          : undefined;
        const owner = field ? this.struct("Form", td) : undefined;
        if (owner) {
          owner.alt = field!.tooltip;
          owner.setAttribute("Layout", "Placement", { name: "Block" });
        }
        const hasText = richTextPlainText(text).trim() !== "";
        if (fieldType === "checkbox") {
          const box = { kind: "field" as const, style: NO_STYLE, height: mmToPx(6), width: mmToPx(6), field, owner };
          const ch = chWidth(cellInh.sizePx);
          const label = hasText
            ? this.textBox(parseHtml(richTextInlineHtml(text)), { ...cellInh, wrapAnywhere: true }, td, {}, { align: "left" })
            : undefined;
          return {
            boxes: [{ kind: "check-row", style: NO_STYLE, box, gap: mmToPx(2.5), label, labelMin: 8 * ch, labelMax: 40 * ch }],
            header: false,
            valign: "middle",
            padding,
          };
        }
        const boxes: Box[] = [];
        if (hasText) boxes.push(this.textBox(parseHtml(richTextInlineHtml(text)), cellInh, td, { marginBottom: mmToPx(1.5) }));
        boxes.push({ kind: "field", style: NO_STYLE, height: mmToPx(8), minWidth: mmToPx(24), field, owner });
        return { boxes, header: false, valign: "top", padding };
      });
    });
    return {
      kind: "table",
      style: boxStyle({ marginTop: inh.sizePx, marginBottom: inh.sizePx }),
      caption,
      header,
      rows,
      padding: 0,
      tableStyle: this.theme.tableStyle,
      borderColor: this.theme.colors.tableBorder,
      headerBackground: this.theme.colors.tableHeaderFill,
      stripeBackground: this.theme.colors.tableStripeFill,
      ruleColor: this.theme.colors.accent,
      totalRow,
      totalBackground: this.theme.colors.totalFill,
    };
  }

  cellContent(text: string, inh: Inherited, owner: StructElem): Box[] {
    const empty = richTextPlainText(text).trim() === "";
    const nodes = empty ? [{ type: "text" as const, text: " " }] : parseHtml(richTextInlineHtml(text));
    return this.richBlocks(nodes, inh, owner);
  }

  formField(block: TemplateBlock, index: number, inh: Inherited): Box[] {
    const field = block.fieldData!;
    const doc = this.document;
    const pSize = this.sizeFor("p", inh);
    const children: Box[] = [
      this.textBox(
        [{ type: "text", text: `${field.label}${field.required ? " (required)" : ""}` }],
        { ...inh, sizePx: pSize, bold: true },
        this.struct("P", doc),
        {},
        { orphans: 1 },
      ),
    ];
    if (field.helperText) {
      const size = this.sizeFor("p", inh, ptToPx(10));
      children.push(
        this.textBox([{ type: "text", text: field.helperText }], { ...inh, sizePx: size }, this.struct("P", doc), {
          marginTop: size * 0.15,
          marginBottom: size * 0.35,
        }, { orphans: 1 }),
      );
    }
    const label = richTextPlainText(field.label);
    const helper = richTextPlainText(field.helperText);
    const spec: FieldSpec | undefined = this.options.fillableFields
      ? {
          name: `field_${index + 1}`,
          fieldType: field.fieldType,
          tooltip: helper ? `${label}. ${helper}` : label,
          required: field.required,
          options: (field.options ?? []).filter((option) => option.trim()),
        }
      : undefined;
    const owner = spec ? this.struct("Form", doc) : undefined;
    if (owner && spec) {
      owner.alt = spec.tooltip;
      owner.setAttribute("Layout", "Placement", { name: "Block" });
    }
    const height = mmToPx(
      field.fieldType === "textarea" ? 28 : field.fieldType === "signature" ? 18 : field.fieldType === "checkbox" ? 6 : 9,
    );
    if (field.fieldType === "checkbox") {
      // Wrapped in an inline-block link when fillable, so it sits in a line box.
      children.push({
        kind: "field",
        style: NO_STYLE,
        height,
        width: mmToPx(6),
        inline: spec ? this.textStyle({ ...inh, sizePx: inh.sizePx }) : undefined,
        field: spec,
        owner,
      });
    } else {
      children.push({ kind: "field", style: NO_STYLE, height, field: spec, owner });
    }
    return [
      {
        kind: "block",
        style: boxStyle({ marginTop: inh.sizePx, marginBottom: inh.sizePx, avoidInside: true }),
        children,
      },
    ];
  }

  tocBlock(toc: NonNullable<TemplateBlock["tocData"]>, contentBlocks: TemplateBlock[], inh: Inherited): Box[] {
    const entries = getTocEntries(contentBlocks, toc.maxLevel);
    if (entries.length === 0) return [];
    const doc = this.document;
    const children: Box[] = [];
    if (toc.title.trim()) {
      const size = this.sizeFor("p", inh, ptToPx(14));
      children.push(
        this.textBox(
          parseHtml(escapeHtml(toc.title)),
          { ...inh, sizePx: size, bold: true },
          this.struct("P", doc),
          { marginBottom: size * 0.3 },
          { orphans: 1 },
        ),
      );
    }
    // TOC > TOCI > Link, with deeper levels in a nested TOC inside the entry above.
    const tocRoot = this.struct("TOC", doc);
    const stack: Array<{ toc: StructElem; level: number; lastItem?: StructElem }> = [{ toc: tocRoot, level: 2 }];
    const liSize = this.sizeFor("li", inh);
    const items: Box[] = entries.map((entry) => {
      while (stack.length > 1 && entry.level < stack[stack.length - 1].level) stack.pop();
      let top = stack[stack.length - 1];
      while (entry.level > top.level && top.lastItem) {
        const nested = this.struct("TOC", top.lastItem);
        top = { toc: nested, level: top.level + 1 };
        stack.push(top);
      }
      const item = this.struct("TOCI", top.toc);
      top.lastItem = item;
      const link = this.struct("Link", item);
      const liInh: Inherited = { ...inh, sizePx: liSize };
      const itemBox: InlineBox = { style: this.textStyle(liInh), tag: item };
      const linkBox: InlineBox = { style: { ...itemBox.style, underline: true }, parent: itemBox, tag: link, link: `#${entry.id}` };
      return {
        kind: "text",
        style: boxStyle({ marginLeft: (entry.level - 2) * 1.5 * liSize }),
        para: { root: itemBox, items: [{ kind: "text", text: entry.text, box: linkBox }] },
        align: inh.align,
        orphans: 2,
        widows: 2,
      } satisfies TextBox;
    });
    children.push({
      kind: "block",
      style: boxStyle({ marginTop: inh.sizePx * 0.5, marginBottom: inh.sizePx * 0.5 }),
      children: items,
    });
    return [
      {
        kind: "block",
        style: boxStyle({ marginTop: inh.sizePx, marginBottom: inh.sizePx, avoidInside: true }),
        children,
      },
    ];
  }
}

/** Currency symbols an amount may start or end with: $ € £ ¥ ₹. */
const CURRENCY = "[$\\u20ac\\u00a3\\u00a5\\u20b9]";
/** ISO 4217 codes written beside an amount ("EUR 9,99", "9.99 USD"). A list, so "INV-001" is not read as one. */
const CODE = "(?:USD|EUR|GBP|CAD|AUD|NZD|JPY|CNY|INR|CHF|SEK|NOK|DKK|PLN|CZK|MXN|BRL|ZAR|SGD|HKD|KRW)";
const NUMBER = new RegExp(
  // (parentheses, sign, currency code, symbol) digits with , . ' or spaces (then % / symbol / code)
  `^\\(?[-+\\u2212]?\\s*(?:${CODE}\\s?)?${CURRENCY}?\\s*[-+\\u2212]?\\d[\\d,.' ]*(?:\\s?(?:%|${CURRENCY}|${CODE}))?\\)?$`,
);

/**
 * A cell that holds only a number or an amount: "1,200", "$45.00", "(12.50)",
 * "-3", "15%", "EUR 9,99", "9.99 USD". Dates ("12/05/2026"), phone numbers
 * ("555-1234") and text with other letters ("3 items", "INV-001") are not.
 */
export function isNumericCell(text: string): boolean {
  return NUMBER.test(text.replace(/[  ]/g, " ").trim());
}

/** Cells that say nothing (empty, or a dash for "none") do not decide a column's alignment. */
const isBlankCell = (text: string) => /^[\s\-–—]*$/.test(text);

/**
 * Columns whose filled body cells are all numbers. Fillable cells and blank
 * cells are ignored; a column needs at least one number. A row-heading column
 * (the first) is never one.
 */
function numericColumns(
  data: NonNullable<TemplateBlock["tableData"]>,
  headersAreBody: boolean,
  rowHeadings: boolean,
): Set<number> {
  const rows = [...(headersAreBody ? [data.headers] : []), ...data.rows];
  const columns = new Set<number>();
  const count = Math.max(data.headers.length, ...rows.map((row) => row.length));
  for (let c = rowHeadings ? 1 : 0; c < count; c++) {
    let numbers = 0;
    let other = false;
    rows.forEach((row, index) => {
      const r = headersAreBody ? index - 1 : index;
      if (r >= 0 && getCellFieldType(data, r, c)) return;
      const text = richTextPlainText(row[c] ?? "");
      if (isBlankCell(text)) return;
      if (isNumericCell(text)) numbers += 1;
      else other = true;
    });
    if (numbers > 0 && !other) columns.add(c);
  }
  return columns;
}

/** A closing row whose first filled cell reads "Total", "Subtotal", "Grand total", "Amount due" or "Balance due". */
export function isTotalRow(cells: string[]): boolean {
  const label = cells.map((cell) => richTextPlainText(cell).trim()).find((text) => text !== "");
  return label !== undefined && /^(sub[- ]?total|grand total|total|amount due|balance due|balance)\b/i.test(label);
}

/** Height of a divider in px for each style (the margins around it are the same). */
const DIVIDER_HEIGHT: Record<DividerStyle, number> = { line: 1, double: 5, dashed: 2, short: 3, dots: 6 };

/** How each bullet shape is described in the tags: ListNumbering and the label's ActualText. */
const BULLETS: Record<BulletShape, { numbering: string; text: string }> = {
  disc: { numbering: "Disc", text: "•" },
  circle: { numbering: "Circle", text: "○" },
  square: { numbering: "Square", text: "■" },
  // PDF has no dash numbering; "None" means unordered with some other symbol.
  dash: { numbering: "None", text: "–" },
};

type OrderedStyle = "decimal" | "lower-alpha" | "lower-roman";
type SubList = { items: ListNode[]; ordered?: OrderedStyle };
type ListNode = { nodes: HtmlNode[]; sublists: SubList[] };

const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "hr"]);
const isBlockTag = (tag: string) => BLOCK_TAGS.has(tag);

function plainText(nodes: HtmlNode[]): string {
  return nodes
    .map((node) => (node.type === "text" ? node.text : node.tag === "br" ? " " : plainText(node.children)))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** The counter text of an ordered list item (without the trailing period). */
export function orderedLabel(style: OrderedStyle, value: number): string {
  if (style === "decimal") return String(value);
  if (style === "lower-alpha") {
    let label = "";
    for (let n = value; n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(97 + ((n - 1) % 26)) + label;
    return label;
  }
  const numerals: Array<[number, string]> = [
    [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"],
    [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
  ];
  let remaining = value;
  let label = "";
  for (const [amount, numeral] of numerals) {
    while (remaining >= amount) {
      label += numeral;
      remaining -= amount;
    }
  }
  return label;
}

function titleAlign(value?: string): Align {
  return value === "center" || value === "right" ? value : "left";
}

/** `.column > :first-child { margin-top: 0 }` and `:last-child { margin-bottom: 0 }`. */
function zeroOuterMargins(boxes: Box[]) {
  const first = boxes[0];
  const last = boxes[boxes.length - 1];
  if (first && first.kind !== "page-break") first.style = { ...first.style, marginTop: 0 };
  if (last && last.kind !== "page-break") last.style = { ...last.style, marginBottom: 0 };
}

/** Width of "0" in Liberation Sans (the ch unit). */
function chWidth(sizePx: number) {
  return (1139 / 2048) * sizePx;
}

export function buildDocument(template: Template, options: BuildOptions): BuildResult {
  return new Builder(template, options).build();
}

export const COLORS = { BLACK, WHITE };

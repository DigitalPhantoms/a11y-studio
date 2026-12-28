/**
 * Writes the laid-out pages as a tagged PDF (PDF/UA-1 structure) with
 * pdf-lib's low-level object API:
 *
 *  - Text is drawn with embedded, subsetted Type 0 fonts (Identity-H, glyph
 *    IDs as CIDs) with ToUnicode maps, so text can be copied and read aloud.
 *  - Every piece of content is either marked content with an MCID that
 *    belongs to a structure element, or an /Artifact (running headers and
 *    footers, borders, backgrounds, decorative rules, repeated headers).
 *  - Links and form fields are annotations referenced from their structure
 *    elements (OBJR), with /StructParent entries in the parent tree.
 *  - The catalog carries the title, language, MarkInfo, an outline built from
 *    the headings, XMP metadata with the PDF/UA identifier, and an AcroForm.
 */
import {
  PDFBool,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFImage,
} from "pdf-lib";
import type { FontStore } from "../fonts/font-store";
import type { FaceChoice, FaceInfo } from "../fonts/registry";
import type { ImageAsset } from "../images";
import type { OutlineEntry } from "../layout/build";
import type { Artifact, FieldSpec, Paint } from "../layout/paint";
import type { PageContent } from "../layout/pages";
import { addContent, attach, attachKept, StructElem, type AttributeValue } from "../struct";
import type { GlyphRun, InlineBox, Rgb } from "../text/inline";
import { PT_PER_PX } from "../units";
import { cffGlyphCids } from "./cff";
import type { Subsetter } from "./subset";

export type WriteInput = {
  pages: PageContent[];
  width: number;
  height: number;
  document: StructElem;
  outline: OutlineEntry[];
  title: string;
  language: string;
  fonts: FontStore;
  subsetter: Subsetter;
};

const name = (value: string) => PDFName.of(value);
const num = (value: number) => PDFNumber.of(Math.round(value * 1000) / 1000);
const fmt = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};
const text = (value: string) => PDFHexString.fromText(value);

type FontUse = {
  info: FaceInfo;
  resource: string;
  /** Glyph ID -> text, for the subset and the ToUnicode map. */
  glyphs: Map<number, string>;
  /** The character code written for a glyph: its CID in CID-keyed CFF fonts, else the glyph ID. */
  code(gid: number): number;
};

type LinkAnnotation = {
  page: number;
  rect: [number, number, number, number];
  href: string;
  elem: StructElem;
};

type WidgetAnnotation = {
  page: number;
  rect: [number, number, number, number];
  field: FieldSpec;
  elem: StructElem;
};

class PageWriter {
  ops: string[] = [];
  /** MCID -> owning element, for the parent tree. */
  mcids: StructElem[] = [];
  private open: { owner: StructElem | null; artifact?: string } | null = null;
  fonts = new Set<string>();
  images = new Map<string, PDFImage>();

  constructor(
    readonly index: number,
    private readonly height: number,
  ) {}

  x(px: number) {
    return fmt(px * PT_PER_PX);
  }

  y(px: number) {
    return fmt((this.height - px) * PT_PER_PX);
  }

  /** Starts (or continues) a marked-content sequence for an owner or an artifact. */
  mark(owner: StructElem | undefined, artifact?: Artifact) {
    const key = artifact ? artifactProperties(artifact) : undefined;
    if (this.open) {
      if (artifact && this.open.owner === null && this.open.artifact === key) return;
      if (!artifact && owner && this.open.owner === owner) return;
      this.ops.push("EMC");
      this.open = null;
    }
    if (artifact || !owner) {
      this.ops.push(key ? `/Artifact ${key} BDC` : "/Artifact BMC");
      this.open = { owner: null, artifact: key };
      return;
    }
    const mcid = this.mcids.length;
    this.mcids.push(owner);
    addContent(owner, { type: "mcid", page: this.index, mcid });
    this.ops.push(`/${owner.role} <</MCID ${mcid}>> BDC`);
    this.open = { owner };
  }

  close() {
    if (this.open) this.ops.push("EMC");
    this.open = null;
  }
}

function artifactProperties(artifact: Artifact) {
  const parts: string[] = [];
  if (artifact.type) parts.push(`/Type /${artifact.type}`);
  if (artifact.subtype) parts.push(`/Subtype /${artifact.subtype}`);
  return parts.length ? `<<${parts.join(" ")}>>` : "";
}

const rgb = (color: Rgb) => color.map((value) => fmt(value / 255)).join(" ");

/** Device-pixel snapping for rectangles, as Chromium paints boxes and rules. */
function snapRect(x: number, y: number, w: number, h: number) {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  let x1 = Math.round(x + w);
  let y1 = Math.round(y + h);
  if (w > 0 && x1 === x0) x1 = x0 + 1;
  if (h > 0 && y1 === y0) y1 = y0 + 1;
  return { x0, y0, x1, y1 };
}

function linkOf(box: InlineBox): { href: string; elem: StructElem } | undefined {
  for (let current: InlineBox | undefined = box; current; current = current.parent) {
    if (current.link) return { href: current.link, elem: current.tag as StructElem };
  }
  return undefined;
}

/** Skia's fake-bold outline width, as a fraction of the text size. */
function fakeBoldWidth(sizePx: number) {
  const t = Math.min(1, Math.max(0, (sizePx - 9) / (36 - 9)));
  return sizePx * (1 / 24 + (1 / 32 - 1 / 24) * t);
}

export async function writePdf(input: WriteInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const context = pdf.context;
  const fontUses = new Map<string, FontUse>();
  const imageRefs = new Map<ImageAsset, PDFImage>();
  const anchors = new Map<string, { page: number; x: number; y: number }>();
  const links: LinkAnnotation[] = [];
  const widgets: WidgetAnnotation[] = [];
  const pageWriters: PageWriter[] = [];

  const fontFor = (face: FaceChoice) => {
    let use = fontUses.get(face.info.file);
    if (!use) {
      const cids = face.info.cff ? cffGlyphCids(input.fonts.get(face.info.file).bytes) : null;
      use = {
        info: face.info,
        resource: `F${fontUses.size + 1}`,
        glyphs: new Map(),
        code: cids ? (gid) => cids[gid] ?? 0 : (gid) => gid,
      };
      fontUses.set(face.info.file, use);
    }
    return use;
  };

  const imageFor = async (asset: ImageAsset) => {
    let image = imageRefs.get(asset);
    if (!image) {
      image = asset.embed.kind === "png" ? await pdf.embedPng(asset.embed.bytes) : await pdf.embedJpg(asset.embed.bytes);
      imageRefs.set(asset, image);
    }
    return image;
  };

  for (const [pageIndex, page] of input.pages.entries()) {
    const writer = new PageWriter(pageIndex, input.height);
    pageWriters.push(writer);
    for (const item of page.items) {
      await paintItem(writer, item);
    }
    writer.close();
  }

  async function paintItem(writer: PageWriter, item: Paint) {
    const ops = writer.ops;
    switch (item.kind) {
      case "anchor":
        anchors.set(item.id, { page: writer.index, x: item.x, y: item.y });
        return;
      case "rect": {
        const r = snapRect(item.x, item.y, item.w, item.h);
        writer.mark(undefined, item.artifact ?? {});
        ops.push(`${rgb(item.color)} rg ${writer.x(r.x0)} ${writer.y(r.y1)} ${fmt((r.x1 - r.x0) * PT_PER_PX)} ${fmt((r.y1 - r.y0) * PT_PER_PX)} re f`);
        return;
      }
      case "frame": {
        const r = snapRect(item.x, item.y, item.w, item.h);
        writer.mark(undefined, item.artifact ?? {});
        const w = (r.x1 - r.x0) * PT_PER_PX;
        const h = (r.y1 - r.y0) * PT_PER_PX;
        if (item.fill) ops.push(`${rgb(item.fill)} rg ${writer.x(r.x0)} ${writer.y(r.y1)} ${fmt(w)} ${fmt(h)} re f`);
        const inset = (item.lineWidth / 2) * PT_PER_PX;
        ops.push(
          `${fmt(item.lineWidth * PT_PER_PX)} w ${rgb(item.color)} RG ${fmt(r.x0 * PT_PER_PX + inset)} ${fmt((input.height - r.y1) * PT_PER_PX + inset)} ${fmt(w - 2 * inset)} ${fmt(h - 2 * inset)} re S`,
        );
        return;
      }
      case "roundrect": {
        if (!item.fill && !item.stroke) return;
        writer.mark(undefined, item.artifact ?? {});
        // The stroke sits inside the bounds, like a CSS border.
        const inset = item.stroke ? item.lineWidth / 2 : 0;
        // Colours and line width come before the path: once a path has started,
        // only path operators are allowed until it is painted (ISO 32000-2, figure 9).
        if (item.fill) ops.push(`${rgb(item.fill)} rg`);
        if (item.stroke) ops.push(`${fmt(item.lineWidth * PT_PER_PX)} w ${rgb(item.stroke)} RG`);
        ops.push(
          roundRectPath(
            (px) => writer.x(px),
            (px) => writer.y(px),
            item.x + inset,
            item.y + inset,
            item.x + item.w - inset,
            item.y + item.h - inset,
            item.roundTop ? item.radius : 0,
            item.roundBottom ? item.radius : 0,
          ),
        );
        ops.push(item.fill && item.stroke ? "B" : item.fill ? "f" : "S");
        return;
      }
      case "bullet": {
        const x0 = Math.round(item.x);
        const y0 = Math.round(item.y);
        const s = item.size;
        writer.mark(item.owner, item.owner ? undefined : (item.artifact ?? {}));
        const left = x0 * PT_PER_PX;
        const bottom = (input.height - y0 - s) * PT_PER_PX;
        const size = s * PT_PER_PX;
        if (item.shape === "square") {
          ops.push(`${rgb(item.color)} rg ${fmt(left)} ${fmt(bottom)} ${fmt(size)} ${fmt(size)} re f`);
        } else if (item.shape === "dash") {
          // A bar a little wider than a disc, centred on the disc's middle.
          const width = size * 1.6;
          const height = Math.max(PT_PER_PX, size * 0.3);
          ops.push(
            `${rgb(item.color)} rg ${fmt(left + size - width)} ${fmt(bottom + (size - height) / 2)} ${fmt(width)} ${fmt(height)} re f`,
          );
        } else {
          const stroke = item.shape === "circle";
          const inset = stroke ? 0.5 * PT_PER_PX : 0;
          // Colour before path, as for "roundrect".
          ops.push(stroke ? `${fmt(PT_PER_PX)} w ${rgb(item.color)} RG` : `${rgb(item.color)} rg`);
          ops.push(ellipsePath(left + inset, bottom + inset, size - 2 * inset), stroke ? "S" : "f");
        }
        return;
      }
      case "image": {
        const image = await imageFor(item.image);
        let key = [...writer.images].find(([, value]) => value === image)?.[0];
        if (!key) {
          key = `Im${writer.images.size + 1}`;
          writer.images.set(key, image);
        }
        const r = snapRect(item.x, item.y, item.w, item.h);
        writer.mark(item.owner, item.owner ? undefined : (item.artifact ?? {}));
        const w = (r.x1 - r.x0) * PT_PER_PX;
        const h = (r.y1 - r.y0) * PT_PER_PX;
        ops.push(`q ${fmt(w)} 0 0 ${fmt(h)} ${writer.x(r.x0)} ${writer.y(r.y1)} cm /${key} Do Q`);
        if (item.owner && (item.owner.role === "Figure")) {
          item.owner.bbox ??= {
            page: writer.index,
            box: [r.x0 * PT_PER_PX, (input.height - r.y1) * PT_PER_PX, r.x1 * PT_PER_PX, (input.height - r.y0) * PT_PER_PX],
          };
        }
        return;
      }
      case "widget": {
        const r = snapRect(item.x, item.y, item.w, item.h);
        const rect: [number, number, number, number] = [
          r.x0 * PT_PER_PX,
          (input.height - r.y1) * PT_PER_PX,
          r.x1 * PT_PER_PX,
          (input.height - r.y0) * PT_PER_PX,
        ];
        widgets.push({ page: writer.index, rect, field: item.field, elem: item.owner });
        // Join the tree now so the Form sits in reading order (its OBJR is added later).
        attach(item.owner);
        item.owner.page ??= writer.index;
        item.owner.bbox ??= { page: writer.index, box: rect };
        return;
      }
      case "text":
        paintText(writer, item);
        return;
    }
  }

  function paintText(writer: PageWriter, item: Extract<Paint, { kind: "text" }>) {
    const ops = writer.ops;
    const line = item.line;
    const lineTop = Math.round(item.y);
    for (const run of line.runs) {
      if (run.glyphs.length === 0) continue;
      const owner = (run.box.tag as StructElem | undefined) ?? item.owner;
      writer.mark(item.artifact ? undefined : owner, item.artifact);
      if (owner && !item.artifact) registerElementText(owner, run.text, line);
      drawRun(writer, run, item.x + run.x, lineTop + line.baseline - run.shift);
      const link = item.artifact ? undefined : linkOf(run.box);
      if (link) {
        const info = run.face.info;
        const ascent = (info.ascent / info.upem) * run.sizePx;
        const descent = (info.descent / info.upem) * run.sizePx;
        const baseline = lineTop + line.baseline - run.shift;
        const rect: [number, number, number, number] = [
          (item.x + run.x) * PT_PER_PX,
          (input.height - baseline - descent) * PT_PER_PX,
          (item.x + run.x + run.width) * PT_PER_PX,
          (input.height - baseline + ascent) * PT_PER_PX,
        ];
        const previous = links[links.length - 1];
        if (
          previous &&
          previous.page === writer.index &&
          previous.elem === link.elem &&
          Math.abs(previous.rect[1] - rect[1]) < 0.01 &&
          Math.abs(previous.rect[2] - rect[0]) < 0.5
        ) {
          previous.rect[2] = rect[2];
          previous.rect[3] = Math.max(previous.rect[3], rect[3]);
          previous.rect[1] = Math.min(previous.rect[1], rect[1]);
        } else links.push({ page: writer.index, rect, href: link.href, elem: link.elem });
      }
    }
    if (line.decorations.length) {
      // Decorations are drawn after the text, as artifacts.
      for (const decoration of line.decorations) {
        const top = lineTop + line.baseline + decoration.top;
        const y0 = Math.round(top);
        const y1 = y0 + Math.max(1, Math.round(decoration.thickness));
        const x0 = item.x + decoration.x;
        writer.mark(undefined, item.artifact ?? {});
        ops.push(
          `${rgb(decoration.color)} rg ${writer.x(x0)} ${writer.y(y1)} ${fmt(decoration.width * PT_PER_PX)} ${fmt((y1 - y0) * PT_PER_PX)} re f`,
        );
      }
    }
  }

  function drawRun(writer: PageWriter, run: GlyphRun, x: number, baseline: number) {
    const ops = writer.ops;
    const use = fontFor(run.face);
    writer.fonts.add(use.resource);
    const store = input.fonts.get(run.face.info.file);
    const sizePt = run.sizePx * PT_PER_PX;
    const scale = 1000 / run.face.info.upem;
    const color = rgb(run.box.style.color);
    // Reordered (RTL) or complex-script runs, where glyphs do not map one to
    // one onto characters, carry their real text for assistive technology.
    const complex = run.rtl || run.glyphs.some((glyph) => glyph.text !== "" && Array.from(glyph.text).length !== 1) ||
      run.glyphs.some((glyph) => glyph.text === "");
    const actual = complex ?`/Span <</ActualText ${PDFHexString.fromText(run.text).toString()}>> BDC ` : "";
    const skew = run.face.syntheticItalic ? 0.25 : 0;
    let bold = "";
    if (run.face.syntheticBold) bold = `2 Tr ${fmt(fakeBoldWidth(run.sizePx) * PT_PER_PX)} w ${color} RG `;
    ops.push(
      `${actual}BT /${use.resource} ${fmt(sizePt)} Tf ${color} rg ${bold}1 0 ${fmt(skew)} 1 ${writer.x(x)} ${writer.y(baseline)} Tm`,
    );
    let pen = 0;
    let parts: string[] = [];
    let rise = 0;
    const flush = () => {
      if (parts.length) ops.push(`[${parts.join(" ")}] TJ`);
      parts = [];
    };
    for (const glyph of run.glyphs) {
      if (!use.glyphs.has(glyph.gid) || (glyph.text && !use.glyphs.get(glyph.gid))) use.glyphs.set(glyph.gid, glyph.text);
      const target = glyph.x * PT_PER_PX;
      const glyphRise = glyph.y * PT_PER_PX;
      if (Math.abs(glyphRise - rise) > 0.001) {
        flush();
        ops.push(`${fmt(glyphRise)} Ts`);
        rise = glyphRise;
      }
      const adjust = ((pen - target) * 1000) / sizePt;
      if (Math.abs(adjust) > 0.01) parts.push(fmt(adjust));
      parts.push(`<${use.code(glyph.gid).toString(16).padStart(4, "0")}>`);
      const width = Math.round(store.font.glyphHAdvance(glyph.gid) * scale);
      pen = target + (width * sizePt) / 1000;
    }
    flush();
    ops.push(`${rise ? "0 Ts " : ""}${bold ? "0 Tr " : ""}ET${actual ? " EMC" : ""}`);
  }

  /* ---------- pages ---------- */

  const pageRefs: PDFRef[] = [];
  const pdfPages = pageWriters.map(() => pdf.addPage([input.width * PT_PER_PX, input.height * PT_PER_PX]));
  pdfPages.forEach((page) => pageRefs.push(page.ref));

  /* ---------- fonts ---------- */

  const fontRefs = new Map<string, PDFRef>();
  let tagIndex = 0;
  for (const use of fontUses.values()) {
    fontRefs.set(use.resource, embedFont(use, tagIndex++));
  }

  function embedFont(use: FontUse, index: number) {
    const info = use.info;
    const loaded = input.fonts.get(info.file);
    const program = input.subsetter.subset(loaded.bytes, use.glyphs.keys(), { variable: info.variable });
    const scale = 1000 / info.upem;
    const base = `${subsetTag(index)}+${info.file.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9-]/g, "")}`;
    const fileRef = context.register(
      info.cff
        ? context.flateStream(program, { Subtype: "OpenType" })
        : context.flateStream(program, { Length1: program.byteLength }),
    );
    const descriptor = context.register(
      context.obj({
        Type: "FontDescriptor",
        FontName: name(base),
        Flags: 4 | (info.italic ? 64 : 0),
        FontBBox: info.bbox.map((value) => Math.round(value * scale)),
        ItalicAngle: info.italicAngle,
        Ascent: Math.round(info.ascent * scale),
        Descent: -Math.round(info.descent * scale),
        CapHeight: Math.round(info.capHeight * scale),
        StemV: info.bold ? 120 : 80,
        [info.cff ? "FontFile3" : "FontFile2"]: fileRef,
      }),
    );
    // Widths and the ToUnicode map are keyed by character code (CID).
    const gids = [...use.glyphs.keys()].sort((a, b) => use.code(a) - use.code(b));
    const widths: Array<number | number[]> = [];
    for (const gid of gids) widths.push(use.code(gid), [Math.round(loaded.font.glyphHAdvance(gid) * scale)]);
    const cidFont = context.register(
      context.obj({
        Type: "Font",
        Subtype: info.cff ? "CIDFontType0" : "CIDFontType2",
        BaseFont: name(base),
        CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 },
        FontDescriptor: descriptor,
        DW: 1000,
        W: widths,
        ...(info.cff ? {} : { CIDToGIDMap: "Identity" }),
      }),
    );
    const toUnicode = context.register(context.flateStream(toUnicodeCMap(new Map([...use.glyphs].map(([gid, value]) => [use.code(gid), value])))));
    return context.register(
      context.obj({
        Type: "Font",
        Subtype: "Type0",
        BaseFont: name(base),
        Encoding: "Identity-H",
        DescendantFonts: [cidFont],
        ToUnicode: toUnicode,
      }),
    );
  }

  /* ---------- annotations ---------- */

  let nextStructParent = pageWriters.length;
  const annotationsByPage = new Map<number, PDFRef[]>();
  const parentTreeExtra: Array<[number, StructElem]> = [];
  const objrs = new Map<StructElem, Array<{ ref: PDFRef; page: number }>>();
  const fieldRefs: PDFRef[] = [];

  const destinationFor = (id: string) => {
    const anchor = anchors.get(id);
    if (!anchor) return undefined;
    return [pageRefs[anchor.page], name("XYZ"), num(anchor.x * PT_PER_PX), num((input.height - anchor.y) * PT_PER_PX), num(0)];
  };

  for (const link of links) {
    const key = nextStructParent++;
    const label = elementText(link.elem).trim();
    const internal = link.href.startsWith("#");
    const dict: Record<string, unknown> = {
      Type: "Annot",
      Subtype: "Link",
      Rect: link.rect.map((value) => num(value)),
      Border: [0, 0, 0],
      F: 4,
      StructParent: key,
      Contents: text(internal && label ? `Go to ${label}` : label || link.href),
    };
    if (internal) {
      const destination = destinationFor(link.href.slice(1));
      if (destination) dict.Dest = destination;
    } else {
      dict.A = { S: "URI", URI: PDFString.of(link.href) };
    }
    const ref = context.register(context.obj(dict as never));
    (annotationsByPage.get(link.page) ?? annotationsByPage.set(link.page, []).get(link.page)!).push(ref);
    parentTreeExtra.push([key, link.elem]);
    (objrs.get(link.elem) ?? objrs.set(link.elem, []).get(link.elem)!).push({ ref, page: link.page });
  }

  for (const widget of widgets) {
    const key = nextStructParent++;
    const field = widget.field;
    let flags = field.required ? 2 : 0;
    if (field.fieldType === "textarea") flags |= 4096;
    if (field.fieldType === "select") flags |= 131072;
    const dict: Record<string, unknown> = {
      Type: "Annot",
      Subtype: "Widget",
      Rect: widget.rect.map((value) => num(value)),
      FT: field.fieldType === "checkbox" ? "Btn" : field.fieldType === "select" ? "Ch" : field.fieldType === "signature" ? "Sig" : "Tx",
      Ff: flags,
      T: text(field.name),
      TU: text(field.tooltip),
      F: 4,
      Border: [0, 0, 0],
      StructParent: key,
      P: pageRefs[widget.page],
    };
    if (field.fieldType === "text" || field.fieldType === "textarea" || field.fieldType === "select") {
      dict.DA = PDFString.of("/Helv 10 Tf 0 g");
    }
    if (field.fieldType === "select") dict.Opt = field.options.map((option) => text(option));
    if (field.fieldType === "checkbox") {
      dict.V = "Off";
      dict.AS = "Off";
    }
    const ref = context.register(context.obj(dict as never));
    (annotationsByPage.get(widget.page) ?? annotationsByPage.set(widget.page, []).get(widget.page)!).push(ref);
    parentTreeExtra.push([key, widget.elem]);
    (objrs.get(widget.elem) ?? objrs.set(widget.elem, []).get(widget.elem)!).push({ ref, page: widget.page });
    fieldRefs.push(ref);
  }
  // OBJR kids go after the element's marked content.
  for (const [elem, refs] of objrs) for (const { ref, page } of refs) addContent(elem, { type: "annot", page, ref });

  /* ---------- page objects ---------- */

  pageWriters.forEach((writer, index) => {
    const page = pdfPages[index];
    const fonts: Record<string, PDFRef> = {};
    for (const resource of writer.fonts) fonts[resource] = fontRefs.get(resource)!;
    const xobjects: Record<string, PDFRef> = {};
    for (const [key, image] of writer.images) xobjects[key] = image.ref;
    page.node.set(name("Resources"), context.obj({ Font: fonts, XObject: xobjects } as never));
    page.node.set(name("Contents"), context.register(context.flateStream(writer.ops.join("\n"))));
    page.node.set(name("StructParents"), PDFNumber.of(index));
    page.node.set(name("Tabs"), name("S"));
    const annotations = annotationsByPage.get(index);
    if (annotations?.length) page.node.set(name("Annots"), context.obj(annotations));
  });

  /* ---------- structure tree ---------- */

  attachKept(input.document);

  const structRoot = context.nextRef();
  const elemRefs = new Map<StructElem, PDFRef>();
  const ids: Array<[string, PDFRef]> = [];
  const assignRefs = (elem: StructElem) => {
    elemRefs.set(elem, context.nextRef());
    for (const kid of elem.kids) if (kid instanceof StructElem) assignRefs(kid);
  };
  assignRefs(input.document);

  const writeElem = (elem: StructElem, parent: PDFRef, parentPage?: number) => {
    const ref = elemRefs.get(elem)!;
    const kids: unknown[] = [];
    // An empty kept element (a blank table cell) takes its parent's page.
    const pageOf = elem.page ?? firstPage(elem) ?? parentPage;
    for (const kid of elem.kids) {
      if (kid instanceof StructElem) {
        kids.push(elemRefs.get(kid)!);
        writeElem(kid, ref, pageOf);
      } else if (kid.type === "mcid") {
        kids.push(kid.page === pageOf ? kid.mcid : context.obj({ Type: "MCR", Pg: pageRefs[kid.page], MCID: kid.mcid }));
      } else {
        kids.push(context.obj({ Type: "OBJR", Obj: kid.ref as PDFRef, Pg: pageRefs[kid.page] }));
      }
    }
    const dict: Record<string, unknown> = { Type: "StructElem", S: elem.role, P: parent, K: kids };
    if (pageOf !== undefined) dict.Pg = pageRefs[pageOf];
    if (elem.lang) dict.Lang = text(elem.lang);
    if (elem.alt !== undefined) dict.Alt = text(elem.alt);
    if (elem.actualText !== undefined) dict.ActualText = text(elem.actualText);
    if (elem.id) {
      dict.ID = PDFString.of(elem.id);
      ids.push([elem.id, ref]);
    }
    const attributes: unknown[] = [];
    if ((elem.role === "Figure" || elem.role === "Form") && elem.bbox) elem.setAttribute("Layout", "BBox", elem.bbox.box);
    for (const [owner, values] of Object.entries(elem.attributes)) {
      const attribute: Record<string, unknown> = { O: owner };
      for (const [key, value] of Object.entries(values)) attribute[key] = attributeValue(value);
      attributes.push(context.obj(attribute as never));
    }
    if (attributes.length === 1) dict.A = attributes[0];
    else if (attributes.length > 1) dict.A = attributes;
    context.assign(ref, context.obj(dict as never));
  };

  const attributeValue = (value: AttributeValue): unknown => {
    if (typeof value === "number") return value;
    if (typeof value === "string") return text(value);
    if (Array.isArray(value)) {
      return value.map((entry) =>
        typeof entry === "number" ? num(entry) : PDFString.of((entry as { ref: StructElem }).ref.id ?? ""),
      );
    }
    return name(value.name);
  };

  writeElem(input.document, structRoot);

  const nums: unknown[] = [];
  pageWriters.forEach((writer, index) => {
    nums.push(index, writer.mcids.map((elem) => elemRefs.get(elem)!));
  });
  for (const [key, elem] of parentTreeExtra) nums.push(key, elemRefs.get(elem)!);
  ids.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const rootDict: Record<string, unknown> = {
    Type: "StructTreeRoot",
    K: elemRefs.get(input.document)!,
    ParentTree: context.obj({ Nums: nums } as never),
    ParentTreeNextKey: nextStructParent,
  };
  if (ids.length) rootDict.IDTree = context.obj({ Names: ids.flatMap(([id, ref]) => [PDFString.of(id), ref]) } as never);
  context.assign(structRoot, context.obj(rootDict as never));

  /* ---------- catalog ---------- */

  const catalog = pdf.catalog;
  catalog.set(name("StructTreeRoot"), structRoot);
  catalog.set(name("MarkInfo"), context.obj({ Marked: true }));
  catalog.set(name("Lang"), text(input.language));
  catalog.set(name("ViewerPreferences"), context.obj({ DisplayDocTitle: true }));
  // XMP is UTF-8. pdf-lib turns a string into one byte per UTF-16 unit, which
  // breaks the BOM and any non-ASCII title, so readers reject the whole packet
  // (and with it the PDF/UA identifier and the title shown in the window).
  const metadata = context.stream(new TextEncoder().encode(xmp(input.title)), { Type: "Metadata", Subtype: "XML" });
  catalog.set(name("Metadata"), context.register(metadata));
  pdf.setTitle(input.title, { showInWindowTitleBar: true });
  pdf.setProducer("A11y Studio");
  pdf.setCreator("A11y Studio");

  const outlineRef = writeOutline(input.outline, destinationFor);
  if (outlineRef) {
    catalog.set(name("Outlines"), outlineRef);
    catalog.set(name("PageMode"), name("UseOutlines"));
  }

  if (fieldRefs.length > 0) {
    const helvetica = context.register(
      context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }),
    );
    catalog.set(
      name("AcroForm"),
      context.obj({
        Fields: fieldRefs,
        NeedAppearances: PDFBool.True,
        DA: PDFString.of("/Helv 10 Tf 0 g"),
        DR: { Font: { Helv: helvetica } },
      } as never),
    );
  }

  return pdf.save({ useObjectStreams: false });

  function writeOutline(entries: OutlineEntry[], destination: (id: string) => unknown[] | undefined) {
    type Node = { entry: OutlineEntry; children: Node[]; ref: PDFRef };
    const root: Node[] = [];
    const stack: Node[] = [];
    for (const entry of entries) {
      if (!anchors.has(entry.anchor)) continue;
      const node: Node = { entry, children: [], ref: context.nextRef() };
      while (stack.length && stack[stack.length - 1].entry.level >= entry.level) stack.pop();
      (stack.length ? stack[stack.length - 1].children : root).push(node);
      stack.push(node);
    }
    if (root.length === 0) return undefined;
    const outlinesRef = context.nextRef();
    const count = (nodes: Node[]): number => nodes.reduce((sum, node) => sum + 1 + count(node.children), 0);
    const write = (nodes: Node[], parent: PDFRef) => {
      nodes.forEach((node, index) => {
        const dict: Record<string, unknown> = {
          Title: text(node.entry.title),
          Parent: parent,
          Dest: destination(node.entry.anchor),
        };
        if (index > 0) dict.Prev = nodes[index - 1].ref;
        if (index < nodes.length - 1) dict.Next = nodes[index + 1].ref;
        if (node.children.length) {
          dict.First = node.children[0].ref;
          dict.Last = node.children[node.children.length - 1].ref;
          dict.Count = count(node.children);
          write(node.children, node.ref);
        }
        context.assign(node.ref, context.obj(dict as never));
      });
    };
    write(root, outlinesRef);
    context.assign(
      outlinesRef,
      context.obj({ Type: "Outlines", First: root[0].ref, Last: root[root.length - 1].ref, Count: count(root) }),
    );
    return outlinesRef;
  }
}

function firstPage(elem: StructElem): number | undefined {
  for (const kid of elem.kids) {
    if (kid instanceof StructElem) {
      const page = kid.page ?? firstPage(kid);
      if (page !== undefined) return page;
    } else return kid.page;
  }
  return undefined;
}

/** Plain text of an element's content (lines joined by spaces), for link descriptions. */
const elementTexts = new WeakMap<StructElem, { text: string; line: object }>();
function registerElementText(elem: StructElem, value: string, line: object) {
  const previous = elementTexts.get(elem);
  if (!previous) elementTexts.set(elem, { text: value, line });
  else elementTexts.set(elem, { text: previous.line === line ? previous.text + value : `${previous.text.trimEnd()} ${value}`, line });
}
function elementText(elem: StructElem) {
  return elementTexts.get(elem)?.text ?? "";
}

function subsetTag(index: number) {
  let value = index;
  let tag = "";
  for (let i = 0; i < 6; i += 1) {
    tag = String.fromCharCode(65 + (value % 26)) + tag;
    value = Math.floor(value / 26);
  }
  return tag;
}

function ellipsePath(left: number, bottom: number, size: number) {
  const r = size / 2;
  const cx = left + r;
  const cy = bottom + r;
  const k = 0.5523 * r;
  return [
    `${fmt(cx + r)} ${fmt(cy)} m`,
    `${fmt(cx + r)} ${fmt(cy + k)} ${fmt(cx + k)} ${fmt(cy + r)} ${fmt(cx)} ${fmt(cy + r)} c`,
    `${fmt(cx - k)} ${fmt(cy + r)} ${fmt(cx - r)} ${fmt(cy + k)} ${fmt(cx - r)} ${fmt(cy)} c`,
    `${fmt(cx - r)} ${fmt(cy - k)} ${fmt(cx - k)} ${fmt(cy - r)} ${fmt(cx)} ${fmt(cy - r)} c`,
    `${fmt(cx + k)} ${fmt(cy - r)} ${fmt(cx + r)} ${fmt(cy - k)} ${fmt(cx + r)} ${fmt(cy)} c h`,
  ].join(" ");
}

/**
 * A closed rectangle path with rounded corners, in page px (y down) mapped to
 * PDF points by toX/toY. Top and bottom corners have their own radius (0 is square).
 */
function roundRectPath(
  toX: (px: number) => string,
  toY: (px: number) => string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  topRadius: number,
  bottomRadius: number,
) {
  const limit = Math.max(0, Math.min((x1 - x0) / 2, (y1 - y0) / 2));
  const rt = Math.min(topRadius, limit);
  const rb = Math.min(bottomRadius, limit);
  const k = 1 - 0.5523; // control points sit this fraction of the radius in from the corner
  const p = (x: number, y: number) => `${toX(x)} ${toY(y)}`;
  const parts = [`${p(x0 + rt, y0)} m`, `${p(x1 - rt, y0)} l`];
  if (rt) parts.push(`${p(x1 - rt * k, y0)} ${p(x1, y0 + rt * k)} ${p(x1, y0 + rt)} c`);
  parts.push(`${p(x1, y1 - rb)} l`);
  if (rb) parts.push(`${p(x1, y1 - rb * k)} ${p(x1 - rb * k, y1)} ${p(x1 - rb, y1)} c`);
  parts.push(`${p(x0 + rb, y1)} l`);
  if (rb) parts.push(`${p(x0 + rb * k, y1)} ${p(x0, y1 - rb * k)} ${p(x0, y1 - rb)} c`);
  parts.push(`${p(x0, y0 + rt)} l`);
  if (rt) parts.push(`${p(x0, y0 + rt * k)} ${p(x0 + rt * k, y0)} ${p(x0 + rt, y0)} c`);
  parts.push("h");
  return parts.join(" ");
}

/**
 * Glyphs that never carry text of their own (the extra glyphs of a cluster,
 * such as Arabic dots drawn separately) map to WORD JOINER: invisible, and
 * skipped by text extraction, where a missing entry would make readers fall
 * back to the raw glyph ID as a character.
 */
const NO_TEXT = String.fromCharCode(0x2060);

function toUnicodeCMap(glyphs: Map<number, string>) {
  const entries = [...glyphs]
    .map(([gid, value]): [number, string] => [gid, value || NO_TEXT])
    .sort(([a], [b]) => a - b);
  const hex = (value: string) =>
    Array.from(value)
      .flatMap((char) => {
        const code = char.codePointAt(0)!;
        if (code > 0xffff) {
          const high = 0xd800 + ((code - 0x10000) >> 10);
          const low = 0xdc00 + ((code - 0x10000) & 0x3ff);
          return [high, low];
        }
        return [code];
      })
      .map((unit) => unit.toString(16).padStart(4, "0"))
      .join("");
  const lines = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
  ];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    lines.push(`${chunk.length} beginbfchar`);
    for (const [gid, value] of chunk) lines.push(`<${gid.toString(16).padStart(4, "0")}> <${hex(value)}>`);
    lines.push("endbfchar");
  }
  lines.push("endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end");
  return lines.join("\n");
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function xmp(title: string) {
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(title)}</rdf:li></rdf:Alt></dc:title>
   <pdfuaid:part>1</pdfuaid:part>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}


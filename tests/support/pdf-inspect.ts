/**
 * Reads a PDF and summarises what matters for accessibility and parity:
 * the structure tree (with the text, alt text and language of each element),
 * marked-content artifacts, fonts, links, form fields, bookmarks and page text.
 *
 * Tests assert on this summary instead of on raw bytes, so a PDF is verified
 * programmatically rather than assumed. Runs in Node (Vitest and Playwright).
 */
import {
  decodePDFRawStream,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFObject,
} from "pdf-lib";

export type StructNode = {
  role: string;
  /** Standard role after RoleMap resolution, when it differs from `role`. */
  mappedRole?: string;
  lang?: string;
  alt?: string;
  actualText?: string;
  /** Selected attributes: Scope, ListNumbering, Placement, ColSpan, RowSpan, BBox present. */
  attributes?: Record<string, string>;
  /** The element's /ID, when it has one. */
  id?: string;
  /** IDs listed in a table cell's Headers attribute, in order. */
  headerIds?: string[];
  /** Text of every marked-content item below this element, in order. */
  text: string;
  /** Pages (1-based) that hold this element's content. */
  pages: number[];
  /** Annotation subtypes referenced through OBJR (Link, Widget). */
  objects: string[];
  children: StructNode[];
};

export type PdfFont = {
  name: string;
  subtype: string;
  embedded: boolean;
  toUnicode: boolean;
};

export type PdfLink = { page: number; uri?: string; dest?: string; contents?: string; inStructTree: boolean };

export type PdfField = {
  name: string;
  type: string;
  tooltip?: string;
  required: boolean;
  options?: string[];
  page?: number;
  inStructTree: boolean;
};

export type PdfSummary = {
  pageCount: number;
  /** [width, height] in points, rounded. */
  pageSizes: Array<[number, number]>;
  title?: string;
  language?: string;
  displayDocTitle: boolean;
  marked: boolean;
  pdfUaPart?: string;
  hasStructTree: boolean;
  structTree?: StructNode;
  fonts: PdfFont[];
  links: PdfLink[];
  fields: PdfField[];
  outlines: Array<{ title: string; depth: number }>;
  /** Count of artifact marked-content sequences per page. */
  artifactsPerPage: number[];
  /** Text of each page, whitespace collapsed. */
  pageText: string[];
  /** Images drawn per page. */
  imagesPerPage: number[];
};

const name = (value: string) => PDFName.of(value);

function decodeText(object: PDFObject | undefined): string | undefined {
  if (object instanceof PDFString || object instanceof PDFHexString) return object.decodeText();
  if (object instanceof PDFName) return object.decodeText();
  return undefined;
}

function streamBytes(stream: PDFObject | undefined): Uint8Array {
  if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
  if (stream instanceof PDFStream) return stream.getContents();
  return new Uint8Array();
}

function pageContent(doc: PDFDocument, pageIndex: number): string {
  const node = doc.getPages()[pageIndex].node;
  const contents = node.get(name("Contents"));
  const resolved = contents instanceof PDFRef ? doc.context.lookup(contents) : contents;
  const parts =
    resolved instanceof PDFArray
      ? resolved.asArray().map((item) => doc.context.lookup(item))
      : [resolved];
  return parts.map((part) => new TextDecoder("latin1").decode(streamBytes(part as PDFObject))).join("\n");
}

type TextByMcid = Map<number, string>;

/** Text of each marked-content id on each page, using pdf.js. */
async function getMarkedText(bytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const document = await task.promise;
  const byPage: TextByMcid[] = [];
  const pageText: string[] = [];
  const imagesPerPage: number[] = [];
  for (let index = 1; index <= document.numPages; index += 1) {
    const page = await document.getPage(index);
    const content = await page.getTextContent({ includeMarkedContent: true });
    const map: TextByMcid = new Map();
    const stack: Array<number | null> = [];
    let all = "";
    for (const item of content.items) {
      if ("type" in item) {
        if (item.type === "beginMarkedContentProps" || item.type === "beginMarkedContent") {
          const match = typeof item.id === "string" ? /_mc(\d+)$/.exec(item.id) : null;
          stack.push(match ? Number(match[1]) : null);
        } else if (item.type === "endMarkedContent") {
          stack.pop();
        }
        continue;
      }
      const text = item.str + (item.hasEOL ? " " : "");
      all += text;
      const mcid = [...stack].reverse().find((value) => value !== null);
      if (mcid !== undefined && mcid !== null) map.set(mcid, (map.get(mcid) ?? "") + text);
    }
    byPage.push(map);
    pageText.push(all.replace(/\s+/g, " ").trim());
    const ops = await page.getOperatorList();
    const imageOps = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject]);
    imagesPerPage.push(ops.fnArray.filter((fn) => imageOps.has(fn)).length);
  }
  await task.destroy();
  return { byPage, pageText, imagesPerPage };
}

export async function inspectPdf(input: Uint8Array | Buffer): Promise<PdfSummary> {
  const bytes = new Uint8Array(input);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const context = doc.context;
  const lookup = (object: PDFObject | undefined) =>
    object instanceof PDFRef ? context.lookup(object) : object;
  const pages = doc.getPages();
  const pageIndexByRef = new Map(pages.map((page, index) => [page.ref.toString(), index]));
  const catalog = doc.catalog;

  const { byPage, pageText, imagesPerPage } = await getMarkedText(bytes);

  // Role map
  const structRoot = lookup(catalog.get(name("StructTreeRoot")));
  const roleMap = new Map<string, string>();
  if (structRoot instanceof PDFDict) {
    const map = lookup(structRoot.get(name("RoleMap")));
    if (map instanceof PDFDict) {
      for (const [key, value] of map.entries()) {
        const target = decodeText(lookup(value));
        if (target) roleMap.set(key.decodeText(), target);
      }
    }
  }
  const resolveRole = (role: string) => {
    let current = role;
    for (let i = 0; i < 10 && roleMap.has(current); i += 1) current = roleMap.get(current)!;
    return current;
  };

  const annotationsInTree = new Set<string>();

  const visitElement = (element: PDFDict, inheritedPage?: number): StructNode => {
    const role = decodeText(lookup(element.get(name("S")))) ?? "?";
    const mapped = resolveRole(role);
    const pageRef = element.get(name("Pg"));
    const ownPage = pageRef ? pageIndexByRef.get(pageRef.toString()) : undefined;
    const page = ownPage ?? inheritedPage;
    const node: StructNode = { role, text: "", pages: [], objects: [], children: [] };
    if (mapped !== role) node.mappedRole = mapped;
    const lang = decodeText(lookup(element.get(name("Lang"))));
    if (lang !== undefined) node.lang = lang;
    const alt = decodeText(lookup(element.get(name("Alt"))));
    if (alt !== undefined) node.alt = alt;
    const actual = decodeText(lookup(element.get(name("ActualText"))));
    if (actual !== undefined) node.actualText = actual;
    const id = decodeText(lookup(element.get(name("ID"))));
    if (id !== undefined) node.id = id;

    const attrSources = lookup(element.get(name("A")));
    const attrDicts =
      attrSources instanceof PDFArray
        ? attrSources.asArray().map(lookup)
        : [attrSources];
    for (const dict of attrDicts) {
      if (!(dict instanceof PDFDict)) continue;
      for (const key of ["Scope", "ListNumbering", "Placement"]) {
        const value = decodeText(lookup(dict.get(name(key))));
        if (value) (node.attributes ??= {})[key] = value;
      }
      for (const key of ["ColSpan", "RowSpan"]) {
        const value = lookup(dict.get(name(key)));
        if (value instanceof PDFNumber) (node.attributes ??= {})[key] = String(value.asNumber());
      }
      if (dict.get(name("BBox"))) (node.attributes ??= {}).BBox = "yes";
      const headers = lookup(dict.get(name("Headers")));
      if (headers) {
        (node.attributes ??= {}).Headers = "yes";
        if (headers instanceof PDFArray) node.headerIds = headers.asArray().map((entry) => decodeText(lookup(entry)) ?? "");
      }
    }

    const addPage = (index: number | undefined) => {
      if (index !== undefined && !node.pages.includes(index + 1)) node.pages.push(index + 1);
    };
    const texts: string[] = [];
    const kids = lookup(element.get(name("K")));
    const kidList = kids instanceof PDFArray ? kids.asArray() : kids === undefined ? [] : [kids];
    for (const rawKid of kidList) {
      const kid = lookup(rawKid);
      if (kid instanceof PDFNumber) {
        addPage(page);
        if (page !== undefined) texts.push(byPage[page]?.get(kid.asNumber()) ?? "");
      } else if (kid instanceof PDFDict) {
        const type = decodeText(lookup(kid.get(name("Type"))));
        if (type === "MCR") {
          const mcrPageRef = kid.get(name("Pg"));
          const mcrPage = mcrPageRef ? pageIndexByRef.get(mcrPageRef.toString()) : page;
          const mcid = lookup(kid.get(name("MCID")));
          addPage(mcrPage);
          if (mcrPage !== undefined && mcid instanceof PDFNumber) {
            texts.push(byPage[mcrPage]?.get(mcid.asNumber()) ?? "");
          }
        } else if (type === "OBJR") {
          const objRef = kid.get(name("Obj"));
          const obj = lookup(objRef);
          if (objRef) annotationsInTree.add(objRef.toString());
          const subtype = obj instanceof PDFDict ? decodeText(lookup(obj.get(name("Subtype")))) : undefined;
          node.objects.push(subtype ?? "?");
        } else {
          const child = visitElement(kid, page);
          node.children.push(child);
          for (const p of child.pages) if (!node.pages.includes(p)) node.pages.push(p);
          texts.push(child.text);
        }
      }
    }
    node.text = texts.join(" ").replace(/\s+/g, " ").trim();
    node.pages.sort((a, b) => a - b);
    return node;
  };

  let structTree: StructNode | undefined;
  if (structRoot instanceof PDFDict) {
    const rootKids = lookup(structRoot.get(name("K")));
    const list = rootKids instanceof PDFArray ? rootKids.asArray().map(lookup) : [rootKids];
    const children = list.filter((kid): kid is PDFDict => kid instanceof PDFDict).map((kid) => visitElement(kid));
    structTree = {
      role: "StructTreeRoot",
      text: children.map((child) => child.text).join(" ").trim(),
      pages: [...new Set(children.flatMap((child) => child.pages))].sort((a, b) => a - b),
      objects: [],
      children,
    };
  }

  // Fonts
  const fonts: PdfFont[] = [];
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    if (decodeText(lookup(object.get(name("Type")))) !== "Font") continue;
    const subtype = decodeText(lookup(object.get(name("Subtype")))) ?? "?";
    if (subtype === "CIDFontType0" || subtype === "CIDFontType2") continue; // reported via their Type0 parent
    const baseFont = decodeText(lookup(object.get(name("BaseFont")))) ?? (subtype === "Type3" ? "Type3" : "?");
    let descriptorOwner: PDFDict = object;
    if (subtype === "Type0") {
      const descendants = lookup(object.get(name("DescendantFonts")));
      const first = descendants instanceof PDFArray ? lookup(descendants.get(0)) : undefined;
      if (first instanceof PDFDict) descriptorOwner = first;
    }
    const descriptor = lookup(descriptorOwner.get(name("FontDescriptor")));
    const embedded =
      subtype === "Type3" ||
      (descriptor instanceof PDFDict &&
        ["FontFile", "FontFile2", "FontFile3"].some((key) => descriptor.get(name(key)) !== undefined));
    fonts.push({
      name: baseFont.replace(/^[A-Z]{6}\+/, ""),
      subtype,
      embedded,
      toUnicode: object.get(name("ToUnicode")) !== undefined,
    });
  }

  // Annotations: links and widgets
  const links: PdfLink[] = [];
  const widgetPages = new Map<string, number>();
  pages.forEach((page, index) => {
    const annots = lookup(page.node.get(name("Annots")));
    if (!(annots instanceof PDFArray)) return;
    for (const ref of annots.asArray()) {
      const annot = lookup(ref);
      if (!(annot instanceof PDFDict)) continue;
      const subtype = decodeText(lookup(annot.get(name("Subtype"))));
      if (subtype === "Widget") {
        widgetPages.set(ref.toString(), index + 1);
        continue;
      }
      if (subtype !== "Link") continue;
      const action = lookup(annot.get(name("A")));
      const link: PdfLink = {
        page: index + 1,
        contents: decodeText(lookup(annot.get(name("Contents")))),
        inStructTree: annotationsInTree.has(ref.toString()),
      };
      if (action instanceof PDFDict) {
        const uri = decodeText(lookup(action.get(name("URI"))));
        if (uri) link.uri = uri;
        const dest = lookup(action.get(name("D")));
        if (dest) link.dest = decodeText(dest) ?? "explicit";
      }
      const dest = lookup(annot.get(name("Dest")));
      if (dest) link.dest = decodeText(dest) ?? "explicit";
      links.push(link);
    }
  });

  // Form fields
  const fields: PdfField[] = [];
  const acroForm = lookup(catalog.get(name("AcroForm")));
  const visitField = (ref: PDFObject, parentName: string, inheritedType?: string) => {
    const field = lookup(ref);
    if (!(field instanceof PDFDict)) return;
    const partial = decodeText(lookup(field.get(name("T"))));
    const fullName = [parentName, partial].filter(Boolean).join(".");
    const type = decodeText(lookup(field.get(name("FT")))) ?? inheritedType;
    const kids = lookup(field.get(name("Kids")));
    const kidFields =
      kids instanceof PDFArray
        ? kids.asArray().filter((kid) => {
            const dict = lookup(kid);
            return dict instanceof PDFDict && dict.get(name("T")) !== undefined;
          })
        : [];
    if (kidFields.length > 0) {
      for (const kid of kidFields) visitField(kid, fullName, type);
      return;
    }
    const flags = lookup(field.get(name("Ff")));
    const opt = lookup(field.get(name("Opt")));
    const widgetRefs =
      kids instanceof PDFArray ? kids.asArray().map((kid) => kid.toString()) : [ref.toString()];
    fields.push({
      name: fullName,
      type: type ?? "?",
      tooltip: decodeText(lookup(field.get(name("TU")))),
      required: flags instanceof PDFNumber ? (flags.asNumber() & 2) === 2 : false,
      options:
        opt instanceof PDFArray
          ? opt.asArray().map((item) => {
              const value = lookup(item);
              return value instanceof PDFArray ? decodeText(lookup(value.get(1))) ?? "" : decodeText(value) ?? "";
            })
          : undefined,
      page: widgetRefs.map((widget) => widgetPages.get(widget)).find((page) => page !== undefined),
      inStructTree: widgetRefs.some((widget) => annotationsInTree.has(widget)),
    });
  };
  if (acroForm instanceof PDFDict) {
    const list = lookup(acroForm.get(name("Fields")));
    if (list instanceof PDFArray) for (const ref of list.asArray()) visitField(ref, "");
  }

  // Outlines
  const outlines: Array<{ title: string; depth: number }> = [];
  const visitOutline = (ref: PDFObject | undefined, depth: number) => {
    let item = lookup(ref);
    const seen = new Set<PDFObject>();
    while (item instanceof PDFDict && !seen.has(item)) {
      seen.add(item);
      outlines.push({ title: decodeText(lookup(item.get(name("Title")))) ?? "", depth });
      visitOutline(item.get(name("First")), depth + 1);
      item = lookup(item.get(name("Next")));
    }
  };
  const outlineRoot = lookup(catalog.get(name("Outlines")));
  if (outlineRoot instanceof PDFDict) visitOutline(outlineRoot.get(name("First")), 0);

  // Metadata
  const markInfo = lookup(catalog.get(name("MarkInfo")));
  const marked =
    markInfo instanceof PDFDict && lookup(markInfo.get(name("Marked"))) instanceof PDFBool
      ? (lookup(markInfo.get(name("Marked"))) as PDFBool).asBoolean()
      : false;
  const viewerPrefs = lookup(catalog.get(name("ViewerPreferences")));
  const displayDocTitle =
    viewerPrefs instanceof PDFDict &&
    lookup(viewerPrefs.get(name("DisplayDocTitle"))) instanceof PDFBool &&
    (lookup(viewerPrefs.get(name("DisplayDocTitle"))) as PDFBool).asBoolean();
  const metadata = lookup(catalog.get(name("Metadata")));
  // Strict: validators reject an XMP packet that is not valid UTF-8, identifier and all.
  let metadataText = "";
  try {
    metadataText = metadata ? new TextDecoder("utf-8", { fatal: true }).decode(streamBytes(metadata)) : "";
  } catch {
    metadataText = "";
  }
  const pdfUaPart = /<pdfuaid:part>(\d+)<\/pdfuaid:part>|pdfuaid:part="(\d+)"/.exec(metadataText);

  return {
    pageCount: pages.length,
    pageSizes: pages.map((page) => {
      const { width, height } = page.getSize();
      return [Math.round(width), Math.round(height)];
    }),
    title: doc.getTitle(),
    language: decodeText(lookup(catalog.get(name("Lang")))),
    displayDocTitle: Boolean(displayDocTitle),
    marked,
    pdfUaPart: pdfUaPart ? pdfUaPart[1] ?? pdfUaPart[2] : undefined,
    hasStructTree: structTree !== undefined,
    structTree,
    fonts,
    links,
    fields,
    outlines,
    artifactsPerPage: pages.map((_, index) =>
      (pageContent(doc, index).match(/\/Artifact\b[^\n]*?(?:BDC|BMC)/g) ?? []).length,
    ),
    pageText,
    imagesPerPage,
  };
}

/** Depth-first list of every structure element. */
export function flattenStructTree(node: StructNode | undefined): StructNode[] {
  if (!node) return [];
  return [node, ...node.children.flatMap(flattenStructTree)];
}

/** Elements whose standard role (after RoleMap) is `role`. */
export function findByRole(tree: StructNode | undefined, role: string): StructNode[] {
  return flattenStructTree(tree).filter((node) => (node.mappedRole ?? node.role) === role);
}

/**
 * A readable outline of the tree, one element per line:
 *   "  H2 [lang=fr] "Lists""
 * Text is cut to keep the outline short. Used for parity snapshots.
 */
export function structOutline(node: StructNode | undefined, maxText = 60): string[] {
  if (!node) return [];
  const lines: string[] = [];
  const walk = (current: StructNode, depth: number) => {
    const role = current.mappedRole ? `${current.role}->${current.mappedRole}` : current.role;
    const extras = [
      current.lang ? `lang=${current.lang}` : "",
      current.alt !== undefined ? `alt=${JSON.stringify(current.alt)}` : "",
      current.actualText !== undefined ? `actual=${JSON.stringify(current.actualText)}` : "",
      ...Object.entries(current.attributes ?? {}).map(([key, value]) => `${key}=${value}`),
      ...current.objects.map((object) => `obj=${object}`),
    ].filter(Boolean);
    const text = current.children.length === 0 && current.text ? ` "${current.text.slice(0, maxText)}"` : "";
    lines.push(`${"  ".repeat(depth)}${role}${extras.length ? ` [${extras.join(" ")}]` : ""}${text}`);
    for (const child of current.children) walk(child, depth + 1);
  };
  for (const child of node.children) walk(child, 0);
  return lines;
}

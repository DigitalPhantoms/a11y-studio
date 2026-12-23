/**
 * Reads an existing PDF for the PDF audit: its tags (the structure tree), the
 * text inside each tag, alt text, languages, links, form fields, fonts and
 * document metadata, plus any text that is neither tagged nor an artifact.
 *
 * Runs in the browser. The file is never uploaded. pdf-lib reads the
 * structure; pdf.js (passed in, so tests can use its Node build) extracts the
 * text of each marked-content item.
 *
 * The file is untrusted, so the walk is bounded: every structure element is
 * visited at most once (cycles are skipped), and depth and element count are
 * capped. A capped result says so in `truncated`.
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

/** Files larger than this are refused before they are read. */
export const MAX_AUDIT_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_ELEMENTS = 50_000;
export const MAX_DEPTH = 200;

export class PdfAuditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfAuditError";
  }
}

export const UNREADABLE = "This file couldn’t be opened. Choose it again.";
export const NOT_A_PDF = "This file couldn’t be read as a PDF. Choose a PDF file and try again.";
export const ENCRYPTED_PDF =
  "This PDF is protected with a password or permissions, so its tags can’t be read here. Save an unprotected copy in the program that made it, then check that copy.";
export const TOO_LARGE = "This PDF is larger than 50 MB. Check a smaller file, or split it into parts.";

export type AuditAnnotation = {
  kind: "annotation";
  subtype: string;
  /** Link: the /Contents text. Widget: the field's tooltip (/TU). */
  label?: string;
  /** Widget: the field's full name (/T). */
  fieldName?: string;
  uri?: string;
};

export type AuditContent =
  | { kind: "text"; text: string }
  | { kind: "element"; element: AuditElement }
  | AuditAnnotation;

export type AuditElement = {
  /** The tag as written in the file (/S). */
  role: string;
  /** The standard role after the RoleMap, or the tag itself when not mapped. */
  standardRole: string;
  lang?: string;
  alt?: string;
  actualText?: string;
  /** Table header cells: Row, Column or Both. */
  scope?: string;
  content: AuditContent[];
  /** All the text below this element, in order, whitespace collapsed. */
  text: string;
  /** Pages (1-based) that hold this element's content. */
  pages: number[];
};

export type AuditLink = { page: number; uri?: string; contents?: string; inTree: boolean };
export type AuditField = { name: string; tooltip?: string; page?: number; inTree: boolean };
export type AuditFont = { name: string; subtype: string; toUnicode: boolean };

export type AuditedPdf = {
  pageCount: number;
  title?: string;
  language?: string;
  displayDocTitle: boolean;
  /** MarkInfo /Marked: the file says it is tagged. */
  marked: boolean;
  /** The PDF/UA part the file claims (from its XMP metadata), if any. */
  pdfUaPart?: string;
  /** The top-level structure elements, or undefined when the file has no tags. */
  structure?: AuditElement[];
  /** Text that is neither tagged nor marked as an artifact, per page. */
  untagged: { page: number; text: string }[];
  /** Pieces of text marked as artifacts (running headers, page numbers). */
  artifactRuns: number;
  /** Text of each page, whitespace collapsed. */
  pageText: string[];
  links: AuditLink[];
  fields: AuditField[];
  fonts: AuditFont[];
  /** Roles used in the file that aren't standard and aren't mapped to one. */
  unmappedRoles: string[];
  /** True when the structure was too deep or too large to read in full. */
  truncated: boolean;
};

type PdfjsModule = typeof import("pdfjs-dist");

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

const squash = (value: string) => value.replace(/\s+/g, " ").trim();

/** The standard structure types of PDF 1.7 (ISO 32000-1, 14.8.4). */
export const STANDARD_ROLES = new Set([
  "Document", "Part", "Art", "Sect", "Div", "BlockQuote", "Caption", "TOC", "TOCI", "Index",
  "NonStruct", "Private", "P", "H", "H1", "H2", "H3", "H4", "H5", "H6", "L", "LI", "Lbl", "LBody",
  "Table", "TR", "TH", "TD", "THead", "TBody", "TFoot", "Span", "Quote", "Note", "Reference",
  "BibEntry", "Code", "Link", "Annot", "Ruby", "RB", "RT", "RP", "Warichu", "WT", "WP", "Figure",
  "Formula", "Form",
]);

type PageText = {
  byMcid: Map<number, string>;
  untagged: string;
  artifactRuns: number;
  all: string;
};

/** The text of each marked-content id on each page, and what is outside them. */
async function readPageText(
  pdfjs: PdfjsModule,
  bytes: Uint8Array,
  onPage: (page: number, total: number) => void,
): Promise<PageText[]> {
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    // The CSP blocks new Function(); see next.config.ts.
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const document = await task.promise;
    const pages: PageText[] = [];
    for (let index = 1; index <= document.numPages; index += 1) {
      onPage(index, document.numPages);
      const page = await document.getPage(index);
      const content = await page.getTextContent({ includeMarkedContent: true });
      const byMcid = new Map<number, string>();
      // One entry per open marked-content sequence: its MCID, or whether it is an artifact.
      const stack: { mcid: number | null; artifact: boolean }[] = [];
      let untagged = "";
      let all = "";
      let artifactRuns = 0;
      // Where the last piece of text ended, to tell word gaps from kerning.
      let last: { y: number; end: number; size: number } | undefined;
      for (const item of content.items) {
        if ("type" in item) {
          if (item.type === "beginMarkedContentProps" || item.type === "beginMarkedContent") {
            const id = "id" in item && typeof item.id === "string" ? item.id : "";
            const match = /_mc(\d+)$/.exec(id);
            const tag = "tag" in item ? String(item.tag ?? "") : "";
            stack.push({ mcid: match ? Number(match[1]) : null, artifact: tag === "Artifact" });
          } else if (item.type === "endMarkedContent") {
            stack.pop();
          }
          continue;
        }
        const blank = !item.str.trim();
        // PDFs often place words separately with no space character between
        // them, so a gap of more than a sliver of the font size, or a new
        // line, counts as a space.
        let gap = false;
        if (!blank) {
          const x = item.transform[4];
          const y = item.transform[5];
          const size = Math.abs(item.height) || 10;
          if (last) {
            const newLine = Math.abs(y - last.y) > Math.max(size, last.size) * 0.5;
            gap = newLine || x - last.end > Math.min(size, last.size) * 0.15;
          }
          last = { y, end: x + item.width, size };
        }
        const text = (gap ? " " : "") + item.str + (item.hasEOL ? " " : "");
        all += text;
        if (stack.some((entry) => entry.artifact)) {
          if (!blank) artifactRuns += 1;
          continue;
        }
        const mcid = [...stack].reverse().find((entry) => entry.mcid !== null)?.mcid;
        if (mcid === undefined || mcid === null) {
          if (!blank) untagged += text;
        } else {
          byMcid.set(mcid, (byMcid.get(mcid) ?? "") + text);
        }
      }
      pages.push({ byMcid, untagged: squash(untagged), artifactRuns, all: squash(all) });
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export async function readPdfForAudit(
  input: Uint8Array,
  options: { pdfjs: PdfjsModule; onProgress?: (message: string) => void },
): Promise<AuditedPdf> {
  if (input.byteLength > MAX_AUDIT_FILE_BYTES) throw new PdfAuditError(TOO_LARGE);
  const bytes = new Uint8Array(input);
  const progress = options.onProgress ?? (() => {});

  let doc: PDFDocument;
  try {
    // pdf-lib's own encryption error fails instanceof checks, so load and ask.
    doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  } catch {
    throw new PdfAuditError(NOT_A_PDF);
  }
  // Encrypted strings would read as garbage, so stop rather than mislead.
  if (doc.isEncrypted) throw new PdfAuditError(ENCRYPTED_PDF);

  const context = doc.context;
  const lookup = (object: PDFObject | undefined) =>
    object instanceof PDFRef ? context.lookup(object) : object;
  const pages = doc.getPages();
  const pageIndexByRef = new Map(pages.map((page, index) => [page.ref.toString(), index]));
  const catalog = doc.catalog;

  let pageText: PageText[];
  try {
    pageText = await readPageText(options.pdfjs, bytes, (page, total) =>
      progress(`Reading the text of page ${page} of ${total}…`),
    );
  } catch {
    throw new PdfAuditError(NOT_A_PDF);
  }
  progress("Reading the tags…");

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
    for (let i = 0; i < 10 && !STANDARD_ROLES.has(current) && roleMap.has(current); i += 1) {
      current = roleMap.get(current)!;
    }
    return current;
  };

  const unmapped = new Set<string>();
  const annotationsInTree = new Set<string>();
  const visited = new Set<PDFDict>();
  let elementCount = 0;
  let truncated = false;

  const annotationContent = (annotRef: PDFObject | undefined): AuditAnnotation | undefined => {
    const annot = lookup(annotRef);
    if (!(annot instanceof PDFDict)) return undefined;
    if (annotRef) annotationsInTree.add(annotRef.toString());
    const subtype = decodeText(lookup(annot.get(name("Subtype")))) ?? "Unknown";
    if (subtype === "Link") {
      const action = lookup(annot.get(name("A")));
      return {
        kind: "annotation",
        subtype,
        label: decodeText(lookup(annot.get(name("Contents")))),
        uri: action instanceof PDFDict ? decodeText(lookup(action.get(name("URI")))) : undefined,
      };
    }
    if (subtype === "Widget") {
      // A widget's field data may sit on its parent field.
      const parent = lookup(annot.get(name("Parent")));
      const read = (key: string) =>
        decodeText(lookup(annot.get(name(key)))) ??
        (parent instanceof PDFDict ? decodeText(lookup(parent.get(name(key)))) : undefined);
      return { kind: "annotation", subtype, label: read("TU"), fieldName: read("T") };
    }
    return { kind: "annotation", subtype, label: decodeText(lookup(annot.get(name("Contents")))) };
  };

  const visitElement = (
    element: PDFDict,
    depth: number,
    inheritedPage?: number,
  ): AuditElement | undefined => {
    if (visited.has(element)) return undefined; // a cycle or a shared element
    if (depth > MAX_DEPTH || elementCount >= MAX_ELEMENTS) {
      truncated = true;
      return undefined;
    }
    visited.add(element);
    elementCount += 1;

    const role = decodeText(lookup(element.get(name("S")))) ?? "Unknown";
    const standardRole = resolveRole(role);
    if (!STANDARD_ROLES.has(standardRole)) unmapped.add(role);
    const pageRef = element.get(name("Pg"));
    const page = (pageRef ? pageIndexByRef.get(pageRef.toString()) : undefined) ?? inheritedPage;
    const node: AuditElement = { role, standardRole, content: [], text: "", pages: [] };

    const lang = decodeText(lookup(element.get(name("Lang"))));
    if (lang !== undefined) node.lang = lang;
    const alt = decodeText(lookup(element.get(name("Alt"))));
    if (alt !== undefined) node.alt = alt;
    const actual = decodeText(lookup(element.get(name("ActualText"))));
    if (actual !== undefined) node.actualText = actual;

    const attributes = lookup(element.get(name("A")));
    const attributeDicts =
      attributes instanceof PDFArray ? attributes.asArray().map(lookup) : [attributes];
    for (const dict of attributeDicts) {
      if (!(dict instanceof PDFDict)) continue;
      const scope = decodeText(lookup(dict.get(name("Scope"))));
      if (scope) node.scope = scope;
    }

    const addPage = (index: number | undefined) => {
      if (index !== undefined && !node.pages.includes(index + 1)) node.pages.push(index + 1);
    };
    const addText = (pageIndex: number | undefined, mcid: number) => {
      addPage(pageIndex);
      const text = pageIndex === undefined ? undefined : pageText[pageIndex]?.byMcid.get(mcid);
      if (text) node.content.push({ kind: "text", text });
    };

    const kids = lookup(element.get(name("K")));
    const kidList = kids instanceof PDFArray ? kids.asArray() : kids === undefined ? [] : [kids];
    for (const rawKid of kidList) {
      const kid = lookup(rawKid);
      if (kid instanceof PDFNumber) {
        addText(page, kid.asNumber());
      } else if (kid instanceof PDFDict) {
        const type = decodeText(lookup(kid.get(name("Type"))));
        if (type === "MCR") {
          const mcrPageRef = kid.get(name("Pg"));
          const mcrPage = mcrPageRef ? pageIndexByRef.get(mcrPageRef.toString()) : page;
          const mcid = lookup(kid.get(name("MCID")));
          if (mcid instanceof PDFNumber) addText(mcrPage, mcid.asNumber());
        } else if (type === "OBJR") {
          const annotation = annotationContent(kid.get(name("Obj")));
          if (annotation) node.content.push(annotation);
        } else {
          const child = visitElement(kid, depth + 1, page);
          if (!child) continue;
          node.content.push({ kind: "element", element: child });
          for (const p of child.pages) if (!node.pages.includes(p)) node.pages.push(p);
        }
      }
    }
    node.text = squash(
      node.content
        .map((item) =>
          item.kind === "text" ? item.text : item.kind === "element" ? item.element.text : "",
        )
        .join(" "),
    );
    node.pages.sort((a, b) => a - b);
    return node;
  };

  let structure: AuditElement[] | undefined;
  if (structRoot instanceof PDFDict) {
    const rootKids = lookup(structRoot.get(name("K")));
    const list = rootKids instanceof PDFArray ? rootKids.asArray().map(lookup) : [rootKids];
    structure = list
      .filter((kid): kid is PDFDict => kid instanceof PDFDict)
      .map((kid) => visitElement(kid, 0))
      .filter((kid): kid is AuditElement => kid !== undefined);
  }

  // Links and form fields on the pages, and whether the tags reach them.
  const links: AuditLink[] = [];
  const fields: AuditField[] = [];
  pages.forEach((page, index) => {
    const annots = lookup(page.node.get(name("Annots")));
    if (!(annots instanceof PDFArray)) return;
    for (const ref of annots.asArray()) {
      const annot = lookup(ref);
      if (!(annot instanceof PDFDict)) continue;
      const subtype = decodeText(lookup(annot.get(name("Subtype"))));
      const inTree = annotationsInTree.has(ref.toString());
      if (subtype === "Link") {
        const action = lookup(annot.get(name("A")));
        links.push({
          page: index + 1,
          uri: action instanceof PDFDict ? decodeText(lookup(action.get(name("URI")))) : undefined,
          contents: decodeText(lookup(annot.get(name("Contents")))),
          inTree,
        });
      } else if (subtype === "Widget") {
        const parent = lookup(annot.get(name("Parent")));
        const read = (key: string) =>
          decodeText(lookup(annot.get(name(key)))) ??
          (parent instanceof PDFDict ? decodeText(lookup(parent.get(name(key)))) : undefined);
        fields.push({ name: read("T") ?? "", tooltip: read("TU"), page: index + 1, inTree });
      }
    }
  });

  // Fonts: composite and Type 3 fonts need a ToUnicode map to be read as text.
  const fonts: AuditFont[] = [];
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    if (decodeText(lookup(object.get(name("Type")))) !== "Font") continue;
    const subtype = decodeText(lookup(object.get(name("Subtype")))) ?? "Unknown";
    if (subtype === "CIDFontType0" || subtype === "CIDFontType2") continue;
    fonts.push({
      name: (decodeText(lookup(object.get(name("BaseFont")))) ?? subtype).replace(/^[A-Z]{6}\+/, ""),
      subtype,
      toUnicode: object.get(name("ToUnicode")) !== undefined,
    });
  }

  // Document metadata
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
  let metadataText = "";
  try {
    metadataText = new TextDecoder("utf-8").decode(streamBytes(lookup(catalog.get(name("Metadata")))));
  } catch {
    metadataText = "";
  }
  const pdfUaPart = /<pdfuaid:part>\s*(\d+)\s*<\/pdfuaid:part>|pdfuaid:part\s*=\s*["'](\d+)["']/.exec(
    metadataText,
  );
  const xmpTitle = /<dc:title>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/
    .exec(metadataText)?.[1]
    ?.replace(/&(amp|lt|gt|quot|apos);/g, (_, entity: string) =>
      ({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" })[entity] ?? "",
    );
  const title = squash(doc.getTitle() ?? xmpTitle ?? "") || undefined;

  return {
    pageCount: pages.length,
    title,
    language: decodeText(lookup(catalog.get(name("Lang")))),
    displayDocTitle: Boolean(displayDocTitle),
    marked,
    pdfUaPart: pdfUaPart ? (pdfUaPart[1] ?? pdfUaPart[2]) : undefined,
    structure,
    untagged: pageText
      .map((page, index) => ({ page: index + 1, text: page.untagged }))
      .filter((page) => page.text),
    artifactRuns: pageText.reduce((sum, page) => sum + page.artifactRuns, 0),
    pageText: pageText.map((page) => page.all),
    links,
    fields,
    fonts,
    unmappedRoles: [...unmapped].sort(),
    truncated,
  };
}

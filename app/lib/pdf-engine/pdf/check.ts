/**
 * Re-reads every generated PDF and refuses to hand it over if required
 * accessibility data is missing, as the old tagging step did. This is a
 * safety net against engine bugs, not a substitute for the manual review.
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
  PDFString,
  type PDFObject,
} from "pdf-lib";
import type { Template } from "../../../types/template";
import { getBlockLanguageOverride, needsPdfHeaderFooter } from "../../template-output";

const PAINT_OPERATORS = new Set(["f", "f*", "F", "S", "s", "B", "B*", "b", "b*", "TJ", "Tj", "'", '"', "Do", "sh"]);

function resolve(document: PDFDocument, value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFRef ? document.context.lookup(value) : value;
}

function contentOf(document: PDFDocument, page: PDFDict) {
  const contents = resolve(document, page.get(PDFName.of("Contents")));
  const streams = contents instanceof PDFArray ? contents.asArray().map((item) => resolve(document, item)) : [contents];
  return streams
    .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map((stream) => new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode()))
    .join("\n");
}

/** Painting operators outside any marked-content sequence. */
function untaggedPaint(content: string) {
  let depth = 0;
  let count = 0;
  for (const token of content.split(/\s+/)) {
    if (token === "BDC" || token === "BMC") depth += 1;
    else if (token === "EMC") depth -= 1;
    else if (depth === 0 && PAINT_OPERATORS.has(token)) count += 1;
  }
  return count;
}

export async function checkPdf(bytes: Uint8Array, options: { template: Template; preview: boolean }) {
  const { template } = options;
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const catalog = document.catalog;
  const structRoot = resolve(document, catalog.get(PDFName.of("StructTreeRoot")));
  const markInfo = resolve(document, catalog.get(PDFName.of("MarkInfo")));
  const marked = markInfo instanceof PDFDict ? resolve(document, markInfo.get(PDFName.of("Marked"))) : undefined;
  const metadata = resolve(document, catalog.get(PDFName.of("Metadata")));
  // Strict decoding: a packet that is not valid UTF-8 is unreadable to validators.
  let metadataText = "";
  try {
    if (metadata instanceof PDFRawStream) {
      metadataText = new TextDecoder("utf-8", { fatal: true }).decode(decodePDFRawStream(metadata).decode());
    }
  } catch {
    metadataText = "";
  }

  const elements: PDFDict[] = [];
  const visit = (value: PDFObject | undefined, seen: Set<PDFObject>) => {
    const object = resolve(document, value);
    if (!object || seen.has(object)) return;
    seen.add(object);
    if (object instanceof PDFArray) {
      for (const item of object.asArray()) visit(item, seen);
      return;
    }
    if (!(object instanceof PDFDict)) return;
    const type = resolve(document, object.get(PDFName.of("Type")));
    if (type instanceof PDFName && (type.asString() === "/MCR" || type.asString() === "/OBJR")) return;
    if (object.get(PDFName.of("S"))) elements.push(object);
    visit(object.get(PDFName.of("K")), seen);
  };
  if (structRoot instanceof PDFDict) visit(structRoot.get(PDFName.of("K")), new Set());

  const role = (element: PDFDict) => {
    const value = resolve(document, element.get(PDFName.of("S")));
    return value instanceof PDFName ? value.asString().slice(1) : "";
  };
  const textOf = (value: PDFObject | undefined) => {
    const object = resolve(document, value);
    return object instanceof PDFString || object instanceof PDFHexString ? object.decodeText() : undefined;
  };
  const layoutAttribute = (element: PDFDict) => {
    const attributes = resolve(document, element.get(PDFName.of("A")));
    const list = attributes instanceof PDFArray ? attributes.asArray() : attributes ? [attributes] : [];
    return list
      .map((item) => resolve(document, item))
      .find(
        (item): item is PDFDict =>
          item instanceof PDFDict && resolve(document, item.get(PDFName.of("O")))?.toString() === "/Layout",
      );
  };

  const figures = elements.filter((element) => role(element) === "Figure");
  const figuresValid = figures.every((figure) => {
    const layout = layoutAttribute(figure);
    const box = layout ? resolve(document, layout.get(PDFName.of("BBox"))) : undefined;
    return Boolean(textOf(figure.get(PDFName.of("Alt")))?.trim()) && box instanceof PDFArray && box.size() === 4;
  });
  const expectedFigures =
    (template.logo?.src && !template.logo.everyPage ? 1 : 0) +
    template.blocks.filter((block) => block.type === "image" && block.imageData?.src).length;

  const pages = document.getPages();
  const contents = pages.map((page) => contentOf(document, page.node));
  const untaggedPages = contents.filter((content) => untaggedPaint(content) > 0).length;
  const runningMatter = needsPdfHeaderFooter(template);
  const paginationPages = contents.filter((content) => /\/Type\s*\/Pagination/.test(content)).length;

  // Every annotation must be in the structure tree.
  let annotationIssue = "";
  for (const page of pages) {
    const annotations = resolve(document, page.node.get(PDFName.of("Annots")));
    if (!(annotations instanceof PDFArray)) continue;
    for (const item of annotations.asArray()) {
      const annotation = resolve(document, item);
      if (annotation instanceof PDFDict && !(resolve(document, annotation.get(PDFName.of("StructParent"))) instanceof PDFNumber)) {
        annotationIssue = "an annotation has no structure parent";
      }
    }
  }

  const languages = new Set(
    elements
      .map((element) => textOf(element.get(PDFName.of("Lang")))?.toLowerCase())
      .filter((value): value is string => Boolean(value)),
  );
  const missingLanguages = [
    ...new Set(
      template.blocks
        .map((block) => getBlockLanguageOverride(block, template.language)?.toLowerCase())
        .filter((value): value is string => Boolean(value)),
    ),
  ].filter((language) => !languages.has(language));
  const lists = elements.filter((element) => role(element) === "L");
  const listsValid = lists.every((list) => {
    const kids = resolve(document, list.get(PDFName.of("K")));
    const items = kids instanceof PDFArray ? kids.asArray() : [kids];
    return items.every((item) => {
      const element = resolve(document, item);
      return element instanceof PDFDict && role(element) === "LI";
    });
  });

  const missing = [
    !(structRoot instanceof PDFDict) && "structure tree",
    !(marked instanceof PDFBool && marked.asBoolean()) && "marked-content metadata",
    !metadataText.includes("<pdfuaid:part>1</pdfuaid:part>") && "PDF/UA identifier",
    document.getTitle() !== template.title && "document title",
    !listsValid && "document or list structure (list without list items)",
    annotationIssue && `link or form structure (${annotationIssue})`,
    untaggedPages > 0 && "untagged path objects",
    missingLanguages.length > 0 && `language of parts (${missingLanguages.join(", ")})`,
    !options.preview &&
      (!figuresValid || figures.length !== expectedFigures) &&
      "image alternative text or bounding boxes",
    runningMatter && paginationPages < pages.length && "running header/footer artifact tags",
  ].filter((value): value is string => Boolean(value));
  if (missing.length > 0) {
    throw new Error(`The generated PDF is missing required accessibility data: ${missing.join(", ")}.`);
  }
}

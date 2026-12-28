/**
 * Content streams keep to the operator order in ISO 32000-2, figure 9. Between
 * the start of a path and the operator that paints it, only path operators are
 * allowed: setting a colour there is a syntax error in PAC, even though PDF
 * viewers draw the shape anyway.
 */
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { ALL_FIXTURES, minimalDocument } from "../fixtures/documents";
import { generateInNode } from "../support/engine";

const PATH_START = new Set(["m", "re"]);
const PATH_BUILD = new Set(["m", "l", "c", "v", "y", "h", "re"]);
const PATH_CLIP = new Set(["W", "W*"]);
const PATH_PAINT = new Set(["f", "F", "f*", "S", "s", "B", "B*", "b", "b*", "n"]);
const NOT_IN_TEXT = new Set(["BT", "q", "Q", "cm", "Do", "sh", ...PATH_BUILD, ...PATH_CLIP, ...PATH_PAINT]);
const TEXT_ONLY = new Set(["ET", "Td", "TD", "Tm", "T*", "Tj", "TJ", "'", '"']);

/** The operators of a content stream, without operands. */
function operatorsOf(content: string) {
  return content
    .replace(/\((?:\\[\s\S]|[^\\()])*\)/g, " ")
    .replace(/<[0-9a-fA-F\s]*>/g, " ")
    .replace(/\/[^\s/<>[\]()]+/g, " ")
    .replace(/<<|>>|[[\]]/g, " ")
    .split(/\s+/)
    .filter((token) => token && !/^[-+.\d]/.test(token) && !["true", "false", "null"].includes(token));
}

function orderErrors(content: string) {
  const errors: string[] = [];
  let state: "page" | "path" | "clip" | "text" = "page";
  for (const operator of operatorsOf(content)) {
    if (state === "path" || state === "clip") {
      if (PATH_PAINT.has(operator)) state = "page";
      else if (state === "path" && PATH_CLIP.has(operator)) state = "clip";
      else if (state === "clip" || !PATH_BUILD.has(operator)) errors.push(`${operator} inside a path`);
    } else if (state === "text") {
      if (operator === "ET") state = "page";
      else if (NOT_IN_TEXT.has(operator)) errors.push(`${operator} inside a text object`);
    } else if (operator === "BT") state = "text";
    else if (PATH_START.has(operator)) state = "path";
    else if (PATH_BUILD.has(operator) || PATH_CLIP.has(operator) || PATH_PAINT.has(operator)) {
      errors.push(`${operator} without a path`);
    } else if (TEXT_ONLY.has(operator)) errors.push(`${operator} outside a text object`);
  }
  if (state !== "page") errors.push(`stream ends inside a ${state}`);
  return errors;
}

/** Every page's content, and every form XObject (field appearances included). */
async function contentStreams(bytes: Uint8Array) {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const decode = (stream: unknown) => {
    if (!(stream instanceof PDFRawStream)) throw new Error("Expected a content stream");
    return new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
  };
  const pages = document.getPages().map((page) => {
    const contents = page.node.Contents();
    return contents instanceof PDFArray
      ? contents.asArray().map((item) => decode(document.context.lookup(item))).join("\n")
      : decode(contents);
  });
  const forms = document.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object) => object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Form"))
    .map(decode);
  return [...pages, ...forms];
}

describe("content stream operator order", () => {
  it("recognises a colour set inside a path", () => {
    expect(orderErrors("0 0 m 1 1 l h 0 0 0 rg f")).toEqual(["rg inside a path"]);
    expect(orderErrors("0 0 0 rg 0 0 m 1 1 l h f")).toEqual([]);
  });

  it.each(ALL_FIXTURES)("is valid in $name", async ({ template, values }) => {
    for (const preview of [false, true]) {
      const { bytes } = await generateInNode(template, { values, preview });
      const streams = await contentStreams(bytes);
      expect(streams.length).toBeGreaterThan(0);
      expect(streams.flatMap(orderErrors)).toEqual([]);
    }
  });

  it("is valid for every bullet shape", async () => {
    const { bytes } = await generateInNode({
      ...minimalDocument,
      blocks: [
        {
          id: "nested",
          type: "paragraph",
          textContent:
            "a11y-rich-text:<ul><li><p>Disc</p><ul><li><p>Circle</p><ul><li><p>Square</p></li></ul></li></ul></li></ul>",
        },
      ],
    });
    const content = (await contentStreams(bytes)).join("\n");
    // The disc is filled, the circle stroked.
    expect(content).toMatch(/ c h\s+f\b/);
    expect(content).toMatch(/ c h\s+S\b/);
    expect(orderErrors(content)).toEqual([]);
  });
});

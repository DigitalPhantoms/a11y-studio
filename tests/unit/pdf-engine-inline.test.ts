import { beforeAll, describe, expect, it } from "vitest";
import { FontStore } from "../../app/lib/pdf-engine/fonts/font-store";
import {
  intrinsicWidths,
  layoutParagraph,
  paragraphFaces,
  prepareParagraph,
  shapeParagraph,
  type InlineBox,
  type InlineItem,
  type Paragraph,
  type TextStyle,
} from "../../app/lib/pdf-engine/text/inline";
import { mmToPx, ptToPx } from "../../app/lib/pdf-engine/units";
import { nodeAssets } from "../support/node-assets";

const store = new FontStore(nodeAssets);

const body: TextStyle = {
  sizePx: ptToPx(11),
  bold: false,
  italic: false,
  mono: false,
  lineHeight: 1.6,
  color: [0, 0, 0],
  lang: "en",
  underline: false,
  strike: false,
  wrapAnywhere: true,
};

/** Builds a paragraph from [text, style overrides, vertical-align] pieces. */
function paragraph(pieces: Array<string | [string, Partial<TextStyle>, ("sub" | "super")?]>): Paragraph {
  const root: InlineBox = { style: body };
  const items: InlineItem[] = pieces.map((piece) => {
    if (typeof piece === "string") {
      return piece === "\n" ? { kind: "break", box: root } : { kind: "text", text: piece, box: root };
    }
    const [text, style, verticalAlign] = piece;
    const size = verticalAlign ? body.sizePx / 1.2 : body.sizePx;
    const box: InlineBox = { style: { ...body, sizePx: size, ...style }, parent: root, verticalAlign };
    return { kind: "text", text, box };
  });
  return { root, items };
}

async function lay(p: Paragraph, available: number, align: "left" | "center" | "right" = "left") {
  const prepared = prepareParagraph(p);
  await store.load(paragraphFaces(prepared));
  shapeParagraph(prepared, store);
  return { prepared, lines: layoutParagraph(prepared, { available, align }) };
}

const lineText = (line: { runs: { text: string }[] }) => line.runs.map((run) => run.text).join("");

/** Content width of an A4 portrait page with the default 18 mm side margins. */
const CONTENT_WIDTH = mmToPx(210 - 36);

beforeAll(async () => {
  await store.load([]);
});

describe("inline layout", () => {
  it("breaks body text where Chromium did", async () => {
    const { lines } = await lay(
      paragraph([
        "Accessible documents start with a clear structure. Headings describe the sections that follow them, lists group related points, and tables keep their column headings so each value can be understood on its own.",
      ]),
      CONTENT_WIDTH,
    );
    expect(lines.map(lineText)).toEqual([
      "Accessible documents start with a clear structure. Headings describe the sections that follow them,",
      "lists group related points, and tables keep their column headings so each value can be understood",
      "on its own.",
    ]);
    // 11pt at line-height 1.6: Chromium's line box is 23.47px, baseline 16px below its top.
    expect(lines[0].height).toBeCloseTo(23.4531, 3);
    expect(lines[0].baseline).toBe(16);
    // Baseline widths, in points: 480.34, 478.59, 52.56 (the PDF has them as 10.99pt text).
    expect(lines.map((line) => line.width * 0.75)).toEqual([
      expect.closeTo(480.34 * (11 / 10.99), 0),
      expect.closeTo(478.59 * (11 / 10.99), 0),
      expect.closeTo(52.56 * (11 / 10.99), 0),
    ]);
  });

  it("collapses white space across inline boxes and keeps forced breaks", async () => {
    const { lines } = await lay(paragraph(["  Hello  ", ["  bold ", { bold: true }], " world", "\n", "  next"]), 500);
    expect(lines.map(lineText)).toEqual(["Hello bold world", "next"]);
  });

  it("raises the line box for superscript and subscript, as Chromium does", async () => {
    const { lines } = await lay(paragraph(["H", ["2", {}, "sub"], "O, x", ["2", {}, "super"]]), 500);
    // Super shifts up by parent/3 + 1 px, sub down by parent/5 + 1 px.
    expect(lines[0].baseline).toBeCloseTo(18.89, 2);
    expect(lines[0].height).toBeCloseTo(29.38, 1);
    const sup = lines[0].runs.find((run) => run.box.verticalAlign === "super")!;
    expect(sup.shift).toBeCloseTo(body.sizePx / 3 + 1, 5);
  });

  it("breaks an overflowing word anywhere, and measures min/max-content", async () => {
    const { lines, prepared } = await lay(paragraph(["Supercalifragilistic"]), 40);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.every((line) => line.width <= 40)).toBe(true);
    const { min, max } = intrinsicWidths(prepared);
    expect(min).toBeLessThan(15);
    expect(max).toBeGreaterThan(100);
  });

  it("aligns lines and reorders right-to-left text", async () => {
    const { lines } = await lay(paragraph(["abc שלום def"]), 300, "right");
    expect(lines[0].runs[0].x + lines[0].width).toBeCloseTo(300, 5);
    const texts = lines[0].runs.map((run) => run.text);
    expect(texts.join("|")).toBe("abc |שלום| def");
    expect(lines[0].runs[1].rtl).toBe(true);
  });

  it("uses fallback fonts and dictionary breaks for Thai", async () => {
    const { lines } = await lay(paragraph(["ภาษาไทยเป็นภาษาที่มีระดับเสียงของคำแน่นอน"]), 90);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0].runs[0].face.familyId).toBe("NotoSansThai");
    // Breaks fall on word boundaries, not inside a grapheme.
    const joined = lines.map(lineText).join("");
    expect(joined).toBe("ภาษาไทยเป็นภาษาที่มีระดับเสียงของคำแน่นอน");
  });
});

/**
 * Builds app/lib/pdf-engine/fonts/manifest.json from the files in
 * public/pdf-fonts: each font's Unicode coverage and vertical metrics.
 *
 * The PDF engine uses the manifest to choose a font for every character
 * without downloading fonts it does not need. Re-run after changing the
 * font files:
 *
 *   node scripts/build-pdf-font-manifest.mjs
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as hb from "harfbuzzjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const fontDir = path.join(root, "public", "pdf-fonts");

/**
 * Font families in fallback order. `primary` families are chosen by style;
 * the others only supply characters the primary font lacks.
 */
const FAMILIES = [
  { id: "sans", primary: true, faces: { regular: "LiberationSans-Regular.ttf", bold: "LiberationSans-Bold.ttf", italic: "LiberationSans-Italic.ttf", boldItalic: "LiberationSans-BoldItalic.ttf" } },
  { id: "mono", primary: true, faces: { regular: "LiberationMono-Regular.ttf", bold: "LiberationMono-Bold.ttf", italic: "LiberationMono-Italic.ttf", boldItalic: "LiberationMono-BoldItalic.ttf" } },
  ...[
    "NotoSans",
    "NotoSansArabic",
    "NotoSansHebrew",
    "NotoSansArmenian",
    "NotoSansGeorgian",
    "NotoSansDevanagari",
    "NotoSansBengali",
    "NotoSansGurmukhi",
    "NotoSansGujarati",
    "NotoSansOriya",
    "NotoSansTamil",
    "NotoSansTelugu",
    "NotoSansKannada",
    "NotoSansMalayalam",
    "NotoSansSinhala",
    "NotoSansThai",
    "NotoSansLao",
    "NotoSerifTibetan",
    "NotoSansMyanmar",
    "NotoSansKhmer",
    "NotoSansEthiopic",
    "NotoSansThaana",
    "NotoSansCanadianAboriginal",
    "NotoSansYi",
    "NotoSansMongolian",
    "NotoSansAvestan",
  ].map((name) => ({ id: name, faces: { regular: `${name}-Regular.ttf`, bold: `${name}-Bold.ttf` } })),
  // Han, kana and hangul: one regional font is chosen by language.
  { id: "NotoSansSC", cjk: "sc", faces: { regular: "NotoSansSC-Regular.otf" } },
  { id: "NotoSansTC", cjk: "tc", faces: { regular: "NotoSansTC-Regular.otf" } },
  { id: "NotoSansJP", cjk: "jp", faces: { regular: "NotoSansJP-Regular.otf" } },
  { id: "NotoSansKR", cjk: "kr", faces: { regular: "NotoSansKR-Regular.otf" } },
  { id: "NotoSansSymbols", faces: { regular: "NotoSansSymbols-Regular.ttf", bold: "NotoSansSymbols-Bold.ttf" } },
  { id: "NotoSansSymbols2", faces: { regular: "NotoSansSymbols2-Regular.ttf" } },
  { id: "NotoSansMath", faces: { regular: "NotoSansMath-Regular.ttf" } },
  { id: "NotoEmoji", faces: { regular: "NotoEmoji.ttf" } },
];

const readU16 = (data, offset) => (data[offset] << 8) | data[offset + 1];
const readI16 = (data, offset) => {
  const value = readU16(data, offset);
  return value & 0x8000 ? value - 0x10000 : value;
};

function faceInfo(file) {
  const bytes = readFileSync(path.join(fontDir, file));
  const face = new hb.Face(new hb.Blob(bytes));
  const upem = face.upem;
  const hhea = face.referenceTable("hhea");
  const os2 = face.referenceTable("OS/2");
  const post = face.referenceTable("post");
  // Chromium on Windows measures lines with DirectWrite: the OS/2 typo
  // metrics when USE_TYPO_METRICS is set, otherwise usWinAscent/usWinDescent.
  let ascent = readI16(hhea, 4);
  let descent = -readI16(hhea, 6);
  let lineGap = readI16(hhea, 8);
  let strikeoutSize = Math.round(upem / 20);
  let strikeoutPosition = Math.round(upem * 0.26);
  let capHeight = Math.round(upem * 0.7);
  if (os2) {
    const fsSelection = readU16(os2, 62);
    if (fsSelection & (1 << 7)) {
      ascent = readI16(os2, 68);
      descent = -readI16(os2, 70);
      lineGap = readI16(os2, 72);
    } else {
      ascent = readU16(os2, 74);
      descent = readU16(os2, 76);
      lineGap = 0;
    }
    strikeoutSize = readI16(os2, 26);
    strikeoutPosition = readI16(os2, 28);
    if (readU16(os2, 0) >= 2 && os2.length >= 90) capHeight = readI16(os2, 88);
  }
  const underlinePosition = post ? readI16(post, 8) : -Math.round(upem * 0.1);
  const underlineThickness = post ? readI16(post, 10) : Math.round(upem / 20);
  const head = face.referenceTable("head");
  const bbox = [readI16(head, 36), readI16(head, 38), readI16(head, 40), readI16(head, 42)];
  const macStyle = readU16(head, 44);
  const cff = Boolean(face.referenceTable("CFF "));
  const fvar = Boolean(face.referenceTable("fvar"));

  const unicodes = Array.from(face.collectUnicodes()).sort((a, b) => a - b);
  // Coverage as alternating gaps and run lengths, starting from 0.
  const coverage = [];
  let previousEnd = 0;
  for (let i = 0; i < unicodes.length; ) {
    const start = unicodes[i];
    let end = start;
    while (i + 1 < unicodes.length && unicodes[i + 1] === end + 1) {
      i += 1;
      end += 1;
    }
    coverage.push(start - previousEnd, end - start + 1);
    previousEnd = end + 1;
    i += 1;
  }
  return {
    file,
    bytes: bytes.byteLength,
    upem,
    ascent,
    descent,
    lineGap,
    capHeight,
    underlinePosition,
    underlineThickness,
    strikeoutPosition,
    strikeoutSize,
    bbox,
    italicAngle: post ? readI16(post, 4) + readU16(post, 6) / 65536 : 0,
    bold: Boolean(macStyle & 1),
    italic: Boolean(macStyle & 2),
    cff,
    variable: fvar,
    coverage,
  };
}

const manifest = { generatedFrom: "public/pdf-fonts", families: [] };
for (const family of FAMILIES) {
  const faces = {};
  for (const [style, file] of Object.entries(family.faces)) {
    // Not every script has a bold face; the engine emboldens the regular one.
    if (existsSync(path.join(fontDir, file))) faces[style] = faceInfo(file);
  }
  manifest.families.push({ id: family.id, primary: Boolean(family.primary), cjk: family.cjk, faces });
}

const outFile = path.join(root, "app", "lib", "pdf-engine", "fonts", "manifest.json");
writeFileSync(outFile, `${JSON.stringify(manifest)}\n`);
console.log(`Wrote ${outFile}: ${manifest.families.length} families`);

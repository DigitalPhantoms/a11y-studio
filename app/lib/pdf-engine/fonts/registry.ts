/**
 * Chooses a font for every character from the manifest, without loading any
 * font file. Selection order mirrors Chromium's: the style's primary font,
 * then a regional CJK font chosen by language, then script fallbacks.
 */
import manifestData from "./manifest.json";

export type FaceStyle = "regular" | "bold" | "italic" | "boldItalic";
export type PrimaryFamily = "sans" | "mono";

export type FaceInfo = {
  file: string;
  bytes: number;
  upem: number;
  ascent: number;
  descent: number;
  lineGap: number;
  capHeight: number;
  underlinePosition: number;
  underlineThickness: number;
  strikeoutPosition: number;
  strikeoutSize: number;
  bbox: number[];
  italicAngle: number;
  bold: boolean;
  italic: boolean;
  cff: boolean;
  variable: boolean;
  coverage: number[];
};

type FamilyInfo = {
  id: string;
  primary: boolean;
  cjk?: "sc" | "tc" | "jp" | "kr";
  faces: Partial<Record<FaceStyle, FaceInfo>> & { regular: FaceInfo };
};

const families = (manifestData as { families: FamilyInfo[] }).families;
const familyById = new Map(families.map((family) => [family.id, family]));

/** Decoded coverage: sorted [start, end] pairs (inclusive). */
const coverageCache = new Map<FaceInfo, Uint32Array>();
function coverageOf(face: FaceInfo): Uint32Array {
  let ranges = coverageCache.get(face);
  if (!ranges) {
    ranges = new Uint32Array(face.coverage.length);
    let position = 0;
    for (let i = 0; i < face.coverage.length; i += 2) {
      const start = position + face.coverage[i];
      const end = start + face.coverage[i + 1] - 1;
      ranges[i] = start;
      ranges[i + 1] = end;
      position = end + 1;
    }
    coverageCache.set(face, ranges);
  }
  return ranges;
}

export function faceCovers(face: FaceInfo, codePoint: number) {
  const ranges = coverageOf(face);
  let low = 0;
  let high = ranges.length / 2 - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (codePoint < ranges[middle * 2]) high = middle - 1;
    else if (codePoint > ranges[middle * 2 + 1]) low = middle + 1;
    else return true;
  }
  return false;
}

/** A face as chosen for some text: a real file plus any synthesised style. */
export type FaceChoice = {
  familyId: string;
  /** The face whose file is used. */
  fileStyle: FaceStyle;
  info: FaceInfo;
  /** Drawn bolder / slanted because the family has no such face. */
  syntheticBold: boolean;
  syntheticItalic: boolean;
};

export function faceKey(choice: FaceChoice) {
  return `${choice.familyId}/${choice.fileStyle}${choice.syntheticBold ? "+b" : ""}${choice.syntheticItalic ? "+i" : ""}`;
}

function styleOf(bold: boolean, italic: boolean): FaceStyle {
  return bold ? (italic ? "boldItalic" : "bold") : italic ? "italic" : "regular";
}

/** The face of a family closest to the requested style, with synthesis flags. */
export function chooseFace(familyId: string, bold: boolean, italic: boolean): FaceChoice {
  const family = familyById.get(familyId);
  if (!family) throw new Error(`Unknown font family ${familyId}`);
  const wanted = styleOf(bold, italic);
  const candidates: FaceStyle[] = [wanted, styleOf(bold, false), styleOf(false, italic), "regular"];
  const fileStyle = candidates.find((style) => family.faces[style]) ?? "regular";
  const info = family.faces[fileStyle]!;
  return {
    familyId,
    fileStyle,
    info,
    syntheticBold: bold && !info.bold && fileStyle !== "bold" && fileStyle !== "boldItalic",
    syntheticItalic: italic && fileStyle !== "italic" && fileStyle !== "boldItalic",
  };
}

const HAN_LIKE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}　-〿＀-￯]/u;

/** The regional CJK family for a language tag, as Chromium picks by locale. */
export function cjkFamilyForLanguage(lang: string | undefined) {
  const tag = (lang ?? "").toLowerCase();
  if (tag.startsWith("ja")) return "NotoSansJP";
  if (tag.startsWith("ko")) return "NotoSansKR";
  if (/^zh-(tw|hk|mo|hant)/.test(tag)) return "NotoSansTC";
  return "NotoSansSC";
}

const fallbackOrder = families.filter((family) => !family.primary && !family.cjk).map((family) => family.id);
const cjkOrder = ["NotoSansSC", "NotoSansJP", "NotoSansKR", "NotoSansTC"];

/** Code points that never need a glyph of their own (joiners, selectors, controls). */
export function isIgnorable(codePoint: number) {
  return (
    codePoint < 0x20 ||
    (codePoint >= 0x7f && codePoint < 0xa0) ||
    codePoint === 0xad ||
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    (codePoint >= 0x202a && codePoint <= 0x202e) ||
    (codePoint >= 0x2060 && codePoint <= 0x206f) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    codePoint === 0xfeff ||
    (codePoint >= 0xe0100 && codePoint <= 0xe01ef)
  );
}

/**
 * The family that should draw a grapheme cluster: the first, in fallback
 * order, that has every non-ignorable code point of the cluster.
 */
export function familyForCluster(cluster: string, primary: PrimaryFamily, lang?: string): string {
  const codePoints = Array.from(cluster, (char) => char.codePointAt(0)!).filter((cp) => !isIgnorable(cp));
  if (codePoints.length === 0) return primary;
  const has = (familyId: string) => {
    const face = familyById.get(familyId)!.faces.regular;
    return codePoints.every((cp) => faceCovers(face, cp));
  };
  if (has(primary)) return primary;
  if (HAN_LIKE.test(cluster)) {
    const regional = cjkFamilyForLanguage(lang);
    if (has(regional)) return regional;
  }
  for (const familyId of fallbackOrder) if (has(familyId)) return familyId;
  for (const familyId of cjkOrder) if (has(familyId)) return familyId;
  return primary;
}

export function familyInfo(familyId: string) {
  return familyById.get(familyId);
}

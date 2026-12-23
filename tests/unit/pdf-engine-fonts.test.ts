import { describe, expect, it } from "vitest";
import { chooseFace, familyForCluster } from "../../app/lib/pdf-engine/fonts/registry";
import { FontStore, shape } from "../../app/lib/pdf-engine/fonts/font-store";
import { nodeAssets } from "../support/node-assets";

describe("font selection", () => {
  it("uses the primary font for Latin, Greek and Cyrillic", () => {
    // Liberation Sans, like Arial, also covers Hebrew.
    for (const text of ["A", "é", "Ω", "Ж", "ש", " ", "1"]) expect(familyForCluster(text, "sans")).toBe("sans");
  });

  it("falls back by script", () => {
    expect(familyForCluster("م", "sans")).toBe("NotoSansArabic");
    expect(familyForCluster("ש", "mono")).toBe("mono");
    expect(familyForCluster("ա", "sans")).toBe("NotoSansArmenian");
    expect(familyForCluster("न", "sans")).toBe("NotoSansDevanagari");
    expect(familyForCluster("ส", "sans")).toBe("NotoSansThai");
  });

  it("chooses the regional CJK font from the language", () => {
    expect(familyForCluster("你", "sans", "zh")).toBe("NotoSansSC");
    expect(familyForCluster("你", "sans", "zh-TW")).toBe("NotoSansTC");
    expect(familyForCluster("日", "sans", "ja")).toBe("NotoSansJP");
    expect(familyForCluster("한", "sans", "ko")).toBe("NotoSansKR");
  });

  it("synthesises styles a family lacks", () => {
    expect(chooseFace("sans", true, true)).toMatchObject({ fileStyle: "boldItalic", syntheticBold: false, syntheticItalic: false });
    expect(chooseFace("NotoSansYi", true, false)).toMatchObject({ fileStyle: "regular", syntheticBold: true });
    expect(chooseFace("NotoSansArabic", false, true)).toMatchObject({ fileStyle: "regular", syntheticItalic: true });
  });
});

describe("shaping", () => {
  it("measures Liberation Sans like Arial in Chromium", async () => {
    const store = new FontStore(nodeAssets);
    const face = chooseFace("sans", false, false);
    await store.load([face.info]);
    const font = store.get(face.info.file);
    const text = "Prepared for Ada Lovelace. This paragraph has";
    const glyphs = shape(font, text, 0, text.length, { rtl: false });
    const widthPt = (glyphs.reduce((sum, glyph) => sum + glyph.advance, 0) / font.info.upem) * 11;
    // Chromium's baseline PDF draws this run 230.84pt wide in Arial 11pt.
    expect(widthPt).toBeCloseTo(230.84, 0);
  });

  it("joins Arabic letters into contextual forms", async () => {
    const store = new FontStore(nodeAssets);
    const face = chooseFace("NotoSansArabic", false, false);
    await store.load([face.info]);
    const font = store.get(face.info.file);
    const text = "مرحبا";
    const isolated = Array.from(text, (char) => shape(font, char, 0, 1, { rtl: true })[0].gid);
    const joined = shape(font, text, 0, text.length, { rtl: true }).map((glyph) => glyph.gid).reverse();
    expect(joined).not.toEqual(isolated);
  });
});

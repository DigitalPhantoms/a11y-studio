/**
 * CID-keyed CFF fonts (the CJK faces) select glyphs by CID in a PDF, so the
 * engine writes CIDs for them. These tests pin down the two facts that relies
 * on: CIDs differ from glyph IDs in those fonts, and subsetting (which keeps
 * glyph IDs) keeps each glyph's CID too.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cffGlyphCids } from "../../app/lib/pdf-engine/pdf/cff";
import { Subsetter } from "../../app/lib/pdf-engine/pdf/subset";
import { nodeAssets } from "../support/node-assets";

const font = (file: string) => new Uint8Array(readFileSync(join(__dirname, "../../public/pdf-fonts", file)));

describe("CID-keyed CFF fonts", () => {
  it("reads the glyph-to-CID map, and returns null for other fonts", () => {
    const cids = cffGlyphCids(font("NotoSansJP-Regular.otf"));
    expect(cids).not.toBeNull();
    expect(cids![0]).toBe(0);
    expect(Array.from(cids!).some((cid, gid) => cid !== gid)).toBe(true);
    expect(cffGlyphCids(font("LiberationSans-Regular.ttf"))).toBeNull();
  });

  it.each(["NotoSansSC-Regular.otf", "NotoSansTC-Regular.otf", "NotoSansJP-Regular.otf", "NotoSansKR-Regular.otf"])(
    "%s keeps each glyph's CID when subset",
    async (file) => {
      const bytes = font(file);
      const cids = cffGlyphCids(bytes)!;
      const glyphs = [0, 3, 100, 5000, 12000, cids.length - 1];
      const subset = (await Subsetter.create(nodeAssets)).subset(bytes, glyphs, { variable: false });
      const subsetCids = cffGlyphCids(subset)!;
      for (const gid of glyphs) expect(subsetCids[gid], `glyph ${gid}`).toBe(cids[gid]);
    },
  );
});

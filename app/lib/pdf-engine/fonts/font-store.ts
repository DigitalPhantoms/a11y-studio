/**
 * Loads font files on demand and keeps a HarfBuzz face for each, so text can
 * be shaped and measured synchronously during layout.
 */
import * as hb from "harfbuzzjs";
import type { AssetSource } from "../assets";
import type { FaceInfo } from "./registry";

export type LoadedFontFile = {
  file: string;
  info: FaceInfo;
  bytes: Uint8Array;
  face: hb.Face;
  /** Scaled to font units (upem), so advances are in font units. */
  font: hb.Font;
  /** Glyph advance cache, in font units. */
  advances: Map<number, number>;
};

export class FontStore {
  private files = new Map<string, Promise<LoadedFontFile>>();
  private ready = new Map<string, LoadedFontFile>();

  constructor(private readonly source: AssetSource) {}

  /** Loads every listed font file; resolves when all are ready. */
  async load(infos: Iterable<FaceInfo>) {
    await Promise.all(Array.from(infos, (info) => this.loadOne(info)));
  }

  private loadOne(info: FaceInfo) {
    let pending = this.files.get(info.file);
    if (!pending) {
      pending = this.source.loadFont(info.file).then((bytes) => {
        const face = new hb.Face(new hb.Blob(bytes));
        const font = new hb.Font(face);
        font.setScale(face.upem, face.upem);
        const loaded: LoadedFontFile = { file: info.file, info, bytes, face, font, advances: new Map() };
        this.ready.set(info.file, loaded);
        return loaded;
      });
      pending.catch(() => this.files.delete(info.file));
      this.files.set(info.file, pending);
    }
    return pending;
  }

  /** A font that has been loaded. Layout only asks for fonts it prepared. */
  get(file: string): LoadedFontFile {
    const loaded = this.ready.get(file);
    if (!loaded) throw new Error(`Font ${file} was used before it was loaded.`);
    return loaded;
  }

  advance(font: LoadedFontFile, gid: number) {
    let value = font.advances.get(gid);
    if (value === undefined) {
      value = font.font.glyphHAdvance(gid);
      font.advances.set(gid, value);
    }
    return value;
  }
}

export type ShapedGlyph = {
  gid: number;
  /** UTF-16 index of the first character of the glyph's cluster, in the full text. */
  cluster: number;
  /** Advance and offsets in font units. */
  advance: number;
  dx: number;
  dy: number;
};

/**
 * Shapes text[start, end) with HarfBuzz. The whole string is passed as
 * context so joining scripts shape correctly at run boundaries. Glyphs come
 * back in visual order (reversed for right-to-left runs).
 */
export function shape(
  font: LoadedFontFile,
  text: string,
  start: number,
  end: number,
  options: { rtl: boolean; lang?: string },
): ShapedGlyph[] {
  // One buffer is reused: HarfBuzz objects are only freed on garbage collection.
  sharedBuffer ??= new hb.Buffer();
  const buffer = sharedBuffer;
  buffer.reset();
  buffer.addText(text, start, end - start);
  buffer.guessSegmentProperties();
  buffer.setDirection(options.rtl ? hb.Direction.RTL : hb.Direction.LTR);
  if (options.lang) buffer.setLanguage(options.lang);
  hb.shape(font.font, buffer);
  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  return infos.map((info, index) => ({
    gid: info.codepoint,
    cluster: info.cluster,
    advance: positions[index].xAdvance,
    dx: positions[index].xOffset,
    dy: positions[index].yOffset,
  }));
}

let sharedBuffer: hb.Buffer | undefined;

/**
 * Font subsetting with HarfBuzz's hb-subset (a standalone WebAssembly
 * module, public/pdf-engine/harfbuzz-subset.wasm). Glyph IDs are kept
 * (RETAIN_GIDS), so the IDs used while shaping are the CIDs in the PDF.
 */
import type { AssetSource } from "../assets";

const FLAG_NO_HINTING = 0x1;
const FLAG_RETAIN_GIDS = 0x2;
const FLAG_NO_LAYOUT_CLOSURE = 0x200;
const SETS_DROP_TABLE_TAG = 3;
const MEMORY_MODE_READONLY = 1;

/** Tables a PDF viewer never reads (shaping and layout data). */
const DROP_TABLES = ["GSUB", "GPOS", "GDEF", "BASE", "JSTF", "MATH", "kern", "morx", "DSIG", "COLR", "CPAL", "SVG "];

type Exports = {
  memory: WebAssembly.Memory;
  malloc(size: number): number;
  free(pointer: number): void;
  _initialize?: () => void;
  hb_blob_create(data: number, length: number, mode: number, userData: number, destroy: number): number;
  hb_blob_destroy(blob: number): void;
  hb_blob_get_data(blob: number, length: number): number;
  hb_face_create(blob: number, index: number): number;
  hb_face_destroy(face: number): void;
  hb_face_reference_blob(face: number): number;
  hb_set_add(set: number, value: number): void;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_destroy(input: number): void;
  hb_subset_input_glyph_set(input: number): number;
  hb_subset_input_set(input: number, kind: number): number;
  hb_subset_input_set_flags(input: number, flags: number): void;
  hb_subset_input_pin_all_axes_to_default(input: number, face: number): number;
  hb_subset_or_fail(face: number, input: number): number;
};

const tag = (name: string) =>
  ((name.charCodeAt(0) << 24) | (name.charCodeAt(1) << 16) | (name.charCodeAt(2) << 8) | name.charCodeAt(3)) >>> 0;

export class Subsetter {
  private constructor(private readonly hb: Exports) {}

  static async create(source: AssetSource) {
    const bytes = await source.loadWasm("harfbuzz-subset.wasm");
    const { instance } = await WebAssembly.instantiate(bytes as BufferSource, {});
    const hb = instance.exports as unknown as Exports;
    hb._initialize?.();
    return new Subsetter(hb);
  }

  /** A font program with only the given glyphs (plus .notdef), glyph IDs unchanged. */
  subset(font: Uint8Array, glyphs: Iterable<number>, options: { variable?: boolean } = {}): Uint8Array {
    const hb = this.hb;
    const fontPointer = hb.malloc(font.byteLength);
    new Uint8Array(hb.memory.buffer).set(font, fontPointer);
    const blob = hb.hb_blob_create(fontPointer, font.byteLength, MEMORY_MODE_READONLY, 0, 0);
    const face = hb.hb_face_create(blob, 0);
    hb.hb_blob_destroy(blob);
    const input = hb.hb_subset_input_create_or_fail();
    try {
      if (!input) throw new Error("hb-subset could not create its input.");
      const glyphSet = hb.hb_subset_input_glyph_set(input);
      hb.hb_set_add(glyphSet, 0);
      for (const glyph of glyphs) hb.hb_set_add(glyphSet, glyph);
      const drop = hb.hb_subset_input_set(input, SETS_DROP_TABLE_TAG);
      for (const name of DROP_TABLES) hb.hb_set_add(drop, tag(name));
      hb.hb_subset_input_set_flags(input, FLAG_RETAIN_GIDS | FLAG_NO_HINTING | FLAG_NO_LAYOUT_CLOSURE);
      if (options.variable) hb.hb_subset_input_pin_all_axes_to_default(input, face);
      const result = hb.hb_subset_or_fail(face, input);
      if (!result) throw new Error("hb-subset could not subset a font.");
      const resultBlob = hb.hb_face_reference_blob(result);
      const lengthPointer = hb.malloc(4);
      const dataPointer = hb.hb_blob_get_data(resultBlob, lengthPointer);
      const length = new Uint32Array(hb.memory.buffer, lengthPointer, 1)[0];
      const output = new Uint8Array(hb.memory.buffer, dataPointer, length).slice();
      hb.free(lengthPointer);
      hb.hb_blob_destroy(resultBlob);
      hb.hb_face_destroy(result);
      return output;
    } finally {
      if (input) hb.hb_subset_input_destroy(input);
      hb.hb_face_destroy(face);
      hb.free(fontPointer);
    }
  }
}

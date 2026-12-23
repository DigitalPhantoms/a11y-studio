/**
 * Reads the glyph-to-CID map of a CID-keyed CFF font (the 'CFF ' table of an
 * OpenType file). In a PDF, a CIDFontType0 font with a CID-keyed program
 * selects glyphs by CID through the program's charset, so text must be
 * written with CIDs, not glyph IDs. Name-keyed CFF fonts use glyph IDs
 * directly; for those this returns null.
 */

function tableOffset(bytes: Uint8Array, tag: string): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4);
  for (let i = 0; i < count; i += 1) {
    const record = 12 + i * 16;
    const name = String.fromCharCode(...bytes.subarray(record, record + 4));
    if (name === tag) return view.getUint32(record + 8);
  }
  return undefined;
}

/** Reads an INDEX at `offset`; returns its items' [start, end) and the offset after it. */
function readIndex(view: DataView, offset: number) {
  const count = view.getUint16(offset);
  if (count === 0) return { items: [] as Array<[number, number]>, end: offset + 2 };
  const offSize = view.getUint8(offset + 2);
  const readOffset = (index: number) => {
    let value = 0;
    for (let i = 0; i < offSize; i += 1) value = value * 256 + view.getUint8(offset + 3 + index * offSize + i);
    return value;
  };
  const dataStart = offset + 3 + (count + 1) * offSize - 1;
  const items: Array<[number, number]> = [];
  for (let i = 0; i < count; i += 1) items.push([dataStart + readOffset(i), dataStart + readOffset(i + 1)]);
  return { items, end: dataStart + readOffset(count) };
}

/** Parses a Top DICT into operator -> operands (two-byte operators as 1200 + b1). */
function readDict(view: DataView, start: number, end: number) {
  const entries = new Map<number, number[]>();
  let operands: number[] = [];
  for (let i = start; i < end; ) {
    const b0 = view.getUint8(i);
    if (b0 <= 21) {
      const operator = b0 === 12 ? 1200 + view.getUint8(i + 1) : b0;
      i += b0 === 12 ? 2 : 1;
      entries.set(operator, operands);
      operands = [];
    } else if (b0 === 28) {
      operands.push(view.getInt16(i + 1));
      i += 3;
    } else if (b0 === 29) {
      operands.push(view.getInt32(i + 1));
      i += 5;
    } else if (b0 === 30) {
      // Real number: skip nibbles until the 0xf terminator.
      i += 1;
      while (i < end) {
        const byte = view.getUint8(i++);
        if ((byte & 0x0f) === 0x0f || byte >> 4 === 0x0f) break;
      }
      operands.push(0);
    } else if (b0 >= 32 && b0 <= 246) {
      operands.push(b0 - 139);
      i += 1;
    } else if (b0 >= 247 && b0 <= 250) {
      operands.push((b0 - 247) * 256 + view.getUint8(i + 1) + 108);
      i += 2;
    } else if (b0 >= 251 && b0 <= 254) {
      operands.push(-(b0 - 251) * 256 - view.getUint8(i + 1) - 108);
      i += 2;
    } else {
      i += 1;
    }
  }
  return entries;
}

const ROS = 1230;
const CHARSET = 15;
const CHAR_STRINGS = 17;

/** CID for every glyph ID, or null when the font is not a CID-keyed CFF font. */
export function cffGlyphCids(otf: Uint8Array): Uint16Array | null {
  const cff = tableOffset(otf, "CFF ");
  if (cff === undefined) return null;
  const view = new DataView(otf.buffer, otf.byteOffset + cff, otf.byteLength - cff);
  const headerSize = view.getUint8(2);
  const names = readIndex(view, headerSize);
  const topDicts = readIndex(view, names.end);
  const [start, end] = topDicts.items[0];
  const top = readDict(view, start, end);
  if (!top.has(ROS)) return null;
  const glyphCount = view.getUint16(top.get(CHAR_STRINGS)![0]);
  const cids = new Uint16Array(glyphCount);
  let offset = top.get(CHARSET)![0];
  const format = view.getUint8(offset++);
  let gid = 1;
  if (format === 0) {
    for (; gid < glyphCount; gid += 1, offset += 2) cids[gid] = view.getUint16(offset);
  } else {
    while (gid < glyphCount) {
      const first = view.getUint16(offset);
      const left = format === 1 ? view.getUint8(offset + 2) : view.getUint16(offset + 2);
      offset += format === 1 ? 3 : 4;
      for (let i = 0; i <= left && gid < glyphCount; i += 1) cids[gid++] = first + i;
    }
  }
  return cids;
}

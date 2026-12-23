/**
 * Builds a .zip file in the browser, with no dependencies.
 *
 * Files are stored, not compressed: PDFs are already compressed, so deflating
 * them again would cost time for almost no saving. Names are UTF-8. There is
 * no zip64, so an archive holds fewer than 65,535 files and under 4 GB, far
 * more than a browser-made batch of PDFs reaches.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time, as zip headers record them (local time, 2-second steps). */
function dosDateTime(date: Date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

const UTF8_NAMES = 0x0800;
const MAX_ENTRIES = 0xffff;
const MAX_OFFSET = 0xffffffff;

type Entry = { name: Uint8Array; crc: number; size: number; offset: number };

export class ZipWriter {
  private readonly parts: BlobPart[] = [];
  private readonly entries: Entry[] = [];
  private readonly names = new Set<string>();
  private offset = 0;
  private readonly stamp = dosDateTime(new Date());

  get size() {
    return this.entries.length;
  }

  /** Adds a file. Names must be unique within the archive. */
  add(name: string, data: Uint8Array) {
    if (this.names.has(name)) throw new Error(`The archive already has a file named ${name}.`);
    if (this.entries.length >= MAX_ENTRIES) throw new Error("The archive has too many files.");
    const encodedName = new TextEncoder().encode(name);
    const header = new Uint8Array(30 + encodedName.length);
    const view = new DataView(header.buffer);
    const crc = crc32(data);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true); // version needed to extract
    view.setUint16(6, UTF8_NAMES, true);
    view.setUint16(8, 0, true); // stored
    view.setUint16(10, this.stamp.time, true);
    view.setUint16(12, this.stamp.date, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, encodedName.length, true);
    view.setUint16(28, 0, true);
    header.set(encodedName, 30);

    if (this.offset + header.length + data.length > MAX_OFFSET) {
      throw new Error("The archive is too large.");
    }
    this.entries.push({ name: encodedName, crc, size: data.length, offset: this.offset });
    this.names.add(name);
    // A Blob lets the browser keep the bytes out of the page's memory.
    this.parts.push(header, new Blob([data as BlobPart]));
    this.offset += header.length + data.length;
  }

  /** The finished archive. The writer can still be added to afterwards. */
  toBlob(): Blob {
    const directory: Uint8Array[] = [];
    let directorySize = 0;
    for (const entry of this.entries) {
      const record = new Uint8Array(46 + entry.name.length);
      const view = new DataView(record.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true); // version made by
      view.setUint16(6, 20, true); // version needed to extract
      view.setUint16(8, UTF8_NAMES, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, this.stamp.time, true);
      view.setUint16(14, this.stamp.date, true);
      view.setUint32(16, entry.crc, true);
      view.setUint32(20, entry.size, true);
      view.setUint32(24, entry.size, true);
      view.setUint16(28, entry.name.length, true);
      // Extra field, comment, disk number, internal and external attributes: all zero.
      view.setUint32(42, entry.offset, true);
      record.set(entry.name, 46);
      directory.push(record);
      directorySize += record.length;
    }

    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, this.entries.length, true);
    view.setUint16(10, this.entries.length, true);
    view.setUint32(12, directorySize, true);
    view.setUint32(16, this.offset, true);

    return new Blob([...this.parts, ...(directory as BlobPart[]), end], { type: "application/zip" });
  }
}

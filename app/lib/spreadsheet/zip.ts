import { SpreadsheetImportError } from "./types";

/** Guards against zip bombs: no single entry may inflate past this. */
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

export type ZipArchive = {
  has(name: string): boolean;
  /** Entry names, in the order the archive lists them. */
  names(): string[];
  readBytes(name: string): Promise<Uint8Array | null>;
  readText(name: string): Promise<string | null>;
};

type Entry = { method: number; compressedSize: number; localOffset: number };

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_ENTRY_BYTES) {
      await reader.cancel();
      throw new SpreadsheetImportError("This file expands to an unreasonable size and was not opened.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Minimal read-only zip reader (stored + deflate, no zip64, no encryption). */
export function openZip(buffer: ArrayBuffer): ZipArchive {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const notZip = () =>
    new SpreadsheetImportError(
      "This doesn't look like a valid .xlsx file. If it is an old .xls file or is password protected, save it as .xlsx or .csv first.",
    );

  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw notZip();

  const entryCount = view.getUint16(eocd + 10, true);
  const directoryOffset = view.getUint32(eocd + 16, true);
  if (entryCount === 0xffff || directoryOffset === 0xffffffff) {
    throw new SpreadsheetImportError("This file uses zip64 and is too large to import.");
  }

  const entries = new Map<string, Entry>();
  const decoder = new TextDecoder();
  let p = directoryOffset;
  for (let i = 0; i < entryCount; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) throw notZip();
    const flags = view.getUint16(p + 8, true);
    if (flags & 1) {
      throw new SpreadsheetImportError("This file is encrypted. Remove the password and try again.");
    }
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      localOffset: view.getUint32(p + 42, true),
    });
    p += 46 + nameLength + extraLength + commentLength;
  }

  async function readBytes(name: string): Promise<Uint8Array | null> {
    const entry = entries.get(name);
    if (!entry) return null;
    const o = entry.localOffset;
    if (o + 30 > bytes.length || view.getUint32(o, true) !== 0x04034b50) throw notZip();
    const start = o + 30 + view.getUint16(o + 26, true) + view.getUint16(o + 28, true);
    const raw = bytes.subarray(start, start + entry.compressedSize);
    if (raw.length !== entry.compressedSize) throw notZip();
    if (entry.method === 0) return raw;
    if (entry.method === 8) return inflateRaw(raw);
    throw notZip();
  }

  return {
    has: (name) => entries.has(name),
    names: () => [...entries.keys()],
    readBytes,
    async readText(name) {
      const data = await readBytes(name);
      return data && decoder.decode(data);
    },
  };
}

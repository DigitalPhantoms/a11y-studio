/**
 * Images come from data URLs in the template (uploads are embedded; remote
 * URLs are rejected by validation). PNG and JPEG go into the PDF as they
 * are; WebP, GIF and rotated JPEGs are first converted to PNG, which in the
 * browser uses createImageBitmap + OffscreenCanvas inside the worker.
 */

export type ImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

export type ImageAsset = {
  src: string;
  mime: ImageMime;
  /** Intrinsic size in CSS px (one image pixel each, as browsers use). */
  width: number;
  height: number;
  /** Bytes to embed: a PNG or a JPEG. */
  embed: { kind: "png" | "jpeg"; bytes: Uint8Array };
};

/** Converts image bytes to PNG, applying EXIF orientation. */
export type ImageConverter = (bytes: Uint8Array, mime: ImageMime) => Promise<Uint8Array>;

const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z\d+/]+={0,2})$/i;

export function parseDataUrl(src: string): { mime: ImageMime; base64: string } | null {
  const match = DATA_URL.exec(src);
  if (!match) return null;
  return { mime: match[1].toLowerCase() as ImageMime, base64: match[2] };
}

/** Decoded size of base64 data without decoding it. */
export function base64ByteLength(base64: string) {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

export function decodeBase64(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class ImageDecodeError extends Error {
  constructor(message = "An image in the document could not be read. Upload it again as a PNG, JPEG, WebP or GIF file.") {
    super(message);
    this.name = "ImageDecodeError";
  }
}

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

/** Width, height and (for JPEG) EXIF orientation, read from the file header. */
export function imageInfo(bytes: Uint8Array, mime: ImageMime): { width: number; height: number; orientation: number } {
  if (mime === "image/png") {
    if (bytes.length < 24 || u32be(bytes, 12) !== 0x49484452) throw new ImageDecodeError();
    return { width: u32be(bytes, 16), height: u32be(bytes, 20), orientation: 1 };
  }
  if (mime === "image/gif") {
    if (bytes.length < 10 || String.fromCharCode(...bytes.subarray(0, 3)) !== "GIF") throw new ImageDecodeError();
    return { width: u16le(bytes, 6), height: u16le(bytes, 8), orientation: 1 };
  }
  if (mime === "image/webp") {
    const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
    if (bytes.length < 30 || tag(0) !== "RIFF" || tag(8) !== "WEBP") throw new ImageDecodeError();
    const chunk = tag(12);
    if (chunk === "VP8X") return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1, orientation: 1 };
    if (chunk === "VP8L") {
      const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, orientation: 1 };
    }
    if (chunk === "VP8 ") return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff, orientation: 1 };
    throw new ImageDecodeError();
  }
  // JPEG: walk the markers to the frame header, noting EXIF orientation.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new ImageDecodeError();
  let orientation = 1;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
      offset += marker === 0xff ? 1 : 2;
      continue;
    }
    const length = u16be(bytes, offset + 2);
    if (marker === 0xe1) orientation = exifOrientation(bytes, offset + 4, length - 2) ?? orientation;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      const height = u16be(bytes, offset + 5);
      const width = u16be(bytes, offset + 7);
      return orientation >= 5 && orientation <= 8
        ? { width: height, height: width, orientation }
        : { width, height, orientation };
    }
    offset += 2 + length;
  }
  throw new ImageDecodeError();
}

function exifOrientation(bytes: Uint8Array, start: number, length: number): number | undefined {
  if (String.fromCharCode(...bytes.subarray(start, start + 4)) !== "Exif") return undefined;
  const tiff = start + 6;
  const little = bytes[tiff] === 0x49;
  const read16 = (i: number) => (little ? u16le(bytes, i) : u16be(bytes, i));
  const read32 = (i: number) =>
    little ? (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0 : u32be(bytes, i);
  const ifd = tiff + read32(tiff + 4);
  if (ifd + 2 > start + length) return undefined;
  const entries = read16(ifd);
  for (let i = 0; i < entries; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > start + length) break;
    if (read16(entry) === 0x0112) return read16(entry + 8);
  }
  return undefined;
}

/** Decodes every distinct image source once. */
export async function loadImages(sources: Iterable<string>, convert: ImageConverter) {
  const assets = new Map<string, ImageAsset>();
  for (const src of new Set(sources)) {
    const parsed = parseDataUrl(src);
    if (!parsed) throw new ImageDecodeError();
    const bytes = decodeBase64(parsed.base64);
    const info = imageInfo(bytes, parsed.mime);
    if (!info.width || !info.height) throw new ImageDecodeError();
    const direct =
      parsed.mime === "image/png" || (parsed.mime === "image/jpeg" && info.orientation === 1);
    let embed: ImageAsset["embed"];
    if (direct) embed = { kind: parsed.mime === "image/png" ? "png" : "jpeg", bytes };
    else {
      try {
        embed = { kind: "png", bytes: await convert(bytes, parsed.mime) };
      } catch (error) {
        if (error instanceof ImageDecodeError) throw error;
        throw new ImageDecodeError();
      }
    }
    assets.set(src, { src, mime: parsed.mime, width: info.width, height: info.height, embed });
  }
  return assets;
}

/** The converter used in the browser worker. */
export const browserImageConverter: ImageConverter = async (bytes, mime) => {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") {
    throw new ImageDecodeError("This browser cannot convert WebP or GIF images for the PDF. Upload a PNG or JPEG instead.");
  }
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }), {
    imageOrientation: "from-image",
  });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  if (!context) throw new ImageDecodeError();
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
};

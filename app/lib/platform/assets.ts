/**
 * Moves images between records and the asset store.
 *
 * In the browser, images stay data URLs inside templates and documents, as in
 * local mode, so the editor, the preview and the PDF engine need no change.
 * On the way to the server each image data URL is uploaded once, by its
 * SHA-256, and replaced with `a11y-asset:sha256-<hex>`; on the way back the
 * reference is swapped for the data URL again.
 */
import type { AssetStore } from "./types";

export const ASSET_PREFIX = "a11y-asset:";
const IMAGE_DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/;
const ASSET_REF = /^a11y-asset:(sha256-[0-9a-f]{64})$/;

type Walk = (value: string) => string | Promise<string>;

/** Calls `visit` on every string in a JSON value and builds a copy with the results. */
async function mapStrings(value: unknown, visit: Walk): Promise<unknown> {
  if (typeof value === "string") return visit(value);
  if (Array.isArray(value)) return Promise.all(value.map((item) => mapStrings(item, visit)));
  if (typeof value === "object" && value !== null) {
    const entries = await Promise.all(
      Object.entries(value).map(async ([key, item]) => [key, await mapStrings(item, visit)] as const),
    );
    return Object.fromEntries(entries);
  }
  return value;
}

function decodeBase64(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function blobToDataUrl(blob: Blob) {
  const type = blob.type.split(";")[0].trim().toLowerCase();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return `data:${type};base64,${btoa(binary)}`;
}

/**
 * Remembers which hashes this tab has uploaded or downloaded, so each image
 * crosses the network once.
 */
export class AssetCodec {
  private uploaded = new Set<string>();
  private downloaded = new Map<string, Promise<string>>();

  constructor(private readonly store: AssetStore) {}

  /** Forgets every image, for when the server's copies were deleted: they are uploaded again if used again. */
  forget() {
    this.uploaded.clear();
    this.downloaded.clear();
  }

  /** A copy of `data` with image data URLs uploaded and replaced by references. */
  extract(data: unknown) {
    return mapStrings(data, async (value) => {
      const match = IMAGE_DATA_URL.exec(value);
      if (!match) return value;
      const bytes = decodeBase64(match[2]);
      const hash = `sha256-${await sha256Hex(bytes)}`;
      if (!this.uploaded.has(hash)) {
        await this.store.put(hash, new Blob([bytes], { type: match[1] }));
        this.uploaded.add(hash);
      }
      // This tab already has the data URL: keep it for the way back.
      if (!this.downloaded.has(hash)) this.downloaded.set(hash, Promise.resolve(value));
      return `${ASSET_PREFIX}${hash}`;
    });
  }

  /** A copy of `data` with asset references replaced by data URLs. */
  inline(data: unknown) {
    return mapStrings(data, (value) => {
      const match = ASSET_REF.exec(value);
      if (!match) return value;
      const hash = match[1];
      let pending = this.downloaded.get(hash);
      if (!pending) {
        pending = this.store.get(hash).then(async (blob) => {
          const url = await blobToDataUrl(blob);
          if (!IMAGE_DATA_URL.test(url)) throw new Error(`Asset ${hash} is not a supported image.`);
          this.uploaded.add(hash);
          return url;
        });
        // A failed download is retried on the next sync.
        pending.catch(() => this.downloaded.delete(hash));
        this.downloaded.set(hash, pending);
      }
      return pending;
    });
  }
}

/** Keeps data URLs as they are: for remote stores that hold whole records. */
export const inlineAssets = {
  extract: async (data: unknown) => data,
  inline: async (data: unknown) => data,
};

/**
 * Images as files in a folder: BLOB_DIR/<user hash>/<asset hash>. Point it at
 * a mounted volume (Docker, Kubernetes, NFS) to keep images outside the
 * database.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { BlobRepository } from "../types.ts";

const ASSET_HASH = /^sha256-[0-9a-f]{64}$/;

export function createFsBlobs(directory: string): BlobRepository {
  const root = resolve(directory);
  // User ids come from the identity provider: hash them so they are always safe folder names.
  const userDir = (userId: string) => join(root, createHash("sha256").update(userId).digest("hex"));
  const path = (userId: string, hash: string) => {
    if (!ASSET_HASH.test(hash)) throw new Error("Invalid asset hash.");
    return join(userDir(userId), hash);
  };

  return {
    async put(userId, hash, blob) {
      const target = path(userId, hash);
      await mkdir(userDir(userId), { recursive: true });
      const meta = JSON.stringify({ contentType: blob.contentType });
      // Write to a temporary name and rename, so a reader never sees half a file.
      const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temporary, blob.bytes);
      await writeFile(`${target}.json`, meta);
      await rename(temporary, target);
    },
    async get(userId, hash) {
      const target = path(userId, hash);
      try {
        const [bytes, meta] = await Promise.all([readFile(target), readFile(`${target}.json`, "utf8")]);
        const { contentType } = JSON.parse(meta) as { contentType: string };
        return { contentType, bytes: new Uint8Array(bytes) };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async removeAll(userId) {
      await rm(userDir(userId), { recursive: true, force: true });
    },
    async usage(userId) {
      let names: string[];
      try {
        names = await readdir(userDir(userId));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return { bytes: 0 };
        throw error;
      }
      let bytes = 0;
      for (const name of names) {
        if (!ASSET_HASH.test(name)) continue; // Skip the .json and .tmp files.
        bytes += (await stat(join(userDir(userId), name))).size;
      }
      return { bytes };
    },
    async close() {},
  };
}

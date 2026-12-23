/** Reads engine assets from disk, for unit tests that run the engine in Node. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AssetSource } from "../../app/lib/pdf-engine/assets";

const root = path.join(__dirname, "..", "..");

export const nodeAssets: AssetSource = {
  async loadFont(file) {
    return new Uint8Array(await readFile(path.join(root, "public", "pdf-fonts", file)));
  },
  async loadWasm(file) {
    return new Uint8Array(await readFile(path.join(root, "public", "pdf-engine", file)));
  },
};

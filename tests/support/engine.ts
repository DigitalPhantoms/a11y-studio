/** Runs the browser PDF engine in Node for unit tests. */
import { PdfEngine } from "../../app/lib/pdf-engine";
import type { ImageConverter } from "../../app/lib/pdf-engine/images";
import { fillTemplate } from "../../app/lib/template-output";
import type { Template } from "../../app/types/template";
import { nodeAssets } from "./node-assets";

/**
 * Node has no image decoder for WebP or GIF. Layout only needs their size
 * (read from the file header), so tests embed a 1x1 PNG in their place; the
 * browser tests cover real conversion.
 */
const ONE_PIXEL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const stubConverter: ImageConverter = async () => Uint8Array.from(Buffer.from(ONE_PIXEL_PNG, "base64"));

let engine: PdfEngine | undefined;

export function nodeEngine() {
  engine ??= new PdfEngine({ assets: nodeAssets, convertImage: stubConverter });
  return engine;
}

export async function generateInNode(
  template: Template,
  options: { values?: Record<string, string>; preview?: boolean } = {},
) {
  const filled = options.values ? fillTemplate(template, options.values) : template;
  return nodeEngine().generate(filled, { preview: options.preview ?? false });
}

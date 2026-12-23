/**
 * The PDF engine's Web Worker. Documents are laid out and written here, off
 * the main thread, and never leave the browser. Jobs run one at a time;
 * a job cancelled before it starts is skipped.
 */
import { AssetLoadError, BrowserAssetSource } from "./assets";
import { browserImageConverter, ImageDecodeError, type ImageConverter } from "./images";
import { PdfEngine, PdfValidationError } from "./index";
import type { PdfJobRequest, PdfJobResponse } from "./protocol";

type WorkerScope = {
  location: { origin: string };
  onmessage: ((event: MessageEvent<PdfJobRequest>) => void) | null;
  postMessage(message: PdfJobResponse, transfer?: Transferable[]): void;
};

const scope = globalThis as unknown as WorkerScope;

/** Conversions the page is doing for this worker, by request id. */
const conversions = new Map<number, { resolve(bytes: Uint8Array): void; reject(error: Error): void }>();
let nextConversionId = 1;

/**
 * Converts WebP and GIF images to PNG here when the worker has an
 * OffscreenCanvas, and otherwise asks the page, which has an ordinary canvas
 * (Safari before 16.4 has no OffscreenCanvas).
 */
const convertImage: ImageConverter = (bytes, mime) => {
  if (typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap === "function") {
    return browserImageConverter(bytes, mime);
  }
  const requestId = nextConversionId++;
  return new Promise<Uint8Array>((resolve, reject) => {
    conversions.set(requestId, { resolve, reject });
    scope.postMessage({ type: "convert-image", requestId, bytes, mime });
  });
};

const engine = new PdfEngine({
  assets: new BrowserAssetSource(`${scope.location.origin}/`),
  convertImage,
});

const queue: Array<Extract<PdfJobRequest, { type: "generate" }>> = [];
let running = false;

async function drain() {
  if (running) return;
  running = true;
  while (queue.length > 0) {
    const job = queue.shift()!;
    scope.postMessage(...(await run(job)));
  }
  running = false;
}

async function run(job: Extract<PdfJobRequest, { type: "generate" }>): Promise<[PdfJobResponse, Transferable[]?]> {
  try {
    const { bytes, pageCount } = await engine.generate(job.template, { preview: job.preview });
    return [{ type: "done", id: job.id, bytes, pageCount }, [bytes.buffer]];
  } catch (error) {
    if (error instanceof PdfValidationError) return [{ type: "invalid", id: job.id, issues: error.issues }];
    console.error("Tagged PDF generation failed.", error);
    const detail = error instanceof Error ? error.message : String(error);
    const reason = error instanceof AssetLoadError || containsAssetError(error) ? "assets" : "generation";
    return [{ type: "failed", id: job.id, reason, detail }];
  }
}

function containsAssetError(error: unknown): boolean {
  return error instanceof Error && (error instanceof AssetLoadError || containsAssetError(error.cause));
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === "image-converted") {
    const conversion = conversions.get(message.requestId);
    conversions.delete(message.requestId);
    if (message.bytes) conversion?.resolve(message.bytes);
    else conversion?.reject(new ImageDecodeError(message.error));
    return;
  }
  if (message.type === "cancel") {
    const index = queue.findIndex((job) => job.id === message.id);
    if (index !== -1) queue.splice(index, 1);
    return;
  }
  queue.push(message);
  void drain();
};
scope.postMessage({ type: "ready" });

/**
 * Generates PDFs in the browser through the engine's Web Worker. Document
 * content is posted to the worker only; nothing is sent to a server.
 */
import type { Template } from "../../types/template";
import { isTemplate } from "../template-validation";
import type { PdfJobRequest, PdfJobResponse } from "./protocol";

export const PDF_GENERATION_FAILED =
  "The tagged PDF could not be generated. Try again or review the document content.";
export const PDF_ENGINE_UNAVAILABLE =
  "The PDF engine could not load its fonts. Check your connection and try again.";
export const PDF_INVALID_TEMPLATE = "The document does not contain a valid document template.";

/** The document has issues to fix before a PDF can be made (same list the old API returned). */
export class PdfIssuesError extends Error {
  constructor(public readonly issues: string[]) {
    super(issues.join(" "));
    this.name = "PdfIssuesError";
  }
}

export type GeneratedPdfFile = { blob: Blob; pageCount: number };

type Pending = {
  resolve(value: GeneratedPdfFile): void;
  reject(error: Error): void;
};

let worker: Worker | undefined;
/** Messages waiting for the worker to say it is listening. */
let outbox: PdfJobRequest[] | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

function failAll(error: Error) {
  for (const job of pending.values()) job.reject(error);
  pending.clear();
}

/**
 * Converts a WebP or GIF image to PNG on an ordinary canvas, for a worker
 * that has no OffscreenCanvas (Safari before 16.4). The image is read from a
 * blob: URL, so it stays in the browser. Draws the first frame of a GIF, and
 * applies the image's orientation as browsers do for <img>.
 */
async function convertImageOnPage(bytes: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D canvas.");
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("The canvas could not make a PNG.");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

function answerImageConversion(target: Worker, requestId: number, bytes: Uint8Array, mime: string) {
  convertImageOnPage(bytes, mime).then(
    (png) => target.postMessage({ type: "image-converted", requestId, bytes: png } satisfies PdfJobRequest, [png.buffer]),
    (error: unknown) => {
      console.error("An image could not be converted for the PDF.", error);
      target.postMessage({
        type: "image-converted",
        requestId,
        error: "This browser could not convert a WebP or GIF image for the PDF. Upload a PNG or JPEG instead.",
      } satisfies PdfJobRequest);
    },
  );
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "pdf-engine" });
  outbox = [];
  worker.onmessage = (event: MessageEvent<PdfJobResponse>) => {
    const message = event.data;
    if (message.type === "ready") {
      for (const queued of outbox ?? []) worker?.postMessage(queued);
      outbox = undefined;
      return;
    }
    if (message.type === "convert-image") {
      if (worker) answerImageConversion(worker, message.requestId, message.bytes, message.mime);
      return;
    }
    const job = pending.get(message.id);
    if (!job) return;
    pending.delete(message.id);
    if (message.type === "done") {
      job.resolve({ blob: new Blob([message.bytes as BlobPart], { type: "application/pdf" }), pageCount: message.pageCount });
    } else if (message.type === "invalid") {
      job.reject(new PdfIssuesError(message.issues));
    } else {
      job.reject(new Error(message.reason === "assets" ? PDF_ENGINE_UNAVAILABLE : PDF_GENERATION_FAILED));
    }
  };
  worker.onerror = (event) => {
    // The worker could not start or crashed: start a fresh one next time.
    console.error("The PDF engine worker failed.", event.message);
    worker?.terminate();
    worker = undefined;
    outbox = undefined;
    failAll(new Error(PDF_GENERATION_FAILED));
  };
  return worker;
}

function post(message: PdfJobRequest) {
  const target = getWorker();
  if (outbox) outbox.push(message);
  else target.postMessage(message);
}

/**
 * Generates a tagged PDF (or, with `preview`, the preview PDF without
 * fillable fields). Rejects with PdfIssuesError for document issues, or an
 * Error whose message can be shown to the user.
 */
export function generatePdf(
  template: Template,
  options: { preview: boolean; signal?: AbortSignal },
): Promise<GeneratedPdfFile> {
  if (!isTemplate(template)) return Promise.reject(new Error(PDF_INVALID_TEMPLATE));
  const { signal } = options;
  if (signal?.aborted) return Promise.reject(signal.reason);
  const id = nextId++;
  return new Promise<GeneratedPdfFile>((resolve, reject) => {
    const onAbort = () => {
      pending.delete(id);
      if (worker) post({ type: "cancel", id });
      reject(signal!.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    pending.set(id, {
      resolve: (value) => {
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      },
      reject: (error) => {
        signal?.removeEventListener("abort", onAbort);
        reject(error);
      },
    });
    try {
      post({ type: "generate", id, template, preview: options.preview });
    } catch (error) {
      pending.delete(id);
      console.error("The PDF engine worker could not start.", error);
      reject(new Error(PDF_GENERATION_FAILED));
    }
  });
}

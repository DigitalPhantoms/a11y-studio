/**
 * Produces a fixture's PDF the way the app does: with the app's own PDF
 * engine worker, running in the browser. Kept in one place so the structure
 * tests do not depend on how the engine is reached.
 *
 * The helper opens the preview (which starts the engine worker), then hands
 * jobs to that same worker through its message handler, using the worker
 * protocol in app/lib/pdf-engine/protocol.ts.
 */
import type { Page, Worker } from "@playwright/test";
import type { Template } from "../../../app/types/template";
import type { PdfJobRequest, PdfJobResponse } from "../../../app/lib/pdf-engine/protocol";
import { minimalDocument } from "../../fixtures/documents";
import { seedBuilderDraft } from "./storage";
import { waitForPreview } from "./preview";

const engines = new WeakMap<Page, Promise<Worker>>();

const isEngineWorker = (worker: Worker) => !worker.url().includes("pdf.worker");

/** Opens the preview so the app starts its PDF engine worker, and returns that worker. */
export function engineWorker(page: Page): Promise<Worker> {
  let engine = engines.get(page);
  if (!engine) {
    engine = (async () => {
      const started = page.waitForEvent("worker", { predicate: isEngineWorker, timeout: 60_000 });
      await seedBuilderDraft(page, minimalDocument);
      await page.goto("/preview");
      const worker = await started;
      await waitForPreview(page);
      return worker;
    })();
    engines.set(page, engine);
  }
  return engine;
}

let nextId = -1;

export async function generatePdf(page: Page, template: Template, mode: "download" | "preview" = "download"): Promise<Buffer> {
  const worker = await engineWorker(page);
  const request: PdfJobRequest = { type: "generate", id: nextId--, template, preview: mode === "preview" };
  const result = await worker.evaluate(
    (job) =>
      new Promise<{ ok: true; base64: string } | { ok: false; message: string }>((resolve) => {
        type Scope = {
          postMessage(message: PdfJobResponse, transfer?: Transferable[]): void;
          onmessage: ((event: { data: PdfJobRequest }) => void) | null;
        };
        const scope = globalThis as unknown as Scope;
        const post = scope.postMessage;
        scope.postMessage = function (message, transfer) {
          // Image conversions go to the page, which answers the worker itself.
          if (message.type === "ready" || message.type === "convert-image" || message.id !== job.id) {
            return post.call(scope, message, transfer);
          }
          scope.postMessage = post;
          if (message.type !== "done") {
            resolve({ ok: false, message: JSON.stringify(message) });
            return;
          }
          let binary = "";
          for (let i = 0; i < message.bytes.length; i += 0x8000) {
            binary += String.fromCharCode(...message.bytes.subarray(i, i + 0x8000));
          }
          resolve({ ok: true, base64: btoa(binary) });
        };
        scope.onmessage!({ data: job });
      }),
    request,
  );
  if (!result.ok) throw new Error(`PDF generation failed: ${result.message}`);
  return Buffer.from(result.base64, "base64");
}

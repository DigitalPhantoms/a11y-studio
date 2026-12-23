/** Messages between the app and the PDF engine worker. */
import type { Template } from "../../types/template";

export type PdfJobRequest =
  | { type: "generate"; id: number; template: Template; preview: boolean }
  | { type: "cancel"; id: number }
  /** The page's answer to "convert-image": PNG bytes, or why it failed. */
  | { type: "image-converted"; requestId: number; bytes?: Uint8Array; error?: string };

export type PdfJobResponse =
  /** Sent once the worker listens; messages posted earlier could be lost. */
  | { type: "ready" }
  | { type: "done"; id: number; bytes: Uint8Array; pageCount: number }
  | { type: "invalid"; id: number; issues: string[] }
  | { type: "failed"; id: number; reason: "assets" | "generation"; detail: string }
  /**
   * Asks the page to convert a WebP or GIF image to PNG. Sent only when the
   * worker has no OffscreenCanvas (Safari before 16.4), so the page draws it
   * on an ordinary canvas instead. The image never leaves the browser.
   */
  | { type: "convert-image"; requestId: number; bytes: Uint8Array; mime: string };

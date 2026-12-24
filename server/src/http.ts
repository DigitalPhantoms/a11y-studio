/** Small HTTP helpers shared by the routes. */
import type { IncomingMessage } from "node:http";

export class HttpError extends Error {
  status: number;
  /** A stable code clients can act on, such as "quota" or "not_member". */
  code?: string;
  /** Why this counts as a refused attempt in the activity log. Never sent to the caller. */
  denied?: string;
  constructor(status: number, message: string, code?: string, denied?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.denied = denied;
  }
}

export async function readBody(request: IncomingMessage, limit: number) {
  const declared = Number(request.headers["content-length"] ?? "NaN");
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, "Too large");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, "Too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export async function readJson(request: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  const body = await readBody(request, limit);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new HttpError(400, "Body must be a JSON object");
  return parsed as Record<string, unknown>;
}

/**
 * The HTTP API (docs/api/openapi.yaml), on Node's own http module.
 *
 * - Every route except /healthz needs a bearer token; each user sees only
 *   their own records and images, and what others shared with them
 *   (./org/routes.ts, when A11Y_ORG=on).
 * - Per-user limits (A11Y_DEFAULT_MAX_*, or set by organization admins) are
 *   checked before a record or image is stored.
 * - CORS allows only the configured app origins, with no cookies.
 * - Bodies are size-limited and validated; images are checked against their
 *   hash and their file signature.
 * - Logs carry the method, the route pattern, the status and the time taken:
 *   never tokens, record ids, or content.
 */
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpError, readBody } from "./http.ts";
import { createOrgFeatures, type OrgSettings } from "./org/routes.ts";
import type { Limit, OrgRepository } from "./org/types.ts";
import { RECORD_KINDS, type BlobRepository, type Identity, type RecordKind, type RecordRepository, type StoredRecord, type TokenVerifier } from "./types.ts";

export type AppOptions = {
  records: RecordRepository;
  blobs: BlobRepository;
  verifier: TokenVerifier;
  /** Origins of the A11y Studio app allowed to call the API, such as https://docs.example.org. */
  allowedOrigins: string[];
  maxRecordBytes?: number;
  maxAssetBytes?: number;
  /** The organization tables; null or absent when organizations are off. */
  org?: OrgRepository | null;
  orgSettings?: OrgSettings;
  /** Per-user limits where none is set in the organization. Null: no limit. */
  limitDefaults?: Limit;
  /** For tests: how long the activity log counts repeats of one event together. */
  activityWindowMs?: number;
  log?: (line: string) => void;
};

const ORG_OFF: OrgSettings = { enabled: false, name: "Organization", admins: [], adminGroups: [], join: "invite", joinDomains: [] };

const IMAGE_TYPES: Record<string, (bytes: Uint8Array) => boolean> = {
  "image/png": (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/gif": (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38,
  "image/webp": (b) =>
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
};

const ASSET_HASH = /^sha256-[0-9a-f]{64}$/;
const CURSOR = /^\d{0,19}$/;
// Ids the app makes are short and printable; refuse control characters and very long ids.
const RECORD_ID = /^[^\u0000-\u001f\u007f]{1,200}$/;

function isKind(value: string): value is RecordKind {
  return (RECORD_KINDS as readonly string[]).includes(value);
}

function recordJson(record: StoredRecord) {
  return {
    kind: record.kind,
    id: record.id,
    version: record.version,
    updatedAt: record.updatedAt,
    ...(record.deleted ? { deleted: true } : { data: JSON.parse(record.data ?? "null") as unknown }),
  };
}

export function createApp(options: AppOptions) {
  const maxRecordBytes = options.maxRecordBytes ?? 5 * 1024 * 1024;
  const maxAssetBytes = options.maxAssetBytes ?? 2 * 1024 * 1024;
  const allowed = new Set(options.allowedOrigins);
  const log = options.log ?? ((line: string) => console.log(line));
  const features = createOrgFeatures({
    org: options.org ?? null,
    records: options.records,
    blobs: options.blobs,
    settings: options.orgSettings ?? ORG_OFF,
    defaults: options.limitDefaults ?? { maxBytes: null, maxRecords: null },
    onLogError: (error) => log(`error activity log: ${error instanceof Error ? `${error.name}: ${error.message}` : "unknown"}`),
    activityWindowMs: options.activityWindowMs,
  });

  function quotaError(what: string) {
    return new HttpError(413, `${what} Ask an admin for more space, or remove items you no longer need.`, "quota");
  }

  /** Throws if writing `addedBytes` more (and maybe one more record) would pass the user's limit. */
  async function checkQuota(user: Identity, access: Awaited<ReturnType<typeof features.requireMember>>, addedBytes: number, newRecord: boolean) {
    const limit = await features.limitFor(user, access);
    if (limit.maxBytes === null && limit.maxRecords === null) return;
    const usage = await features.usageOf(user.userId);
    if (newRecord && limit.maxRecords !== null && usage.records + 1 > limit.maxRecords) {
      throw quotaError(`You've reached your limit of ${limit.maxRecords} saved items.`);
    }
    if (addedBytes > 0 && limit.maxBytes !== null && usage.bytes + addedBytes > limit.maxBytes) {
      throw quotaError("You've reached your storage limit.");
    }
  }

  function send(response: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    response.writeHead(status, {
      ...(payload ? { "Content-Type": "application/json; charset=utf-8", "Content-Length": String(payload.length) } : {}),
      ...headers,
    });
    response.end(payload);
  }

  async function authenticate(request: IncomingMessage): Promise<Identity> {
    const header = request.headers.authorization ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    const identity = match ? await options.verifier.verify(match[1]) : null;
    if (!identity) {
      await features.onTokenRefused(match ? "invalid" : "missing");
      throw new HttpError(401, "Sign in required");
    }
    return identity;
  }

  async function route(request: IncomingMessage, response: ServerResponse, url: URL): Promise<string> {
    const method = request.method ?? "GET";
    let parts: string[];
    try {
      parts = url.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
    } catch {
      throw new HttpError(400, "Malformed path");
    }

    if (method === "GET" && url.pathname === "/healthz") {
      send(response, 200, { ok: true });
      return "/healthz";
    }

    if (parts[0] !== "v1") throw new HttpError(404, "Not found");
    const user = await authenticate(request);
    try {
      return await routeAs(user, request, response, url, method, parts);
    } catch (error) {
      if (error instanceof HttpError) await features.onRefused(user, method, parts, error);
      throw error;
    }
  }

  async function routeAs(user: Identity, request: IncomingMessage, response: ServerResponse, url: URL, method: string, parts: string[]): Promise<string> {
    await features.touch(user);

    // GET /v1/me
    if (parts.length === 2 && parts[1] === "me" && method === "GET") {
      await features.joinOnSignIn(user);
      send(response, 200, { userId: user.userId, name: user.name ?? null, email: user.email ?? null, ...(await features.describe(user)) });
      return "/v1/me";
    }

    // DELETE /v1/me/data (allowed outside the organization too: it is the user's own data)
    if (parts.length === 3 && parts[1] === "me" && parts[2] === "data" && method === "DELETE") {
      const removed = await features.usageOf(user.userId);
      await options.records.removeAll(user.userId);
      await options.blobs.removeAll(user.userId);
      await features.onAllDataRemoved(user.userId, removed);
      send(response, 204);
      return "/v1/me/data";
    }

    // /v1/org/... and /v1/shares/...
    const orgRoute = await features.route({ request, response, method, parts: parts.slice(1), url, user, send: (status, body) => send(response, status, body) });
    if (orgRoute) return orgRoute;

    // Everything below is the user's own work: in an organization, members only.
    const access = await features.requireMember(user);

    // GET /v1/records?since=&limit=
    if (parts.length === 2 && parts[1] === "records" && method === "GET") {
      const since = url.searchParams.get("since") ?? "";
      if (!CURSOR.test(since)) throw new HttpError(400, "Invalid cursor");
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 200) || 200, 1), 500);
      const page = await options.records.changes(user.userId, since, limit);
      send(response, 200, { records: page.records.map(recordJson), cursor: page.cursor, more: page.more });
      return "/v1/records";
    }

    // PUT | DELETE /v1/records/:kind/:id
    if (parts.length === 4 && parts[1] === "records") {
      const [, , kind, id] = parts;
      if (!isKind(kind)) throw new HttpError(400, "Unknown record kind");
      if (!RECORD_ID.test(id)) throw new HttpError(400, "Invalid record id");

      if (method === "PUT") {
        const body = await readBody(request, maxRecordBytes);
        let parsed: unknown;
        try {
          parsed = JSON.parse(body.toString("utf8"));
        } catch {
          throw new HttpError(400, "Body must be JSON");
        }
        if (typeof parsed !== "object" || parsed === null || !("data" in parsed)) throw new HttpError(400, "Missing data");
        const { data, baseVersion } = parsed as { data: unknown; baseVersion?: unknown };
        if (typeof data !== "object" || data === null || Array.isArray(data)) throw new HttpError(400, "data must be an object");
        if (baseVersion !== null && typeof baseVersion !== "string") throw new HttpError(400, "baseVersion must be a string or null");
        const json = JSON.stringify(data);
        const existing = await options.records.get(user.userId, kind, id);
        const live = existing && !existing.deleted ? existing : null;
        await checkQuota(user, access, json.length - (live?.data?.length ?? 0), !live);
        const outcome = await options.records.put(user.userId, kind, id, json, baseVersion);
        if (outcome.ok) await features.onRecordSaved(user.userId, kind, id, !live);
        if (outcome.ok) send(response, 200, { version: outcome.version, updatedAt: outcome.updatedAt });
        else send(response, 409, { error: "Version conflict", current: outcome.current ? recordJson(outcome.current) : null });
        return "/v1/records/:kind/:id";
      }
      if (method === "DELETE") {
        const baseVersion = url.searchParams.get("baseVersion");
        if (!baseVersion) throw new HttpError(400, "baseVersion is required");
        const outcome = await options.records.remove(user.userId, kind, id, baseVersion);
        if (outcome.ok) await features.onRecordRemoved(user.userId, kind, id);
        if (outcome.ok) send(response, 200, { version: outcome.version, updatedAt: outcome.updatedAt });
        else send(response, 409, { error: "Version conflict", current: outcome.current ? recordJson(outcome.current) : null });
        return "/v1/records/:kind/:id";
      }
    }

    // PUT | GET /v1/assets/:hash
    if (parts.length === 3 && parts[1] === "assets") {
      const hash = parts[2];
      if (!ASSET_HASH.test(hash)) throw new HttpError(400, "Invalid asset hash");
      if (method === "PUT") {
        const contentType = (request.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        // Own keys only: "constructor" or "__proto__" must not reach Object.prototype.
        const looksRight = Object.hasOwn(IMAGE_TYPES, contentType) ? IMAGE_TYPES[contentType] : undefined;
        if (!looksRight) throw new HttpError(415, "Only PNG, JPEG, WebP and GIF images");
        const bytes = new Uint8Array(await readBody(request, maxAssetBytes));
        if (!looksRight(bytes)) throw new HttpError(415, "The file is not the image type it claims to be");
        const actual = `sha256-${createHash("sha256").update(bytes).digest("hex")}`;
        if (actual !== hash) throw new HttpError(400, "The hash does not match the bytes");
        if (!(await options.blobs.get(user.userId, hash))) await checkQuota(user, access, bytes.length, false);
        await options.blobs.put(user.userId, hash, { contentType, bytes });
        send(response, 204);
        return "/v1/assets/:hash";
      }
      if (method === "GET") {
        const blob = await options.blobs.get(user.userId, hash);
        if (!blob) throw new HttpError(404, "Not found");
        response.writeHead(200, {
          "Content-Type": blob.contentType,
          "Content-Length": String(blob.bytes.length),
          // Same hash, same bytes; but private to this user.
          "Cache-Control": "private, max-age=31536000, immutable",
        });
        response.end(Buffer.from(blob.bytes));
        return "/v1/assets/:hash";
      }
    }

    throw new HttpError(404, "Not found");
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const started = Date.now();
    const origin = request.headers.origin;
    const corsHeaders: Record<string, string> = { Vary: "Origin" };
    if (origin && allowed.has(origin)) {
      corsHeaders["Access-Control-Allow-Origin"] = origin;
      corsHeaders["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
      corsHeaders["Access-Control-Allow-Methods"] = "GET, PUT, POST, PATCH, DELETE, OPTIONS";
      corsHeaders["Access-Control-Max-Age"] = "600";
    }
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");
    // No other site may embed replies as no-cors resources. CORS requests
    // from the app are not affected.
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    for (const [name, value] of Object.entries(corsHeaders)) response.setHeader(name, value);

    let routeName = "unknown";
    try {
      if (origin && !allowed.has(origin)) throw new HttpError(403, "Origin not allowed");
      if (request.method === "OPTIONS") {
        send(response, 204);
        routeName = "preflight";
      } else {
        const url = new URL(request.url ?? "/", "http://api.invalid");
        routeName = await route(request, response, url);
      }
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      // Messages from the storage layer, never request content or tokens.
      if (status === 500) log(`error ${error instanceof Error ? `${error.name}: ${error.message}` : "unknown"}`);
      if (!response.headersSent) {
        send(response, status, {
          error: error instanceof HttpError ? error.message : "Server error",
          ...(error instanceof HttpError && error.code ? { code: error.code } : {}),
        });
      }
      else response.destroy();
    }
    log(`${request.method} ${routeName} ${response.statusCode} ${Date.now() - started}ms`);
  }

  /** `flush` writes activity counts still waiting; call it before closing the database. */
  return Object.assign(handle, { flush: () => features.flushActivity() });
}

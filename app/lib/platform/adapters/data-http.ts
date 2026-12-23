/**
 * The HTTP data adapter: a RemoteStore and an AssetStore that speak the
 * contract in docs/api/openapi.yaml. The reference server in server/
 * implements it; so can any backend, in any language.
 *
 * Every request carries the signed-in user's access token as a bearer token
 * and no cookies. Responses are checked before use.
 */
import { isRecordKind } from "../codecs";
import {
  ApiError,
  AuthRequiredError,
  OfflineError,
  type AssetStore,
  type AuthProvider,
  type ChangesPage,
  type RecordKind,
  type RemoteRecord,
  type RemoteStore,
  type WriteResult,
} from "../types";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseRemoteRecord(value: unknown): RemoteRecord | null {
  if (
    !isObject(value) ||
    !isRecordKind(value.kind) ||
    typeof value.id !== "string" || value.id.length === 0 ||
    typeof value.version !== "string" ||
    typeof value.updatedAt !== "string"
  ) {
    return null;
  }
  const deleted = value.deleted === true;
  if (!deleted && !("data" in value)) return null;
  return {
    kind: value.kind,
    id: value.id,
    version: value.version,
    updatedAt: value.updatedAt,
    ...(deleted ? { deleted: true } : { data: value.data }),
  };
}

const ASSET_HASH = /^sha256-[0-9a-f]{64}$/;

/** Reasons the server explains in words meant for people; others get a generic message. */
const READABLE_CODES = new Set([
  "quota",
  "not_member",
  "forbidden",
  "not_synced",
  "unknown_user",
  "invite_invalid",
  "invite_email",
  "self_lockout",
  "has_children",
  "too_deep",
  "root",
  "gone",
]);

/** Requests to the API with the user's token, and the checks every reply gets. */
export function createApiClient(apiUrl: string, auth: AuthProvider) {
  async function request(path: string, init: RequestInit = {}) {
    const token = await auth.getAccessToken();
    if (!token) throw new AuthRequiredError();
    let response: Response;
    try {
      response = await fetch(`${apiUrl}${path}`, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
    } catch {
      throw new OfflineError();
    }
    if (response.status === 401) throw new AuthRequiredError();
    return response;
  }

  async function json(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new Error(`The server sent an unreadable reply (HTTP ${response.status}).`);
    }
  }

  async function fail(response: Response): Promise<never> {
    const body = await response.json().catch(() => null);
    const error = isObject(body) && typeof body.error === "string" ? body.error.slice(0, 300) : "";
    const code = isObject(body) && typeof body.code === "string" ? body.code : undefined;
    if (code && READABLE_CODES.has(code) && error) throw new ApiError(response.status, error, code);
    throw new ApiError(response.status, `The server refused the request (HTTP ${response.status})${error ? `: ${error}` : ""}.`, code);
  }

  return { request, json, fail };
}

export function createHttpStores(apiUrl: string, auth: AuthProvider) {
  const { request, json, fail } = createApiClient(apiUrl, auth);

  async function writeResult(response: Response): Promise<WriteResult> {
    if (response.status === 409) {
      const body = await json(response);
      return { ok: false, conflict: isObject(body) ? parseRemoteRecord(body.current) : null };
    }
    if (!response.ok) return fail(response);
    const body = await json(response);
    if (!isObject(body) || typeof body.version !== "string" || typeof body.updatedAt !== "string") {
      throw new Error("The server sent an unexpected reply to a save.");
    }
    return { ok: true, version: body.version, updatedAt: body.updatedAt };
  }

  const recordPath = (kind: RecordKind, id: string) =>
    `/v1/records/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`;

  const remote: RemoteStore = {
    kind: "http",
    async changes(cursor) {
      const query = cursor ? `?since=${encodeURIComponent(cursor)}` : "";
      const response = await request(`/v1/records${query}`);
      if (!response.ok) return fail(response);
      const body = await json(response);
      if (!isObject(body) || !Array.isArray(body.records) || typeof body.cursor !== "string") {
        throw new Error("The server sent an unexpected list of changes.");
      }
      const records = body.records.map(parseRemoteRecord);
      if (records.some((record) => record === null)) {
        throw new Error("The server sent a change the app does not understand.");
      }
      return { records: records as RemoteRecord[], cursor: body.cursor, more: body.more === true } satisfies ChangesPage;
    },
    async put(kind, id, data, baseVersion) {
      return writeResult(
        await request(recordPath(kind, id), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data, baseVersion }),
        }),
      );
    },
    async remove(kind, id, baseVersion) {
      return writeResult(
        await request(`${recordPath(kind, id)}?baseVersion=${encodeURIComponent(baseVersion)}`, { method: "DELETE" }),
      );
    },
    async removeAll() {
      const response = await request("/v1/me/data", { method: "DELETE" });
      if (!response.ok) await fail(response);
    },
  };

  const assets: AssetStore = {
    kind: "http",
    async put(hash, bytes) {
      if (!ASSET_HASH.test(hash)) throw new Error("Invalid asset hash.");
      const response = await request(`/v1/assets/${hash}`, {
        method: "PUT",
        headers: { "Content-Type": bytes.type || "application/octet-stream" },
        body: bytes,
      });
      if (!response.ok) await fail(response);
    },
    async get(hash) {
      if (!ASSET_HASH.test(hash)) throw new Error("Invalid asset hash.");
      const response = await request(`/v1/assets/${hash}`);
      if (!response.ok) return fail(response);
      return response.blob();
    },
  };

  return { remote, assets };
}

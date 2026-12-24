/**
 * The HTTP data adapter (control APP-17): what it sends to the sync API, and
 * that it refuses replies it doesn't understand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHttpStores, parseRemoteRecord } from "../../app/lib/platform/adapters/data-http";
import { ApiError, AuthRequiredError, OfflineError, type AuthProvider } from "../../app/lib/platform/types";

const API = "https://api.example.test/a11y";
const HASH = `sha256-${"a".repeat(64)}`;
const record = { kind: "template", id: "t", version: "1", updatedAt: "2026-01-01", data: { title: "T" } };
const auth = (token: string | null) => ({ getAccessToken: async () => token }) as unknown as AuthProvider;
const { remote, assets } = createHttpStores(API, auth("token-1"));

const fetchMock = vi.fn<typeof fetch>();
const reply = (body: unknown, status = 200) => fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
const sent = () => {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url, init: init!, headers: new Headers(init!.headers) };
};

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("requests", () => {
  it("carry the token in a header, and no cookies or referrer", async () => {
    reply({ records: [], cursor: "c1" });
    await remote.changes(undefined);
    expect(sent().url).toBe(`${API}/v1/records`);
    expect(sent().headers.get("authorization")).toBe("Bearer token-1");
    expect(sent().init).toMatchObject({ credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
  });

  it("are not sent without a token", async () => {
    await expect(createHttpStores(API, auth(null)).remote.changes(undefined)).rejects.toBeInstanceOf(AuthRequiredError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tell being signed out from being offline", async () => {
    reply({}, 401);
    await expect(remote.changes(undefined)).rejects.toBeInstanceOf(AuthRequiredError);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(remote.changes(undefined)).rejects.toBeInstanceOf(OfflineError);
  });
});

describe("changes", () => {
  it("asks for what is new since the cursor", async () => {
    reply({ records: [record], cursor: "c2", more: true });
    expect(await remote.changes("a b&c")).toEqual({ records: [record], cursor: "c2", more: true });
    expect(sent().url).toBe(`${API}/v1/records?since=a%20b%26c`);
    reply({ records: [], cursor: "c2", more: "yes" });
    expect(await remote.changes("c1")).toEqual({ records: [], cursor: "c2", more: false });
  });

  it("refuses a list it doesn't understand", async () => {
    for (const body of [null, [], { cursor: "c" }, { records: {}, cursor: "c" }, { records: [], cursor: 1 }]) {
      reply(body);
      await expect(remote.changes(undefined)).rejects.toThrow("unexpected list of changes");
    }
    reply({ records: [record, { ...record, kind: "secrets" }], cursor: "c" });
    await expect(remote.changes(undefined)).rejects.toThrow("does not understand");
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    await expect(remote.changes(undefined)).rejects.toThrow("unreadable reply (HTTP 200)");
  });
});

describe("saving and removing", () => {
  it("sends a record with the version it was based on", async () => {
    reply({ version: "2", updatedAt: "now" });
    expect(await remote.put("template", "a/b", { title: "T" }, "1")).toEqual({ ok: true, version: "2", updatedAt: "now" });
    expect(sent().url).toBe(`${API}/v1/records/template/a%2Fb`);
    expect(sent().init.method).toBe("PUT");
    expect(sent().headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(sent().init.body))).toEqual({ data: { title: "T" }, baseVersion: "1" });

    reply({ version: "3", updatedAt: "now" });
    await remote.remove("document", "d1", "2&x");
    expect(sent().url).toBe(`${API}/v1/records/document/d1?baseVersion=2%26x`);
    expect(sent().init.method).toBe("DELETE");
  });

  it("returns the server's version on a conflict", async () => {
    reply({ current: record }, 409);
    expect(await remote.put("template", "t", {}, "0")).toEqual({ ok: false, conflict: record });
    reply(null, 409);
    expect(await remote.put("template", "t", {}, "0")).toEqual({ ok: false, conflict: null });
  });

  it("refuses a reply without a version and time", async () => {
    for (const body of [null, { version: 2, updatedAt: "now" }, { version: "2" }]) {
      reply(body);
      await expect(remote.put("template", "t", {}, null)).rejects.toThrow("unexpected reply to a save");
    }
  });

  it("removes everything, and says so if the server refuses", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await remote.removeAll();
    expect(sent()).toMatchObject({ url: `${API}/v1/me/data`, init: { method: "DELETE" } });
    reply({}, 500);
    await expect(remote.removeAll()).rejects.toBeInstanceOf(ApiError);
  });
});

describe("refusals", () => {
  it.each([
    "quota", "not_member", "forbidden", "not_synced", "unknown_user", "invite_invalid", "invite_email", "self_lockout",
    "has_children", "too_deep", "root", "gone",
  ])("shows the server's own words for %s", async (code) => {
    reply({ error: "Words for people.", code }, 403);
    await expect(remote.changes(undefined)).rejects.toMatchObject({ name: "ApiError", status: 403, code, message: "Words for people." });
  });

  it("adds the status to anything else, and cuts long messages", async () => {
    reply({ error: "x".repeat(400), code: "odd" }, 500);
    await expect(remote.changes(undefined)).rejects.toMatchObject({
      status: 500, code: "odd", message: `The server refused the request (HTTP 500): ${"x".repeat(300)}.`,
    });
    for (const body of [null, { error: 5, code: 5 }, { code: "quota" }]) {
      reply(body, 503);
      await expect(remote.put("template", "t", {}, null)).rejects.toMatchObject({ message: "The server refused the request (HTTP 503)." });
    }
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 502 }));
    await expect(remote.changes(undefined)).rejects.toMatchObject({ status: 502, code: undefined });
  });
});

describe("images", () => {
  it("are stored and read by hash", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const png = new Blob(["png"], { type: "image/png" });
    await assets.put(HASH, png);
    expect(sent()).toMatchObject({ url: `${API}/v1/assets/${HASH}`, init: { method: "PUT", body: png } });
    expect(sent().headers.get("content-type")).toBe("image/png");
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await assets.put(HASH, new Blob(["?"]));
    expect(sent().headers.get("content-type")).toBe("application/octet-stream");

    fetchMock.mockResolvedValueOnce(new Response("png"));
    expect(await (await assets.get(HASH)).text()).toBe("png");
    expect(sent().url).toBe(`${API}/v1/assets/${HASH}`);
  });

  it("report a refusal", async () => {
    reply({ error: "Full.", code: "quota" }, 413);
    await expect(assets.put(HASH, new Blob(["x"]))).rejects.toMatchObject({ code: "quota" });
    reply({}, 404);
    await expect(assets.get(HASH)).rejects.toMatchObject({ status: 404 });
  });

  it("are never asked for by anything but a hash", async () => {
    for (const bad of ["", "../me", `x${HASH}`, `${HASH}0`, HASH.toUpperCase(), "sha256-a"]) {
      await expect(assets.get(bad)).rejects.toThrow("Invalid asset hash");
      await expect(assets.put(bad, new Blob(["x"]))).rejects.toThrow("Invalid asset hash");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("records", () => {
  it("need a known kind, an id, a version, a time, and data unless deleted", () => {
    expect(parseRemoteRecord(record)).toEqual(record);
    expect(parseRemoteRecord({ ...record, extra: 1 })).toEqual(record);
    const { data: _data, ...withoutData } = record;
    expect(parseRemoteRecord({ ...withoutData, deleted: true })).toEqual({ ...withoutData, deleted: true });
    expect(parseRemoteRecord(withoutData)).toBeNull();
    expect(parseRemoteRecord({ ...withoutData, deleted: "true" })).toBeNull();
    for (const bad of [{ id: "" }, { id: 1 }, { kind: "x" }, { version: 1 }, { updatedAt: 1 }]) {
      expect(parseRemoteRecord({ ...record, ...bad })).toBeNull();
    }
    for (const bad of [null, "x", [record]]) expect(parseRemoteRecord(bad)).toBeNull();
  });
});

/**
 * The HTTP API, end to end over a real socket: sign-in checks, CORS, the
 * record contract, image checks, and deleting a user's data.
 */
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { createApp } from "../src/app.ts";
import { createDevVerifier, createJwtVerifier, createUserinfoVerifier } from "../src/auth.ts";
import { readServerConfig } from "../src/config.ts";
import { createMemoryBlobs, createMemoryRecords } from "../src/repos/memory.ts";

const APP_ORIGIN = "https://studio.example.test";
let server: Server;
let base: string;
const logs: string[] = [];

beforeAll(async () => {
  const handle = createApp({
    records: createMemoryRecords(),
    blobs: createMemoryBlobs(),
    verifier: createDevVerifier(),
    allowedOrigins: [APP_ORIGIN],
    maxRecordBytes: 64 * 1024,
    log: (line) => logs.push(line),
  });
  server = createServer((request, response) => void handle(request, response));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const as = (user: string, init: RequestInit = {}) => ({
  ...init,
  headers: { Authorization: `Bearer dev:${user}`, Origin: APP_ORIGIN, ...init.headers },
});
const put = (user: string, path: string, body: unknown) =>
  fetch(`${base}${path}`, as(user, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

// The smallest valid PNG (1x1).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==", "base64");
const PNG_HASH = `sha256-${createHash("sha256").update(PNG).digest("hex")}`;

describe("API", () => {
  it("needs a valid token everywhere but /healthz", async () => {
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    expect((await fetch(`${base}/v1/records`)).status).toBe(401);
    expect((await fetch(`${base}/v1/records`, { headers: { Authorization: "Bearer nope" } })).status).toBe(401);
    const me = await fetch(`${base}/v1/me`, as("alice"));
    expect(await me.json()).toEqual({
      userId: "dev:alice",
      name: "alice",
      email: "alice@example.com",
      org: null,
      usage: { records: 0, bytes: 0 },
      limit: { maxBytes: null, maxRecords: null },
    });
  });

  it("allows only the configured app origin", async () => {
    const preflight = await fetch(`${base}/v1/records`, { method: "OPTIONS", headers: { Origin: APP_ORIGIN } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(APP_ORIGIN);
    expect(preflight.headers.get("access-control-allow-credentials")).toBeNull();
    const other = await fetch(`${base}/v1/me`, as("alice", { headers: { Origin: "https://evil.example" } }));
    expect(other.status).toBe(403);
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("sends its security headers on every reply", async () => {
    for (const response of [await fetch(`${base}/healthz`), await fetch(`${base}/v1/me`, as("alice")), await fetch(`${base}/v1/records`)]) {
      expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; frame-ancestors 'none'");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    }
  });

  it("saves records with versions, reports conflicts, and lists changes per user", async () => {
    const created = await put("alice", "/v1/records/template/t1", { data: { title: "One" }, baseVersion: null });
    expect(created.status).toBe(200);
    const { version } = (await created.json()) as { version: string };

    const stale = await put("alice", "/v1/records/template/t1", { data: { title: "x" }, baseVersion: null });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ current: { id: "t1", data: { title: "One" }, version } });

    const listed = await (await fetch(`${base}/v1/records`, as("alice"))).json();
    expect(listed).toMatchObject({ records: [{ kind: "template", id: "t1", data: { title: "One" } }], more: false });
    expect(((await (await fetch(`${base}/v1/records`, as("bob"))).json()) as { records: unknown[] }).records).toEqual([]);

    const removed = await fetch(`${base}/v1/records/template/t1?baseVersion=${version}`, as("alice", { method: "DELETE" }));
    expect(removed.status).toBe(200);
  });

  it("refuses bad input", async () => {
    expect((await put("alice", "/v1/records/secrets/x", { data: {}, baseVersion: null })).status).toBe(400);
    expect((await put("alice", "/v1/records/template/x", { data: "text", baseVersion: null })).status).toBe(400);
    expect((await put("alice", "/v1/records/template/x", { data: { big: "x".repeat(70 * 1024) }, baseVersion: null })).status).toBe(413);
    expect((await fetch(`${base}/v1/records?since=abc`, as("alice"))).status).toBe(400);
    expect((await fetch(`${base}/v1/records/template/%E0%A4%A`, as("alice", { method: "DELETE" }))).status).toBe(400);
  });

  it("stores images by hash, checks them, and serves them only to their owner", async () => {
    const upload = (hash: string, body: Uint8Array, type = "image/png") =>
      fetch(`${base}/v1/assets/${hash}`, as("alice", { method: "PUT", headers: { "Content-Type": type }, body }));
    expect((await upload(PNG_HASH, PNG)).status).toBe(204);
    expect((await upload(`sha256-${"0".repeat(64)}`, PNG)).status).toBe(400);
    expect((await upload(PNG_HASH, PNG, "image/svg+xml")).status).toBe(415);
    // Names on Object.prototype are not image types (CodeQL js/unvalidated-dynamic-method-call).
    for (const type of ["constructor", "__proto__", "hasOwnProperty", "toString"]) {
      expect((await upload(PNG_HASH, PNG, type)).status).toBe(415);
    }
    const fake = new TextEncoder().encode("<script>alert(1)</script>");
    expect((await upload(`sha256-${createHash("sha256").update(fake).digest("hex")}`, fake)).status).toBe(415);

    const mine = await fetch(`${base}/v1/assets/${PNG_HASH}`, as("alice"));
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await mine.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await fetch(`${base}/v1/assets/${PNG_HASH}`, as("bob"))).status).toBe(404);
  });

  it("deletes everything for one user", async () => {
    await put("carol", "/v1/records/document/d1", { data: { title: "Doc" }, baseVersion: null });
    expect((await fetch(`${base}/v1/me/data`, as("carol", { method: "DELETE" }))).status).toBe(204);
    const listed = (await (await fetch(`${base}/v1/records`, as("carol"))).json()) as { records: { deleted?: boolean; data?: unknown }[] };
    expect(listed.records).toEqual([expect.objectContaining({ deleted: true })]);
    expect(listed.records[0].data).toBeUndefined();
  });

  it("logs routes and statuses, never tokens or ids", () => {
    const text = logs.join("\n");
    expect(text).toContain("PUT /v1/records/:kind/:id 200");
    expect(text).not.toContain("dev:alice");
    expect(text).not.toContain("t1");
  });
});

describe("OIDC token check", () => {
  it("accepts a token signed by the issuer's key and refuses others", async () => {
    const issuer = "https://idp.example.test";
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
    const verifier = createJwtVerifier({ issuer, audience: "a11y-api", keys: createLocalJWKSet({ keys: [jwk] }) });
    const sign = (claims: Record<string, unknown>, key = privateKey) =>
      new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuedAt().setExpirationTime("5m").sign(key);

    expect(await verifier.verify(await sign({ sub: "user-1", iss: issuer, aud: "a11y-api", name: "Ada" }))).toEqual({
      userId: "user-1",
      name: "Ada",
      email: undefined,
      emailVerified: false,
      groups: undefined,
    });
    // Verified email and groups, for adding people by email and naming admins by group.
    expect(
      await verifier.verify(
        await sign({ sub: "user-2", iss: issuer, aud: "a11y-api", email: "ada@example.test", email_verified: true, groups: ["a11y-admins", 7] }),
      ),
    ).toMatchObject({ email: "ada@example.test", emailVerified: true, groups: ["a11y-admins"] });
    const custom = createJwtVerifier({ issuer, audience: "a11y-api", groupsClaim: "roles", keys: createLocalJWKSet({ keys: [jwk] }) });
    expect(await custom.verify(await sign({ sub: "user-3", iss: issuer, aud: "a11y-api", roles: "editors a11y-admins" }))).toMatchObject({
      groups: ["editors", "a11y-admins"],
    });
    expect(await verifier.verify(await sign({ sub: "user-1", iss: "https://other.test", aud: "a11y-api" }))).toBeNull();
    expect(await verifier.verify(await sign({ sub: "user-1", iss: issuer, aud: "someone-else" }))).toBeNull();
    const stranger = await generateKeyPair("RS256");
    expect(await verifier.verify(await sign({ sub: "user-1", iss: issuer, aud: "a11y-api" }, stranger.privateKey))).toBeNull();
    const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: "x", iss: issuer, aud: "a11y-api" })).toString("base64url")}.`;
    expect(await verifier.verify(unsigned)).toBeNull();
  });

  it("accepts an issuer that ends in a slash (Auth0, Authentik), however it is configured", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] });
    const sign = (iss: string) =>
      new SignJWT({ sub: "user-1", iss, aud: "a11y-api" }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setExpirationTime("5m").sign(privateKey);
    for (const configured of ["https://tenant.example.test/", "https://tenant.example.test"]) {
      const { auth } = readServerConfig({ OIDC_ISSUER: configured, OIDC_AUDIENCE: "a11y-api", A11Y_ALLOWED_ORIGINS: APP_ORIGIN });
      if (auth.kind !== "oidc") throw new Error("expected oidc");
      const verifier = createJwtVerifier({ ...auth, keys });
      expect(await verifier.verify(await sign("https://tenant.example.test/"))).toMatchObject({ userId: "user-1" });
      expect(await verifier.verify(await sign("https://tenant.example.test"))).toMatchObject({ userId: "user-1" });
      expect(await verifier.verify(await sign("https://tenant.example.test/other"))).toBeNull();
    }
  });

  it("refuses an opaque Google token issued to another app, or for someone else", async () => {
    const { auth } = readServerConfig({
      OIDC_ISSUER: "https://accounts.google.com",
      OIDC_TOKEN_CHECK: "userinfo",
      OIDC_AUDIENCE: "our-client-id",
      A11Y_ALLOWED_ORIGINS: APP_ORIGIN,
    });
    if (auth.kind !== "oidc") throw new Error("expected oidc");
    const tokenInfo: Record<string, unknown> = {
      ours: { aud: "our-client-id", sub: "user-1" },
      "another-app": { aud: "another-client-id", sub: "user-1" },
      "another-person": { aud: "our-client-id", sub: "user-2" },
      "no-audience": { sub: "user-1" },
    };
    const urls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/.well-known/openid-configuration")) return Response.json({ userinfo_endpoint: "https://google.example.test/userinfo" });
      const token = (new Headers(init?.headers).get("authorization") ?? "").replace("Bearer ", "");
      if (url === "https://google.example.test/userinfo") return Response.json({ sub: "user-1", email: "ada@example.test", email_verified: true });
      return token in tokenInfo ? Response.json(tokenInfo[token]) : new Response("{}", { status: 400 });
    }) as typeof fetch;
    const verifier = createUserinfoVerifier({ ...auth, fetchImpl });
    expect(await verifier.verify("ours")).toMatchObject({ userId: "user-1", emailVerified: true });
    for (const token of ["another-app", "another-person", "no-audience", "unknown"]) expect(await verifier.verify(token)).toBeNull();
    // The token travels in a header, never in a URL that could be logged.
    for (const url of urls) expect(url).not.toMatch(/another-app|ours|access_token/);
  });
});

describe("server config", () => {
  it("refuses dev sign-in in production and needs the app origin", () => {
    expect(() => readServerConfig({ NODE_ENV: "production", A11Y_AUTH: "dev", A11Y_ALLOWED_ORIGINS: APP_ORIGIN })).toThrow(/refused/);
    expect(() => readServerConfig({ A11Y_AUTH: "dev" })).toThrow(/A11Y_ALLOWED_ORIGINS/);
    expect(readServerConfig({ A11Y_AUTH: "dev", A11Y_ALLOWED_ORIGINS: `${APP_ORIGIN}/` }).allowedOrigins).toEqual([APP_ORIGIN]);
  });

  it("never ignores the audience with OIDC_TOKEN_CHECK=userinfo", () => {
    const env = { OIDC_TOKEN_CHECK: "userinfo", A11Y_ALLOWED_ORIGINS: APP_ORIGIN };
    // Anyone can register an app with Google, so its tokens must be tied to this one.
    expect(() => readServerConfig({ ...env, OIDC_ISSUER: "https://accounts.google.com" })).toThrow(/OIDC_AUDIENCE is required/);
    // Other providers' userinfo replies don't name an audience: refuse a setting that would do nothing.
    expect(() => readServerConfig({ ...env, OIDC_ISSUER: "https://idp.example.test", OIDC_AUDIENCE: "a11y-api" })).toThrow(/can't be checked/);
    expect(readServerConfig({ ...env, OIDC_ISSUER: "https://idp.example.test" }).auth).toMatchObject({ tokenCheck: "userinfo" });
  });
});

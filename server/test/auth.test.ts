/** The bearer token checks in src/auth.ts (control APP-16), beyond the main cases in api.test.ts. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { createDevVerifier, createJwtVerifier, createUserinfoVerifier, tokenInfoUrl } from "../src/auth.ts";

const issuer = "https://idp.example.test";
const audience = "a11y-api";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function keyFor(alg: string) {
  const { privateKey, publicKey } = await generateKeyPair(alg, { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1" };
  const sign = (claims: Record<string, unknown>, header = alg) =>
    new SignJWT({ iss: issuer, aud: audience, ...claims }).setProtectedHeader({ alg: header, kid: "k1" }).setExpirationTime("5m").sign(privateKey);
  return { jwk, sign };
}

describe("signed tokens", () => {
  it("accepts every signature algorithm providers use, and no shared-secret one", async () => {
    const rsa = await keyFor("RS256");
    const rsaVerifier = createJwtVerifier({ issuer, audience, keys: createLocalJWKSet({ keys: [rsa.jwk] }) });
    // jose ties a private key to one algorithm, so the others get keys of their own.
    expect(await rsaVerifier.verify(await rsa.sign({ sub: "u" }))).toMatchObject({ userId: "u" });
    await Promise.all(
      ["RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA"].map(async (alg) => {
        const { jwk, sign } = await keyFor(alg);
        const verifier = createJwtVerifier({ issuer, audience, keys: createLocalJWKSet({ keys: [jwk] }) });
        expect(await verifier.verify(await sign({ sub: "u" })), alg).toMatchObject({ userId: "u" });
      }),
    );
    const secret = new TextEncoder().encode("a shared secret that is long enough to use");
    const hmac = await new SignJWT({ iss: issuer, aud: audience, sub: "u" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("5m").sign(secret);
    expect(await createJwtVerifier({ issuer, audience, keys: async () => secret as never }).verify(hmac)).toBeNull();
  });

  it("needs a subject, and ignores claims of the wrong type", async () => {
    const { jwk, sign } = await keyFor("ES256");
    const verifier = createJwtVerifier({ issuer, audience, keys: createLocalJWKSet({ keys: [jwk] }) });
    expect(await verifier.verify(await sign({}))).toBeNull();
    expect(await verifier.verify(await sign({ sub: "" }))).toBeNull();
    expect(await verifier.verify(await sign({ sub: 5 }))).toBeNull();
    expect(await verifier.verify(await sign({ sub: "u", name: 5, email: ["a"], groups: 5 }))).toEqual({
      userId: "u", name: undefined, email: undefined, emailVerified: false, groups: undefined,
    });
    // Some providers send "true" as a string.
    expect(await verifier.verify(await sign({ sub: "u", email_verified: "true", groups: " a,, b " }))).toMatchObject({ emailVerified: true, groups: ["a", "b"] });
    expect(await verifier.verify(await sign({ sub: "u", email_verified: "false" }))).toMatchObject({ emailVerified: false });
  });

  it("finds the provider's keys by discovery, and tries again after a failure", async () => {
    const { jwk, sign } = await keyFor("ES256");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ keys: [jwk] })));
    const replies = [
      new Response("{}", { status: 503 }),
      Response.json({}), // No jwks_uri.
      Response.json({ jwks_uri: `${issuer}/keys` }),
    ];
    const fetchImpl = vi.fn(async (_url: string) => replies.shift()!);
    const verifier = createJwtVerifier({ issuer: `${issuer}//`, audience, fetchImpl: fetchImpl as unknown as typeof fetch });
    const token = await sign({ sub: "u" });
    expect(await verifier.verify(token)).toBeNull();
    expect(await verifier.verify(token)).toBeNull();
    expect(await verifier.verify(token)).toMatchObject({ userId: "u" });
    expect(await verifier.verify(token)).toMatchObject({ userId: "u" }); // Without asking again.
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(Array(3).fill(`${issuer}/.well-known/openid-configuration`));
  });
});

describe("opaque tokens", () => {
  function provider(userinfo: (token: string) => Response, config: unknown = { userinfo_endpoint: `${issuer}/userinfo` }) {
    const calls: { url: string; method?: string; authorization: string | null }[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const authorization = new Headers(init?.headers).get("authorization");
      calls.push({ url, method: init?.method, authorization });
      return url.includes("/.well-known/") ? Response.json(config) : userinfo((authorization ?? "").replace("Bearer ", ""));
    }) as typeof fetch;
    return { fetchImpl, calls, asked: () => calls.filter((call) => call.url === `${issuer}/userinfo`).length };
  }

  it("believes the provider's userinfo reply, and nothing but a success", async () => {
    const { fetchImpl, calls } = provider((token) => Response.json({ sub: "u", groups: ["g"], team: ["t"] }, { status: token === "good" ? 200 : 401 }));
    const verifier = createUserinfoVerifier({ issuer, fetchImpl });
    expect(await verifier.verify("good")).toMatchObject({ userId: "u", groups: ["g"] });
    expect(calls.at(-1)).toMatchObject({ url: `${issuer}/userinfo`, authorization: "Bearer good" });
    expect(await verifier.verify("bad")).toBeNull();
    expect(await createUserinfoVerifier({ issuer, groupsClaim: "team", fetchImpl }).verify("good")).toMatchObject({ groups: ["t"] });
    // This provider can't say which app a token is for, so an audience can never be met.
    expect(await createUserinfoVerifier({ issuer, audience, fetchImpl }).verify("good")).toBeNull();
  });

  it("remembers each token's answer for a minute", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { fetchImpl, asked } = provider((token) => (token === "bad" ? new Response("{}", { status: 401 }) : Response.json({ sub: token })));
    const verifier = createUserinfoVerifier({ issuer, fetchImpl });
    expect(await verifier.verify("a")).toMatchObject({ userId: "a" });
    expect(await verifier.verify("b")).toMatchObject({ userId: "b" });
    expect(await verifier.verify("bad")).toBeNull();
    vi.setSystemTime(1_059_999);
    expect(await verifier.verify("a")).toMatchObject({ userId: "a" });
    expect(await verifier.verify("bad")).toBeNull();
    expect(asked()).toBe(3);
    vi.setSystemTime(1_060_000);
    await verifier.verify("a");
    expect(asked()).toBe(4);
  });

  it("refuses everyone while the provider can't be used, then recovers", async () => {
    const config: Record<string, string> = {};
    const { fetchImpl } = provider(() => Response.json({ sub: "u" }), config);
    const verifier = createUserinfoVerifier({ issuer, fetchImpl });
    expect(await verifier.verify("t")).toBeNull();
    config.userinfo_endpoint = `${issuer}/userinfo`;
    expect(await verifier.verify("t")).toMatchObject({ userId: "u" });
  });

  it("asks Google, with POST, who a token was issued to, and needs a success", async () => {
    expect(tokenInfoUrl("https://accounts.google.com//")).toBe("https://oauth2.googleapis.com/tokeninfo");
    expect(tokenInfoUrl(issuer)).toBeNull();
    let status = 400;
    const { fetchImpl, calls } = provider(() => Response.json({ sub: "u", aud: audience }));
    const google = (async (input: string, init?: RequestInit) =>
      input === tokenInfoUrl("https://accounts.google.com")
        ? (calls.push({ url: input, method: init?.method, authorization: null }), Response.json({ sub: "u", aud: audience }, { status }))
        : fetchImpl(input, init)) as typeof fetch;
    const settings = { issuer: "https://accounts.google.com", audience, fetchImpl: google };
    expect(await createUserinfoVerifier(settings).verify("t")).toBeNull();
    status = 200;
    expect(await createUserinfoVerifier(settings).verify("t")).toMatchObject({ userId: "u" });
    expect(calls.at(-1)).toMatchObject({ method: "POST" });
    expect(await createUserinfoVerifier({ ...settings, audience: undefined }).verify("t")).toBeNull();
  });
});

describe("development sign-in", () => {
  it("takes only a whole dev:<name> token", async () => {
    const verifier = createDevVerifier();
    expect(await verifier.verify("dev:ann-2")).toEqual({ userId: "dev:ann-2", name: "ann-2", email: "ann-2@example.com", emailVerified: true });
    for (const bad of ["ann", "dev:", "dev:-ann", "dev:Ann", "xdev:ann", "dev:ann!", `dev:${"a".repeat(65)}`]) expect(await verifier.verify(bad)).toBeNull();
  });
});

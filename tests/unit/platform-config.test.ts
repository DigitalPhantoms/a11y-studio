/**
 * Build-time backend settings (app/lib/platform/config.ts): the default is
 * local mode with no extra origins, and bad setups fail with a clear message.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isRemoteEnabled, readPlatformConfig, validatePlatformConfig } from "../../app/lib/platform/config";
import { safeReturnPath } from "../../app/lib/platform/return-path";
import { parseRemoteRecord } from "../../app/lib/platform/adapters/data-http";

afterEach(() => {
  vi.unstubAllEnvs();
});

function withEnv(env: Record<string, string>) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  return readPlatformConfig();
}

describe("platform config", () => {
  it("defaults to local mode, which adds nothing to the CSP", () => {
    const config = readPlatformConfig();
    expect(config).toMatchObject({ auth: "none", data: "local" });
    expect(validatePlatformConfig(config).connectOrigins).toEqual([]);
  });

  it("adds exactly the API and issuer origins for an OIDC + HTTP setup", () => {
    const config = withEnv({
      NEXT_PUBLIC_A11Y_AUTH: "oidc",
      NEXT_PUBLIC_A11Y_DATA: "http",
      NEXT_PUBLIC_A11Y_API_URL: "https://api.example.org/a11y/",
      NEXT_PUBLIC_A11Y_OIDC_ISSUER: "https://login.example.org/realms/main",
      NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID: "a11y-studio",
    });
    expect(config.apiUrl).toBe("https://api.example.org/a11y");
    expect(validatePlatformConfig(config).connectOrigins).toEqual(["https://api.example.org", "https://login.example.org"]);
  });

  it("refuses setups that cannot work or are unsafe", () => {
    expect(() => withEnv({ NEXT_PUBLIC_A11Y_DATA: "mongo" })).toThrow(/must be one of/);
    vi.unstubAllEnvs();
    expect(() => validatePlatformConfig(withEnv({ NEXT_PUBLIC_A11Y_DATA: "http", NEXT_PUBLIC_A11Y_API_URL: "https://api.example.org" }))).toThrow(/needs sign-in/);
    vi.unstubAllEnvs();
    expect(() => validatePlatformConfig(withEnv({ NEXT_PUBLIC_A11Y_AUTH: "dev", NEXT_PUBLIC_A11Y_DATA: "http", NEXT_PUBLIC_A11Y_API_URL: "http://api.example.org" }))).toThrow(/https/);
    vi.unstubAllEnvs();
    expect(() => validatePlatformConfig(withEnv({ NEXT_PUBLIC_A11Y_AUTH: "oidc", NEXT_PUBLIC_A11Y_DATA: "http", NEXT_PUBLIC_A11Y_API_URL: "https://api.example.org" }))).toThrow(/OIDC_ISSUER/);
    vi.unstubAllEnvs();
    expect(() => validatePlatformConfig(withEnv({ NEXT_PUBLIC_A11Y_AUTH: "dev" }))).toThrow(/does nothing/);
  });

  it("reads every setting, trimmed, with defaults for the rest", () => {
    expect(readPlatformConfig()).toEqual({
      auth: "none",
      data: "local",
      apiUrl: "",
      oidc: { issuer: "", clientId: "", scope: "openid profile email", audience: "" },
      extraConnectSrc: [],
    });
    const config = withEnv({
      NEXT_PUBLIC_A11Y_AUTH: " oidc ",
      NEXT_PUBLIC_A11Y_DATA: "http",
      NEXT_PUBLIC_A11Y_API_URL: " https://api.example.org/a11y// ",
      NEXT_PUBLIC_A11Y_OIDC_ISSUER: " https://login.example.org/realms/main// ",
      NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID: " a11y-studio ",
      NEXT_PUBLIC_A11Y_OIDC_SCOPE: " openid ",
      NEXT_PUBLIC_A11Y_OIDC_AUDIENCE: " api ",
      NEXT_PUBLIC_A11Y_CONNECT_SRC: " https://one.example.org/path  https://two.example.org ",
    });
    expect(config).toEqual({
      auth: "oidc",
      data: "http",
      apiUrl: "https://api.example.org/a11y",
      oidc: { issuer: "https://login.example.org/realms/main", clientId: "a11y-studio", scope: "openid", audience: "api" },
      extraConnectSrc: ["https://one.example.org/path", "https://two.example.org"],
    });
    expect(validatePlatformConfig(config).connectOrigins).toEqual([
      "https://api.example.org", "https://login.example.org", "https://one.example.org", "https://two.example.org",
    ]);
  });

  it("says which setting is wrong", () => {
    const valid = withEnv({
      NEXT_PUBLIC_A11Y_AUTH: "oidc",
      NEXT_PUBLIC_A11Y_DATA: "http",
      NEXT_PUBLIC_A11Y_API_URL: "https://api.example.org",
      NEXT_PUBLIC_A11Y_OIDC_ISSUER: "https://login.example.org",
      NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID: "a11y-studio",
    });
    const check = (change: object) => () => validatePlatformConfig({ ...valid, ...change });
    expect(check({})).not.toThrow();
    expect(check({ apiUrl: "" })).toThrow("needs NEXT_PUBLIC_A11Y_API_URL");
    expect(check({ apiUrl: "api" })).toThrow('NEXT_PUBLIC_A11Y_API_URL must be an absolute URL (got "api")');
    expect(check({ apiUrl: "ftp://localhost" })).toThrow("NEXT_PUBLIC_A11Y_API_URL must use https");
    expect(check({ oidc: { ...valid.oidc, issuer: "http://login.example.org" } })).toThrow("NEXT_PUBLIC_A11Y_OIDC_ISSUER must use https");
    for (const missing of [{ issuer: "" }, { clientId: "" }]) {
      expect(check({ oidc: { ...valid.oidc, ...missing } })).toThrow("NEXT_PUBLIC_A11Y_AUTH=oidc needs");
    }
    expect(check({ extraConnectSrc: ["http://cdn.example.org"] })).toThrow("NEXT_PUBLIC_A11Y_CONNECT_SRC must use https");
    expect(() => withEnv({ NEXT_PUBLIC_A11Y_AUTH: "saml" })).toThrow('NEXT_PUBLIC_A11Y_AUTH must be one of none, dev, oidc (got "saml")');
    vi.unstubAllEnvs();
    expect(() => withEnv({ NEXT_PUBLIC_A11Y_DATA: "mongo" })).toThrow('NEXT_PUBLIC_A11Y_DATA must be one of local, http (got "mongo")');
  });

  it("copies work to a server only with a remote store", () => {
    expect(isRemoteEnabled(readPlatformConfig())).toBe(false);
    expect(isRemoteEnabled(withEnv({ NEXT_PUBLIC_A11Y_DATA: "http" }))).toBe(true);
  });

  it("allows plain http for this computer's other names", () => {
    for (const apiUrl of ["http://127.0.0.1:8787", "http://[::1]:8787"]) {
      const config = { ...readPlatformConfig(), auth: "dev" as const, data: "http" as const, apiUrl };
      expect(validatePlatformConfig(config).connectOrigins).toEqual([apiUrl]);
    }
  });

  it("allows plain http only for localhost", () => {
    const config = withEnv({ NEXT_PUBLIC_A11Y_AUTH: "dev", NEXT_PUBLIC_A11Y_DATA: "http", NEXT_PUBLIC_A11Y_API_URL: "http://localhost:8787" });
    expect(validatePlatformConfig(config).connectOrigins).toEqual(["http://localhost:8787"]);
  });
});

describe("after sign-in", () => {
  it("returns only to paths on this site", () => {
    expect(safeReturnPath("/template-library?x=1#top")).toBe("/template-library?x=1#top");
    for (const unsafe of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null, 42]) {
      expect(safeReturnPath(unsafe)).toBe("/");
    }
    // A single slash at the end is not a way out; a tab the URL parser drops could be.
    expect(safeReturnPath("/a//")).toBe("/a//");
    expect(safeReturnPath("/\t/evil.example")).toBe("/");
    expect(safeReturnPath("template-library")).toBe("/");
  });
});

describe("server replies", () => {
  it("accepts well-formed records and refuses anything else", () => {
    expect(parseRemoteRecord({ kind: "template", id: "t", version: "1", updatedAt: "x", data: {} })).toMatchObject({ id: "t" });
    expect(parseRemoteRecord({ kind: "template", id: "t", version: "1", updatedAt: "x", deleted: true })).toMatchObject({ deleted: true });
    expect(parseRemoteRecord({ kind: "secrets", id: "t", version: "1", updatedAt: "x", data: {} })).toBeNull();
    expect(parseRemoteRecord({ kind: "template", id: "", version: "1", updatedAt: "x", data: {} })).toBeNull();
    expect(parseRemoteRecord({ kind: "template", id: "t", version: 1, updatedAt: "x", data: {} })).toBeNull();
  });
});

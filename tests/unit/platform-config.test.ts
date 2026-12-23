/**
 * Build-time backend settings (app/lib/platform/config.ts): the default is
 * local mode with no extra origins, and bad setups fail with a clear message.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPlatformConfig, validatePlatformConfig } from "../../app/lib/platform/config";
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

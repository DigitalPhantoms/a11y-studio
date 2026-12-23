/**
 * Which backend the app uses, chosen when it is built (`next build`).
 *
 * Every value is a NEXT_PUBLIC_ variable, so Next.js inlines it into the
 * browser bundle; changing one needs a rebuild. None of them is a secret: the
 * app holds no secrets. With nothing set, the app runs as it always has: work
 * stays in this browser, with no accounts and no network requests for it.
 *
 * next.config.ts imports this file to validate the setup and to add the API
 * and identity provider origins to the Content Security Policy.
 */

export type AuthKind = "none" | "dev" | "oidc";
export type DataKind = "local" | "http";

export type PlatformConfig = {
  auth: AuthKind;
  data: DataKind;
  /** Base URL of the API that serves docs/api/openapi.yaml, without a trailing slash. */
  apiUrl: string;
  oidc: {
    issuer: string;
    clientId: string;
    scope: string;
    /** Sent as `audience` to providers that need it (for example Auth0). */
    audience: string;
  };
  /** Extra origins the browser may connect to (space-separated), such as a separate token endpoint. */
  extraConnectSrc: string[];
};

const AUTH_KINDS: readonly AuthKind[] = ["none", "dev", "oidc"];
const DATA_KINDS: readonly DataKind[] = ["local", "http"];

function pick<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T, name: string): T {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  if ((allowed as readonly string[]).includes(trimmed)) return trimmed as T;
  throw new Error(`${name} must be one of ${allowed.join(", ")} (got "${trimmed}").`);
}

/**
 * Reads the configuration. The `process.env.NEXT_PUBLIC_…` lookups are
 * written out in full on purpose: Next.js only inlines literal lookups.
 */
export function readPlatformConfig(): PlatformConfig {
  return {
    auth: pick(process.env.NEXT_PUBLIC_A11Y_AUTH, AUTH_KINDS, "none", "NEXT_PUBLIC_A11Y_AUTH"),
    data: pick(process.env.NEXT_PUBLIC_A11Y_DATA, DATA_KINDS, "local", "NEXT_PUBLIC_A11Y_DATA"),
    apiUrl: (process.env.NEXT_PUBLIC_A11Y_API_URL ?? "").trim().replace(/\/+$/, ""),
    oidc: {
      issuer: (process.env.NEXT_PUBLIC_A11Y_OIDC_ISSUER ?? "").trim().replace(/\/+$/, ""),
      clientId: (process.env.NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID ?? "").trim(),
      scope: (process.env.NEXT_PUBLIC_A11Y_OIDC_SCOPE ?? "").trim() || "openid profile email",
      audience: (process.env.NEXT_PUBLIC_A11Y_OIDC_AUDIENCE ?? "").trim(),
    },
    extraConnectSrc: (process.env.NEXT_PUBLIC_A11Y_CONNECT_SRC ?? "")
      .split(/\s+/)
      .filter(Boolean),
  };
}

function originOf(url: string, name: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${name} must be an absolute URL (got "${url}").`);
  }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    throw new Error(`${name} must use https (http is allowed only for localhost).`);
  }
  return parsed.origin;
}

/**
 * Checks that the settings make a working setup, and returns the origins the
 * browser must be allowed to connect to. Throws with a message that says what
 * to fix. Called by next.config.ts, so a bad setup fails the build.
 */
export function validatePlatformConfig(config: PlatformConfig) {
  const connectOrigins = new Set<string>();
  if (config.data === "http") {
    if (!config.apiUrl) throw new Error("NEXT_PUBLIC_A11Y_DATA=http needs NEXT_PUBLIC_A11Y_API_URL.");
    if (config.auth === "none") {
      throw new Error(
        "NEXT_PUBLIC_A11Y_DATA=http needs sign-in: set NEXT_PUBLIC_A11Y_AUTH to oidc (or dev, for local testing).",
      );
    }
    connectOrigins.add(originOf(config.apiUrl, "NEXT_PUBLIC_A11Y_API_URL"));
  }
  if (config.auth === "oidc") {
    if (!config.oidc.issuer || !config.oidc.clientId) {
      throw new Error("NEXT_PUBLIC_A11Y_AUTH=oidc needs NEXT_PUBLIC_A11Y_OIDC_ISSUER and NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID.");
    }
    connectOrigins.add(originOf(config.oidc.issuer, "NEXT_PUBLIC_A11Y_OIDC_ISSUER"));
  }
  if (config.auth !== "none" && config.data === "local") {
    throw new Error(
      "Sign-in without a remote data store does nothing: set NEXT_PUBLIC_A11Y_DATA=http, or leave NEXT_PUBLIC_A11Y_AUTH unset.",
    );
  }
  for (const extra of config.extraConnectSrc) {
    connectOrigins.add(originOf(extra, "NEXT_PUBLIC_A11Y_CONNECT_SRC"));
  }
  return { connectOrigins: [...connectOrigins] };
}

/** True when the visitor's work is copied to a server. */
export function isRemoteEnabled(config: PlatformConfig) {
  return config.data !== "local";
}

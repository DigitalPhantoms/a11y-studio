/**
 * Server settings, from environment variables. Secrets (DATABASE_URL, S3
 * keys) are read here and stay on the server. See server/.env.example.
 */
import { tokenInfoUrl } from "./auth.ts";
import type { OrgSettings } from "./org/routes.ts";
import type { Limit } from "./org/types.ts";

export type ServerConfig = {
  host: string;
  port: number;
  allowedOrigins: string[];
  auth:
    | { kind: "oidc"; issuer: string; audience?: string; jwksUrl?: string; tokenCheck: "jwt" | "userinfo"; groupsClaim: string }
    | { kind: "dev" };
  db: { kind: "memory" } | { kind: "sqlite"; path: string } | { kind: "postgres"; url: string };
  blob:
    | { kind: "database" }
    | { kind: "fs"; dir: string }
    | { kind: "s3"; bucket: string; region?: string; endpoint?: string; forcePathStyle: boolean; prefix?: string };
  maxRecordBytes: number;
  maxAssetBytes: number;
  org: OrgSettings;
  /** Per-user limits where an organization sets none. Null: no limit. */
  limitDefaults: Limit;
};

function list(env: NodeJS.ProcessEnv, name: string) {
  return (env[name] ?? "").split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
}

/** A number of bytes, optionally with KB, MB, GB or TB (powers of 1024). Empty: null. */
export function parseSize(value: string | undefined, name: string): number | null {
  const text = value?.trim();
  if (!text) return null;
  const match = /^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB)?$/i.exec(text);
  if (!match) throw new Error(`${name} must be a size such as 500MB or 2GB (got "${text}").`);
  const power = { B: 0, KB: 1, MB: 2, GB: 3, TB: 4 }[(match[2] ?? "B").toUpperCase() as "B"];
  return Math.round(Number(match[1]) * 1024 ** power);
}

function count(value: string | undefined, name: string): number | null {
  const text = value?.trim();
  if (!text) return null;
  if (!/^\d+$/.test(text)) throw new Error(`${name} must be a whole number (got "${text}").`);
  return Number(text);
}

function required(env: NodeJS.ProcessEnv, name: string, why: string) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required ${why}.`);
  return value;
}

function choice<T extends string>(env: NodeJS.ProcessEnv, name: string, allowed: readonly T[], fallback: T): T {
  const value = (env[name]?.trim() || fallback) as T;
  if (!allowed.includes(value)) throw new Error(`${name} must be one of ${allowed.join(", ")} (got "${value}").`);
  return value;
}

export function readServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const allowedOrigins = required(env, "A11Y_ALLOWED_ORIGINS", "(the origin of the A11y Studio app, such as https://docs.example.org)")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((origin) => new URL(origin).origin);

  const authKind = choice(env, "A11Y_AUTH", ["oidc", "dev"] as const, "oidc");
  let auth: ServerConfig["auth"];
  if (authKind === "dev") {
    if (env.NODE_ENV === "production") {
      throw new Error("A11Y_AUTH=dev lets anyone sign in as anyone; it is refused when NODE_ENV=production.");
    }
    auth = { kind: "dev" };
  } else {
    auth = {
      kind: "oidc",
      issuer: required(env, "OIDC_ISSUER", "for A11Y_AUTH=oidc").replace(/\/+$/, ""),
      audience: env.OIDC_AUDIENCE?.trim() || undefined,
      jwksUrl: env.OIDC_JWKS_URL?.trim() || undefined,
      tokenCheck: choice(env, "OIDC_TOKEN_CHECK", ["jwt", "userinfo"] as const, "jwt"),
      groupsClaim: env.A11Y_GROUPS_CLAIM?.trim() || "groups",
    };
    if (auth.tokenCheck === "userinfo") {
      const checkable = tokenInfoUrl(auth.issuer) !== null;
      if (checkable && !auth.audience) {
        throw new Error("OIDC_AUDIENCE is required with this issuer: set it to the app's client id, or tokens issued to other apps would be accepted.");
      }
      if (!checkable && auth.audience) {
        throw new Error("OIDC_AUDIENCE can't be checked with OIDC_TOKEN_CHECK=userinfo and this issuer. Use jwt if its access tokens are JWTs; otherwise leave OIDC_AUDIENCE empty, and use an issuer that only your own apps are registered with.");
      }
    }
  }

  const dbKind = choice(env, "A11Y_DB", ["memory", "sqlite", "postgres"] as const, "sqlite");
  const db: ServerConfig["db"] =
    dbKind === "memory"
      ? { kind: "memory" }
      : dbKind === "sqlite"
        ? { kind: "sqlite", path: env.SQLITE_PATH?.trim() || "./data/a11y-studio.sqlite" }
        : { kind: "postgres", url: required(env, "DATABASE_URL", "for A11Y_DB=postgres") };

  const blobKind = choice(env, "A11Y_BLOB", ["database", "fs", "s3"] as const, "database");
  const blob: ServerConfig["blob"] =
    blobKind === "database"
      ? { kind: "database" }
      : blobKind === "fs"
        ? { kind: "fs", dir: env.BLOB_DIR?.trim() || "./data/assets" }
        : {
            kind: "s3",
            bucket: required(env, "S3_BUCKET", "for A11Y_BLOB=s3"),
            region: env.S3_REGION?.trim() || env.AWS_REGION?.trim() || undefined,
            endpoint: env.S3_ENDPOINT?.trim() || undefined,
            forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
            prefix: env.S3_PREFIX?.trim() || undefined,
          };

  const orgEnabled = choice(env, "A11Y_ORG", ["off", "on"] as const, "off") === "on";
  const org: OrgSettings = {
    enabled: orgEnabled,
    name: env.A11Y_ORG_NAME?.trim() || "Organization",
    // Emails are compared in lowercase; other ids exactly as the provider sends them.
    admins: list(env, "A11Y_ORG_ADMINS").map((item) => (item.includes("@") ? item.toLowerCase() : item)),
    adminGroups: list(env, "A11Y_ORG_ADMIN_GROUPS"),
    join: choice(env, "A11Y_ORG_JOIN", ["invite", "open"] as const, "invite"),
    joinDomains: list(env, "A11Y_ORG_JOIN_DOMAINS").map((item) => item.toLowerCase().replace(/^@/, "")),
  };
  if (orgEnabled && org.admins.length === 0 && org.adminGroups.length === 0) {
    throw new Error("A11Y_ORG=on needs at least one organization admin: set A11Y_ORG_ADMINS or A11Y_ORG_ADMIN_GROUPS.");
  }

  return {
    host: env.HOST?.trim() || "127.0.0.1",
    port: Number(env.PORT ?? 8787),
    allowedOrigins,
    auth,
    db,
    blob,
    maxRecordBytes: Number(env.A11Y_MAX_RECORD_BYTES ?? 5 * 1024 * 1024),
    maxAssetBytes: Number(env.A11Y_MAX_ASSET_BYTES ?? 2 * 1024 * 1024),
    org,
    limitDefaults: {
      maxBytes: parseSize(env.A11Y_DEFAULT_MAX_BYTES, "A11Y_DEFAULT_MAX_BYTES"),
      maxRecords: count(env.A11Y_DEFAULT_MAX_RECORDS, "A11Y_DEFAULT_MAX_RECORDS"),
    },
  };
}

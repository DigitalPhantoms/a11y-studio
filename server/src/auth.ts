/**
 * Checks the bearer token on each request.
 *
 * - oidc + jwt (default): the access token is a JWT signed by the identity
 *   provider. Its signature is checked against the provider's published keys
 *   (JWKS), and its issuer, audience (when OIDC_AUDIENCE is set), expiry and
 *   algorithm are checked. Works with Auth0, Okta, Entra ID, Keycloak,
 *   Authentik, Zitadel, Cognito, and most others.
 * - oidc + userinfo: for providers whose access tokens are opaque (Google, for
 *   example), the token is checked by calling the provider's userinfo
 *   endpoint. Results are cached for a minute, by a hash of the token. A
 *   userinfo reply doesn't say which app the token was issued to, so with
 *   Google its tokeninfo endpoint is asked too, and a token issued to any app
 *   but OIDC_AUDIENCE is refused.
 * - dev: accepts `dev:<name>`, as the user `dev:<name>` with the verified
 *   email `<name>@example.com`. Refused at startup when NODE_ENV=production.
 *
 * Groups (for A11Y_ORG_ADMIN_GROUPS) come from the claim A11Y_GROUPS_CLAIM.
 */
import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Identity, TokenVerifier } from "./types.ts";

const ALGORITHMS = ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA"];

export type OidcVerifierSettings = {
  issuer: string;
  audience?: string;
  /** Override for providers that don't publish jwks_uri in discovery. */
  jwksUrl?: string;
  /** The claim that lists the user's groups (default "groups"). */
  groupsClaim?: string;
  /** For tests: a key set to use instead of fetching one. */
  keys?: JWTVerifyGetKey;
  fetchImpl?: typeof fetch;
};

/** Reads a groups claim given as a list, or as one space- or comma-separated string. */
function groupsFrom(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") return value.split(/[\s,]+/).filter(Boolean);
  return undefined;
}

function identityFrom(claims: Record<string, unknown>, groupsClaim: string): Identity | null {
  if (typeof claims.sub !== "string" || !claims.sub) return null;
  return {
    userId: claims.sub,
    name: typeof claims.name === "string" ? claims.name : undefined,
    email: typeof claims.email === "string" ? claims.email : undefined,
    // Some providers send "true" as a string.
    emailVerified: claims.email_verified === true || claims.email_verified === "true",
    groups: groupsFrom(claims[groupsClaim]),
  };
}

async function discover(issuer: string, fetchImpl: typeof fetch) {
  const response = await fetchImpl(`${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`);
  if (!response.ok) throw new Error(`OIDC discovery failed for ${issuer} (HTTP ${response.status}).`);
  return (await response.json()) as { issuer?: string; jwks_uri?: string; userinfo_endpoint?: string };
}

export function createJwtVerifier(settings: OidcVerifierSettings): TokenVerifier {
  // Some providers' issuer ends in a slash (Auth0, Authentik) and the token's
  // must match exactly. Both spellings name the same provider and keys.
  const bareIssuer = settings.issuer.replace(/\/+$/, "");
  const fetchImpl = settings.fetchImpl ?? fetch;
  let keys: Promise<JWTVerifyGetKey> | null = settings.keys ? Promise.resolve(settings.keys) : null;
  const getKeys = () => {
    keys ??= (async () => {
      const url = settings.jwksUrl ?? (await discover(settings.issuer, fetchImpl)).jwks_uri;
      if (!url) throw new Error("The identity provider does not publish jwks_uri; set OIDC_JWKS_URL.");
      return createRemoteJWKSet(new URL(url));
    })();
    keys.catch(() => {
      keys = null; // Try discovery again on the next request.
    });
    return keys;
  };

  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, await getKeys(), {
          issuer: [bareIssuer, `${bareIssuer}/`],
          audience: settings.audience || undefined,
          algorithms: ALGORITHMS,
          clockTolerance: 30,
        });
        return identityFrom(payload, settings.groupsClaim ?? "groups");
      } catch {
        return null;
      }
    },
  };
}

const GOOGLE_ISSUER = "https://accounts.google.com";
const GOOGLE_TOKENINFO = "https://oauth2.googleapis.com/tokeninfo";

/** The endpoint that says which app an opaque token was issued to, for providers known to have one. */
export function tokenInfoUrl(issuer: string): string | null {
  return issuer.replace(/\/+$/, "") === GOOGLE_ISSUER ? GOOGLE_TOKENINFO : null;
}

export function createUserinfoVerifier(settings: {
  issuer: string;
  audience?: string;
  groupsClaim?: string;
  fetchImpl?: typeof fetch;
}): TokenVerifier {
  const fetchImpl = settings.fetchImpl ?? fetch;
  let endpoint: Promise<string> | null = null;
  const cache = new Map<string, { identity: Identity | null; expires: number }>();
  const tokenInfo = tokenInfoUrl(settings.issuer);

  /** Was the token issued to this app, for this person? */
  async function issuedToUs(token: string, userId: string) {
    if (!tokenInfo) return !settings.audience; // readServerConfig refuses an audience that can't be checked.
    const response = await fetchImpl(tokenInfo, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return false;
    const info = (await response.json()) as { aud?: unknown; sub?: unknown };
    return Boolean(settings.audience) && info.aud === settings.audience && info.sub === userId;
  }

  return {
    async verify(token) {
      const key = createHash("sha256").update(token).digest("hex");
      const cached = cache.get(key);
      if (cached && cached.expires > Date.now()) return cached.identity;

      endpoint ??= discover(settings.issuer, fetchImpl).then((config) => {
        if (!config.userinfo_endpoint) throw new Error("The identity provider has no userinfo_endpoint.");
        return config.userinfo_endpoint;
      });
      let identity: Identity | null = null;
      try {
        const response = await fetchImpl(await endpoint, { headers: { Authorization: `Bearer ${token}` } });
        if (response.ok) {
          identity = identityFrom((await response.json()) as Record<string, unknown>, settings.groupsClaim ?? "groups");
          if (identity && !(await issuedToUs(token, identity.userId))) identity = null;
        }
      } catch {
        endpoint = null;
        return null;
      }
      if (cache.size > 10_000) cache.clear();
      cache.set(key, { identity, expires: Date.now() + 60_000 });
      return identity;
    },
  };
}

const DEV_TOKEN = /^dev:([a-z0-9][a-z0-9-]{0,63})$/;

export function createDevVerifier(): TokenVerifier {
  return {
    async verify(token) {
      const match = DEV_TOKEN.exec(token);
      // A made-up, verified address on a reserved domain, so adding people by email can be tried.
      return match ? { userId: `dev:${match[1]}`, name: match[1], email: `${match[1]}@example.com`, emailVerified: true } : null;
    },
  };
}

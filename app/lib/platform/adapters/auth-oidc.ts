/**
 * Sign-in with any OpenID Connect provider: Auth0, Okta, Microsoft Entra ID,
 * Keycloak, Authentik, Zitadel, Amazon Cognito, Google, and others.
 *
 * Uses the authorization code flow with PKCE, as a public client: the app has
 * no client secret. Register the app with the provider as a single-page
 * application, with the redirect URI `<origin>/auth/callback` and the
 * post-logout redirect URI `<origin>/`. The API checks the access token
 * against the provider's keys; the app never sees a password.
 *
 * Tokens are kept in localStorage, so every tab of the app shares the
 * sign-in, until the user signs out. Renewal uses a refresh
 * token when the provider issues one (request `offline_access` in
 * NEXT_PUBLIC_A11Y_OIDC_SCOPE if it needs that); there is no hidden-iframe
 * renewal, because the Content Security Policy blocks frames.
 */
import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";
import { safeReturnPath } from "../return-path";
import type { AuthProvider, Session } from "../types";

export type OidcSettings = {
  issuer: string;
  clientId: string;
  scope: string;
  audience: string;
};

function toSession(user: User | null): Session | null {
  if (!user || user.expired) return null;
  const profile = user.profile;
  return {
    userId: profile.sub,
    name: profile.name ?? profile.preferred_username ?? profile.email ?? undefined,
    email: profile.email ?? undefined,
  };
}


export function createOidcAuth(settings: OidcSettings): AuthProvider {
  const origin = window.location.origin;
  const manager = new UserManager({
    authority: settings.issuer,
    client_id: settings.clientId,
    redirect_uri: `${origin}/auth/callback`,
    post_logout_redirect_uri: `${origin}/`,
    response_type: "code",
    scope: settings.scope,
    extraQueryParams: settings.audience ? { audience: settings.audience } : undefined,
    userStore: new WebStorageStateStore({ store: window.localStorage, prefix: "a11y-studio-oidc." }),
    // The sign-in request state lives only until the redirect comes back.
    stateStore: new WebStorageStateStore({ store: window.sessionStorage, prefix: "a11y-studio-oidc." }),
    automaticSilentRenew: true,
    // Renewal must use the refresh token: the CSP blocks the iframe fallback.
    silentRequestTimeoutInSeconds: 10,
    monitorSession: false,
    loadUserInfo: false,
  });

  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  manager.events.addUserLoaded(notify);
  manager.events.addUserUnloaded(notify);
  manager.events.addAccessTokenExpired(notify);
  manager.events.addSilentRenewError(notify);

  return {
    kind: "oidc",
    async getSession() {
      return toSession(await manager.getUser());
    },
    async getAccessToken() {
      let user = await manager.getUser();
      if (user?.expired && user.refresh_token) {
        try {
          user = await manager.signinSilent();
        } catch {
          return null;
        }
      }
      return user && !user.expired ? user.access_token : null;
    },
    async signIn(returnTo) {
      await manager.signinRedirect({ state: { returnTo: safeReturnPath(returnTo) } });
    },
    async signOut() {
      const user = await manager.getUser();
      await manager.removeUser();
      try {
        // Ends the provider session too, when the provider supports it.
        await manager.signoutRedirect({ id_token_hint: user?.id_token });
      } catch {
        // No end-session endpoint: signed out of this app only, which the
        // interface already shows.
      }
    },
    async handleCallback(url) {
      const user = await manager.signinRedirectCallback(url);
      const state = user.state as { returnTo?: unknown } | undefined;
      return safeReturnPath(state?.returnTo);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

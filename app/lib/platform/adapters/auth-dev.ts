/**
 * Development sign-in: type a name, no password. For trying a backend on your
 * own machine and for end-to-end tests. It proves nothing about who someone
 * is, so the reference server accepts these tokens only when it runs with
 * A11Y_AUTH=dev and NODE_ENV is not production.
 *
 * The name is kept in localStorage until sign-out, and sent as the bearer
 * token `dev:<user-id>`.
 */
import type { AuthProvider, Session } from "../types";

const SESSION_KEY = "a11y-studio-dev-session";
const CHANGE_EVENT = "a11y-studio-dev-session-change";

/** Lowercase letters, digits and hyphens, from what was typed. */
export function devUserId(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function read(): Session | null {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SESSION_KEY) ?? "null");
    if (typeof parsed === "object" && parsed !== null && "userId" in parsed && typeof parsed.userId === "string" && parsed.userId) {
      const name = "name" in parsed && typeof parsed.name === "string" ? parsed.name : parsed.userId;
      return { userId: parsed.userId, name };
    }
  } catch {
    // Unreadable: signed out.
  }
  return null;
}

export type DevAuthProvider = AuthProvider & { signInAs(name: string): Session };

export function createDevAuth(): DevAuthProvider {
  return {
    kind: "dev",
    async getSession() {
      return read();
    },
    async getAccessToken() {
      const session = read();
      return session ? `dev:${session.userId}` : null;
    },
    async signIn(returnTo) {
      // The settings page has the name field.
      return `/settings?returnTo=${encodeURIComponent(returnTo)}#sign-in`;
    },
    signInAs(name) {
      const userId = devUserId(name);
      if (!userId) throw new Error("Enter a name with at least one letter or digit.");
      const session = { userId, name: name.trim() };
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      window.dispatchEvent(new Event(CHANGE_EVENT));
      return session;
    },
    async signOut() {
      window.localStorage.removeItem(SESSION_KEY);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    async handleCallback() {
      return "/";
    },
    subscribe(listener) {
      const other = (event: StorageEvent) => {
        if (event.key === SESSION_KEY || event.key === null) listener();
      };
      window.addEventListener(CHANGE_EVENT, listener);
      window.addEventListener("storage", other);
      return () => {
        window.removeEventListener(CHANGE_EVENT, listener);
        window.removeEventListener("storage", other);
      };
    },
  };
}

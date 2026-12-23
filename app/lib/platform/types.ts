/**
 * The interfaces a backend plugs into. The app ships these adapters:
 *
 * | Interface      | Adapters                  | File                        |
 * | -------------- | ------------------------- | --------------------------- |
 * | AuthProvider   | none, dev, oidc           | ./adapters/auth-*.ts        |
 * | RemoteStore    | local (none), http        | ./adapters/data-http.ts     |
 * | AssetStore     | inline (none), http       | ./adapters/data-http.ts     |
 *
 * To add your own (for example a client for Supabase or Firebase), implement
 * the interface in a new file under ./adapters and add its name to
 * ./registry.ts. docs/self-hosting.md walks through it.
 *
 * The HTTP adapter speaks the contract in docs/api/openapi.yaml, which the
 * reference server in server/ implements. A backend written in any language
 * that serves that contract works with no change to the app.
 */

/** Who is signed in. Shown in the interface; never sent anywhere but the configured API. */
export type Session = {
  /** Stable id from the identity provider (the `sub` claim). */
  userId: string;
  /** A name to show, if the provider gave one. */
  name?: string;
  email?: string;
};

export interface AuthProvider {
  readonly kind: string;
  /** The signed-in user, or null. Resolves quickly; never redirects. */
  getSession(): Promise<Session | null>;
  /** A token for the API, or null when signed out or expired. */
  getAccessToken(): Promise<string | null>;
  /**
   * Starts signing in. May leave the page (OIDC) and come back to `returnTo`,
   * or return a path in this app to go to (the dev sign-in form).
   */
  signIn(returnTo: string): Promise<string | void>;
  /** Signs out. May leave the page. */
  signOut(): Promise<void>;
  /**
   * Finishes a redirect sign-in on /auth/callback. Returns the path to go back
   * to. Providers without redirects return "/".
   */
  handleCallback(url: string): Promise<string>;
  /** Runs `listener` when the session changes. Returns an unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/** The kinds of record the app syncs. See ./codecs.ts for how each maps to the cache. */
export type RecordKind = "template" | "builder" | "drafts" | "document";

export type RemoteRecord = {
  kind: RecordKind;
  id: string;
  /** Opaque version the server assigns on every write. */
  version: string;
  /** Server time of the last write (ISO 8601). */
  updatedAt: string;
  /** A tombstone: the record was removed. `data` is absent. */
  deleted?: boolean;
  data?: unknown;
};

export type ChangesPage = {
  records: RemoteRecord[];
  /** Pass back as `since` to get only later changes. */
  cursor: string;
  /** More changes are waiting: call again with `cursor`. */
  more?: boolean;
};

export type WriteResult =
  | { ok: true; version: string; updatedAt: string }
  /** Someone else wrote first. `current` is the server's copy (null if it does not exist). */
  | { ok: false; conflict: RemoteRecord | null };

export interface RemoteStore {
  readonly kind: string;
  /** Changes since `cursor`, oldest first. No cursor: everything. */
  changes(cursor: string | undefined): Promise<ChangesPage>;
  /** Writes a record if the server's version is still `baseVersion` (null: it must not exist). */
  put(kind: RecordKind, id: string, data: unknown, baseVersion: string | null): Promise<WriteResult>;
  /** Removes a record if the server's version is still `baseVersion`. */
  remove(kind: RecordKind, id: string, baseVersion: string): Promise<WriteResult>;
  /** Removes everything the signed-in user has stored. */
  removeAll(): Promise<void>;
}

/**
 * Images, stored by content hash so they are uploaded once and records stay
 * small. Records hold `a11y-asset:sha256-<hex>` in place of the data URL.
 */
export interface AssetStore {
  readonly kind: string;
  put(hash: string, bytes: Blob): Promise<void>;
  get(hash: string): Promise<Blob>;
}

/** Thrown by adapters when the token was refused: the user must sign in again. */
export class AuthRequiredError extends Error {
  constructor(message = "Sign in again to keep syncing.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

/**
 * The server refused a request. `code` is the server's stable reason, such as
 * "quota" (a storage limit was reached) or "not_member" (not in the
 * organization); the message is written to show to people.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/** Thrown by adapters when the server could not be reached. */
export class OfflineError extends Error {
  constructor(message = "The server could not be reached.") {
    super(message);
    this.name = "OfflineError";
  }
}

/**
 * Starts the configured backend in the browser and exposes its state to the
 * interface (the account menu and the settings page).
 *
 * In local mode (the default) this loads nothing and makes no requests.
 * Otherwise it loads the configured adapters on demand, so their code is
 * fetched only by builds that use them.
 */
import { clearCache, whenCacheReady } from "./local-cache";
import { readPlatformConfig, isRemoteEnabled, type PlatformConfig } from "./config";
import type { AccountInfo, OrgClient } from "./adapters/org-http";
import type { SyncEngine, SyncStatus } from "./sync";
import type { AuthProvider, RemoteStore, Session } from "./types";

export type PlatformSnapshot = {
  /** "local": work stays in this browser. "remote": it is synced to the configured server. */
  mode: "local" | "remote";
  auth: PlatformConfig["auth"];
  /** False until the session has been read. */
  ready: boolean;
  session: Session | null;
  sync: SyncStatus | null;
  /** The signed-in account's organization, storage use and limit, from the server. Null until read. */
  account: AccountInfo | null;
  /** Set when the backend could not be started. */
  error?: string;
};

const config = readPlatformConfig();
const remoteEnabled = isRemoteEnabled(config);

let snapshot: PlatformSnapshot = {
  mode: remoteEnabled ? "remote" : "local",
  auth: config.auth,
  ready: !remoteEnabled,
  session: null,
  sync: null,
  account: null,
};
const listeners = new Set<() => void>();

function update(next: Partial<PlatformSnapshot>) {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}

export function subscribePlatform(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPlatformSnapshot() {
  return snapshot;
}

const serverSnapshot: PlatformSnapshot = { ...snapshot, ready: !remoteEnabled };
export function getServerPlatformSnapshot() {
  return serverSnapshot;
}

type Loaded = {
  auth: AuthProvider;
  remote: RemoteStore;
  org: OrgClient;
  /** Inlines the images of a shared item, fetched through its share. */
  inlineShared(shareId: string, data: unknown): Promise<unknown>;
  createEngine(userId: string): SyncEngine;
  /** Forgets which images are on the server. */
  forgetAssets(): void;
};

let loading: Promise<Loaded> | null = null;
let engine: SyncEngine | null = null;
let engineUser: string | null = null;
let stopEngineStatus: (() => void) | null = null;

/** Loads the configured adapters once. Only called when a remote store is configured. */
function load(): Promise<Loaded> {
  loading ??= (async () => {
    // The sync engine reads the browser copy, so wait until it has loaded.
    await whenCacheReady();
    let auth: AuthProvider;
    if (config.auth === "oidc") {
      const { createOidcAuth } = await import("./adapters/auth-oidc");
      auth = createOidcAuth(config.oidc);
    } else if (config.auth === "dev") {
      const { createDevAuth } = await import("./adapters/auth-dev");
      auth = createDevAuth();
    } else {
      throw new Error("A remote data store needs sign-in (NEXT_PUBLIC_A11Y_AUTH).");
    }

    const [{ createHttpStores }, { createOrgClient }, { AssetCodec }, { SyncEngine }, { flushPendingDocumentDrafts }] = await Promise.all([
      import("./adapters/data-http"),
      import("./adapters/org-http"),
      import("./assets"),
      import("./sync"),
      import("../document-drafts"),
    ]);
    const { remote, assets } = createHttpStores(config.apiUrl, auth);
    const org = createOrgClient(config.apiUrl, auth);
    const assetCodec = new AssetCodec(assets);
    return {
      auth,
      remote,
      org,
      inlineShared: (shareId, data) =>
        new AssetCodec({
          kind: "share",
          put: () => Promise.reject(new Error("Shared items are read-only.")),
          get: (hash) => org.shareAsset(shareId, hash),
        }).inline(data),
      forgetAssets: () => assetCodec.forget(),
      createEngine: (userId) =>
        new SyncEngine({
          remote,
          assets: assetCodec,
          userId,
          flushLocal: flushPendingDocumentDrafts,
          // Another account's work is in this browser: don't upload it here.
          onOtherUserData: clearCache,
          // The restored server may lack images too: upload them again with their records.
          onServerRestored: () => assetCodec.forget(),
        }),
    };
  })();
  return loading;
}

function stopEngine() {
  engine?.stop();
  stopEngineStatus?.();
  engine = null;
  engineUser = null;
  stopEngineStatus = null;
}

async function refreshSession() {
  const { auth, createEngine } = await load();
  const session = await auth.getSession();
  if (session?.userId !== engineUser) {
    stopEngine();
    if (session) {
      const next = createEngine(session.userId);
      engine = next;
      engineUser = session.userId;
      stopEngineStatus = next.subscribe(() => {
        const status = next.getStatus();
        update({ sync: status });
        if (status.state === "synced") void refreshAccount();
      });
      update({ session, ready: true, sync: next.getStatus(), account: null });
      void refreshAccount({ force: true });
      void next.start();
      return;
    }
  }
  update({ session, ready: true, sync: session ? (engine?.getStatus() ?? null) : null, ...(session ? {} : { account: null }) });
}

let accountRead = 0;
let accountPending: Promise<void> | null = null;

/**
 * Reads the account's organization, storage use and limit from the server
 * (GET /v1/me, which also applies invitations for the user's email). At most
 * every 20 seconds unless forced, for example after an admin change.
 */
export function refreshAccount({ force = false } = {}) {
  if (!remoteEnabled || !snapshot.session) return Promise.resolve();
  if (!force && (accountPending || Date.now() - accountRead < 20_000)) return accountPending ?? Promise.resolve();
  accountRead = Date.now();
  accountPending = (async () => {
    try {
      const { org } = await load();
      const account = await org.me();
      if (snapshot.session) update({ account });
    } catch {
      // Shown as unknown; sync reports connection problems itself.
    } finally {
      accountPending = null;
    }
  })();
  return accountPending;
}

/** The organization and sharing API. Throws in local mode, which has no server. */
export async function getOrgClient() {
  if (!remoteEnabled) throw new Error("This site isn't set up with accounts.");
  return (await load()).org;
}

/** A shared template or document, with its images, ready to view or copy. */
export async function openSharedItem(shareId: string) {
  const { org, inlineShared } = await load();
  const opened = await org.openShare(shareId);
  return { ...opened, data: await inlineShared(shareId, opened.data) };
}

let started = false;

/** Called once by the PlatformProvider in the root layout. Does nothing in local mode. */
export function startPlatform() {
  if (started || !remoteEnabled || typeof window === "undefined") return;
  started = true;
  void (async () => {
    try {
      const { auth } = await load();
      auth.subscribe(() => void refreshSession().catch(reportError));
      await refreshSession();
    } catch (error) {
      reportError(error);
    }
  })();
}

function reportError(error: unknown) {
  update({ ready: true, error: error instanceof Error ? error.message : "The account service could not be started." });
}

function currentPath() {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Starts signing in. Resolves to a path in this app to go to (the dev sign-in
 * form), or to nothing when the provider takes over the page.
 */
export async function signIn(returnTo = currentPath()) {
  const { auth } = await load();
  return (await auth.signIn(returnTo)) ?? undefined;
}

/** Dev sign-in only: signs in with a typed name. */
export async function signInAs(name: string) {
  const { auth } = await load();
  if (!("signInAs" in auth) || typeof auth.signInAs !== "function") {
    throw new Error("Signing in with a name is only for development builds.");
  }
  auth.signInAs(name);
  await refreshSession();
}

/** Thrown by signOut when changes made here have not reached the server. */
export class UnsyncedChangesError extends Error {
  constructor() {
    super("Some changes have not reached the server yet. Signing out now removes them from this browser.");
    this.name = "UnsyncedChangesError";
  }
}

/**
 * Pushes anything not yet on the server, then signs out and removes the work
 * from this browser. If the push fails, throws UnsyncedChangesError and stays
 * signed in, unless `discardUnsynced` is true.
 */
export async function signOut({ discardUnsynced = false } = {}) {
  const { auth } = await load();
  if (engine) {
    // The browser's copy is about to go: make sure the server really has everything.
    await engine.syncNow({ full: true });
    if (engine.getStatus().state !== "synced" && !discardUnsynced) throw new UnsyncedChangesError();
  }
  stopEngine();
  clearCache();
  update({ session: null, sync: null, account: null });
  await auth.signOut();
}

/** Syncs now, checking everything on the server. Resolves when done; the outcome is in the snapshot. */
export async function syncNow() {
  await engine?.syncNow({ full: true });
}

/**
 * Deletes everything this user has stored on the server and in this browser.
 * The account, its organization memberships and the session stay. If the
 * server can't be reached, nothing is removed here and syncing carries on.
 */
export async function wipeData() {
  const { remote, forgetAssets } = await load();
  const running = engine;
  stopEngine();
  // A sync already under way could otherwise write a record back after the wipe.
  await running?.settled();
  try {
    await remote.removeAll();
    clearCache();
    forgetAssets();
  } finally {
    // Starts a new engine, which begins from the now empty copy.
    await refreshSession();
  }
}

/** Finishes a redirect sign-in. Returns the path to go back to. */
export async function completeSignIn(url: string) {
  const { auth } = await load();
  return auth.handleCallback(url);
}

export const platformMode = snapshot.mode;
export const platformAuthKind = config.auth;

/**
 * The browser copy of the visitor's work, and the one place the app stores it.
 *
 * The copy lives in IndexedDB, which browsers let a site fill far beyond
 * localStorage's ~5 MB. Stores read and write it synchronously all the same:
 * this module keeps the whole copy in memory, loads it once when the page
 * opens (`isCacheReady`), and saves each write to IndexedDB right away. Work
 * saved in localStorage by an earlier version, or seeded there by a test, is
 * moved into IndexedDB on that first load. Where IndexedDB can't be opened,
 * the copy stays in localStorage as before.
 *
 * In every setup the app reads and writes this copy, so typing never waits on
 * a network. When a remote data store is configured (see ./config.ts), the
 * sync engine (./sync.ts) copies changes between this cache and the server: it
 * listens for local writes, and writes what it pulls back here with
 * `applyExternalChange`, which the stores pick up like a change made in
 * another tab.
 */

/** The storage keys that hold the visitor's work. Tests seed these in localStorage. */
export const CACHE_KEYS = {
  library: "a11y-studio-library-v1",
  legacyDraft: "a11y-studio-template",
  drafts: "a11y-studio-document-drafts-v1",
  documents: "a11y-studio-documents-v1",
  /** What the sync engine last saw on the server. Only written when a remote store is configured. */
  syncState: "a11y-studio-sync-v1",
} as const;

export type CacheKey = (typeof CACHE_KEYS)[keyof typeof CACHE_KEYS];

/** The keys the sync engine copies to a remote store. */
export const SYNCED_KEYS: readonly CacheKey[] = [
  CACHE_KEYS.library,
  CACHE_KEYS.drafts,
  CACHE_KEYS.documents,
];

/** The IndexedDB database and object store that hold the copy. */
export const CACHE_DATABASE = { name: "a11y-studio", store: "cache", version: 1 } as const;

const ALL_KEYS = Object.values(CACHE_KEYS) as CacheKey[];
const CHANNEL_NAME = "a11y-studio-cache";

type Listener = () => void;

const externalListeners = new Map<string, Set<Listener>>();
const localWriteListeners = new Set<(key: CacheKey) => void>();
const statusListeners = new Set<Listener>();

/** Where the copy is kept. "pending" until the first load finishes. */
type Backend = "pending" | "indexeddb" | "localstorage";
let backend: Backend = "localstorage";
let database: IDBDatabase | null = null;
let channel: BroadcastChannel | null = null;
const memory = new Map<CacheKey, string | null>();
let persistFailed = false;
let readyPromise: Promise<void> = Promise.resolve();

function emitExternal(key: string | null) {
  const targets = key === null
    ? [...externalListeners.values()]
    : [externalListeners.get(key)].filter((set): set is Set<Listener> => Boolean(set));
  for (const set of targets) for (const listener of [...set]) listener();
}

function emitStatus() {
  for (const listener of [...statusListeners]) listener();
}

function setPersistFailed(failed: boolean) {
  if (persistFailed === failed) return;
  persistFailed = failed;
  emitStatus();
}

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = window.indexedDB.open(CACHE_DATABASE.name, CACHE_DATABASE.version);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(CACHE_DATABASE.store)) {
        open.result.createObjectStore(CACHE_DATABASE.store);
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("IndexedDB is blocked"));
  });
}

/** Saves one key to IndexedDB. Transactions on one store run in the order they were made. */
function persist(key: CacheKey, value: string | null) {
  if (!database) return;
  let tx: IDBTransaction;
  try {
    tx = database.transaction(CACHE_DATABASE.store, "readwrite");
    const store = tx.objectStore(CACHE_DATABASE.store);
    if (value === null) store.delete(key);
    else store.put(value, key);
  } catch {
    setPersistFailed(true);
    return;
  }
  tx.oncomplete = () => {
    setPersistFailed(false);
    channel?.postMessage({ key });
  };
  // Usually QuotaExceededError: the browser has no more room for this site.
  tx.onabort = () => setPersistFailed(true);
}

async function readFromDatabase(key: CacheKey) {
  if (!database) return null;
  const tx = database.transaction(CACHE_DATABASE.store, "readonly");
  const value = await request(tx.objectStore(CACHE_DATABASE.store).get(key));
  return typeof value === "string" ? value : null;
}

async function hydrate() {
  try {
    database = await openDatabase();
  } catch {
    database = null;
    backend = "localstorage";
    emitExternal(null);
    emitStatus();
    return;
  }
  // Another version of the app upgraded the database: let it, and reload then.
  database.onversionchange = () => database?.close();

  try {
    const tx = database.transaction(CACHE_DATABASE.store, "readonly");
    const store = tx.objectStore(CACHE_DATABASE.store);
    const values = await Promise.all(ALL_KEYS.map((key) => request(store.get(key))));
    ALL_KEYS.forEach((key, index) => {
      const value = values[index];
      memory.set(key, typeof value === "string" ? value : null);
    });
  } catch {
    for (const key of ALL_KEYS) memory.set(key, null);
  }

  // Move work saved in localStorage (by an earlier version, or a test) over.
  for (const key of ALL_KEYS) {
    let legacy: string | null = null;
    try {
      legacy = window.localStorage.getItem(key);
    } catch {
      break;
    }
    if (legacy === null) continue;
    memory.set(key, legacy);
    try {
      const tx = database.transaction(CACHE_DATABASE.store, "readwrite");
      tx.objectStore(CACHE_DATABASE.store).put(legacy, key);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      window.localStorage.removeItem(key);
    } catch {
      // Kept in localStorage too, so nothing is lost; tried again next load.
    }
  }

  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<{ key?: unknown }>) => {
      const key = event.data?.key;
      if (key !== null && !ALL_KEYS.includes(key as CacheKey)) return;
      // Another tab saved (or cleared) the copy: load what it wrote.
      const keys = key === null ? ALL_KEYS : [key as CacheKey];
      void Promise.all(
        keys.map(async (item) => {
          memory.set(item, await readFromDatabase(item).catch(() => memory.get(item) ?? null));
          emitExternal(item);
        }),
      );
    };
  }

  backend = "indexeddb";
  emitExternal(null);
  emitStatus();
}

if (typeof window !== "undefined") {
  // localStorage: another tab changed it. `key` is null when it was cleared.
  window.addEventListener("storage", (event) => {
    if (backend !== "localstorage") return;
    if (event.storageArea && event.storageArea !== window.localStorage) return;
    emitExternal(event.key);
  });
  if (typeof window.indexedDB !== "undefined") {
    backend = "pending";
    readyPromise = hydrate();
  }
}

/**
 * True once the copy has loaded. Before that, reads return nothing and writes
 * throw, so stores show their empty state and never save over unloaded work.
 * When it loads, every key's listeners run (see `onExternalChange`).
 */
export function isCacheReady() {
  return backend !== "pending";
}

/** Resolves when the copy has loaded. */
export function whenCacheReady() {
  return readyPromise;
}

/** Reads a key. Throws if storage is unavailable, like localStorage does. */
export function readCache(key: CacheKey): string | null {
  if (backend === "localstorage") return window.localStorage.getItem(key);
  return memory.get(key) ?? null;
}

/**
 * Writes a key. Throws if the write fails (localStorage full, or the copy
 * hasn't loaded yet), so callers can report it. With IndexedDB the save
 * finishes a moment later; if it fails, `getCacheStatus().persistFailed`
 * turns true. Tells the sync engine about the change.
 */
export function writeCache(key: CacheKey, value: string) {
  if (backend === "pending") throw new Error("The browser copy hasn't loaded yet.");
  if (backend === "localstorage") window.localStorage.setItem(key, value);
  else {
    memory.set(key, value);
    persist(key, value);
  }
  for (const listener of localWriteListeners) listener(key);
}

/**
 * Runs `listener` when a key changes from outside this tab's stores: another
 * tab, the sync engine, or the copy finishing its first load. Runs before
 * React subscribers that were added later, so stores can drop their caches
 * first. Returns an unsubscribe.
 */
export function onExternalChange(key: CacheKey, listener: Listener) {
  let set = externalListeners.get(key);
  if (!set) externalListeners.set(key, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

/** Runs `listener` after this tab's stores write a key. Used by the sync engine. */
export function onLocalWrite(listener: (key: CacheKey) => void) {
  localWriteListeners.add(listener);
  return () => {
    localWriteListeners.delete(listener);
  };
}

/**
 * Replaces a key with a value that came from elsewhere (the remote store) and
 * tells the stores to re-read it. Does not count as a local write.
 * Returns false if the write failed.
 */
export function applyExternalChange(key: CacheKey, value: string | null) {
  if (backend === "pending") return false;
  if (backend === "localstorage") {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      return false;
    }
  } else {
    memory.set(key, value);
    persist(key, value);
  }
  emitExternal(key);
  return true;
}

/** Removes the visitor's work from this browser (used when signing out). */
export function clearCache() {
  for (const key of ALL_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Storage unavailable: nothing to remove.
    }
    if (backend !== "localstorage") {
      memory.set(key, null);
      persist(key, null);
    }
    emitExternal(key);
  }
}

export type CacheStatus = {
  ready: boolean;
  /** Where the copy is kept. */
  backend: "indexeddb" | "localstorage" | "pending";
  /** The last save to IndexedDB failed, most likely because the browser is out of room. */
  persistFailed: boolean;
};

let statusSnapshot: CacheStatus | undefined;

/** The cache's state, for the storage notice and the Settings page. Stable between changes. */
export function getCacheStatus(): CacheStatus {
  if (
    !statusSnapshot ||
    statusSnapshot.backend !== backend ||
    statusSnapshot.persistFailed !== persistFailed
  ) {
    statusSnapshot = { ready: isCacheReady(), backend, persistFailed };
  }
  return statusSnapshot;
}

/** Runs `listener` when `getCacheStatus()` changes. Returns an unsubscribe. */
export function subscribeCacheStatus(listener: Listener) {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

/** About how many bytes the copy takes, counting each character as two (UTF-16). */
export function estimateCacheSize() {
  let chars = 0;
  for (const key of ALL_KEYS) chars += readCache(key)?.length ?? 0;
  return chars * 2;
}

/**
 * Copies the visitor's work between the browser cache and a remote store.
 *
 * Offline first: the app always reads and writes the cache (./local-cache.ts),
 * and this engine pushes local changes and pulls remote ones in the
 * background. Nothing waits on it, and work made offline is pushed later.
 *
 * For each record the engine remembers the version and content hash it last
 * agreed with the server on (the "base"). A record whose content differs from
 * its base was changed here; a remote change to a record whose content still
 * matches its base is applied here. When both changed:
 * - an edit beats a removal, on either side, so nothing typed is lost;
 * - otherwise this device's copy is pushed over the server's (last writer wins).
 *
 * A server restored from a backup is missing its newest writes, and its change
 * list can't say so. So once a day, on "Sync now", and whenever a write is
 * refused, the engine compares the server's whole list with what it last
 * agreed on. Anything missing there, or older than agreed, is pushed again.
 */
import { CACHE_KEYS, applyExternalChange, onLocalWrite, readCache, writeCache, SYNCED_KEYS, type CacheKey } from "./local-cache";
import { CODECS, isRecordKind, recordKey, type CacheCodec, type LocalRecord } from "./codecs";
import { AuthRequiredError, OfflineError, type RemoteRecord, type RemoteStore } from "./types";

type BaseEntry = {
  version: string;
  /** Hash of the content both sides had; null when the server holds a removal. */
  hash: string | null;
  /** Server time of that version. A restored server can reuse a version, but its clock doesn't go back. */
  at?: string;
};

type SyncState = {
  userId: string;
  cursor?: string;
  /** When the server's whole list was last compared with `base`. */
  checkedAt?: string;
  base: Record<string, BaseEntry>;
};

export type SyncStatus = {
  state: "idle" | "syncing" | "synced" | "offline" | "auth" | "error";
  lastSyncedAt?: string;
  message?: string;
};

export type AssetTransform = {
  extract(data: unknown): Promise<unknown>;
  inline(data: unknown): Promise<unknown>;
};

/** A fast 53-bit string hash (cyrb53), enough to tell whether content changed. */
export function contentHash(data: unknown) {
  const text = JSON.stringify(data) ?? "";
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const FULL_CHECK_MS = 24 * 60 * 60_000;

/** The very version last agreed on, not a later write that was given its number. */
function sameVersion(base: BaseEntry | undefined, record: RemoteRecord) {
  return base?.version === record.version && (base.at === undefined || Date.parse(base.at) === Date.parse(record.updatedAt));
}

/** The server holds an older copy than one it had already accepted: it was restored from a backup. */
function wentBack(base: BaseEntry | undefined, record: RemoteRecord) {
  return base?.at !== undefined && Date.parse(record.updatedAt) < Date.parse(base.at);
}

function readState(userId: string): { state: SyncState; otherUser: boolean } {
  let stored: unknown;
  try {
    stored = JSON.parse(readCache(CACHE_KEYS.syncState) ?? "null");
  } catch {
    stored = null;
  }
  if (
    typeof stored === "object" && stored !== null &&
    "userId" in stored && typeof stored.userId === "string" &&
    "base" in stored && typeof stored.base === "object" && stored.base !== null
  ) {
    if (stored.userId === userId) return { state: stored as SyncState, otherUser: false };
    return { state: { userId, base: {} }, otherUser: true };
  }
  return { state: { userId, base: {} }, otherUser: false };
}

export type SyncEngineOptions = {
  remote: RemoteStore;
  assets: AssetTransform;
  userId: string;
  /** Writes changes that a store holds only in memory (document drafts). */
  flushLocal?: () => void;
  /** Called once, before the first sync, when the cache holds another user's work. */
  onOtherUserData?: () => void;
  /** Called when the server turns out to have lost writes, so images may be missing there too. */
  onServerRestored?: () => void;
  /** Milliseconds to wait after a local change before pushing. */
  pushDelayMs?: number;
  /** Milliseconds between pulls while the page is open. 0 turns polling off. */
  pollMs?: number;
};

export class SyncEngine {
  private state: SyncState;
  private status: SyncStatus = { state: "idle" };
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private checkAll = false;
  private refused = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private poll: ReturnType<typeof setInterval> | undefined;
  private stops: (() => void)[] = [];
  private stopped = false;

  constructor(private readonly options: SyncEngineOptions) {
    const { state, otherUser } = readState(options.userId);
    if (otherUser) options.onOtherUserData?.();
    this.state = state;
    this.saveState();
  }

  getStatus() {
    return this.status;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Starts syncing now, after local changes, on an interval, and when the page comes back. */
  start() {
    this.stopped = false;
    this.stops.push(
      onLocalWrite((key: CacheKey) => {
        if (SYNCED_KEYS.includes(key)) this.schedule(this.options.pushDelayMs ?? 1500);
      }),
    );
    if (typeof window !== "undefined") {
      const soon = () => this.schedule(0);
      const visible = () => {
        if (document.visibilityState === "visible") soon();
      };
      window.addEventListener("online", soon);
      document.addEventListener("visibilitychange", visible);
      this.stops.push(() => {
        window.removeEventListener("online", soon);
        document.removeEventListener("visibilitychange", visible);
      });
    }
    const pollMs = this.options.pollMs ?? 30_000;
    if (pollMs > 0) this.poll = setInterval(() => this.schedule(0), pollMs);
    return this.syncNow();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearInterval(this.poll);
    for (const stop of this.stops.splice(0)) stop();
  }

  /** After stop(): resolves once a sync that was already running has finished, so nothing is written later. */
  async settled() {
    await this.running;
  }

  /**
   * Pulls and pushes now. Resolves when the cache and the server agree, or on
   * error. `full` also compares the server's whole list (see the top).
   */
  syncNow({ full = false } = {}): Promise<void> {
    if (full) this.checkAll = true;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        let rounds = 0;
        do {
          this.again = false;
          await this.round();
          rounds += 1;
        } while (this.again && !this.stopped && rounds < 4);
        if (this.refused) throw new Error("Some changes could not be saved to the server yet. They are kept in this browser.");
        this.setStatus({ state: "synced", lastSyncedAt: new Date().toISOString() });
      } catch (error) {
        this.setStatus(this.statusFor(error));
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private schedule(delayMs: number) {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.syncNow(), delayMs);
  }

  private statusFor(error: unknown): SyncStatus {
    const lastSyncedAt = this.status.lastSyncedAt;
    if (error instanceof AuthRequiredError) return { state: "auth", lastSyncedAt, message: error.message };
    if (error instanceof OfflineError) return { state: "offline", lastSyncedAt, message: error.message };
    const message = error instanceof Error ? error.message : "Syncing failed.";
    return { state: "error", lastSyncedAt, message };
  }

  private setStatus(status: SyncStatus) {
    this.status = status;
    for (const listener of this.listeners) listener();
  }

  private saveState() {
    try {
      writeCache(CACHE_KEYS.syncState, JSON.stringify(this.state));
    } catch {
      // Storage full: the next successful write saves it.
    }
  }

  private async round() {
    this.setStatus({ ...this.status, state: "syncing" });
    this.options.flushLocal?.();
    await this.pull();
    await this.push();
  }

  private async pull() {
    // All pages first, so related records (the builder draft and the
    // templates) arrive in the cache together.
    const checked = this.state.checkedAt === undefined ? NaN : Date.parse(this.state.checkedAt);
    const full = this.checkAll || !(Math.abs(Date.now() - checked) < FULL_CHECK_MS);
    const changes = new Map<string, RemoteRecord>();
    let cursor = full ? undefined : this.state.cursor;
    for (;;) {
      const page = await this.options.remote.changes(cursor);
      for (const record of page.records) {
        if (isRecordKind(record.kind)) changes.set(recordKey(record.kind, record.id), record);
      }
      cursor = page.cursor;
      if (!page.more) break;
    }

    // Swap asset references for data URLs before touching the cache, so the
    // part below runs without awaiting and cannot interleave with typing.
    const inlined = new Map<string, unknown>();
    for (const [key, record] of changes) {
      if (record.deleted) continue;
      if (sameVersion(this.state.base[key], record)) continue;
      inlined.set(key, await this.options.assets.inline(record.data));
    }

    let restored = [...changes].some(([key, record]) => wentBack(this.state.base[key], record));
    for (const codec of CODECS) this.applyPulled(codec, changes, inlined);
    if (full) {
      // Removed records are listed too, so one that isn't there at all was lost: push it as new.
      for (const key of Object.keys(this.state.base)) {
        if (changes.has(key)) continue;
        delete this.state.base[key];
        restored = true;
      }
      this.state.checkedAt = new Date().toISOString();
      this.checkAll = false;
    }
    if (restored) this.options.onServerRestored?.();
    this.state.cursor = cursor;
    this.saveState();
  }

  private applyPulled(codec: CacheCodec, changes: Map<string, RemoteRecord>, inlined: Map<string, unknown>) {
    const relevant = [...changes].filter(([, record]) => codec.kinds.includes(record.kind));
    if (relevant.length === 0) return;
    const raw = readCache(codec.key);
    const local = codec.split(raw);
    if (!local) throw new Error("Saved work in this browser could not be read, so it was not synced.");

    const upserts: LocalRecord[] = [];
    const removals: LocalRecord[] = [];
    for (const [key, record] of relevant) {
      const base = this.state.base[key];
      if (base && sameVersion(base, record)) {
        base.at = record.updatedAt;
        continue;
      }
      const at = record.updatedAt;
      const mine = local.get(key);
      const mineHash = mine ? contentHash(mine.data) : null;
      const changedHere = mine ? !base || base.hash !== mineHash : Boolean(base && base.hash !== null);

      if (record.deleted) {
        if (!mine) delete this.state.base[key];
        else if (!changedHere && !wentBack(base, record)) {
          removals.push(mine);
          delete this.state.base[key];
        } else {
          // Edited here, removed there: keep the edit; the push writes it back.
          this.state.base[key] = { version: record.version, hash: null, at };
        }
        continue;
      }

      const data = inlined.get(key);
      const theirHash = contentHash(data);
      if (mine && mineHash === theirHash) {
        this.state.base[key] = { version: record.version, hash: theirHash, at };
      } else if (wentBack(base, record)) {
        // Theirs is an old copy from a backup: the push writes this device's copy, or its removal, over it.
        this.state.base[key] = { version: record.version, hash: theirHash, at };
      } else if (!changedHere || !mine) {
        // Not changed here, or removed here but edited there: take theirs.
        upserts.push({ kind: record.kind, id: record.id, data });
        this.state.base[key] = { version: record.version, hash: theirHash, at };
      } else {
        // Both edited: keep this device's copy; the push writes it over theirs.
        this.state.base[key] = { version: record.version, hash: base?.hash ?? null, at };
      }
    }
    if (upserts.length > 0 || removals.length > 0) {
      if (!applyExternalChange(codec.key, codec.merge(raw, upserts, removals))) {
        throw new Error("This browser's storage is full, so changes from the server could not be saved.");
      }
    }
  }

  private async push() {
    this.refused = false;
    // Someone else wrote in between, or the server was restored: compare everything, then try again.
    const refuse = () => {
      this.refused = true;
      this.checkAll = true;
      this.again = true;
    };
    for (const codec of CODECS) {
      const local = codec.split(readCache(codec.key));
      if (!local) continue;
      const keys = new Set([
        ...local.keys(),
        ...Object.keys(this.state.base).filter((key) => codec.kinds.some((kind) => key.startsWith(`${kind}:`))),
      ]);
      for (const key of keys) {
        if (this.stopped) return;
        const mine = local.get(key);
        const base = this.state.base[key];
        if (mine) {
          const hash = contentHash(mine.data);
          if (base && base.hash === hash) continue;
          const data = await this.options.assets.extract(mine.data);
          const result = await this.options.remote.put(mine.kind, mine.id, data, base?.version ?? null);
          if (result.ok) this.state.base[key] = { version: result.version, hash, at: result.updatedAt };
          else refuse();
        } else if (base) {
          if (base.hash === null) {
            delete this.state.base[key];
          } else {
            const [kind, ...rest] = key.split(":");
            if (!isRecordKind(kind)) continue;
            const result = await this.options.remote.remove(kind, rest.join(":"), base.version);
            if (result.ok) delete this.state.base[key];
            else refuse();
          }
        }
        this.saveState();
      }
    }
  }
}

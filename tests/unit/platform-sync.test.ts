/**
 * The sync engine (app/lib/platform/sync.ts), on two simulated devices that
 * share one account, against an in-memory remote store with the same
 * versioning rules as the reference server's repositories.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RemoteRecord, RemoteStore, RecordKind, AssetStore } from "../../app/lib/platform/types";

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

// One window, whose localStorage is swapped to switch "device".
let currentStorage = new MemoryStorage();
const fakeWindow = new EventTarget();
// A real getter (Object.assign would copy one value), so swapping devices works.
Object.defineProperty(fakeWindow, "localStorage", { get: () => currentStorage });
(globalThis as { window?: unknown }).window = fakeWindow;

type Sync = typeof import("../../app/lib/platform/sync");
type Cache = typeof import("../../app/lib/platform/local-cache");
type Assets = typeof import("../../app/lib/platform/assets");
let sync: Sync;
let cache: Cache;
let assets: Assets;

beforeAll(async () => {
  sync = await import("../../app/lib/platform/sync");
  cache = await import("../../app/lib/platform/local-cache");
  assets = await import("../../app/lib/platform/assets");
});

function createRemote() {
  let seq = 0;
  const rows = new Map<string, RemoteRecord & { seq: number }>();
  const write = (kind: RecordKind, id: string, data: unknown, deleted: boolean) => {
    seq += 1;
    const row = { kind, id, version: String(seq), updatedAt: new Date(seq * 1000).toISOString(), seq, ...(deleted ? { deleted: true } : { data: structuredClone(data) }) };
    rows.set(`${kind}:${id}`, row);
    return { ok: true as const, version: row.version, updatedAt: row.updatedAt };
  };
  const remote: RemoteStore = {
    kind: "memory",
    async changes(cursor) {
      const after = Number(cursor ?? 0);
      const page = [...rows.values()].filter((row) => row.seq > after).sort((a, b) => a.seq - b.seq);
      return {
        records: page.map(({ seq: _seq, ...record }) => structuredClone(record)),
        cursor: String(page.at(-1)?.seq ?? after),
      };
    },
    async put(kind, id, data, baseVersion) {
      const current = rows.get(`${kind}:${id}`);
      const ok = baseVersion === null ? !current || current.deleted : current?.version === baseVersion;
      return ok ? write(kind, id, data, false) : { ok: false, conflict: current ?? null };
    },
    async remove(kind, id, baseVersion) {
      const current = rows.get(`${kind}:${id}`);
      return current?.version === baseVersion ? write(kind, id, undefined, true) : { ok: false, conflict: current ?? null };
    },
    async removeAll() {
      for (const row of [...rows.values()]) if (!row.deleted) write(row.kind, row.id, undefined, true);
    },
  };
  return { remote, rows };
}

function createAssetStore() {
  const blobs = new Map<string, Blob>();
  const store: AssetStore = {
    kind: "memory",
    async put(hash, bytes) {
      blobs.set(hash, bytes);
    },
    async get(hash) {
      const blob = blobs.get(hash);
      if (!blob) throw new Error("missing");
      return blob;
    },
  };
  return { store, blobs };
}

const template = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  title,
  language: "en",
  blocks: [{ id: `${id}-p`, type: "paragraph", textContent: title }],
  ...extra,
});

class Device {
  storage = new MemoryStorage();
  engine: InstanceType<Sync["SyncEngine"]>;
  constructor(remote: RemoteStore, assetTransform: { extract(data: unknown): Promise<unknown>; inline(data: unknown): Promise<unknown> }, userId = "alice", onOther?: () => void) {
    this.use();
    this.engine = new sync.SyncEngine({ remote, assets: assetTransform, userId, pollMs: 0, onOtherUserData: onOther });
  }
  use() {
    currentStorage = this.storage;
  }
  async sync() {
    this.use();
    await this.engine.syncNow();
    expect(this.engine.getStatus().state, this.engine.getStatus().message).toBe("synced");
  }
  library() {
    this.use();
    return JSON.parse(cache.readCache(cache.CACHE_KEYS.library) ?? "null") as { draft?: unknown; templates: { id: string; title: string }[] } | null;
  }
  setLibrary(value: unknown) {
    this.use();
    cache.writeCache(cache.CACHE_KEYS.library, JSON.stringify(value));
  }
}

describe("sync engine", () => {
  let remote: ReturnType<typeof createRemote>;
  beforeEach(() => {
    remote = createRemote();
  });

  it("uploads local work on first sign-in and copies it to another device", async () => {
    const a = new Device(remote.remote, assets.inlineAssets);
    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One"), template("t2", "Two")] });
    a.use();
    cache.writeCache(cache.CACHE_KEYS.documents, JSON.stringify({ documents: [{ id: "d1", title: "Doc" }] }));
    await a.sync();
    expect([...remote.rows.keys()].sort()).toEqual(["builder:draft", "document:d1", "template:t1", "template:t2"]);

    const b = new Device(remote.remote, assets.inlineAssets);
    await b.sync();
    expect(b.library()?.templates.map((item) => item.id).sort()).toEqual(["t1", "t2"]);
    expect(b.library()?.draft).toEqual(template("draft", "Draft"));
  });

  it("does nothing when nothing changed", async () => {
    const a = new Device(remote.remote, assets.inlineAssets);
    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One")] });
    await a.sync();
    const before = remote.rows.get("template:t1")?.version;
    await a.sync();
    expect(remote.rows.get("template:t1")?.version).toBe(before);
  });

  it("copies edits and removals between devices", async () => {
    const a = new Device(remote.remote, assets.inlineAssets);
    const b = new Device(remote.remote, assets.inlineAssets);
    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One"), template("t2", "Two")] });
    await a.sync();
    await b.sync();

    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One, edited")] });
    await a.sync();
    expect(remote.rows.get("template:t2")?.deleted).toBe(true);
    await b.sync();
    expect(b.library()?.templates).toEqual([template("t1", "One, edited")]);
  });

  it("keeps an edit made on one device when another removed the same item", async () => {
    const a = new Device(remote.remote, assets.inlineAssets);
    const b = new Device(remote.remote, assets.inlineAssets);
    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One")] });
    await a.sync();
    await b.sync();

    a.setLibrary({ draft: template("draft", "Draft"), templates: [] });
    await a.sync();
    b.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One, edited on B")] });
    await b.sync();
    expect(b.library()?.templates).toEqual([template("t1", "One, edited on B")]);
    await a.sync();
    expect(a.library()?.templates).toEqual([template("t1", "One, edited on B")]);
  });

  it("when both devices edit, the one that syncs last wins, and both converge", async () => {
    const a = new Device(remote.remote, assets.inlineAssets);
    const b = new Device(remote.remote, assets.inlineAssets);
    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One")] });
    await a.sync();
    await b.sync();

    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "A's edit")] });
    b.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "B's edit")] });
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.library()?.templates[0].title).toBe("B's edit");
    expect(b.library()?.templates[0].title).toBe("B's edit");
  });

  it("stores images once, by hash, and restores them on the other device", async () => {
    const assetStore = createAssetStore();
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==";
    const a = new Device(remote.remote, new assets.AssetCodec(assetStore.store));
    a.setLibrary({
      draft: template("draft", "Draft", { logo: { src: png, alt: "Logo" } }),
      templates: [template("t1", "One", { logo: { src: png, alt: "Logo" } })],
    });
    await a.sync();
    expect(assetStore.blobs.size).toBe(1);
    const stored = JSON.stringify(remote.rows.get("template:t1")?.data);
    expect(stored).not.toContain("data:image");
    expect(stored).toMatch(/a11y-asset:sha256-[0-9a-f]{64}/);

    const b = new Device(remote.remote, new assets.AssetCodec(assetStore.store));
    await b.sync();
    expect(b.library()?.templates[0]).toEqual(template("t1", "One", { logo: { src: png, alt: "Logo" } }));
  });

  it("clears another account's work before syncing a new account", async () => {
    const a = new Device(remote.remote, assets.inlineAssets, "alice");
    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("private", "Alice's")] });
    await a.sync();

    const otherRemote = createRemote();
    let cleared = false;
    a.use();
    const bob = new sync.SyncEngine({
      remote: otherRemote.remote,
      assets: assets.inlineAssets,
      userId: "bob",
      pollMs: 0,
      onOtherUserData: () => {
        cleared = true;
        cache.clearCache();
      },
    });
    await bob.syncNow();
    expect(cleared).toBe(true);
    expect(otherRemote.rows.has("template:private")).toBe(false);
  });

  it("removes everything on other devices after the account's data is deleted", async () => {
    const a = new Device(remote.remote, assets.inlineAssets);
    const b = new Device(remote.remote, assets.inlineAssets);
    a.setLibrary({ draft: template("draft", "Draft"), templates: [template("t1", "One")] });
    await a.sync();
    await b.sync();
    await remote.remote.removeAll();
    await b.sync();
    expect(b.library()?.templates).toEqual([]);
    expect([...remote.rows.values()].every((row) => row.deleted)).toBe(true);
  });
});

describe("images after the server's copies were deleted", () => {
  it("are uploaded again once forgotten", async () => {
    const { store, blobs } = createAssetStore();
    const codec = new assets.AssetCodec(store);
    const data = { logo: "data:image/png;base64,iVBORw0KGgo=" };
    await codec.extract(data);
    expect(blobs.size).toBe(1);
    blobs.clear();
    codec.forget();
    await codec.extract(data);
    expect(blobs.size).toBe(1);
  });
});

describe("cache codecs", () => {
  it("split and merge round-trip, keeping order and putting new items first", async () => {
    const { CODECS } = await import("../../app/lib/platform/codecs");
    const library = CODECS[0];
    const raw = JSON.stringify({ draft: template("d", "D"), templates: [template("a", "A"), template("b", "B")] });
    const records = library.split(raw)!;
    expect([...records.keys()]).toEqual(["builder:draft", "template:a", "template:b"]);
    const merged = JSON.parse(
      library.merge(raw, [{ kind: "template", id: "c", data: template("c", "C") }, { kind: "template", id: "b", data: template("b", "B2") }], [
        { kind: "template", id: "a", data: null },
      ]),
    );
    expect(merged.templates.map((item: { id: string; title: string }) => `${item.id}:${item.title}`)).toEqual(["c:C", "b:B2"]);
    expect(library.split("not json")).toBeNull();
  });
});

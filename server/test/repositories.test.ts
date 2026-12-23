/**
 * One contract, every repository. A new adapter (MySQL, MongoDB, ...) should
 * pass these unchanged: add it to the lists below.
 *
 * PostgreSQL runs only when TEST_DATABASE_URL points at a throwaway database.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createFsBlobs } from "../src/blobs/fs.ts";
import { createMemoryBlobs, createMemoryRecords } from "../src/repos/memory.ts";
import { openSqlite } from "../src/repos/sqlite.ts";
import type { BlobRepository, RecordRepository } from "../src/types.ts";

const cleanups: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const cleanup of cleanups) await cleanup();
});

const recordRepos: [string, () => Promise<RecordRepository>][] = [
  ["memory", async () => createMemoryRecords()],
  ["sqlite", async () => openSqlite(":memory:").records],
];
const blobRepos: [string, () => Promise<BlobRepository>][] = [
  ["memory", async () => createMemoryBlobs()],
  ["sqlite", async () => openSqlite(":memory:").blobs],
  [
    "fs",
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "a11y-blobs-"));
      cleanups.push(() => rm(dir, { recursive: true, force: true }));
      return createFsBlobs(dir);
    },
  ],
];

if (process.env.TEST_DATABASE_URL) {
  const url = process.env.TEST_DATABASE_URL;
  const { openPostgres } = await import("../src/repos/postgres.ts");
  recordRepos.push([
    "postgres",
    async () => {
      const { records } = await openPostgres(url);
      // Unique users per run keep runs apart in a shared test database.
      cleanups.push(() => records.close());
      return records;
    },
  ]);
  blobRepos.push(["postgres", async () => (await openPostgres(url)).blobs]);
}

const run = `${Date.now()}`;

describe.each(recordRepos)("%s records", (_name, open) => {
  it("creates, lists, updates with the right version, and refuses a stale one", async () => {
    const repo = await open();
    const user = `alice-${run}`;
    const created = await repo.put(user, "template", "t1", '{"title":"One"}', null);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const again = await repo.put(user, "template", "t1", '{"title":"Dup"}', null);
    expect(again.ok).toBe(false);

    const updated = await repo.put(user, "template", "t1", '{"title":"Two"}', created.version);
    expect(updated.ok).toBe(true);
    const stale = await repo.put(user, "template", "t1", '{"title":"Stale"}', created.version);
    expect(stale).toMatchObject({ ok: false, current: { data: '{"title":"Two"}' } });

    const all = await repo.changes(user, "", 100);
    expect(all.records).toHaveLength(1);
    expect(all.records[0]).toMatchObject({ kind: "template", id: "t1", deleted: false, data: '{"title":"Two"}' });
    const none = await repo.changes(user, all.cursor, 100);
    expect(none.records).toEqual([]);
    expect(none.cursor).toBe(all.cursor);
  });

  it("keeps users apart", async () => {
    const repo = await open();
    await repo.put(`a-${run}`, "document", "d1", "{}", null);
    expect((await repo.changes(`b-${run}`, "", 100)).records).toEqual([]);
  });

  it("removes with tombstones, allows re-creating, and removes everything for one user", async () => {
    const repo = await open();
    const user = `bob-${run}`;
    const first = await repo.put(user, "drafts", "t1", "{}", null);
    if (!first.ok) throw new Error("put failed");
    expect((await repo.remove(user, "drafts", "t1", "nope")).ok).toBe(false);
    const removed = await repo.remove(user, "drafts", "t1", first.version);
    expect(removed.ok).toBe(true);
    const page = await repo.changes(user, "", 100);
    expect(page.records[0]).toMatchObject({ id: "t1", deleted: true });
    expect(page.records[0].data).toBeUndefined();

    expect((await repo.put(user, "drafts", "t1", '{"back":true}', null)).ok).toBe(true);
    await repo.put(user, "template", "t2", "{}", null);
    const before = await repo.changes(user, "", 100);
    await repo.removeAll(user);
    const after = await repo.changes(user, before.cursor, 100);
    expect(after.records.map((record) => [record.id, record.deleted]).sort()).toEqual([["t1", true], ["t2", true]]);
  });

  it("reads one record and counts what a user stores", async () => {
    const repo = await open();
    const user = `usage-${run}`;
    expect(await repo.get(user, "template", "nope")).toBeNull();
    expect(await repo.usage(user)).toEqual({ records: 0, bytes: 0 });
    const created = await repo.put(user, "template", "t1", '{"title":"One"}', null);
    await repo.put(user, "document", "d1", '{"a":1}', null);
    expect(await repo.get(user, "template", "t1")).toMatchObject({ id: "t1", deleted: false, data: '{"title":"One"}' });
    expect(await repo.usage(user)).toEqual({ records: 2, bytes: '{"title":"One"}'.length + '{"a":1}'.length });
    if (!created.ok) throw new Error("put failed");
    await repo.remove(user, "template", "t1", created.version);
    expect(await repo.get(user, "template", "t1")).toMatchObject({ deleted: true });
    expect(await repo.usage(user)).toEqual({ records: 1, bytes: '{"a":1}'.length });
  });

  it("pages through changes in order", async () => {
    const repo = await open();
    const user = `paging-${run}`;
    for (let index = 0; index < 5; index += 1) await repo.put(user, "template", `t${index}`, "{}", null);
    const first = await repo.changes(user, "", 2);
    expect(first.records.map((record) => record.id)).toEqual(["t0", "t1"]);
    expect(first.more).toBe(true);
    const second = await repo.changes(user, first.cursor, 10);
    expect(second.records.map((record) => record.id)).toEqual(["t2", "t3", "t4"]);
    expect(second.more).toBe(false);
  });
});

describe.each(blobRepos)("%s blobs", (_name, open) => {
  it("stores, reads, keeps users apart, and removes", async () => {
    const repo = await open();
    const hash = `sha256-${"a".repeat(64)}`;
    const bytes = new Uint8Array([1, 2, 3]);
    await repo.put(`u1-${run}`, hash, { contentType: "image/png", bytes });
    await repo.put(`u1-${run}`, hash, { contentType: "image/png", bytes });
    expect(await repo.get(`u1-${run}`, hash)).toEqual({ contentType: "image/png", bytes });
    expect(await repo.get(`u2-${run}`, hash)).toBeNull();
    expect(await repo.usage(`u1-${run}`)).toEqual({ bytes: 3 });
    expect(await repo.usage(`u2-${run}`)).toEqual({ bytes: 0 });
    await repo.removeAll(`u1-${run}`);
    expect(await repo.usage(`u1-${run}`)).toEqual({ bytes: 0 });
    expect(await repo.get(`u1-${run}`, hash)).toBeNull();
  });
});

/**
 * Keeps everything in memory. For trying the server and for tests: data is
 * gone when the process stops.
 */
import type {
  BlobRepository,
  ChangesResult,
  RecordKind,
  RecordRepository,
  StoredBlob,
  StoredRecord,
  WriteOutcome,
} from "../types.ts";

type Row = StoredRecord & { seq: number };

export function createMemoryRecords(): RecordRepository {
  const users = new Map<string, Map<string, Row>>();
  let seq = 0;

  const table = (userId: string) => {
    let rows = users.get(userId);
    if (!rows) users.set(userId, (rows = new Map()));
    return rows;
  };
  const strip = ({ seq: _seq, ...record }: Row): StoredRecord => record;

  function write(userId: string, kind: RecordKind, id: string, data: string | undefined): WriteOutcome {
    seq += 1;
    const updatedAt = new Date().toISOString();
    const row: Row = { kind, id, version: String(seq), updatedAt, deleted: data === undefined, seq, ...(data === undefined ? {} : { data }) };
    table(userId).set(`${kind}:${id}`, row);
    return { ok: true, version: row.version, updatedAt };
  }

  return {
    async changes(userId, since, limit): Promise<ChangesResult> {
      const after = Number(since || 0);
      const rows = [...table(userId).values()].filter((row) => row.seq > after).sort((a, b) => a.seq - b.seq);
      const page = rows.slice(0, limit);
      return {
        records: page.map(strip),
        cursor: String(page.at(-1)?.seq ?? after),
        more: rows.length > limit,
      };
    },
    async put(userId, kind, id, data, baseVersion) {
      const current = table(userId).get(`${kind}:${id}`);
      const matches = baseVersion === null ? !current || current.deleted : current?.version === baseVersion;
      if (!matches) return { ok: false, current: current ? strip(current) : null };
      return write(userId, kind, id, data);
    },
    async remove(userId, kind, id, baseVersion) {
      const current = table(userId).get(`${kind}:${id}`);
      if (!current || current.version !== baseVersion) return { ok: false, current: current ? strip(current) : null };
      return write(userId, kind, id, undefined);
    },
    async removeAll(userId) {
      for (const row of [...table(userId).values()]) {
        if (!row.deleted) write(userId, row.kind, row.id, undefined);
      }
    },
    async get(userId, kind, id) {
      const row = table(userId).get(`${kind}:${id}`);
      return row ? strip(row) : null;
    },
    async usage(userId) {
      let records = 0;
      let bytes = 0;
      for (const row of table(userId).values()) {
        if (row.deleted) continue;
        records += 1;
        bytes += row.data?.length ?? 0;
      }
      return { records, bytes };
    },
    async close() {},
  };
}

export function createMemoryBlobs(): BlobRepository {
  const blobs = new Map<string, StoredBlob>();
  return {
    async put(userId, hash, blob) {
      blobs.set(`${userId}\u0000${hash}`, blob);
    },
    async get(userId, hash) {
      return blobs.get(`${userId}\u0000${hash}`) ?? null;
    },
    async removeAll(userId) {
      for (const key of [...blobs.keys()]) if (key.startsWith(`${userId}\u0000`)) blobs.delete(key);
    },
    async usage(userId) {
      let bytes = 0;
      for (const [key, blob] of blobs) if (key.startsWith(`${userId}\u0000`)) bytes += blob.bytes.length;
      return { bytes };
    },
    async close() {},
  };
}

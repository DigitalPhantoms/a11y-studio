/**
 * SQLite, through Node's built-in node:sqlite (Node 22.13 or later). One file
 * on disk, no other service: the simplest durable setup for one server.
 */
import { DatabaseSync } from "node:sqlite";
import type { BlobRepository, RecordRepository, StoredRecord, WriteOutcome, RecordKind } from "../types.ts";

type Row = {
  kind: RecordKind;
  id: string;
  seq: number;
  updated_at: string;
  deleted: number;
  data: string | null;
};

function toRecord(row: Row): StoredRecord {
  return {
    kind: row.kind,
    id: row.id,
    version: String(row.seq),
    updatedAt: row.updated_at,
    deleted: row.deleted === 1,
    ...(row.deleted === 1 || row.data === null ? {} : { data: row.data }),
  };
}

export function openSqlite(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS a11y_records (
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      data TEXT,
      PRIMARY KEY (user_id, kind, id)
    );
    CREATE INDEX IF NOT EXISTS a11y_records_changes ON a11y_records (user_id, seq);
    CREATE TABLE IF NOT EXISTS a11y_seq (id INTEGER PRIMARY KEY CHECK (id = 1), value INTEGER NOT NULL);
    INSERT OR IGNORE INTO a11y_seq (id, value) VALUES (1, 0);
    CREATE TABLE IF NOT EXISTS a11y_blobs (
      user_id TEXT NOT NULL,
      hash TEXT NOT NULL,
      content_type TEXT NOT NULL,
      bytes BLOB NOT NULL,
      PRIMARY KEY (user_id, hash)
    );
  `);

  const nextSeq = db.prepare("UPDATE a11y_seq SET value = value + 1 WHERE id = 1 RETURNING value");
  const getRow = db.prepare("SELECT kind, id, seq, updated_at, deleted, data FROM a11y_records WHERE user_id = ? AND kind = ? AND id = ?");
  const upsert = db.prepare(`
    INSERT INTO a11y_records (user_id, kind, id, seq, updated_at, deleted, data) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, kind, id) DO UPDATE SET seq = excluded.seq, updated_at = excluded.updated_at,
      deleted = excluded.deleted, data = excluded.data
  `);
  const listChanges = db.prepare(
    "SELECT kind, id, seq, updated_at, deleted, data FROM a11y_records WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?",
  );
  const liveRows = db.prepare("SELECT kind, id FROM a11y_records WHERE user_id = ? AND deleted = 0");
  const recordUsage = db.prepare(
    "SELECT COUNT(*) AS records, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM a11y_records WHERE user_id = ? AND deleted = 0",
  );

  // node:sqlite is synchronous, so each function below runs without
  // interruption; the transaction makes it all-or-nothing.
  function transaction<T>(work: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function write(userId: string, kind: RecordKind, id: string, data: string | null): WriteOutcome {
    const { value } = nextSeq.get() as { value: number };
    const updatedAt = new Date().toISOString();
    upsert.run(userId, kind, id, value, updatedAt, data === null ? 1 : 0, data);
    return { ok: true, version: String(value), updatedAt };
  }

  const records: RecordRepository = {
    async changes(userId, since, limit) {
      const after = Number(since || 0);
      const rows = listChanges.all(userId, after, limit + 1) as Row[];
      const page = rows.slice(0, limit);
      return { records: page.map(toRecord), cursor: String(page.at(-1)?.seq ?? after), more: rows.length > limit };
    },
    async put(userId, kind, id, data, baseVersion) {
      return transaction(() => {
        const current = getRow.get(userId, kind, id) as Row | undefined;
        const matches = baseVersion === null ? !current || current.deleted === 1 : current !== undefined && String(current.seq) === baseVersion;
        if (!matches) return { ok: false, current: current ? toRecord(current) : null };
        return write(userId, kind, id, data);
      });
    },
    async remove(userId, kind, id, baseVersion) {
      return transaction(() => {
        const current = getRow.get(userId, kind, id) as Row | undefined;
        if (!current || String(current.seq) !== baseVersion) return { ok: false, current: current ? toRecord(current) : null };
        return write(userId, kind, id, null);
      });
    },
    async removeAll(userId) {
      transaction(() => {
        for (const row of liveRows.all(userId) as { kind: RecordKind; id: string }[]) write(userId, row.kind, row.id, null);
      });
    },
    async get(userId, kind, id) {
      const row = getRow.get(userId, kind, id) as Row | undefined;
      return row ? toRecord(row) : null;
    },
    async usage(userId) {
      const row = recordUsage.get(userId) as { records: number; bytes: number };
      return { records: Number(row.records), bytes: Number(row.bytes) };
    },
    async close() {
      if (db.isOpen) db.close();
    },
  };

  const putBlob = db.prepare("INSERT OR IGNORE INTO a11y_blobs (user_id, hash, content_type, bytes) VALUES (?, ?, ?, ?)");
  const getBlob = db.prepare("SELECT content_type, bytes FROM a11y_blobs WHERE user_id = ? AND hash = ?");
  const deleteBlobs = db.prepare("DELETE FROM a11y_blobs WHERE user_id = ?");
  const blobUsage = db.prepare("SELECT COALESCE(SUM(LENGTH(bytes)), 0) AS bytes FROM a11y_blobs WHERE user_id = ?");

  const blobs: BlobRepository = {
    async put(userId, hash, blob) {
      putBlob.run(userId, hash, blob.contentType, blob.bytes);
    },
    async get(userId, hash) {
      const row = getBlob.get(userId, hash) as { content_type: string; bytes: Uint8Array } | undefined;
      return row ? { contentType: row.content_type, bytes: new Uint8Array(row.bytes) } : null;
    },
    async removeAll(userId) {
      deleteBlobs.run(userId);
    },
    async usage(userId) {
      return { bytes: Number((blobUsage.get(userId) as { bytes: number }).bytes) };
    },
    async close() {
      if (db.isOpen) db.close();
    },
  };

  return { records, blobs };
}

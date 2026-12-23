/**
 * PostgreSQL (13 or later), through node-postgres. Works with managed
 * Postgres too: Amazon RDS and Aurora, Azure Database, Cloud SQL, Neon,
 * Supabase, Crunchy, and others. Set DATABASE_URL.
 *
 * Writes for one user take a transaction-level advisory lock, so their
 * sequence numbers commit in order and a reader never skips a change.
 */
import pg from "pg";
import type { BlobRepository, RecordKind, RecordRepository, StoredRecord, WriteOutcome } from "../types.ts";

type Row = {
  kind: RecordKind;
  id: string;
  seq: string;
  updated_at: Date;
  deleted: boolean;
  data: string | null;
};

function toRecord(row: Row): StoredRecord {
  return {
    kind: row.kind,
    id: row.id,
    version: String(row.seq),
    updatedAt: row.updated_at.toISOString(),
    deleted: row.deleted,
    ...(row.deleted || row.data === null ? {} : { data: row.data }),
  };
}

const SCHEMA = `
  CREATE SEQUENCE IF NOT EXISTS a11y_seq;
  CREATE TABLE IF NOT EXISTS a11y_records (
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    seq BIGINT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    data TEXT,
    PRIMARY KEY (user_id, kind, id)
  );
  CREATE INDEX IF NOT EXISTS a11y_records_changes ON a11y_records (user_id, seq);
  CREATE TABLE IF NOT EXISTS a11y_blobs (
    user_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    content_type TEXT NOT NULL,
    bytes BYTEA NOT NULL,
    PRIMARY KEY (user_id, hash)
  );
`;

export async function openPostgres(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 10 });
  await pool.query(SCHEMA);

  async function inUserTransaction<T>(userId: string, work: (client: pg.PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [userId]);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function current(client: pg.PoolClient, userId: string, kind: RecordKind, id: string) {
    const { rows } = await client.query<Row>(
      "SELECT kind, id, seq, updated_at, deleted, data FROM a11y_records WHERE user_id = $1 AND kind = $2 AND id = $3",
      [userId, kind, id],
    );
    return rows[0];
  }

  async function write(client: pg.PoolClient, userId: string, kind: RecordKind, id: string, data: string | null): Promise<WriteOutcome> {
    const { rows } = await client.query<{ seq: string; updated_at: Date }>(
      `INSERT INTO a11y_records (user_id, kind, id, seq, updated_at, deleted, data)
       VALUES ($1, $2, $3, nextval('a11y_seq'), now(), $4, $5)
       ON CONFLICT (user_id, kind, id) DO UPDATE SET seq = excluded.seq, updated_at = excluded.updated_at,
         deleted = excluded.deleted, data = excluded.data
       RETURNING seq, updated_at`,
      [userId, kind, id, data === null, data],
    );
    return { ok: true, version: String(rows[0].seq), updatedAt: rows[0].updated_at.toISOString() };
  }

  const records: RecordRepository = {
    async changes(userId, since, limit) {
      const after = since || "0";
      const { rows } = await pool.query<Row>(
        "SELECT kind, id, seq, updated_at, deleted, data FROM a11y_records WHERE user_id = $1 AND seq > $2 ORDER BY seq LIMIT $3",
        [userId, after, limit + 1],
      );
      const page = rows.slice(0, limit);
      return { records: page.map(toRecord), cursor: String(page.at(-1)?.seq ?? after), more: rows.length > limit };
    },
    async put(userId, kind, id, data, baseVersion) {
      return inUserTransaction(userId, async (client) => {
        const row = await current(client, userId, kind, id);
        const matches = baseVersion === null ? !row || row.deleted : row !== undefined && String(row.seq) === baseVersion;
        if (!matches) return { ok: false, current: row ? toRecord(row) : null };
        return write(client, userId, kind, id, data);
      });
    },
    async remove(userId, kind, id, baseVersion) {
      return inUserTransaction(userId, async (client) => {
        const row = await current(client, userId, kind, id);
        if (!row || String(row.seq) !== baseVersion) return { ok: false, current: row ? toRecord(row) : null };
        return write(client, userId, kind, id, null);
      });
    },
    async removeAll(userId) {
      await inUserTransaction(userId, async (client) => {
        const { rows } = await client.query<{ kind: RecordKind; id: string }>(
          "SELECT kind, id FROM a11y_records WHERE user_id = $1 AND deleted = FALSE",
          [userId],
        );
        for (const row of rows) await write(client, userId, row.kind, row.id, null);
      });
    },
    async get(userId, kind, id) {
      const { rows } = await pool.query<Row>(
        "SELECT kind, id, seq, updated_at, deleted, data FROM a11y_records WHERE user_id = $1 AND kind = $2 AND id = $3",
        [userId, kind, id],
      );
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async usage(userId) {
      const { rows } = await pool.query<{ records: string; bytes: string }>(
        "SELECT COUNT(*) AS records, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM a11y_records WHERE user_id = $1 AND deleted = FALSE",
        [userId],
      );
      return { records: Number(rows[0].records), bytes: Number(rows[0].bytes) };
    },
    async close() {
      await pool.end().catch(() => undefined);
    },
  };

  const blobs: BlobRepository = {
    async put(userId, hash, blob) {
      await pool.query(
        "INSERT INTO a11y_blobs (user_id, hash, content_type, bytes) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
        [userId, hash, blob.contentType, Buffer.from(blob.bytes)],
      );
    },
    async get(userId, hash) {
      const { rows } = await pool.query<{ content_type: string; bytes: Buffer }>(
        "SELECT content_type, bytes FROM a11y_blobs WHERE user_id = $1 AND hash = $2",
        [userId, hash],
      );
      return rows[0] ? { contentType: rows[0].content_type, bytes: new Uint8Array(rows[0].bytes) } : null;
    },
    async removeAll(userId) {
      await pool.query("DELETE FROM a11y_blobs WHERE user_id = $1", [userId]);
    },
    async usage(userId) {
      const { rows } = await pool.query<{ bytes: string }>(
        "SELECT COALESCE(SUM(LENGTH(bytes)), 0) AS bytes FROM a11y_blobs WHERE user_id = $1",
        [userId],
      );
      return { bytes: Number(rows[0].bytes) };
    },
    async close() {
      await pool.end().catch(() => undefined);
    },
  };

  return { records, blobs };
}

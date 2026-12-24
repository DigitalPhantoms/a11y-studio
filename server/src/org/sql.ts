/**
 * The organization tables, for SQLite and PostgreSQL. Queries are written
 * once with `?` placeholders; the PostgreSQL driver numbers them. Times are
 * ISO strings and flags are 0 or 1 in both, so the rows read the same.
 *
 * To keep organizations in another database, implement OrgRepository
 * (./types.ts) directly, or write a SqlDriver for it and reuse this file.
 */
import type {
  AuditEntry,
  Invite,
  Limit,
  LimitScope,
  Membership,
  OrgRepository,
  Role,
  Share,
  ShareableKind,
  Unit,
  UnitLevel,
  UserProfile,
} from "./types.ts";
import { limitKey } from "./types.ts";
import type { Pool, PoolClient } from "pg";

export interface SqlDriver {
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Returns the number of rows changed. */
  run(sql: string, params?: unknown[]): Promise<number>;
  exec(sql: string): Promise<void>;
  /** Runs `work` in one transaction; its queries go through the driver it is given. */
  transaction<T>(work: (db: SqlDriver) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const ORG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS a11y_org_units (
    id TEXT PRIMARY KEY,
    parent_id TEXT,
    level TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS a11y_org_units_parent ON a11y_org_units (parent_id);
  CREATE TABLE IF NOT EXISTS a11y_org_users (
    user_id TEXT PRIMARY KEY,
    name TEXT,
    email TEXT,
    email_lower TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS a11y_org_members (
    unit_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (unit_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS a11y_org_members_user ON a11y_org_members (user_id);
  CREATE TABLE IF NOT EXISTS a11y_org_invites (
    id TEXT PRIMARY KEY,
    unit_id TEXT NOT NULL,
    role TEXT NOT NULL,
    email_lower TEXT,
    token_hash TEXT UNIQUE,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    max_uses INTEGER,
    uses INTEGER NOT NULL DEFAULT 0,
    revoked INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS a11y_org_invites_unit ON a11y_org_invites (unit_id);
  CREATE INDEX IF NOT EXISTS a11y_org_invites_email ON a11y_org_invites (email_lower);
  CREATE TABLE IF NOT EXISTS a11y_org_shares (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    record_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (owner_id, kind, record_id, target_type, target_id)
  );
  CREATE INDEX IF NOT EXISTS a11y_org_shares_target ON a11y_org_shares (target_type, target_id);
  CREATE TABLE IF NOT EXISTS a11y_org_limits (
    scope_type TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    max_bytes BIGINT,
    max_records INTEGER,
    PRIMARY KEY (scope_type, scope_id)
  );
  CREATE TABLE IF NOT EXISTS a11y_org_audit (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    unit_id TEXT,
    target_user_id TEXT,
    detail TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS a11y_org_audit_unit ON a11y_org_audit (unit_id, id);
  CREATE INDEX IF NOT EXISTS a11y_org_audit_action ON a11y_org_audit (action, id);
`;

type UnitRow = { id: string; parent_id: string | null; level: UnitLevel; name: string; created_at: string };
type UserRow = {
  user_id: string;
  name: string | null;
  email: string | null;
  email_verified: number | string;
  first_seen_at: string;
  last_seen_at: string;
};
type MemberRow = { unit_id: string; user_id: string; role: Role; created_at: string };
type InviteRow = {
  id: string;
  unit_id: string;
  role: Role;
  email_lower: string | null;
  token_hash: string | null;
  created_by: string;
  created_at: string;
  expires_at: string;
  max_uses: number | string | null;
  uses: number | string;
  revoked: number | string;
};
type ShareRow = {
  id: string;
  owner_id: string;
  kind: ShareableKind;
  record_id: string;
  target_type: "user" | "unit";
  target_id: string;
  created_at: string;
};
type LimitRow = { scope_type: "unit" | "user"; scope_id: string; max_bytes: number | string | null; max_records: number | string | null };
type AuditRow = {
  id: string;
  at: string;
  actor_id: string;
  action: string;
  unit_id: string | null;
  target_user_id: string | null;
  detail: string;
};

const toUnit = (row: UnitRow): Unit => ({
  id: row.id,
  parentId: row.parent_id,
  level: row.level,
  name: row.name,
  createdAt: row.created_at,
});
const toUser = (row: UserRow): UserProfile => ({
  userId: row.user_id,
  name: row.name,
  email: row.email,
  emailVerified: Number(row.email_verified) === 1,
  firstSeenAt: row.first_seen_at,
  lastSeenAt: row.last_seen_at,
});
const toMember = (row: MemberRow): Membership => ({
  unitId: row.unit_id,
  userId: row.user_id,
  role: row.role,
  createdAt: row.created_at,
});
const toInvite = (row: InviteRow): Invite => ({
  id: row.id,
  unitId: row.unit_id,
  role: row.role,
  email: row.email_lower,
  tokenHash: row.token_hash,
  createdBy: row.created_by,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  maxUses: row.max_uses === null ? null : Number(row.max_uses),
  uses: Number(row.uses),
  revoked: Number(row.revoked) === 1,
});
const toShare = (row: ShareRow): Share => ({
  id: row.id,
  ownerId: row.owner_id,
  kind: row.kind,
  recordId: row.record_id,
  target: { type: row.target_type, id: row.target_id },
  createdAt: row.created_at,
});
const toAudit = (row: AuditRow): AuditEntry => ({
  id: row.id,
  at: row.at,
  actorId: row.actor_id,
  action: row.action,
  unitId: row.unit_id,
  targetUserId: row.target_user_id,
  detail: JSON.parse(row.detail) as AuditEntry["detail"],
});

const nullableNumber = (value: number | string | null) => (value === null ? null : Number(value));
const placeholders = (count: number) => Array.from({ length: count }, () => "?").join(", ");
const likePattern = (text: string) => `%${text.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

const UNIT_COLUMNS = "id, parent_id, level, name, created_at";
const USER_COLUMNS = "user_id, name, email, email_verified, first_seen_at, last_seen_at";
const INVITE_COLUMNS =
  "id, unit_id, role, email_lower, token_hash, created_by, created_at, expires_at, max_uses, uses, revoked";
const SHARE_COLUMNS = "id, owner_id, kind, record_id, target_type, target_id, created_at";

export async function createSqlOrgRepository(driver: SqlDriver): Promise<OrgRepository> {
  await driver.exec(ORG_SCHEMA);

  return {
    async ensureRoot(name) {
      return driver.transaction(async (db) => {
        const [existing] = await db.all<UnitRow>(`SELECT ${UNIT_COLUMNS} FROM a11y_org_units WHERE parent_id IS NULL LIMIT 1`);
        if (existing) return toUnit(existing);
        const root: Unit = { id: "root", parentId: null, level: "organization", name, createdAt: new Date().toISOString() };
        await db.run(`INSERT INTO a11y_org_units (${UNIT_COLUMNS}) VALUES (?, ?, ?, ?, ?)`, [
          root.id,
          null,
          root.level,
          root.name,
          root.createdAt,
        ]);
        return root;
      });
    },

    async touchUser(profile, now) {
      await driver.run(
        `INSERT INTO a11y_org_users (user_id, name, email, email_lower, email_verified, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, email = excluded.email,
           email_lower = excluded.email_lower, email_verified = excluded.email_verified, last_seen_at = excluded.last_seen_at`,
        [
          profile.userId,
          profile.name,
          profile.email,
          profile.email?.toLowerCase() ?? null,
          profile.emailVerified ? 1 : 0,
          now,
          now,
        ],
      );
    },
    async getUsers(userIds) {
      if (userIds.length === 0) return [];
      const rows = await driver.all<UserRow>(
        `SELECT ${USER_COLUMNS} FROM a11y_org_users WHERE user_id IN (${placeholders(userIds.length)})`,
        userIds,
      );
      return rows.map(toUser);
    },
    async searchUsers(query, limit, membersOnly) {
      const pattern = likePattern(query);
      const members = membersOnly ? "EXISTS (SELECT 1 FROM a11y_org_members m WHERE m.user_id = u.user_id) AND " : "";
      const rows = await driver.all<UserRow>(
        `SELECT ${USER_COLUMNS} FROM a11y_org_users u
         WHERE ${members}(LOWER(COALESCE(u.name, '')) LIKE ? ESCAPE '\\' OR COALESCE(u.email_lower, '') LIKE ? ESCAPE '\\')
         ORDER BY u.name, u.user_id LIMIT ?`,
        [pattern, pattern, limit],
      );
      return rows.map(toUser);
    },

    async listUnits() {
      return (await driver.all<UnitRow>(`SELECT ${UNIT_COLUMNS} FROM a11y_org_units ORDER BY name, id`)).map(toUnit);
    },
    async createUnit(unit) {
      await driver.run(`INSERT INTO a11y_org_units (${UNIT_COLUMNS}) VALUES (?, ?, ?, ?, ?)`, [
        unit.id,
        unit.parentId,
        unit.level,
        unit.name,
        unit.createdAt,
      ]);
    },
    async renameUnit(id, name) {
      await driver.run("UPDATE a11y_org_units SET name = ? WHERE id = ?", [name, id]);
    },
    async deleteUnit(id) {
      await driver.transaction(async (db) => {
        await db.run("DELETE FROM a11y_org_members WHERE unit_id = ?", [id]);
        await db.run("DELETE FROM a11y_org_invites WHERE unit_id = ?", [id]);
        await db.run("DELETE FROM a11y_org_limits WHERE scope_type = 'unit' AND scope_id = ?", [id]);
        await db.run("DELETE FROM a11y_org_shares WHERE target_type = 'unit' AND target_id = ?", [id]);
        await db.run("DELETE FROM a11y_org_units WHERE id = ?", [id]);
      });
    },

    async membershipsOfUser(userId) {
      const rows = await driver.all<MemberRow>(
        "SELECT unit_id, user_id, role, created_at FROM a11y_org_members WHERE user_id = ?",
        [userId],
      );
      return rows.map(toMember);
    },
    async membershipsOfUnits(unitIds) {
      if (unitIds.length === 0) return [];
      const rows = await driver.all<MemberRow>(
        `SELECT unit_id, user_id, role, created_at FROM a11y_org_members WHERE unit_id IN (${placeholders(unitIds.length)})`,
        unitIds,
      );
      return rows.map(toMember);
    },
    async setMembership(membership) {
      await driver.run(
        `INSERT INTO a11y_org_members (unit_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (unit_id, user_id) DO UPDATE SET role = excluded.role`,
        [membership.unitId, membership.userId, membership.role, membership.createdAt],
      );
    },
    async removeMembership(unitId, userId) {
      await driver.run("DELETE FROM a11y_org_members WHERE unit_id = ? AND user_id = ?", [unitId, userId]);
    },
    async removeAllMemberships(userId) {
      await driver.run("DELETE FROM a11y_org_members WHERE user_id = ?", [userId]);
    },

    async createInvite(invite) {
      await driver.run(
        `INSERT INTO a11y_org_invites (${INVITE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invite.id,
          invite.unitId,
          invite.role,
          invite.email?.toLowerCase() ?? null,
          invite.tokenHash,
          invite.createdBy,
          invite.createdAt,
          invite.expiresAt,
          invite.maxUses,
          invite.uses,
          invite.revoked ? 1 : 0,
        ],
      );
    },
    async listInvites(unitId) {
      const rows = await driver.all<InviteRow>(
        `SELECT ${INVITE_COLUMNS} FROM a11y_org_invites WHERE unit_id = ? ORDER BY created_at DESC`,
        [unitId],
      );
      return rows.map(toInvite);
    },
    async getInvite(id) {
      const [row] = await driver.all<InviteRow>(`SELECT ${INVITE_COLUMNS} FROM a11y_org_invites WHERE id = ?`, [id]);
      return row ? toInvite(row) : null;
    },
    async findInviteByTokenHash(tokenHash) {
      const [row] = await driver.all<InviteRow>(`SELECT ${INVITE_COLUMNS} FROM a11y_org_invites WHERE token_hash = ?`, [
        tokenHash,
      ]);
      return row ? toInvite(row) : null;
    },
    async findInvitesByEmail(email) {
      const rows = await driver.all<InviteRow>(
        `SELECT ${INVITE_COLUMNS} FROM a11y_org_invites WHERE email_lower = ? AND revoked = 0 ORDER BY created_at DESC`,
        [email.toLowerCase()],
      );
      return rows.map(toInvite);
    },
    async useInvite(id, now) {
      const changed = await driver.run(
        `UPDATE a11y_org_invites SET uses = uses + 1
         WHERE id = ? AND revoked = 0 AND expires_at > ? AND (max_uses IS NULL OR uses < max_uses)`,
        [id, now],
      );
      return changed === 1;
    },
    async revokeInvite(id) {
      await driver.run("UPDATE a11y_org_invites SET revoked = 1 WHERE id = ?", [id]);
    },

    async createShare(share) {
      await driver.run(
        `INSERT INTO a11y_org_shares (${SHARE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_id, kind, record_id, target_type, target_id) DO NOTHING`,
        [share.id, share.ownerId, share.kind, share.recordId, share.target.type, share.target.id, share.createdAt],
      );
    },
    async getShare(id) {
      const [row] = await driver.all<ShareRow>(`SELECT ${SHARE_COLUMNS} FROM a11y_org_shares WHERE id = ?`, [id]);
      return row ? toShare(row) : null;
    },
    async deleteShare(id) {
      await driver.run("DELETE FROM a11y_org_shares WHERE id = ?", [id]);
    },
    async sharesByOwner(ownerId) {
      const rows = await driver.all<ShareRow>(
        `SELECT ${SHARE_COLUMNS} FROM a11y_org_shares WHERE owner_id = ? ORDER BY created_at DESC`,
        [ownerId],
      );
      return rows.map(toShare);
    },
    async sharesForTargets(userId, unitIds) {
      const unitClause = unitIds.length > 0 ? ` OR (target_type = 'unit' AND target_id IN (${placeholders(unitIds.length)}))` : "";
      const rows = await driver.all<ShareRow>(
        `SELECT ${SHARE_COLUMNS} FROM a11y_org_shares
         WHERE (target_type = 'user' AND target_id = ?)${unitClause}
         ORDER BY created_at DESC`,
        [userId, ...unitIds],
      );
      return rows.map(toShare);
    },
    async sharesToUnit(unitId) {
      const rows = await driver.all<ShareRow>(
        `SELECT ${SHARE_COLUMNS} FROM a11y_org_shares WHERE target_type = 'unit' AND target_id = ? ORDER BY created_at DESC`,
        [unitId],
      );
      return rows.map(toShare);
    },
    async deleteSharesOfRecord(ownerId, kind, recordId) {
      await driver.run("DELETE FROM a11y_org_shares WHERE owner_id = ? AND kind = ? AND record_id = ?", [
        ownerId,
        kind,
        recordId,
      ]);
    },
    async deleteSharesOfOwner(ownerId) {
      await driver.run("DELETE FROM a11y_org_shares WHERE owner_id = ?", [ownerId]);
    },

    async getLimits(scopes: LimitScope[]) {
      const found = new Map<string, Limit>();
      if (scopes.length === 0) return found;
      const clauses = scopes.map(() => "(scope_type = ? AND scope_id = ?)").join(" OR ");
      const rows = await driver.all<LimitRow>(
        `SELECT scope_type, scope_id, max_bytes, max_records FROM a11y_org_limits WHERE ${clauses}`,
        scopes.flatMap((scope) => [scope.type, scope.id]),
      );
      for (const row of rows) {
        found.set(limitKey({ type: row.scope_type, id: row.scope_id }), {
          maxBytes: nullableNumber(row.max_bytes),
          maxRecords: nullableNumber(row.max_records),
        });
      }
      return found;
    },
    async setLimit(scope, limit) {
      if (limit.maxBytes === null && limit.maxRecords === null) {
        await driver.run("DELETE FROM a11y_org_limits WHERE scope_type = ? AND scope_id = ?", [scope.type, scope.id]);
        return;
      }
      await driver.run(
        `INSERT INTO a11y_org_limits (scope_type, scope_id, max_bytes, max_records) VALUES (?, ?, ?, ?)
         ON CONFLICT (scope_type, scope_id) DO UPDATE SET max_bytes = excluded.max_bytes, max_records = excluded.max_records`,
        [scope.type, scope.id, limit.maxBytes, limit.maxRecords],
      );
    },

    async appendAudit(entry) {
      await driver.run(
        "INSERT INTO a11y_org_audit (id, at, actor_id, action, unit_id, target_user_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [entry.id, entry.at, entry.actorId, entry.action, entry.unitId, entry.targetUserId, JSON.stringify(entry.detail)],
      );
    },
    async listAudit({ unitIds, actions, before, limit }) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (unitIds) {
        if (unitIds.length === 0) return [];
        where.push(`unit_id IN (${placeholders(unitIds.length)})`);
        params.push(...unitIds);
      }
      if (actions) {
        if (actions.length === 0) return [];
        where.push(`action IN (${placeholders(actions.length)})`);
        params.push(...actions);
      }
      if (before) {
        where.push("id < ?");
        params.push(before);
      }
      const rows = await driver.all<AuditRow>(
        `SELECT id, at, actor_id, action, unit_id, target_user_id, detail FROM a11y_org_audit
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`,
        [...params, limit],
      );
      return rows.map(toAudit);
    },

    close: () => driver.close(),
  };
}

/** node:sqlite (Node 22.13+). Queries are queued, so a transaction's awaits never let another request's query in. */
export async function createSqliteOrgDriver(path: string): Promise<SqlDriver> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout = 5000;");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  type Param = null | number | bigint | string | Uint8Array;
  const bind = (params: unknown[] = []) =>
    params.map((value): Param => {
      if (value === undefined || value === null) return null;
      if (typeof value === "boolean") return value ? 1 : 0;
      return value as Param;
    });
  const direct: SqlDriver = {
    async all<T>(sql: string, params?: unknown[]) {
      return db.prepare(sql).all(...bind(params)) as T[];
    },
    async run(sql, params) {
      return Number(db.prepare(sql).run(...bind(params)).changes);
    },
    async exec(sql) {
      db.exec(sql);
    },
    async transaction(work) {
      return work(direct); // Already inside one.
    },
    async close() {
      if (db.isOpen) db.close();
    },
  };

  let queue: Promise<unknown> = Promise.resolve();
  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  }

  return {
    all: (sql, params) => exclusive(() => direct.all(sql, params)),
    run: (sql, params) => exclusive(() => direct.run(sql, params)),
    exec: (sql) => exclusive(() => direct.exec(sql)),
    transaction: (work) =>
      exclusive(async () => {
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = await work(direct);
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      }),
    close: () => direct.close(),
  };
}

/** node-postgres. `?` placeholders become $1, $2, ... */
export async function createPostgresOrgDriver(connectionString: string): Promise<SqlDriver> {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString, max: 5 });
  const number = (sql: string) => {
    let index = 0;
    return sql.replace(/\?/g, () => `$${++index}`);
  };
  const over = (client: Pool | PoolClient): Omit<SqlDriver, "transaction" | "close"> => ({
    async all<T>(sql: string, params: unknown[] = []) {
      return (await client.query(number(sql), params)).rows as T[];
    },
    async run(sql, params = []) {
      return (await client.query(number(sql), params)).rowCount ?? 0;
    },
    async exec(sql) {
      await client.query(sql);
    },
  });
  return {
    ...over(pool),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const inner: SqlDriver = { ...over(client), transaction: (next) => next(inner), close: async () => undefined };
        const result = await work(inner);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end().catch(() => undefined);
    },
  };
}

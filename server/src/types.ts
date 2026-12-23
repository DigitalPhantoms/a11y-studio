/**
 * The interfaces a storage backend implements. The server ships:
 *
 * | Interface         | Adapters (A11Y_DB / A11Y_BLOB)        | File                    |
 * | ----------------- | ------------------------------------- | ----------------------- |
 * | RecordRepository  | memory, sqlite, postgres              | src/repos/*.ts          |
 * | BlobRepository    | memory, sqlite, postgres, fs, s3      | src/repos/*, src/blobs/* |
 * | TokenVerifier     | oidc (JWT or userinfo), dev           | src/auth.ts             |
 *
 * To add another (MySQL, MongoDB, DynamoDB, Azure Blob...), implement the
 * interface and add a case to src/registry.ts. tests in server/test run the
 * same contract tests against every repository, so a new one can reuse them.
 */

export const RECORD_KINDS = ["template", "builder", "drafts", "document"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export type StoredRecord = {
  kind: RecordKind;
  id: string;
  /** Changes on every write. Clients send it back as baseVersion. */
  version: string;
  updatedAt: string;
  deleted: boolean;
  /** The record's JSON, as sent by the client. Absent when deleted. */
  data?: string;
};

export type ChangesResult = {
  records: StoredRecord[];
  /** The position after the last record returned. */
  cursor: string;
  more: boolean;
};

export type WriteOutcome =
  | { ok: true; version: string; updatedAt: string }
  | { ok: false; current: StoredRecord | null };

export interface RecordRepository {
  /**
   * Records of one user changed after `since` (a cursor from an earlier call;
   * "" for all), oldest change first, at most `limit`. Each record appears
   * once, in its latest state; removed records appear as tombstones.
   */
  changes(userId: string, since: string, limit: number): Promise<ChangesResult>;
  /**
   * Writes a record if its current version is `baseVersion`. A null
   * baseVersion means "create": it succeeds if the record does not exist or
   * was removed.
   */
  put(userId: string, kind: RecordKind, id: string, data: string, baseVersion: string | null): Promise<WriteOutcome>;
  /** Replaces the record with a tombstone if its current version is `baseVersion`. */
  remove(userId: string, kind: RecordKind, id: string, baseVersion: string): Promise<WriteOutcome>;
  /** Turns every record of the user into a tombstone, so other devices remove them too. */
  removeAll(userId: string): Promise<void>;
  /** One record in its latest state (a tombstone if removed), or null if it never existed. */
  get(userId: string, kind: RecordKind, id: string): Promise<StoredRecord | null>;
  /** How much the user stores: live records and the characters of their JSON. */
  usage(userId: string): Promise<{ records: number; bytes: number }>;
  close(): Promise<void>;
}

export type StoredBlob = { contentType: string; bytes: Uint8Array };

export interface BlobRepository {
  /** Stores bytes under their hash. Storing the same hash again is a no-op. */
  put(userId: string, hash: string, blob: StoredBlob): Promise<void>;
  get(userId: string, hash: string): Promise<StoredBlob | null>;
  removeAll(userId: string): Promise<void>;
  /** Total bytes of the user's images. */
  usage(userId: string): Promise<{ bytes: number }>;
  close(): Promise<void>;
}

export type Identity = {
  userId: string;
  name?: string;
  email?: string;
  /** The provider says it checked the email address (`email_verified`). Adding members by email needs it. */
  emailVerified?: boolean;
  /** Group names from the token (A11Y_GROUPS_CLAIM), used to name organization admins. */
  groups?: string[];
};

export interface TokenVerifier {
  /** The user a bearer token belongs to, or null if it is not valid. */
  verify(token: string): Promise<Identity | null>;
}

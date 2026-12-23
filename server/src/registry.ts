/**
 * Builds the configured repositories and token verifier. To add a backend,
 * add a case here and an option to src/config.ts. Adapters are imported only
 * when chosen, so their packages load only when used.
 */
import { createDevVerifier, createJwtVerifier, createUserinfoVerifier } from "./auth.ts";
import type { ServerConfig } from "./config.ts";
import type { OrgRepository } from "./org/types.ts";
import type { BlobRepository, RecordRepository, TokenVerifier } from "./types.ts";

export async function createBackends(config: ServerConfig): Promise<{
  records: RecordRepository;
  blobs: BlobRepository;
  verifier: TokenVerifier;
  org: OrgRepository | null;
}> {
  let records: RecordRepository;
  let databaseBlobs: BlobRepository;
  if (config.db.kind === "memory") {
    const { createMemoryRecords, createMemoryBlobs } = await import("./repos/memory.ts");
    records = createMemoryRecords();
    databaseBlobs = createMemoryBlobs();
  } else if (config.db.kind === "sqlite") {
    const { mkdir } = await import("node:fs/promises");
    const { dirname } = await import("node:path");
    if (config.db.path !== ":memory:") await mkdir(dirname(config.db.path), { recursive: true });
    const { openSqlite } = await import("./repos/sqlite.ts");
    ({ records, blobs: databaseBlobs } = openSqlite(config.db.path));
  } else {
    const { openPostgres } = await import("./repos/postgres.ts");
    ({ records, blobs: databaseBlobs } = await openPostgres(config.db.url));
  }

  let blobs: BlobRepository;
  if (config.blob.kind === "database") {
    blobs = databaseBlobs;
  } else if (config.blob.kind === "fs") {
    const { createFsBlobs } = await import("./blobs/fs.ts");
    blobs = createFsBlobs(config.blob.dir);
  } else {
    const { createS3Blobs } = await import("./blobs/s3.ts");
    blobs = createS3Blobs(config.blob);
  }

  let verifier: TokenVerifier;
  if (config.auth.kind === "dev") verifier = createDevVerifier();
  else if (config.auth.tokenCheck === "userinfo") verifier = createUserinfoVerifier(config.auth);
  else verifier = createJwtVerifier(config.auth);

  // Organizations live in the same database as the records (in memory: a private SQLite database).
  let org: OrgRepository | null = null;
  if (config.org.enabled) {
    const { createSqlOrgRepository, createSqliteOrgDriver, createPostgresOrgDriver } = await import("./org/sql.ts");
    const driver =
      config.db.kind === "postgres"
        ? await createPostgresOrgDriver(config.db.url)
        : await createSqliteOrgDriver(config.db.kind === "sqlite" ? config.db.path : ":memory:");
    org = await createSqlOrgRepository(driver);
  }

  return { records, blobs, verifier, org };
}

/**
 * Starts the A11y Studio reference API. Run with `npm start` in server/.
 * Put it behind a TLS-terminating reverse proxy (or a platform that does
 * TLS) in production; the app refuses a non-https API URL except on
 * localhost.
 */
import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { readServerConfig } from "./config.ts";
import { createBackends } from "./registry.ts";

const config = readServerConfig();
const { records, blobs, verifier, org } = await createBackends(config);
const handle = createApp({
  records,
  blobs,
  verifier,
  allowedOrigins: config.allowedOrigins,
  maxRecordBytes: config.maxRecordBytes,
  maxAssetBytes: config.maxAssetBytes,
  org,
  orgSettings: config.org,
  limitDefaults: config.limitDefaults,
});

const server = createServer((request, response) => void handle(request, response));
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.listen(config.port, config.host, () => {
  console.log(
    `A11y Studio API on http://${config.host}:${config.port} (auth ${config.auth.kind}, db ${config.db.kind}, images ${config.blob.kind}, organizations ${config.org.enabled ? "on" : "off"})`,
  );
  if (config.auth.kind === "dev") console.warn("A11Y_AUTH=dev: anyone can sign in as anyone. For local testing only.");
});

async function shutdown() {
  server.close();
  await handle.flush();
  await Promise.allSettled([records.close(), blobs.close(), org?.close()]);
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

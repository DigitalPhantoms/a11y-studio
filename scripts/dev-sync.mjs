#!/usr/bin/env node
/**
 * Runs the app in synced mode on your own machine, for trying out sign-in,
 * sync and the Settings page: the reference API (server/) with development
 * sign-in (type any name, no password) and a SQLite file in server/data/, plus
 * `next dev` built to use it.
 *
 *   npm run dev:sync                  app on http://localhost:3030
 *   npm run dev:sync -- --memory      forget everything when stopped
 *   npm run dev:sync -- --invite-only people join the organization only by invitation
 *
 * Organizations are on: sign in as "admin" to use the admin console
 * (/admin). Anyone else who signs in joins the organization as a member,
 * unless --invite-only is given.
 *
 * Development sign-in lets anyone sign in as anyone. Never deploy this setup.
 * It builds into .next-sync/, so it can run next to a normal `npm run dev`.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const serverDir = join(root, "server");
const appPort = Number(process.env.APP_PORT ?? 3030);
const apiPort = Number(process.env.API_PORT ?? 8787);
const memory = process.argv.includes("--memory");
const inviteOnly = process.argv.includes("--invite-only");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

if (!existsSync(join(serverDir, "node_modules"))) {
  console.error("Install the server's packages first:  cd server && npm install");
  process.exit(1);
}

const children = [];

function run(name, args, cwd, env) {
  const child = spawn(npm, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  const prefix = (chunk) =>
    chunk
      .toString()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => `[${name}] ${line}`)
      .join("\n") + "\n";
  child.stdout.on("data", (chunk) => process.stdout.write(prefix(chunk)));
  child.stderr.on("data", (chunk) => process.stderr.write(prefix(chunk)));
  child.on("exit", (code) => {
    console.log(`[${name}] stopped${code ? ` (exit ${code})` : ""}`);
    stopAll(code ?? 0);
  });
  children.push(child);
}

let stopping = false;
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
    else child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

const appOrigin = `http://localhost:${appPort}`;

run("api", ["start"], serverDir, {
  NODE_ENV: "development",
  A11Y_AUTH: "dev",
  A11Y_DB: memory ? "memory" : "sqlite",
  A11Y_ORG: "on",
  A11Y_ORG_NAME: "Example Organization",
  A11Y_ORG_ADMINS: "dev:admin",
  A11Y_ORG_JOIN: inviteOnly ? "invite" : "open",
  A11Y_ALLOWED_ORIGINS: `${appOrigin},http://127.0.0.1:${appPort}`,
  PORT: String(apiPort),
});

run("app", ["run", "dev", "--", "--port", String(appPort)], root, {
  NEXT_DIST_DIR: ".next-sync",
  NEXT_PUBLIC_A11Y_AUTH: "dev",
  NEXT_PUBLIC_A11Y_DATA: "http",
  NEXT_PUBLIC_A11Y_API_URL: `http://127.0.0.1:${apiPort}`,
});

console.log(
  `\nSynced mode: open ${appOrigin}/settings and sign in with any name.\n` +
    `Sign in as "admin" for the admin console (${appOrigin}/admin).\n` +
    `Use a second browser profile (or a private window) to be someone else, and share with them.\n` +
    (memory ? "Data is kept in memory only.\n" : "Data is kept in server/data/.\n"),
);

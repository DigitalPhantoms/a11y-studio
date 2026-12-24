import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for a self-hosted build that syncs (docs/self-hosting.md).
 * Starts the reference API (server/, in memory, development sign-in,
 * organizations on) and the app built to use it, then drives browser
 * contexts as separate devices and people.
 *
 * A second API, where people join only by invitation, serves the tests of
 * removing people (with open joining, a removed person comes straight back).
 *
 * To run on PostgreSQL, set E2E_SYNC_DATABASE_URL and
 * E2E_SYNC_INVITE_DATABASE_URL to two empty throwaway databases.
 *
 * Run: npm run test:e2e:sync. The default build is covered by
 * playwright.config.ts; this config never changes it.
 */
const APP_PORT = Number(process.env.E2E_SYNC_PORT ?? 3200);
const API_PORT = Number(process.env.E2E_SYNC_API_PORT ?? 8799);
const appURL = `http://localhost:${APP_PORT}`;
const apiURL = `http://127.0.0.1:${API_PORT}`;
const INVITE_API_PORT = Number(process.env.E2E_SYNC_INVITE_API_PORT ?? 8800);
const production = process.env.E2E_PROD === "1";

const appEnv = {
  NEXT_PUBLIC_A11Y_AUTH: "dev",
  NEXT_PUBLIC_A11Y_DATA: "http",
  NEXT_PUBLIC_A11Y_API_URL: apiURL,
};

/** The reference API with development sign-in and organizations on. */
function api(port: number, databaseURL: string | undefined, org: Record<string, string>) {
  return {
    command: "node --experimental-strip-types --disable-warning=ExperimentalWarning server/src/main.ts",
    url: `http://127.0.0.1:${port}/healthz`,
    env: {
      HOST: "127.0.0.1",
      PORT: String(port),
      A11Y_AUTH: "dev",
      ...(databaseURL ? { A11Y_DB: "postgres", DATABASE_URL: databaseURL } : { A11Y_DB: "memory" }),
      A11Y_BLOB: "database",
      A11Y_ALLOWED_ORIGINS: appURL,
      A11Y_ORG: "on",
      A11Y_ORG_NAME: "Test Organization",
      A11Y_ORG_ADMINS: "dev:admin",
      NODE_ENV: "test",
      ...org,
    },
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore" as const,
    stderr: "pipe" as const,
  };
}

export default defineConfig({
  testDir: "./tests/e2e-sync",
  outputDir: "./test-results/sync",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [["list"]] : "list",
  use: { baseURL: appURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    // Open sign-up, so every test user is a member.
    api(API_PORT, process.env.E2E_SYNC_DATABASE_URL, { A11Y_ORG_JOIN: "open" }),
    api(INVITE_API_PORT, process.env.E2E_SYNC_INVITE_DATABASE_URL, { A11Y_ORG_JOIN: "invite" }),
    {
      // A separate build folder, so this never overwrites the default build.
      command: production
        ? `npm run build && npx next start -p ${APP_PORT}`
        : `npx next dev -p ${APP_PORT}`,
      url: appURL,
      env: { ...appEnv, NEXT_DIST_DIR: ".next-sync" },
      reuseExistingServer: false,
      timeout: 300_000,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});

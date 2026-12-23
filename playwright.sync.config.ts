import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for a self-hosted build that syncs (docs/self-hosting.md).
 * Starts the reference API (server/, in memory, development sign-in,
 * organizations on) and the app built to use it, then drives browser
 * contexts as separate devices and people.
 *
 * Run: npm run test:e2e:sync. The default build is covered by
 * playwright.config.ts; this config never changes it.
 */
const APP_PORT = Number(process.env.E2E_SYNC_PORT ?? 3200);
const API_PORT = Number(process.env.E2E_SYNC_API_PORT ?? 8799);
const appURL = `http://localhost:${APP_PORT}`;
const apiURL = `http://127.0.0.1:${API_PORT}`;
const production = process.env.E2E_PROD === "1";

const appEnv = {
  NEXT_PUBLIC_A11Y_AUTH: "dev",
  NEXT_PUBLIC_A11Y_DATA: "http",
  NEXT_PUBLIC_A11Y_API_URL: apiURL,
};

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
    {
      command: "node --experimental-strip-types --disable-warning=ExperimentalWarning server/src/main.ts",
      url: `${apiURL}/healthz`,
      env: {
        HOST: "127.0.0.1",
        PORT: String(API_PORT),
        A11Y_AUTH: "dev",
        A11Y_DB: "memory",
        A11Y_BLOB: "database",
        A11Y_ALLOWED_ORIGINS: appURL,
        // Organizations on, with open sign-up so every test user is a member.
        A11Y_ORG: "on",
        A11Y_ORG_NAME: "Test Organization",
        A11Y_ORG_ADMINS: "dev:admin",
        A11Y_ORG_JOIN: "open",
        NODE_ENV: "test",
      },
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: "ignore",
      stderr: "pipe",
    },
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

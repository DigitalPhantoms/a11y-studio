import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests. They drive the real app in a browser.
 *
 * By default Playwright starts `next dev` on PORT (3100) and reuses a server
 * that is already running there. Set E2E_PROD=1 to test a production build
 * (`next build` + `next start`) instead, which is what CI should run.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;
const production = process.env.E2E_PROD === "1";

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // PDF generation is CPU-heavy, so keep parallel workers modest.
  workers: process.env.CI ? 2 : 3,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    acceptDownloads: true,
  },
  // Chromium covers Chrome and Edge; Firefox and WebKit (Safari's engine)
  // are the other engines the app supports. See
  // docs/compliance/accessibility-conformance.md. Run one with --project.
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
  ],
  webServer: {
    command: production
      ? `npm run build && npx next start -p ${PORT}`
      : `npx next dev -p ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});

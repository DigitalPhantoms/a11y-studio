import { defineConfig } from "vitest/config";

/**
 * Unit tests: fast, no browser. tests/unit covers the app; server/test covers
 * the reference API (it starts it in-process). Playwright owns tests/e2e.
 */
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "server/test/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,
    // The on-disk module cache intermittently loses track of new test files on
    // Windows ("failed to find the current suite"). The suite is fast without it.
    fsModuleCache: false,
  },
});

import { defineConfig } from "vitest/config";
import { currentGroup } from "./scripts/mutation/groups.mjs";

/** The unit tests of one mutation testing group (stryker.config.mjs). */
export default defineConfig({
  test: {
    include: currentGroup().tests,
    environment: "node",
    testTimeout: 60_000,
    fsModuleCache: false, // As in vitest.config.mts.
  },
});

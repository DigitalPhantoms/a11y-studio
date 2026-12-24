import { currentGroup } from "./scripts/mutation/groups.mjs";

const { name, mutate } = currentGroup();

/** Mutation testing. Run it with `npm run test:mutation`; see scripts/mutation/groups.mjs. */
const config = {
  mutate,
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  // Picks the group's tests. Don't use Stryker's `testFiles` for that: with it,
  // Stryker 10.1 switches on mutants in constants too late, so all survive.
  vitest: { configFile: "vitest.mutation.config.mts" },
  coverageAnalysis: "perTest",
  concurrency: 2,
  tempDirName: `.stryker-tmp/${name}`,
  // Not needed by the unit tests, and slow to copy.
  ignorePatterns: [
    ".next*", ".security-scan", ".stryker-tmp", ".claude", "docs", "reports", "test-results",
    "playwright-report", "blob-report", "coverage", "out", "build", "server/data",
  ],
  reporters: ["json", "html"],
  jsonReporter: { fileName: `reports/mutation/${name}.json` },
  htmlReporter: { fileName: `reports/mutation/${name}.html` },
};

export default config;

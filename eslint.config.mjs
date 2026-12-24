import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Build folder of the sync end-to-end tests (playwright.sync.config.ts).
    ".next-sync/**",
    // The reference API's own dependencies and data.
    "server/node_modules/**",
    "server/data/**",
    // Playwright output.
    "test-results/**",
    "playwright-report/**",
    "blob-report/**",
    // Mutation testing sandboxes and raw reports.
    ".stryker-tmp/**",
    "reports/**",
    // Local Claude Code skills, not app code.
    ".claude/**",
  ]),
  {
    rules: {
      // Allow `_`-prefixed names for values that are deliberately dropped,
      // e.g. `const { omit: _omit, ...rest } = obj`.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
]);

export default eslintConfig;

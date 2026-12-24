/**
 * What mutation testing covers. `npm run test:mutation` runs every group below
 * side by side and records the results (run.mjs).
 *
 * Stryker makes small deliberate bugs ("mutants") in the files listed here
 * and reruns their tests. A mutant that no test notices "survives", and marks
 * something the tests don't check.
 *
 * Each group pairs code with its own focused tests. Constants such as the
 * rich-text allowlist need every test of the group for each mutant, so a
 * group with slow tests (PDF generation, databases) would take hours. A bug
 * that only the rest of the suite would catch counts as survived here.
 */
export const GROUPS = {
  "rich-text": {
    mutate: ["app/lib/rich-text.ts"],
    tests: ["tests/unit/rich-text.test.ts", "tests/unit/rich-text-sanitize.test.ts", "tests/unit/pdf-engine-html.test.ts"],
  },
  platform: {
    mutate: ["app/lib/platform/config.ts", "app/lib/platform/return-path.ts", "app/lib/platform/adapters/data-http.ts"],
    tests: ["tests/unit/platform-config.test.ts", "tests/unit/data-http.test.ts"],
  },
  server: {
    mutate: ["server/src/auth.ts", "server/src/org/policy.ts"],
    tests: ["server/test/auth.test.ts", "server/test/api.test.ts", "server/test/org-policy.test.ts"],
  },
  tables: {
    mutate: ["app/lib/table-headers.ts"],
    tests: ["tests/unit/table-headers.test.ts"],
  },
  templates: {
    mutate: ["app/lib/template-validation.ts"],
    tests: ["tests/unit/template-validation.test.ts"],
  },
  checks: {
    mutate: ["app/lib/accessibility-checks.ts"],
    tests: ["tests/unit/accessibility-checks.test.ts", "tests/unit/premade-templates-accessible.test.ts"],
  },
};

/** The group named by MUTATION_GROUP, which run.mjs sets for each Stryker process. */
export function currentGroup() {
  const name = process.env.MUTATION_GROUP ?? "";
  if (!Object.hasOwn(GROUPS, name)) {
    throw new Error(`Set MUTATION_GROUP to one of ${Object.keys(GROUPS).join(", ")}, or use \`npm run test:mutation\`.`);
  }
  return { name, ...GROUPS[name] };
}

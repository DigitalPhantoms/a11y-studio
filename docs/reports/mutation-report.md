# Mutation testing report

How well the unit tests of A11y Studio and its reference sync API notice bugs. [StrykerJS](https://stryker-mutator.io/) makes small deliberate bugs ("mutants") in the TypeScript code, such as turning `>=` into `>`, emptying a list or skipping a check, and reruns the tests for each one. If a test fails, the mutant is **killed**: the tests would have caught that bug. If every test still passes, it **survived**, and marks something the tests don't check.

Code coverage says which lines the tests run. The mutation score says whether they would notice if those lines were wrong.

The table marked _generated_ comes from the latest full run, recorded in [`mutation/results.json`](mutation/results.json). `npm run test:mutation` reruns it and updates this report. The analysis in sections 3 and 4 is written by people: review it whenever the table changes.

## 1. Results (generated)

<!-- generated:mutation-summary -->
Results recorded in [`mutation/results.json`](mutation/results.json). Last full run: 2026-12-24, commit `d6d2b17` plus the changes committed with these results, StrykerJS 10.1.1. A score below 60% fails the run.

| File | Score | Score, covered code | Killed | Timed out | Survived | No test runs it |
| --- | --- | --- | --- | --- | --- | --- |
| `app/lib/accessibility-checks.ts` | 46.6% | 48.2% | 367 | 0 | 395 | 26 |
| `app/lib/platform/adapters/data-http.ts` | 97.8% | 97.8% | 221 | 0 | 5 | 0 |
| `app/lib/platform/config.ts` | 99.3% | 99.3% | 136 | 0 | 1 | 0 |
| `app/lib/platform/return-path.ts` | 89.7% | 96.3% | 26 | 0 | 1 | 2 |
| `app/lib/rich-text.ts` | 96.1% | 96.1% | 220 | 0 | 9 | 0 |
| `app/lib/table-headers.ts` | 85.4% | 86.5% | 369 | 16 | 60 | 6 |
| `app/lib/template-validation.ts` | 34.7% | 54.9% | 276 | 0 | 227 | 292 |
| `server/src/auth.ts` | 94.7% | 95.3% | 162 | 0 | 8 | 1 |
| `server/src/org/policy.ts` | 93.5% | 94.1% | 154 | 5 | 10 | 1 |
| **All files** | 65.2% | 73.2% | 1931 | 21 | 716 | 328 |
<!-- /generated:mutation-summary -->

- **Score:** killed and timed-out mutants, as a share of all that could be tested. A mutant that times out (an endless loop, for example) counts as caught.
- **Score, covered code:** the same, leaving out code that none of the file's tests run.

## 2. What is tested

Nine files whose mistakes would matter most: what keeps users' data safe, and the rules behind tables, templates and the accessibility checks. They are listed, with the tests used for each, in [`scripts/mutation/groups.mjs`](../../scripts/mutation/groups.mjs).

Each file is tested only against its own focused unit tests, which keeps a full run to a few minutes. A bug that only another test would catch, such as a PDF or end-to-end test, counts as survived, so the scores are on the low side.

Not covered: the PDF engine, the PDF audit, spreadsheet import, the sync engine, the API's routes and storage, and the interface (React components). Their unit and end-to-end tests still run on every change, but their strength hasn't been measured this way.

## 3. Analysis

_Analysis of the run of 2026-12-24. Rewrite this section when the results change._

**The security code is well tested: 96% of the mutants in its six files are caught** (`rich-text.ts`, `config.ts`, `return-path.ts`, `data-http.ts`, `auth.ts`, `policy.ts`). It wasn't at first. The first run caught about 55%, and showed that:

- the HTTP data adapter, which checks everything the server sends, had almost no unit tests;
- nine of the ten accepted token signature algorithms, the one-minute token cache and the recovery after a provider outage were never tested;
- several tags on the rich-text allowlist, and four of the seven elements dropped with their content, were never tested;
- unusual organization data (loops, missing units) and limits set at several levels were never tested.

Tests for these were added. None of them found a bug in the code they cover.

**The weakest are `template-validation.ts` (35%) and `accessibility-checks.ts` (47%).**

- `template-validation.ts` decides whether a stored, imported or shared template is well formed. For many kinds of block, no unit test gives it a broken one, so a missing check would go unnoticed.
- `accessibility-checks.ts` includes the wording and WCAG references of each check, and the tests check the results more than the words. Some survivors are in the checks' own rules, though, and need tests.

**Found on the way:** Stryker's repeated runs exposed a real, minor bug. Activity log entries written in the same millisecond could be listed in the wrong order, which also made one API test fail now and then. It is fixed in `server/src/org/activity.ts`, with a test.

Most of the survivors left in the security files change nothing a test could see (such as `>=` for `>` between equal roles) or only the wording of an internal error.

## 4. Next steps

1. Test `isTemplateBlock` and `isTemplate` with a broken example of every block type.
2. Test each rule in `getChecks` on both sides of its limit.
3. Add the sync engine (`app/lib/platform/sync.ts`) and the PDF audit checks to the groups.
4. Raise `THRESHOLD` in `scripts/mutation/run.mjs` as the score improves. Never lower it to make a change pass.

## 5. Running it

```bash
npm run test:mutation                        # every group; updates this report
npm run test:mutation -- server rich-text    # only these groups; records nothing
```

- Groups: `rich-text`, `platform`, `server`, `tables`, `templates`, `checks`. They run side by side, with two workers each.
- `reports/mutation/<group>.html` shows every mutant in the code, and the ones that survived. It isn't committed.
- To read a survivor: look at the change Stryker made, and ask whether a user or an attacker could notice it. If so, write the test that fails with it. If not, leave it.
- The run fails if the score falls below the threshold, or if mutants in constants stop being switched on (a fault in Stryker 10.1 when its `testFiles` option is used, which is why the tests are chosen in `vitest.mutation.config.mts`).
- Some of Stryker's own dependencies ask for Node.js 22.18 or later. On 22.16, `npm install` prints warnings and the run still works.
- Everything runs on your computer. No code or results are sent to Stryker's online dashboard.

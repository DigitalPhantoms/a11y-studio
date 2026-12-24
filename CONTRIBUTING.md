# Contributing

## Setup

```bash
npm install
npm install --prefix server   # the reference sync API; its tests run with the unit tests
npm run test:e2e:install   # downloads the Playwright Chromium, Firefox and WebKit builds (once per machine)
npm run dev
```

The app needs Node.js 22. The reference API in `server/` needs Node.js 22.13 or later (it uses the built-in `node:sqlite` and runs TypeScript directly).

To work on sign-in, sync, sharing or the admin console, run `npm run dev:sync`: it starts the API with development sign-in and organizations on, and the app on port 3030, built into `.next-sync/`. Sign in as `admin` for the admin console. Stop it before `npm run test:e2e:sync`, which uses the same build folder.

## Checks to run before you open a pull request

| Command | What it checks |
| --- | --- |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm run test:unit` | Vitest unit tests in `tests/unit` and `server/test` |
| `npm run test:mutation` | Only after changing a file listed in `scripts/mutation/groups.mjs`, or its tests: whether the unit tests catch deliberate bugs (a few minutes) |
| `npm run test:e2e` | Playwright end-to-end tests in `tests/e2e` (local mode) |
| `npm run test:e2e:sync` | Playwright tests in `tests/e2e-sync`: a synced build against the reference API |
| `npm run typecheck --prefix server` | TypeScript for the reference API |
| `npm run build` | Production build |
| `npm run docs:check` | The generated sections of the reports match the code (`npm run docs:update` fixes them) |
| `npm run security:scan` | SAST and DAST (needs Docker); see the [security report](docs/reports/security-report.md) |

`npm test` runs the unit tests and then the end-to-end tests.

These local runs are the check on every change: GitHub Actions run only when someone starts them (see [README.md](README.md#github-actions-run-only-on-request)). Write the results in the pull request.

## Unit tests (Vitest)

- Put them in `tests/unit/**/*.test.ts`. They run in Node, with no browser and no server.
- Use them for pure logic: validation, layout, text measurement and wrapping, pagination, PDF structure.
- Run one file with `npx vitest run tests/unit/<name>.test.ts`, or a single test with `-t "<test name>"`.

## Mutation testing (StrykerJS)

- `npm run test:mutation` makes small deliberate bugs in the security and core logic and checks that the unit tests fail. It updates the [mutation testing report](docs/reports/mutation-report.md): commit the result, and review the report's analysis.
- While you write tests, run one group and record nothing: `npm run test:mutation -- server`. Open `reports/mutation/server.html` to see which bugs survived.
- To cover another file, add it to `scripts/mutation/groups.mjs` with its own fast unit tests. Leave out tests that make PDFs or open databases: every mutant in a constant reruns the whole group.
- Don't write a test only to raise the score. A survivor that nobody could notice can stay.

## End-to-end tests (Playwright)

### Running

- `npm run test:e2e` starts `next dev` on port 3100. If a server is already running on that port, Playwright reuses it.
- Set `E2E_PROD=1` to build and test the production server instead. CI should always do this.
- Run one file with `npx playwright test tests/e2e/<name>.spec.ts`.
- Every test runs in Chromium (Chrome and Edge), Firefox and WebKit (Safari's engine). Run one browser with `--project=chromium`, `--project=firefox` or `--project=webkit`. CI runs each browser as its own job. When behavior genuinely differs between browsers, branch on `browserName` with a comment saying why. Don't skip a test in a browser to make it pass.
- Run tests whose title matches a pattern with `npx playwright test -g "<pattern>"`.
- Debug a test step by step with `npx playwright test --debug <file>`. To open the trace of a failed test, run `npx playwright show-trace test-results/<test>/trace.zip`.

### Writing tests

- **Find elements the way a user would.** Prefer `getByRole` (with `name`), then `getByLabel`, then `getByText`. Use CSS selectors, class names and `nth()` only when nothing accessible exists, and add a comment saying why. Locators based on roles also catch accessibility regressions.
- **Never use fixed sleeps** (`waitForTimeout`). Wait for something the user can see instead: a status message, a button becoming enabled, or a `toHaveText` / `toBeVisible` assertion.
- **Set up data through the helpers.** `tests/e2e/support` puts templates and document drafts straight into `localStorage`, so tests stay fast and independent. Each test gets a fresh browser context.
- **Verify PDFs by parsing them.** Downloaded PDFs are inspected with `tests/support/pdf-inspect.ts`, which reads the structure tree, alternative text, languages, fonts, links and form fields. Assert on that structure, not on file size or bytes.
- **Keep tests focused.** Each test checks one workflow. Shared fixture documents live in `tests/fixtures`.

### When you change the UI

- If you change visible text, labels or roles, update the tests that use them in the same commit. Do not loosen a locator to make a test pass.
- If you add a user-facing feature, add or extend a Playwright test that uses it the way a user would.
- If you remove a feature, remove its tests in the same commit and say so in the commit message.
- A failing test is a finding, not an obstacle. Fix the code or explain in the pull request why the expectation changed.

## Backends (`app/lib/platform`, `server/`)

- The default build must stay in local mode with an unchanged CSP and no network requests for user content. `tests/e2e/security.spec.ts` checks the exact local-mode `connect-src`.
- App code reads and writes the visitor's work only through `app/lib/platform/local-cache.ts`, never through `localStorage` or IndexedDB directly, so the sync engine sees every change. The cache loads from IndexedDB when the page opens: until `isCacheReady()`, reads return nothing and writes throw, so a store must never save what it read before then. Tests read saved data with `readStoredValue` in `tests/e2e/support/storage.ts`.
- Organization permissions live only in `server/src/org/policy.ts`. A new rule gets a test in `server/test/org-policy.test.ts` and, if it changes what a route allows, in `server/test/org-api.test.ts`. The admin, sharing and invitation screens are in `app/components/org/` and are covered by `tests/e2e-sync/org.spec.ts` and `org-levels.spec.ts` (adding, sharing and removing at every level).
- To run the server tests on PostgreSQL too, set `TEST_DATABASE_URL` to a throwaway database and run `npx vitest run server/test`. For the synced end-to-end tests, set `E2E_SYNC_DATABASE_URL` and `E2E_SYNC_INVITE_DATABASE_URL` to two empty ones. Do this after changing `server/src/repos/postgres.ts` or `server/src/org/sql.ts`.
- A new client adapter implements an interface in `app/lib/platform/types.ts` and gets tests like `tests/unit/platform-sync.test.ts`. A new server repository implements `server/src/types.ts` and is added to the contract tests in `server/test/repositories.test.ts`.
- If the API contract changes, update `docs/api/openapi.yaml`, the HTTP adapter, and the reference server together, and bump the path version (`/v2`) for breaking changes.
- [`docs/self-hosting.md`](docs/self-hosting.md) is the user-facing guide; keep it in step with every setting.

## Commits

Use scoped [Conventional Commits](https://www.conventionalcommits.org/), for example `feat(pdf): …`, `test(playwright): …`, `docs(contributing): …`. Keep each commit to one coherent change that builds and passes its tests.

## Security and compliance

The app is kept ready for a SOC 2 audit. Before you open a pull request, read the "SOC 2 rules for every change" in `AGENTS.md` and fill in the security checklist in the pull request template. The controls, the evidence for each, and the reason for every Content Security Policy exception are in [`docs/compliance/soc2.md`](docs/compliance/soc2.md). Report vulnerabilities as described in [`SECURITY.md`](SECURITY.md).

The app's interface targets WCAG 2.2 AA and ATAG 2.0 AA. Keep `tests/e2e/accessibility.spec.ts` passing, and when a change affects how a criterion is met, update [`docs/compliance/accessibility-conformance.md`](docs/compliance/accessibility-conformance.md) in the same change.

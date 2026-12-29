# A11y Studio

A document-template workflow for building reusable structures and reviewing common accessibility requirements in preparation for digitally accessible PDF output.

By default A11y Studio is a static site: work stays in each visitor's browser, PDFs are made on the device, and there are no accounts. If you host it yourself, you can optionally add sign-in with your own identity provider and sync work to your own database and storage. See [Self-hosting](#self-hosting-and-choosing-your-own-backend).

## Documentation and reports

<!-- generated:readme-reports -->
| Document | What it covers | Status |
| --- | --- | --- |
| [Security report](docs/reports/security-report.md) | SAST (Semgrep, Gitleaks, npm audit) and DAST (OWASP ZAP baseline, full and API scans): findings and triage | Last scan 2026-12-29 at `d26b4c4` (full): 0 critical, 0 high, 3 medium, 2 low, 8 informational (unique findings); 0 open high or critical (blocking). |
| [Mutation testing report](docs/reports/mutation-report.md) | How well the unit tests catch deliberate bugs in the security and core logic (StrykerJS): scores per file and what survived | Last run 2026-12-24: 65.2% mutation score over 9 files. |
| [Architecture report](docs/reports/architecture.md) | Components, data flow, trust boundaries, routes, modules, the API surface, security headers | Generated sections checked in CI |
| [Installation and administration guide](docs/installation-and-administration.md) | Installing, building, deploying, configuring, operating, upgrading, backing up and troubleshooting | Generated sections checked in CI |
| [Technology and system requirements](docs/reports/technology-and-system-requirements.md) | Runtimes, browsers, hardware, network, every dependency with its version and license | Generated sections checked in CI |
| [Self-hosting guide](docs/self-hosting.md) | Synced mode: identity providers, the sync API, organizations, plugging in another backend | Maintained by hand |
| [API contract](docs/api/openapi.yaml) | OpenAPI 3.1 description of the sync API (v1.2.0) | Source of truth |
| [SOC 2 readiness](docs/compliance/soc2.md) | Controls, evidence, and the CSP rationale | Maintained by hand |
| [Accessibility conformance](docs/compliance/accessibility-conformance.md) | WCAG 2.2 AA and ATAG 2.0 AA for the app's own interface | Maintained by hand |
| [Security policy](SECURITY.md) | How to report a vulnerability, and what to expect | Maintained by hand |
| [Contributing](CONTRIBUTING.md) | Setup, checks, tests, and the rules every change follows | Maintained by hand |
<!-- /generated:readme-reports -->

### Keeping the reports current

The facts in these documents (routes, modules, the API surface, security headers, dependencies and licenses, runtime versions, environment variables, CI jobs, scan results and mutation scores) are generated from the code into marked sections. Text outside those sections is written by people.

| Command | What it does |
| --- | --- |
| `npm run docs:update` | Regenerates every generated section. Run it after any change and commit the result |
| `npm run docs:check` | Fails if a generated section no longer matches the code. Run it before every merge; the CI workflow runs it too |
| `npm run test:mutation` | Runs the mutation tests, records the results in `docs/reports/mutation/results.json` and regenerates the reports |
| `npm run security:scan` | Runs SAST (Semgrep, Gitleaks, npm audit) and DAST (OWASP ZAP baseline, full active and API scans) in Docker, records the results in `docs/reports/security/results.json` and regenerates the reports. `-- --quick` skips active attacks; `-- --only=sast` or `-- --only=dast` runs half |

### GitHub Actions run only on request

Dependabot is off too, so nothing proposes dependency updates: see [Upgrades](docs/installation-and-administration.md#77-upgrades) for the monthly check.

To save Actions minutes, nothing runs on a push, a pull request or a schedule. Run the checks in [CONTRIBUTING.md](CONTRIBUTING.md#checks-to-run-before-you-open-a-pull-request) locally before merging, and start a workflow from the repository's **Actions** tab or with the GitHub CLI when you want one:

```bash
gh workflow run ci.yml --ref dev        # lint, types, unit and end-to-end tests, npm audit
gh workflow run security.yml --ref dev  # CodeQL, Semgrep, Gitleaks, npm audit, OWASP ZAP
```

CodeQL runs only in the Security workflow, so start it before a release and after security-relevant changes. A high or critical finding fails that workflow until it is fixed or a decision is recorded in `docs/reports/security/triage.json`.

### Automated pull requests

Nothing merges by itself. GitHub deletes a pull request's branch once it is merged.

| Pull request | When it opens | Before you merge |
| --- | --- | --- |
| Report refresh (`automation/refresh-reports`) | After the Security workflow is started on main, if the results or a generated section changed | Review the findings |

## Run locally

You need Node.js 22 (22.13 or later for the reference API in `server/`).

```bash
npm install
npm run build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Self-hosting and choosing your own backend

The app runs in one of two modes, chosen when you build it:

- **Local mode (default).** Nothing to configure. Templates, drafts, and documents are saved in the browser (IndexedDB, which holds far more than `localStorage`), and no user content leaves the device.
- **Synced mode (opt-in).** Users sign in with any OpenID Connect provider (Auth0, Okta, Microsoft Entra ID, Keycloak, Authentik, Zitadel, Amazon Cognito, Google, and others), and their work syncs to an API you run. The API stores records in SQLite or PostgreSQL and images in the database, a folder, or any S3-compatible store (AWS S3, Cloudflare R2, MinIO, Backblaze B2, and others). The app keeps working offline and syncs in the background.
- **Organizations (opt-in, synced mode only).** One organization with departments, divisions and teams, each with admins, publishers and members. Admins add people by email or invitation link, set per-person storage limits, and see an activity log in the admin console (`/admin`). Members share templates and documents with each other or with a whole unit (`/shared`). Accounts themselves stay in your identity provider.

The app talks to the API through one small HTTP contract, [`docs/api/openapi.yaml`](docs/api/openapi.yaml). [`server/`](server/) is a reference implementation in Node.js with no framework. You can run it as it is or in Docker, add a database or storage adapter to it, or replace it with your own API in any language. To talk to a hosted backend straight from the browser (Supabase or Firebase, for example), write an adapter in `app/lib/platform/adapters/`.

Try synced mode, organizations included, on your own machine with development sign-in (type any name, no password):

```bash
cd server && npm install && cd ..
npm run dev:sync
```

Then open <http://localhost:3030/settings> and sign in. Sign in as **admin** for the admin console, and as anyone else in a private window to be a member and share with them. The full guide covers registering the app with your identity provider, every setting, production deployment, and how to plug in another backend: [`docs/self-hosting.md`](docs/self-hosting.md).

| Where | What it is |
| --- | --- |
| `app/lib/platform/` | The pluggable layer: interfaces (`types.ts`), build-time settings (`config.ts`), the browser cache, the sync engine, and the adapters |
| `server/` | The reference sync API: OIDC token checks, SQLite, PostgreSQL, folder or S3 image storage, and the optional organizations and sharing (`server/src/org/`) |
| `app/components/org/` | The admin console, the share dialog, Shared with Me, and accepting invitations |
| `docs/api/openapi.yaml` | The API contract any backend can implement |
| `docs/self-hosting.md` | Setup, configuration, and extension guide |

## One-time documents

Open **Create a Document** (`/create-document`) to write a document you need once, with no template. It has the same blocks, document setup, live preview, undo and redo as the Template Builder, and the same **Check & export** step. Text in double braces is printed as typed. Work is saved in the browser from the first edit and listed under **Unfinished Documents** in the **Document Library**. Under **More**, **Save as template** puts a copy in the **Template Library**, and **Create in bulk from a spreadsheet** saves a copy and opens it for bulk generation; in the copy, placeholders such as `{{client_name}}` become fields.

## Template workflow

1. Open **Template Builder** and create headings, paragraphs, bulleted, numbered, or lettered lists, images, tables, and page breaks. Use the formatting toolbar in rich-text fields to apply bold, italic, strikethrough, links, and lists, and to mark selected words as another language (written to the PDF as a `Span` with its own `Lang`). In the **Document Setup** tab, optionally add a header and footer on every page, upload a header logo with alternative text, and choose whether the logo appears on the first page or every page. Repeated logos are marked as PDF artifacts. Page number alignment is independent from footer text alignment. Reorder content blocks by dragging, using the keyboard drag handle, or opening a block and selecting **Move up** and **Move down**. Take back a change with **Undo** and **Redo** at the top of the page, or Ctrl+Z and Ctrl+Shift+Z (Command on a Mac). The history lasts until you leave the page and is not saved.
2. Add reusable fields with double-brace placeholders such as `{{event_name}}`.
3. Run the quick checks and complete the manual review checklist. To keep a record of the review, enter the reviewer's name and select **Download report** (tagged PDF or JSON). The PDF is a short overview: each check and its result, the manual checks done, the reviewer, the date, and the document's SHA-256 fingerprint. The JSON adds what each check can't confirm, its references, and the template's fingerprint. It is made in the browser and not stored.
4. In the builder, select **Save template** to add or update it in the current browser’s list. Open **More** and select **Download backup file (JSON)** for a portable backup. To stop partway, select **Save draft** in the builder or the document editor. It saves without checking: an unfinished template goes to the **Template Library**, and an unfinished document to **Unfinished Documents** in the **Document Library**. A PDF can still be downloaded only when every check passes.
5. Open **Template Library**, choose a saved template, enter values for its placeholders, and download a tagged PDF. The **Edit Content** tab changes the blocks of that one document, with the same adding, moving, removing, undo and redo as the builder; the saved template stays as it is. Page breaks force a new page. Optional headers, footers, and page numbers repeat in fixed page margins and are artifacted out of the PDF structure tree. A first-page-only logo is tagged with its alternative text; an every-page logo is artifacted.
6. To make many documents at once, choose **Use template → Generate many from a spreadsheet**. Upload a CSV or `.xlsx` file with one column per placeholder and one document per row. Rows with missing values or failed automated checks are listed and skipped. The manual review is done once for the batch, after downloading a sample PDF, and the PDFs download together in one `.zip` file.

## Audit an existing PDF

Open **Audit a PDF** (`/audit-pdf`) and choose any PDF. The app reads its tags, alternative text, languages, title, links, form fields and fonts, and reports definite problems (for example an image with no description, a skipped heading level, text outside the tags, or no tags at all). A **screen reader preview** lists the tagged content in reading order, as text, with what each piece would be announced as, and marks each definite problem on its line. The file is read in the browser with pdf-lib and pdf.js; it is not uploaded or stored. Password-protected PDFs and files over 50 MB are refused with a message. The preview follows the tags and is not a screen reader: still test with real assistive technology.

To keep a record of the audit, confirm the manual review items, enter the reviewer's name and select **Download report** (tagged PDF or JSON). It has the same parts as the document review report, plus the file's details and its SHA-256. The JSON also lists each definite problem with its page.

In local mode, the template list and current draft are stored in the browser's IndexedDB, with no server-side account or database. Import a downloaded JSON template to add it to the list in another browser. In synced mode, the same data is also saved to the signed-in user's account. **Settings** (`/settings`) shows where work is saved and how much browser space it uses, can ask the browser not to clear it, downloads a backup of everything, removes it from the browser, and (in synced mode) signs in and out and deletes the user's data from the server.

Previews and tagged PDFs are generated in the browser, in a Web Worker (`app/lib/pdf-engine`), with pdf-lib, HarfBuzz text shaping, and the self-hosted fonts in `public/pdf-fonts`. Document content is never sent to a server to be rendered, in either mode. The engine's fonts and WebAssembly files are fetched from the app's own origin on first use and cached by the browser.

The live previews use PDF.js to render the generated PDF, with text search, page navigation, zoom, fit-to-width, and download controls.

## Accessibility limitations

The PDF export uses a `Document` root, gives list items `L`, `LI`, `Lbl`, and `LBody` structure, adds PDF/UA-1 identification metadata, preserves the document title and image alternative text, marks repeated page matter as pagination artifacts, and marks tagged images as block-level layout elements with bounding boxes. The identifier is not a certification: generated PDFs and their reading order still need review with accessibility tools. The automated checks cover a limited set of document-structure issues and do not certify WCAG 2.1 or 2.2 AA conformance. A passing checklist is not legal advice or an ADA compliance determination.

## Accessibility of the app itself

The app's own interface targets WCAG 2.2 Level AA, and, as an authoring tool, ATAG 2.0 Level AA. How each criterion is met, the evidence, and the open items are in [`docs/compliance/accessibility-conformance.md`](docs/compliance/accessibility-conformance.md). `tests/e2e/accessibility.spec.ts` scans every route with axe-core in both themes; keep it passing. The app follows the device's light or dark setting until the visitor uses the button in the header, which saves their choice. Both sets of colors are tokens at the top of `app/globals.css`, so a new color that differs between them needs a token in each.

## Tests and checks

| Command | What it covers |
| --- | --- |
| `npm run lint` and `npm run typecheck` | ESLint and TypeScript. Run `npm run typecheck --prefix server` for the reference API. |
| `npm run test:unit` | Unit tests for the app (`tests/unit`) and the reference API (`server/test`). Run `npm install` in `server/` first. |
| `npm run test:mutation` | How well the unit tests catch deliberate bugs in the security and core logic, with StrykerJS. Updates the [mutation testing report](docs/reports/mutation-report.md). |
| `npm run test:e2e` | The app in local mode, in Chromium, Firefox, and WebKit. Set `E2E_PROD=1` to test a production build. |
| `npm run test:e2e:sync` | A synced build against the reference API: two devices on one account, account isolation, sign-out, the CSP, an admin organizing people, sharing between members, and accessibility of the account, admin and sharing screens. |

`tests/e2e/security.spec.ts`, `tests/e2e/privacy.spec.ts`, and `tests/unit/rich-text-sanitize.test.ts` are evidence for [`docs/compliance/soc2.md`](docs/compliance/soc2.md). Keep them passing. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for how to work on the project.

## License

Copyright (C) 2026 DigitalPhantoms

A11y Studio is licensed under the [GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`). You may use, change and share it. If you distribute it, or let people use a modified version over a network, the AGPL requires you to offer those people the corresponding source code under the same license.

Third-party packages and the fonts in `public/pdf-fonts/` keep their own licenses.

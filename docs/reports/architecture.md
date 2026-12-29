# Architecture report

A11y Studio is a web app for building accessible document templates, filling them in, checking them, and exporting tagged PDFs, plus auditing existing PDFs. This report describes how it is built: its parts, where data goes, where the trust boundaries are, and why it is built that way.

Sections marked _generated_ are rewritten from the code by `npm run docs:update`, and `npm run docs:check` fails if they fall out of date. Everything else is written by hand: update it in the same pull request as any change to the design it describes.

## 1. Summary

- **A static, client-side app by default.** The Next.js app is pre-rendered and served as static pages. Every feature (editing, checking, PDF generation, PDF audit) runs in the visitor's browser. There are no API routes, no database, no cookies, no accounts and no third-party scripts. User content never leaves the device.
- **Optional synced mode, chosen at build time.** A self-hosting organization can build the app with OpenID Connect sign-in and a sync API. The app then copies work to that API in the background. The reference API is in `server/`; any backend that implements [`docs/api/openapi.yaml`](../api/openapi.yaml) works.
- **Offline first in both modes.** The interface only ever reads and writes a browser copy (IndexedDB). Sync, when present, runs behind it.
- **The PDF engine is in the browser.** Layout, font shaping (HarfBuzz WebAssembly) and PDF writing happen in a Web Worker, with fonts served from the app's own origin.

## 2. Context

```
                         ┌─────────────────────────────────────────────┐
  Visitor ──browser──▶   │ Static host (any CDN or `next start`)       │
                         │  pre-rendered pages, JS, fonts, WASM        │
                         └─────────────────────────────────────────────┘
                                   │ (only in synced builds)
                   ┌───────────────┴────────────────┐
                   ▼                                ▼
     ┌──────────────────────────┐     ┌──────────────────────────────┐
     │ Identity provider (OIDC) │     │ Sync API (server/ or own)    │
     │ Auth0, Okta, Entra ID,   │     │  records: SQLite / PostgreSQL│
     │ Keycloak, Cognito, ...   │     │  images: DB / folder / S3    │
     └──────────────────────────┘     └──────────────────────────────┘
```

| Actor or system | Role | Present in |
| --- | --- | --- |
| Visitor | Builds templates, fills them in, downloads PDFs, audits PDFs | Every build |
| Static host | Serves the pre-rendered app and its assets | Every build |
| Identity provider | Signs users in (authorization code flow with PKCE, public client) | Synced builds |
| Sync API | Stores each user's records and images; organizations and sharing when `A11Y_ORG=on` | Synced builds |
| Database and object storage | Back the sync API | Synced builds |

## 3. Containers and components

### 3.1 Browser application (Next.js, React)

```
┌──────────────────────────── Browser tab ─────────────────────────────┐
│ Pages (app/*/page.tsx) ── components (app/components) ──┐            │
│                                                          ▼            │
│  Template builder ─ checker ─ document library ─ PDF audit           │
│        │                │                            │               │
│        ▼                ▼                            ▼               │
│  Stores (saved-documents, document-drafts, use-template)  pdf-lib +  │
│        │                                              pdf.js (audit)  │
│        ▼                                                              │
│  local-cache.ts ◀──▶ IndexedDB (fallback: localStorage)               │
│        ▲                                                              │
│        │ (synced builds) sync.ts ⇄ adapters/data-http.ts ──HTTPS──▶ API│
│        │                 auth-oidc.ts (oidc-client-ts) ──HTTPS──▶ IdP  │
│                                                                       │
│  pdf-engine/client.ts ──postMessage──▶ Web Worker (pdf-engine/worker) │
│                                         layout → fonts → HarfBuzz WASM│
│                                         → pdf-lib → tagged PDF bytes  │
│  document-preview.tsx ◀── blob: URL ── pdf.js viewer                  │
└───────────────────────────────────────────────────────────────────────┘
```

| Component | Responsibility | Key files |
| --- | --- | --- |
| Pages and layout | Routing, metadata, navigation, theme, skip link | `app/layout.tsx`, `app/*/page.tsx` |
| Template builder | Block editor (headings, rich text, lists, tables, images, form fields, columns, callouts, page breaks), document setup, undo and redo, "Save draft" for unfinished work | `app/components/template-builder.tsx`, `app/components/template-studio/` |
| Document editor | "Edit Content" for one document: the same block list, undo and redo as the builder. The draft stores template blocks and added blocks apart; `document-blocks.ts` joins and splits them, and keeps moved and removed blocks that way when the template changes | `app/components/document-content-editor.tsx`, `app/components/template-studio/block-list-editor.tsx`, `app/components/template-studio/edit-history.tsx`, `app/lib/document-blocks.ts` |
| One-off documents | `/create-document`: one document with its own title and setup, and no template, in the builder's editor. `{{name}}` is plain text. "Save as template" and "Create in bulk from a spreadsheet" work on a copy in the Template Library | `app/components/create-document-workspace.tsx`, `app/lib/one-off-documents.ts` |
| Rich text | TipTap editor; every value passes through `sanitizeRichHtml` (allow-listed tags, links limited to `http`, `https`, `mailto`) | `app/components/rich-text-editor.tsx`, `app/lib/rich-text.ts` |
| Checks and review | Automated accessibility checks, manual checklist, review report (PDF or JSON with SHA-256 fingerprints) | `app/lib/accessibility-checks.ts`, `app/lib/review-report.ts` |
| Template use and bulk generation | Fill placeholders; one document per spreadsheet row (CSV or XLSX), zipped | `app/components/template-use-workspace.tsx`, `app/lib/bulk-documents.ts`, `app/lib/spreadsheet/`, `app/lib/zip-writer.ts` |
| PDF engine | Template in, tagged PDF/UA-identified PDF out: validate, decode images, build structure tree, load and subset fonts, lay out, paginate, running headers and footers as artifacts, write, self-check | `app/lib/pdf-engine/` |
| PDF audit | Reads an untrusted PDF's tags, text, alt text, languages, links, fields and fonts with bounded walks; screen reader preview; report | `app/lib/pdf-audit/`, `app/components/pdf-audit.tsx` |
| Platform layer | Build-time backend choice, the browser cache, the sync engine, asset references, auth and data adapters | `app/lib/platform/` |
| Organizations UI | Admin console, share dialog, shared with me, invitations (synced builds with organizations) | `app/components/org/` |

### 3.2 Reference sync API (`server/`, optional)

A Node.js 22 service on the built-in `node:http` module, with no web framework. TypeScript runs directly (`--experimental-strip-types`).

| Component | Responsibility | Key files |
| --- | --- | --- |
| HTTP layer | Routing, CORS allow-list (no credentials), security headers, body size limits, quota checks, request log without tokens, ids or content | `server/src/app.ts`, `server/src/http.ts` |
| Token verification | OIDC JWT (JWKS signature, issuer, audience, expiry, algorithm) or userinfo for opaque tokens (with Google, also that the token was issued to this app); development sign-in refused in production | `server/src/auth.ts` |
| Configuration and registry | Reads environment, builds the chosen repositories; adapters load only when chosen | `server/src/config.ts`, `server/src/registry.ts` |
| Record stores | Memory, SQLite (`node:sqlite`), PostgreSQL (`pg`), behind one contract | `server/src/repos/` |
| Image stores | In the database, a folder, or S3-compatible storage (`@aws-sdk/client-s3`) | `server/src/blobs/` |
| Organizations | Unit tree, roles, invitations, limits, sharing, activity log; every permission decision in one module | `server/src/org/policy.ts`, `server/src/org/routes.ts`, `server/src/org/activity.ts`, `server/src/org/sql.ts` |

## 4. Data and storage

| Data | Local mode | Synced mode |
| --- | --- | --- |
| Templates, builder draft, document drafts, finished documents | IndexedDB through `local-cache.ts` (`localStorage` only when IndexedDB can't open) | Same browser copy, plus one record per item on the API (`template`, `builder`, `drafts`, `document`) |
| Images in templates | Data URLs inside the records | Data URLs in the browser; uploaded once each by SHA-256 and referenced as `a11y-asset:sha256-…` on the server |
| Theme choice, if one was made | `localStorage` (`a11y-studio-theme`) | Same |
| Sign-in tokens | None | `localStorage`, prefix `a11y-studio-oidc.`, removed at sign-out |
| Undo history | Memory only, discarded on leaving the page | Same |
| PDFs opened for audit, generated PDFs, review reports | Memory and downloads only; never stored | Same |
| Organization data (units, members, roles, invites, limits, shares, activity log) | None | API database, tables `a11y_org_*`; the activity log holds ids, never content or titles, in separate lists for changes, sign-ins, failed attempts, views, edits and wipes |

**Sync model.** Each record carries an opaque `version`; writes are conditional on `baseVersion` and a conflict returns `409` with the current record. The client pulls changes after a cursor, in commit order, with tombstones for removals. On conflict, an edit beats a removal, and otherwise the last device to sync wins (`app/lib/platform/sync.ts`). Once a day, on **Sync now**, at sign-out and after a refused write, the client compares the server's whole list with what it last agreed on, so a server restored from an older backup gets newer work back.

## 5. Key flows

**Making a PDF.** The page posts the template and values to the PDF engine's Web Worker. The worker validates, builds boxes and structure tags, loads only the fonts the text needs from `/pdf-fonts/`, shapes and subsets them with HarfBuzz WebAssembly, lays out and paginates, marks running matter as artifacts, writes the PDF with pdf-lib, and checks its own output. The bytes come back as a `Blob`; the preview renders them with pdf.js from a `blob:` URL. Nothing is sent to a server.

**Auditing a PDF.** The file the visitor picks is read in memory with pdf-lib (structure) and pdf.js (text). Files over 50 MB and encrypted files are refused. The structure walk is bounded in depth and element count, and cycles are skipped, because the file is untrusted.

**Signing in (synced builds).** `oidc-client-ts` runs the authorization code flow with PKCE as a public client: no client secret, no password seen by the app. Tokens renew with refresh tokens; hidden-iframe renewal is impossible because the CSP blocks frames. After sign-in the app returns only to its own paths (`return-path.ts`).

**Syncing.** The engine listens for writes to the browser copy, pushes changed records with a bearer token, pulls remote changes, validates and sanitizes everything it receives like an imported file, and writes it back through `applyExternalChange`.

**Saving unfinished work.** Every edit is autosaved. "Save draft" also puts a template in the library without the checks "Save template" runs, or stamps a document draft with `savedAt`, which lists it under Unfinished Documents. A document made without a template is a draft of its own, stored under `one-off-` and its id, with its settings where other drafts keep their template's snapshot. Each save stamps `savedAt`, so it is listed from the first edit. Its finished copy has the template id `no-template` and is enough to edit it again. Nothing about export changes: the checker, the spreadsheet page and the PDF engine each run the checks themselves, so an unfinished item can't become a downloaded PDF.

**Wiping data (synced builds).** "Wipe data" stops the sync engine, waits for a sync already under way, calls `DELETE /v1/me/data`, clears the browser copy and the record of uploaded images, and starts a new engine. The session, the account and its memberships stay. If the server can't be reached, nothing is removed and syncing carries on (`wipeData` in `app/lib/platform/runtime.ts`).

## 6. Trust boundaries and security architecture

| Boundary | What crosses it | Controls |
| --- | --- | --- |
| Visitor input → app | Typed text, pasted rich text, images, spreadsheets, imported JSON, PDFs to audit | Sanitized rich text, validated stores, image type checks, bounded PDF parsing, no `eval`, `new Function`, `innerHTML` or `dangerouslySetInnerHTML` with user content |
| App → network | Default build: only same-origin static assets | CSP `connect-src 'self' blob: data:` (checked exactly by `tests/e2e/security.spec.ts`) |
| App → identity provider and API (synced) | OIDC messages; records and images with a bearer token | https only (except localhost), origins added to `connect-src` at build time and nowhere else, no cookies |
| Internet → API (synced) | Every request | Bearer token on every route except `/healthz`, per-user scoping by token `sub`, CORS allow-list, size limits, hash and file-signature checks on images, quotas, role checks in `policy.ts` |
| API → database and storage | Records, images, organization tables | Credentials only in the server's environment; encryption at rest and private buckets are the operator's duty (see the [installation and administration guide](../installation-and-administration.md)) |

### Security headers and CSP (generated)

From `next.config.ts`. The reason for every exception is in [`docs/compliance/soc2.md`](../compliance/soc2.md#why-the-csp-allows-what-it-allows).

<!-- generated:security-headers -->
| Header | Value |
| --- | --- |
| `Content-Security-Policy` | The directives below |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |

Content Security Policy directives (default build):

- `default-src 'self'`
- `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ('unsafe-eval' in development only)`
- `style-src 'self' 'unsafe-inline'`
- `img-src 'self' blob: data:`
- `font-src 'self' data:`
- `connect-src 'self' blob: data: + configured API and issuer origins (synced builds only)`
- `worker-src 'self' blob:`
- `frame-src 'none'`
- `object-src 'none'`
- `base-uri 'self'`
- `form-action 'self'`
- `frame-ancestors 'none'`
<!-- /generated:security-headers -->

The reference API sends its own headers on every reply: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` and `Cross-Origin-Resource-Policy: same-origin`.

## 7. Routes (generated)

<!-- generated:routes -->
| Route | Page | Purpose | Available in | Source |
| --- | --- | --- | --- | --- |
| `/about` | About Us | About A11y Studio and its accessible-document workflow. | Every build | `app/about/page.tsx` |
| `/accessibility` | WCAG, ATAG and ADA Information | An introduction to WCAG, ATAG, the ADA, how A11y Studio's own pages are made accessible, and how it supports accessible documents without certifying them. | Every build | `app/accessibility/page.tsx` |
| `/admin` | Organization Admin | Manage your organization's units, members, invitations, limits, shared items and activity. | Synced builds | `app/admin/page.tsx` |
| `/audit-pdf` | Audit an Existing PDF | Check an existing PDF's tags, image descriptions, language and title, with a text preview of what a screen reader would read. | Every build | `app/audit-pdf/page.tsx` |
| `/auth/callback` | Signing In |  | Synced builds | `app/auth/callback/page.tsx` |
| `/checker` | Document Checker and PDF Export | Check your completed document and download its tagged PDF. | Every build | `app/checker/page.tsx` |
| `/create-document` | Create a Document | Write a one-time document and export it as a tagged PDF, with no template needed. | Every build | `app/create-document/page.tsx` |
| `/doc-library` | Document Library | Your unfinished documents, and the ones you downloaded as PDFs. | Every build | `app/doc-library/page.tsx` |
| `/doc-templates` | Document Templates | Choose a ready-made document template. | Every build | `app/doc-templates/page.tsx` |
| `/form-templates` | Form Templates | Choose a ready-made form template. | Every build | `app/form-templates/page.tsx` |
| `/how-to-use` | How to Use A11y Studio | A guide to the whole app: build templates, create documents, check them, and download tagged PDFs. | Every build | `app/how-to-use/page.tsx` |
| `/invite` | Join an Organization |  | Synced builds | `app/invite/page.tsx` |
| `/` | Home |  | Every build | `app/page.tsx` |
| `/preview` | Document Preview | Review the structure of your document template. | Every build | `app/preview/page.tsx` |
| `/privacy-policy` | Privacy Policy | What A11y Studio stores in your browser, how PDFs are made on your device, and how to remove your data. | Every build | `app/privacy-policy/page.tsx` |
| `/settings` | Settings | Where your work is saved, your account, and how to download or remove your data. | Every build | `app/settings/page.tsx` |
| `/shared` | Shared with Me | Templates and documents people in your organization shared with you. | Synced builds | `app/shared/page.tsx` |
| `/table-templates` | Table Templates | Choose a ready-made table template. | Every build | `app/table-templates/page.tsx` |
| `/template-builder` | Template Builder | Create a structured, accessible document template. | Every build | `app/template-builder/page.tsx` |
| `/template-library/:id/bulk` | Generate Documents from a Spreadsheet | Fill one template from each row of a spreadsheet and download the tagged PDFs together. | Every build | `app/template-library/[id]/bulk/page.tsx` |
| `/template-library/:id` | Use a Template | Fill in a saved template and export your document. | Every build | `app/template-library/[id]/page.tsx` |
| `/template-library` | Template Library | Choose or import a reusable document template. | Every build | `app/template-library/page.tsx` |
<!-- /generated:routes -->

Synced-only pages exist in every build but have nothing to show without a sync API.

## 8. Source layout (generated)

<!-- generated:modules -->
| Directory | Role | Files | Contents |
| --- | --- | --- | --- |
| `app/components/` | UI components | 34 | accessibility-checker, account-menu, auth-callback, bulk-document-workspace, check-references, check-result-list, confirm-action, create-document-workspace, document-content-editor, document-library, document-preview, guide-nav, guide-topics-toggle, guide, library-search, pdf-audit, platform-provider, premade-template-library, preview-workspace, review-report-panel, rich-text-editor, rich-text-language, screen-reader-preview, settings-panel, site-footer, site-nav, template-builder, template-library, template-problems-alert, template-use-workspace, theme-toggle, undo-notice, use-saved-documents, use-template |
| `app/components/template-studio/` | Template builder | 15 | block-card, block-focus, block-inserter, block-language, block-list-editor, block-navigator, block-options, block-style-toolbar, edit-history, modes, page-layout-controls, page-setup-panel, toolbar-dropdown, toolbar-number-field, workspace-tabs |
| `app/components/template-studio/blocks/` | Template builder blocks | 17 | callout, columns, divider, form-field, heading, image, index, list, page-break, paragraph, registry, rich-text, spreadsheet-import-dialog, table-drag, table-editor-dialog, table, toc |
| `app/components/org/` | Organizations UI (synced) | 5 | admin-console, invite-accept, org-common, share-dialog, shared-with-me |
| `app/lib/` | Shared logic | 25 | accessibility-checks, bulk-documents, deep-equal, document-blocks, document-drafts, format, image-upload, languages, library-filter, list-levels, one-off-documents, pdf-layout, pdf-theme, pdf-validation, review-report, rich-text, saved-documents, table-edit, table-fields, table-headers, template-history, template-output, template-validation, util, zip-writer |
| `app/lib/pdf-engine/` | PDF engine (Web Worker) | 10 | assets, client, html, images, index, node-module-stub, protocol, struct, units, worker |
| `app/lib/pdf-audit/` | PDF audit | 4 | checks, preview, read, report |
| `app/lib/platform/` | Platform layer (storage, sync, auth) | 8 | assets, codecs, config, local-cache, return-path, runtime, sync, types |
| `app/lib/platform/adapters/` | Platform adapters | 4 | auth-dev, auth-oidc, data-http, org-http |
| `app/lib/premade-templates/` | Ready-made templates | 6 | blocks, document-templates, form-templates, index, table-templates, types |
| `app/lib/spreadsheet/` | CSV and XLSX import | 6 | csv, index, normalize, types, xlsx, zip |
| `server/src/` | Reference API | 7 | app, auth, config, http, main, registry, types |
| `server/src/org/` | Reference API: organizations | 5 | activity, policy, routes, sql, types |
| `server/src/repos/` | Reference API: record stores | 3 | memory, postgres, sqlite |
| `server/src/blobs/` | Reference API: image stores | 2 | fs, s3 |
<!-- /generated:modules -->

## 9. API surface (generated)

From [`docs/api/openapi.yaml`](../api/openapi.yaml). The Organization and Sharing routes are optional for other backends: one that returns `org: null` from `GET /v1/me` hides them in the app.

<!-- generated:api-endpoints -->
Contract version 1.2.0, 32 operations.

| Method | Path | Area | Summary | Token |
| --- | --- | --- | --- | --- |
| GET | `/healthz` | Health | Liveness check | None |
| GET | `/v1/me` | Sync | The signed-in user, their storage, and their organization | Required |
| DELETE | `/v1/me/data` | Sync | Delete everything the user has stored | Required |
| GET | `/v1/records` | Sync | Records changed after a cursor | Required |
| PUT | `/v1/records/{kind}/{id}` | Sync | Create or update a record | Required |
| DELETE | `/v1/records/{kind}/{id}` | Sync | Remove a record (leaves a tombstone) | Required |
| PUT | `/v1/assets/{hash}` | Sync | Store an image under its SHA-256 | Required |
| GET | `/v1/assets/{hash}` | Sync | Read an image | Required |
| GET | `/v1/org` | Organization | The organization's units, with the caller's role and rights in each | Required |
| POST | `/v1/org/units` | Organization | Add a unit under another (admins of the parent) | Required |
| PATCH | `/v1/org/units/{unitId}` | Organization | Rename a unit (its admins) | Required |
| DELETE | `/v1/org/units/{unitId}` | Organization | Remove an empty unit (admins of the unit above) | Required |
| GET | `/v1/org/units/{unitId}/members` | Organization | Members of a unit (its admins) | Required |
| PUT | `/v1/org/units/{unitId}/members/{userId}` | Organization | Add someone who has signed in, or change their role (its admins) | Required |
| DELETE | `/v1/org/units/{unitId}/members/{userId}` | Organization | Remove someone from a unit (its admins) | Required |
| GET | `/v1/org/units/{unitId}/invites` | Organization | Invitations to a unit (its admins). Never includes link codes. | Required |
| POST | `/v1/org/units/{unitId}/invites` | Organization | Add someone by email, or create an invitation link (its admins) | Required |
| DELETE | `/v1/org/invites/{inviteId}` | Organization | Withdraw an invitation (admins of its unit) | Required |
| POST | `/v1/org/invites/accept` | Organization | Join with an invitation link's code (open to people outside the organization) | Required |
| GET | `/v1/org/units/{unitId}/limits` | Organization | A unit's per-person limit, the limits above it, and the server default (its admins) | Required |
| PUT | `/v1/org/units/{unitId}/limits` | Organization | Set a unit's per-person limit (its admins) | Required |
| GET | `/v1/org/users` | Organization | Find people by name or email | Required |
| GET | `/v1/org/users/{userId}` | Organization | One person's units, storage use and limits (admins of one of their units) | Required |
| PUT | `/v1/org/users/{userId}/limits` | Organization | Set one person's own limit, which replaces their units' (organization admins) | Required |
| GET | `/v1/org/units/{unitId}/shares` | Sharing | What has been shared with a unit (its Publishers and admins) | Required |
| GET | `/v1/org/audit` | Organization | The activity log, newest first (admins of the unit) | Required |
| POST | `/v1/shares` | Sharing | Share one of your templates or documents with a person or a unit | Required |
| GET | `/v1/shares/outgoing` | Sharing | What you have shared | Required |
| GET | `/v1/shares/incoming` | Sharing | What was shared with you or with your units (and the units above them) | Required |
| GET | `/v1/shares/{shareId}` | Sharing | Read a shared item | Required |
| DELETE | `/v1/shares/{shareId}` | Sharing | Stop sharing (the owner, or Publishers and admins of the target unit) | Required |
| GET | `/v1/shares/{shareId}/assets/{hash}` | Sharing | An image a shared item uses | Required |
<!-- /generated:api-endpoints -->

## 10. Build, test and delivery

```
 developer ──checks run locally──PR──▶ GitHub ──▶ merge to main ──▶ host's Git integration deploys the static build

 started by hand:
   CI (ci.yml)              lint, types, docs:check, unit tests, npm audit,
                            e2e in Chromium, Firefox, WebKit (production build),
                            e2e of a synced build against the reference API
   Security (security.yml)  CodeQL, Semgrep, Gitleaks, npm audit, OWASP ZAP
```

The workflows have no automatic trigger, to save GitHub Actions minutes.

Mutation testing (StrykerJS, `npm run test:mutation`) runs only on a developer's computer, after changes to the security and core logic. It measures whether the unit tests would notice a bug there: see the [mutation testing report](mutation-report.md).

<!-- generated:ci-jobs -->
| Workflow | Job | Runs on | File |
| --- | --- | --- | --- |
| CI | Lint, types, unit tests, audit | workflow_dispatch | `.github/workflows/ci.yml` |
| CI | End-to-end tests (production build, chromium, firefox, webkit) | workflow_dispatch | `.github/workflows/ci.yml` |
| CI | End-to-end tests (synced build, chromium) | workflow_dispatch | `.github/workflows/ci.yml` |
| Security | CodeQL (SAST) | workflow_dispatch | `.github/workflows/security.yml` |
| Security | SAST, secrets, dependencies and ZAP (DAST) | workflow_dispatch | `.github/workflows/security.yml` |
| Security | Open a pull request with the refreshed reports | workflow_dispatch | `.github/workflows/security.yml` |
<!-- /generated:ci-jobs -->

## 11. Design decisions

| Decision | Why | Consequence |
| --- | --- | --- |
| Static, client-only by default | User content never reaches a server, which keeps privacy simple and the SOC 2 scope small | Work lives in one browser unless synced; backups are the visitor's download |
| The theme follows the device until the visitor uses the toggle, then their saved choice wins | Respects the platform setting and the author's own (ATAG A.3.6.2, A.3.6.3) | A small inline script picks the theme before first paint. Visitors whose browser reports no preference get light. Colors that differ between themes must be tokens in `app/globals.css` |
| Backend chosen at build time with `NEXT_PUBLIC_A11Y_*` | The CSP can name exactly the API and issuer origins; an invalid setup fails the build | Changing backend needs a rebuild |
| PDF engine in a Web Worker with self-hosted fonts and HarfBuzz | No document is ever sent to be rendered; consistent output across browsers; the UI stays responsive | About 50 MB of fonts are served (each fetched only when a script needs it) |
| IndexedDB behind a synchronous in-memory cache | Far more space than `localStorage`, while stores stay simple and synchronous | Reads return nothing until the cache loads (`isCacheReady`) |
| `script-src 'unsafe-inline'` instead of nonces | Nonces would force every page to render per request, breaking static hosting | Mitigated by no third-party origins and no raw HTML sinks; revisit when Next.js SRI is stable |
| No framework in the reference API | Few dependencies and a small attack surface; easy to read and port | Routing and validation are hand-written and covered by `server/test/` |
| One OpenAPI contract between app and backend | Any language or platform can replace `server/` | The contract, the HTTP adapter and `server/` change together |
| All organization permissions in `policy.ts` | One place to review and test | New rules need tests in `server/test/org-policy.test.ts` |

## 12. Related documents

- [Technology and system requirements](technology-and-system-requirements.md)
- [Installation and administration guide](../installation-and-administration.md)
- [Security report](security-report.md)
- [Mutation testing report](mutation-report.md)
- [Self-hosting guide](../self-hosting.md) and [API contract](../api/openapi.yaml)
- [SOC 2 readiness](../compliance/soc2.md) and [accessibility conformance](../compliance/accessibility-conformance.md)

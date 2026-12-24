# Technology and system requirements

What A11y Studio is built with, and what it needs to build, run, host and use. Sections marked _generated_ are rewritten from `package.json`, the lockfiles, `playwright.config.ts`, `server/Dockerfile` and `public/` by `npm run docs:update`; `npm run docs:check` fails if they are stale. Update the rest by hand when a requirement changes.

## 1. Technology stack

| Layer | Technology | Used for |
| --- | --- | --- |
| Language | TypeScript (strict), run by Node.js directly in `server/` | Everything |
| Framework | Next.js (App Router, pre-rendered pages, Turbopack, `cacheComponents`) | The app |
| UI | React, Tailwind CSS 4 | Interface |
| Rich text | TipTap (ProseMirror) with the Link extension | Rich-text fields |
| Drag and drop | `@hello-pangea/dnd` | Reordering blocks and table rows |
| PDF writing | pdf-lib, plus the app's own layout engine (`app/lib/pdf-engine`) | Tagged PDFs |
| Text shaping | HarfBuzz compiled to WebAssembly (`harfbuzzjs`), `bidi-js`, `linebreak` | Fonts, right-to-left and complex scripts, line breaking |
| PDF reading and viewing | pdf.js (`pdfjs-dist`) | Preview and the PDF audit |
| Sign-in (synced builds) | `oidc-client-ts` | OpenID Connect with PKCE |
| Reference API (optional) | Node.js `node:http`, `node:sqlite`, `pg`, `@aws-sdk/client-s3`, `jose` | Sync, organizations, sharing |
| Testing | Vitest, StrykerJS, Playwright, axe-core | Unit, mutation, end-to-end and accessibility tests |
| Quality and security | ESLint, TypeScript, npm audit, CodeQL, Semgrep, Gitleaks, OWASP ZAP | CI and the [security report](security-report.md) |

## 2. Runtime versions (generated)

<!-- generated:runtime -->
| Component | Requirement | Source |
| --- | --- | --- |
| Node.js (app: build, dev, `next start`) | 22 (see CONTRIBUTING.md); CI uses 22 | `CONTRIBUTING.md`, `.github/workflows/ci.yml` |
| Node.js (reference API) | >=22.13 | `server/package.json` `engines` |
| npm | The version bundled with Node.js; lockfile v3 | `package-lock.json` |
| Next.js | 16.5.2 | `package-lock.json` |
| React | 19.3.1 | `package-lock.json` |
| TypeScript | 5.9.3 | `package-lock.json` |
| API container base image | `node:22-alpine` | `server/Dockerfile` |
| Installed packages (app) | 739 (direct and transitive) | `package-lock.json` |
| Installed packages (API) | 45 (direct and transitive) | `server/package-lock.json` |
<!-- /generated:runtime -->

## 3. End users: browser and device

The app runs entirely in the browser. It needs a current version of an evergreen browser with JavaScript, Web Workers, WebAssembly and IndexedDB enabled.

<!-- generated:browsers -->
| Engine tested in CI | Browsers it stands for | Playwright device |
| --- | --- | --- |
| chromium | Chrome, Edge, and other Chromium browsers | Desktop Chrome |
| firefox | Firefox | Desktop Firefox |
| webkit | Safari (macOS and iOS) | Desktop Safari |
<!-- /generated:browsers -->

| Requirement | Detail |
| --- | --- |
| Browser features | ES2020+, Web Workers, WebAssembly, IndexedDB (falls back to `localStorage` with about 5 MB), Blob URLs, Web Crypto (`crypto.subtle`, so pages must be served over HTTPS or from `localhost`) |
| Private browsing | Works, but browsers may delete the work when the window closes. Settings can ask the browser to keep it (`navigator.storage.persist`) |
| Memory | 4 GB RAM is enough for typical documents; long documents, large images, bulk generation and auditing large PDFs use more. PDFs over 50 MB are refused by the audit |
| Storage | Templates and documents use the browser's site storage; Settings shows how much. Fonts are cached by the browser after first use (see below) |
| Screen | Responsive from 320 CSS pixels wide (WCAG 2.2 reflow); zoom to 400% |
| Assistive technology | The interface targets WCAG 2.2 AA and ATAG 2.0 AA; see [accessibility conformance](../compliance/accessibility-conformance.md) |
| Network | Only to load the app (and, in synced builds, the identity provider and API). After loading, local mode works offline until the page is reloaded |

### Assets downloaded on demand (generated)

<!-- generated:static-assets -->
| Asset | Files | Size | Loaded |
| --- | --- | --- | --- |
| PDF fonts (`public/pdf-fonts/`) | 66 | 37.1 MB | On demand, per script used in a document, then cached by the browser |
| HarfBuzz WebAssembly (`public/pdf-engine/`) | 1 | 668 KB | On first preview or PDF |
<!-- /generated:static-assets -->

## 4. Hosting the app

| Requirement | Detail |
| --- | --- |
| Build machine | Node.js 22, npm, about 2 GB free RAM and 1.5 GB disk for `node_modules` and the build |
| Output | A Next.js production build. Run it with `next start` (Node.js 22), or deploy it to any host that runs Next.js (Vercel, Netlify, AWS Amplify, a container) |
| Server resources | Pages are pre-rendered, so the server only serves files: 1 vCPU and 512 MB RAM is enough for a small deployment; put a CDN in front for scale |
| TLS | HTTPS is required in production (HSTS is sent, Web Crypto needs a secure context) |
| Headers | The host must pass through the headers set in `next.config.ts` (CSP, HSTS and others). If a CDN or proxy sets its own, don't weaken them |
| Outbound network | None at run time. `next build` downloads the Geist font from Google Fonts once, at build time |
| Secrets | None |

## 5. Hosting the sync API (optional)

| Requirement | Detail |
| --- | --- |
| Runtime | Node.js 22.13 or later (`node:sqlite`, type stripping), or the Docker image from `server/Dockerfile` |
| CPU and memory | 1 vCPU and 512 MB RAM for small teams; requests are small JSON bodies (records up to 5 MB, images up to 2 MB by default) |
| Database | SQLite (a file on a persistent volume, single instance) or PostgreSQL 11 or later (the code uses `hashtextextended`, added in 11; run a release that is still supported). Managed PostgreSQL works: RDS, Aurora, Azure, Cloud SQL, Neon, Supabase and others. PostgreSQL is required for more than one API instance |
| Image storage | The same database, a mounted folder, or any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO, Backblaze B2, DigitalOcean Spaces, GCS interoperability) |
| Identity provider | Any OpenID Connect provider that supports the authorization code flow with PKCE for a public client and refresh tokens: Auth0, Okta, Microsoft Entra ID, Keycloak, Authentik, Zitadel, Amazon Cognito, Google |
| Network | Inbound HTTPS from users' browsers (through a TLS-terminating proxy or load balancer, with rate limiting). Outbound HTTPS to the identity provider (JWKS or userinfo) and to object storage if used |
| Secrets | `DATABASE_URL` and storage keys, from the environment or a secret manager; never in `NEXT_PUBLIC_` variables |

## 6. Developer workstation

| Requirement | Detail |
| --- | --- |
| OS | Windows 10/11, macOS or Linux |
| Node.js | 22 for the app; 22.13 or later to run the reference API and the full unit test suite |
| Git | Any recent version |
| Playwright browsers | `npm run test:e2e:install` (Chromium, Firefox, WebKit; about 1 GB) |
| Docker | Required only for `npm run security:scan` (Semgrep, Gitleaks and OWASP ZAP images, about 3 GB) and to build the API image |
| Hardware | 8 GB RAM recommended (production builds and parallel end-to-end tests in three browsers are CPU- and memory-heavy). `npm run test:mutation` starts 12 test workers: 16 GB RAM and 8 or more cores recommended |

## 7. Configuration surface (generated)

Every environment variable the code reads, and whether one of the guides documents it. A **no** in the last column is a documentation gap: add the variable to the [installation and administration guide](../installation-and-administration.md) or [`docs/self-hosting.md`](../self-hosting.md).

<!-- generated:env-vars -->
| Variable | Read by | File | Documented |
| --- | --- | --- | --- |
| `A11Y_ALLOWED_ORIGINS` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_AUTH` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_BLOB` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_DB` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_DEFAULT_MAX_BYTES` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_DEFAULT_MAX_RECORDS` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_GROUPS_CLAIM` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_MAX_ASSET_BYTES` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_MAX_RECORD_BYTES` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_ORG` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_ORG_ADMIN_GROUPS` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_ORG_ADMINS` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_ORG_JOIN` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_ORG_JOIN_DOMAINS` | API (runtime) | `server/src/config.ts` | yes |
| `A11Y_ORG_NAME` | API (runtime) | `server/src/config.ts` | yes |
| `API_PORT` | Dev tooling | `scripts/dev-sync.mjs` | yes |
| `APP_PORT` | Dev tooling | `scripts/dev-sync.mjs` | yes |
| `AWS_REGION` | API (runtime) | `server/src/config.ts` | yes |
| `BLOB_DIR` | API (runtime) | `server/src/config.ts` | yes |
| `DATABASE_URL` | API (runtime) | `server/src/config.ts` | yes |
| `E2E_PORT` | Tests | `playwright.config.ts` | yes |
| `E2E_PROD` | Tests | `playwright.config.ts`, `playwright.sync.config.ts` | yes |
| `E2E_SYNC_API_PORT` | Tests | `playwright.sync.config.ts` | yes |
| `E2E_SYNC_DATABASE_URL` | Tests | `playwright.sync.config.ts` | yes |
| `E2E_SYNC_INVITE_API_PORT` | Tests | `playwright.sync.config.ts` | **no** |
| `E2E_SYNC_INVITE_DATABASE_URL` | Tests | `playwright.sync.config.ts` | yes |
| `E2E_SYNC_PORT` | Tests | `playwright.sync.config.ts` | yes |
| `HOST` | API (runtime) | `server/src/config.ts` | yes |
| `NEXT_DIST_DIR` | App (build time) | `next.config.ts` | yes |
| `NEXT_PUBLIC_A11Y_API_URL` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NEXT_PUBLIC_A11Y_AUTH` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NEXT_PUBLIC_A11Y_CONNECT_SRC` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NEXT_PUBLIC_A11Y_DATA` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NEXT_PUBLIC_A11Y_OIDC_AUDIENCE` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NEXT_PUBLIC_A11Y_OIDC_ISSUER` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NEXT_PUBLIC_A11Y_OIDC_SCOPE` | App (build time) | `app/lib/platform/config.ts` | yes |
| `NODE_ENV` | API (runtime) | `server/src/config.ts` | yes |
| `OIDC_AUDIENCE` | API (runtime) | `server/src/config.ts` | yes |
| `OIDC_ISSUER` | API (runtime) | `server/src/config.ts` | yes |
| `OIDC_JWKS_URL` | API (runtime) | `server/src/config.ts` | yes |
| `OIDC_TOKEN_CHECK` | API (runtime) | `server/src/config.ts` | yes |
| `PORT` | API (runtime) | `server/src/config.ts` | yes |
| `S3_BUCKET` | API (runtime) | `server/src/config.ts` | yes |
| `S3_ENDPOINT` | API (runtime) | `server/src/config.ts` | yes |
| `S3_FORCE_PATH_STYLE` | API (runtime) | `server/src/config.ts` | yes |
| `S3_PREFIX` | API (runtime) | `server/src/config.ts` | yes |
| `S3_REGION` | API (runtime) | `server/src/config.ts` | yes |
| `SCAN_API_PORT` | Security scan | `scripts/security/scan.mjs` | yes |
| `SCAN_APP_PORT` | Security scan | `scripts/security/scan.mjs` | yes |
| `SQLITE_PATH` | API (runtime) | `server/src/config.ts` | yes |
<!-- /generated:env-vars -->

## 8. Dependencies (generated)

Declared ranges are from `package.json`; locked versions and licenses from the lockfiles. Updates are reviewed by hand at least monthly; `npm audit --audit-level=high` must pass before merging.

### App, runtime

<!-- generated:deps-app -->
| Package | Declared | Locked | License |
| --- | --- | --- | --- |
| `@hello-pangea/dnd` | `^18.0.1` | 18.0.1 | Apache-2.0 |
| `@tiptap/extension-link` | `^3.35.2` | 3.35.2 | MIT |
| `@tiptap/extensions` | `^3.35.2` | 3.35.2 | MIT |
| `@tiptap/pm` | `^3.35.2` | 3.35.2 | MIT |
| `@tiptap/react` | `^3.35.2` | 3.35.2 | MIT |
| `@tiptap/starter-kit` | `^3.35.2` | 3.35.2 | MIT |
| `bidi-js` | `^1.1.0` | 1.1.0 | MIT |
| `clsx` | `^2.1.1` | 2.1.1 | MIT |
| `harfbuzzjs` | `^1.6.4` | 1.6.4 | MIT |
| `linebreak` | `^2.2.0` | 2.2.0 | MIT |
| `next` | `^16.5.2` | 16.5.2 | MIT |
| `oidc-client-ts` | `^3.5.0` | 3.5.0 | Apache-2.0 |
| `pdf-lib` | `^1.17.1` | 1.17.1 | MIT |
| `pdfjs-dist` | `^4.10.38` | 4.10.38 | Apache-2.0 |
| `react` | `^19.3.1` | 19.3.1 | MIT |
| `react-dom` | `^19.3.1` | 19.3.1 | MIT |
| `tailwind-merge` | `^3.7.3` | 3.7.3 | MIT |
<!-- /generated:deps-app -->

### App, development and test

<!-- generated:deps-app-dev -->
| Package | Declared | Locked | License |
| --- | --- | --- | --- |
| `@axe-core/playwright` | `^4.14.1` | 4.14.1 | MPL-2.0 |
| `@playwright/test` | `^1.66.0` | 1.66.0 | Apache-2.0 |
| `@stryker-mutator/core` | `~10.1.1` | 10.1.1 | Apache-2.0 |
| `@stryker-mutator/vitest-runner` | `~10.1.1` | 10.1.1 | Apache-2.0 |
| `@tailwindcss/turbopack` | `^4` | 4.3.5 | MIT |
| `@types/node` | `^22.20.8` | 22.20.8 | MIT |
| `@types/react` | `^19.3.4` | 19.3.4 | MIT |
| `@types/react-dom` | `^19.3.0` | 19.3.0 | MIT |
| `eslint` | `^10.17.0` | 10.17.0 | MIT |
| `eslint-config-next` | `^16.5.2` | 16.5.2 | MIT |
| `tailwindcss` | `^4` | 4.3.5 | MIT |
| `typescript` | `^5` | 5.9.3 | Apache-2.0 |
| `vitest` | `^5.1.2` | 5.1.2 | MIT |
<!-- /generated:deps-app-dev -->

### Reference API (`server/`)

<!-- generated:deps-server -->
| Package | Declared | Locked | License |
| --- | --- | --- | --- |
| `@aws-sdk/client-s3` | `^3.1195.0` | 3.1195.0 | Apache-2.0 |
| `jose` | `^6.3.1` | 6.3.1 | MIT |
| `pg` | `^8.23.1` | 8.23.1 | MIT |
| `@types/node` (dev) | `^22.20.7` | 22.20.8 | MIT |
| `@types/pg` (dev) | `^8.23.1` | 8.23.1 | MIT |
| `typescript` (dev) | `^5` | 5.9.3 | Apache-2.0 |
<!-- /generated:deps-server -->

### This project's license

A11y Studio is licensed under the GNU Affero General Public License, version 3 (`AGPL-3.0-only`, see [`LICENSE`](../../LICENSE)).

### Bundled fonts

The PDF fonts in `public/pdf-fonts/` are Noto (SIL Open Font License 1.1, `LICENSE-Noto-OFL.txt`) and Liberation (SIL OFL 1.1, `LICENSE-Liberation.txt`). The interface font, Geist, is downloaded by `next/font` at build time and served from the app's own origin (SIL OFL 1.1).

## 9. Standards the app works to

| Standard | How |
| --- | --- |
| WCAG 2.2 AA, ATAG 2.0 AA | The app's own interface; see [accessibility conformance](../compliance/accessibility-conformance.md) |
| PDF/UA-1 (ISO 14289-1) identification, tagged PDF | Generated PDFs carry the identifier and a structure tree; the identifier is not a certification |
| OpenID Connect, OAuth 2.0 with PKCE (RFC 7636) | Sign-in in synced builds |
| OpenAPI 3.1 | The sync API contract, [`docs/api/openapi.yaml`](../api/openapi.yaml) |
| SOC 2 (AICPA TSC) | Readiness controls in [`docs/compliance/soc2.md`](../compliance/soc2.md) |
| OWASP Top 10, CWE | Scanned for in the [security report](security-report.md) |

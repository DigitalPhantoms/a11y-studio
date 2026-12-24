# Installation and administration guide

For the people who install, deploy and run A11y Studio: developers setting it up on a workstation, operators hosting it, and administrators of a synced deployment's organization. End users need none of this: the in-app **How to use** page (`/how-to-use`) is for them.

Sections marked _generated_ are rewritten from the code by `npm run docs:update`, and `npm run docs:check` fails if they are stale. For identity-provider specifics and extending the backend, this guide links to the [self-hosting guide](self-hosting.md) rather than repeating it.

## 1. Choose a deployment

| | Local mode (default) | Synced mode |
| --- | --- | --- |
| What you run | The Next.js app only | The app, an OpenID Connect provider, and a sync API with a database |
| Where users' work is saved | Only in each visitor's browser | Each user's account on your API, with a copy in the browser |
| Accounts and sign-in | None | Your identity provider |
| Organizations, sharing, admin console | No | Optional (`A11Y_ORG=on`) |
| Configuration | None | Build-time variables for the app, runtime variables for the API |
| What you must back up | Nothing (visitors download their own backups) | The API's database and image storage |
| SOC 2 scope | Small; see [SOC 2 readiness](compliance/soc2.md) | Adds the API, database, storage and identity provider |

Pick local mode unless users need their work on more than one device, or shared within an organization.

## 2. Prerequisites

See [technology and system requirements](reports/technology-and-system-requirements.md) for detail. In short:

- Node.js 22 and npm (22.13 or later for the API and the full test suite).
- Git.
- For synced mode: an OpenID Connect provider, and SQLite on a persistent volume or PostgreSQL 11+, plus optionally an S3-compatible bucket.
- HTTPS for every production origin.
- Docker, only for security scans and to build the API image.

## 3. Install for development

```bash
git clone <repository URL> a11y-studio
cd a11y-studio
npm install
npm install --prefix server   # the reference API; its tests run with the unit tests
npm run test:e2e:install      # Playwright browsers, once per machine
npm run dev                   # http://localhost:3000
```

Try synced mode, organizations included, with development sign-in (type any name, no password; never deploy this):

```bash
npm run dev:sync              # API on :8787 saving to server/data/, app on http://localhost:3030
npm run dev:sync -- --memory  # forget everything when stopped
```

Sign in as **admin** to see the admin console. Before opening a pull request, run the checks in [CONTRIBUTING.md](../CONTRIBUTING.md#checks-to-run-before-you-open-a-pull-request).

### Commands (generated)

<!-- generated:npm-scripts -->
| Command | Run from | Runs |
| --- | --- | --- |
| `npm run dev` | repository root | `next dev` |
| `npm run dev:sync` | repository root | `node scripts/dev-sync.mjs` |
| `npm run build` | repository root | `next build` |
| `npm run start` | repository root | `next start` |
| `npm run lint` | repository root | `eslint` |
| `npm run typecheck` | repository root | `tsc --noEmit` |
| `npm run test` | repository root | `npm run test:unit && npm run test:e2e` |
| `npm run test:unit` | repository root | `vitest run` |
| `npm run test:e2e` | repository root | `playwright test` |
| `npm run test:e2e:sync` | repository root | `playwright test -c playwright.sync.config.ts` |
| `npm run test:e2e:install` | repository root | `playwright install --with-deps chromium firefox webkit` |
| `npm run test:mutation` | repository root | `node scripts/mutation/run.mjs` |
| `npm run docs:update` | repository root | `node scripts/docs/generate.mjs` |
| `npm run docs:check` | repository root | `node scripts/docs/generate.mjs --check` |
| `npm run security:scan` | repository root | `node scripts/security/scan.mjs` |
| `npm run start` | `server/` | `node --experimental-strip-types --disable-warning=ExperimentalWarning src/main.ts` |
| `npm run start:env` | `server/` | `node --env-file=.env --experimental-strip-types --disable-warning=ExperimentalWarning src/main.ts` |
| `npm run dev` | `server/` | `node --experimental-strip-types --disable-warning=ExperimentalWarning --watch src/main.ts` |
| `npm run typecheck` | `server/` | `tsc --noEmit -p tsconfig.json` |
<!-- /generated:npm-scripts -->

## 4. Deploy in local mode

1. Build with no `NEXT_PUBLIC_A11Y_*` variables set:

   ```bash
   npm ci
   npm run build
   ```

   The build downloads the Geist font once; it needs no other network access and no secrets.

2. Serve it, with one of:

   - **A Next.js host** (Vercel, Netlify, AWS Amplify and similar): connect the repository, keep the default build command (`npm run build`), and deploy from `main` only, so every production change traces to a reviewed pull request.
   - **Your own server:** `npm run start -- -p 3000` (or `npx next start -p 3000 -H 0.0.0.0`) under a process manager (systemd, PM2, a container), behind a reverse proxy that terminates TLS.

3. Check the deployment:

   ```bash
   curl -sI https://docs.example.org/ | grep -iE "content-security-policy|strict-transport|x-frame|x-content-type|referrer-policy|permissions-policy|cross-origin-opener"
   ```

   All seven headers must be present and match `next.config.ts` (listed in the [architecture report](reports/architecture.md#security-headers-and-csp-generated)). If a CDN or proxy adds headers, make sure it doesn't replace or weaken these. `connect-src` must be exactly `'self' blob: data:` in local mode.

## 5. Deploy in synced mode

The full walk-through, with a table per identity provider, is in the [self-hosting guide](self-hosting.md#production-setup). The order is:

1. **Register the app with your identity provider** as a single-page application (public client, authorization code with PKCE, no secret). Redirect URI `https://<app>/auth/callback`, post-logout redirect `https://<app>/`, allowed web origin `https://<app>`, refresh tokens with rotation. If the provider issues tokens for a named API, create one for the audience.

2. **Provision storage.** PostgreSQL (recommended for production, required for more than one API instance) or SQLite on a persistent volume, and optionally an S3-compatible bucket for images. Turn on encryption at rest, keep buckets private, allow network access only from the API, and keep credentials in a secret manager.

3. **Run the API** behind HTTPS with rate limiting at the proxy:

   ```bash
   docker build -t a11y-studio-server server
   docker run -d --name a11y-api -p 8787:8787 \
     -v a11y-data:/app/data \
     -e A11Y_ALLOWED_ORIGINS=https://docs.example.org \
     -e OIDC_ISSUER=https://login.example.org/realms/main \
     -e OIDC_AUDIENCE=a11y-studio-api \
     -e A11Y_DB=postgres -e DATABASE_URL="$DATABASE_URL" \
     a11y-studio-server
   ```

   The image sets `NODE_ENV=production`, which refuses development sign-in. Without Docker: `cd server && npm ci --omit=dev && npm start` with the same variables (see `server/.env.example`).

4. **Build the app** pointed at the API and provider, then deploy it as in section 4:

   ```bash
   NEXT_PUBLIC_A11Y_AUTH=oidc \
   NEXT_PUBLIC_A11Y_DATA=http \
   NEXT_PUBLIC_A11Y_API_URL=https://api.example.org \
   NEXT_PUBLIC_A11Y_OIDC_ISSUER=https://login.example.org/realms/main \
   NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID=a11y-studio \
   NEXT_PUBLIC_A11Y_OIDC_SCOPE="openid profile email offline_access" \
   NEXT_PUBLIC_A11Y_OIDC_AUDIENCE=a11y-studio-api \
   npm run build
   ```

   These values are inlined into the browser bundle: none may be secret, and changing one needs a rebuild. A setup that can't work (for example an `http://` API that isn't localhost) fails the build with a message.

5. **Verify:** `curl https://api.example.org/healthz` returns `{"ok":true}`; the app's `connect-src` lists exactly `'self' blob: data:` plus your API and issuer origins; sign in on `/settings`, save a template, and see it on a second device.

6. **Organizations (optional):** set `A11Y_ORG=on` and at least one of `A11Y_ORG_ADMINS` or `A11Y_ORG_ADMIN_GROUPS` on the API, and decide how people join (`A11Y_ORG_JOIN`, `A11Y_ORG_JOIN_DOMAINS`). The app needs no rebuild. Make sure access tokens carry `email`, `email_verified` and, for admin groups, the groups claim ([how, per provider](self-hosting.md#organizations-sharing-and-limits)).

## 6. Configuration reference

The meaning and default of each setting are in the [self-hosting guide](self-hosting.md): app variables under [Build the app](self-hosting.md#3-build-the-app), API variables under [Run the API](self-hosting.md#2-run-the-api) and [Organizations](self-hosting.md#organizations-sharing-and-limits), and every API variable with a comment in [`server/.env.example`](../server/.env.example).

API settings not covered there:

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST` | `127.0.0.1` (`0.0.0.0` in the image) | Address the API listens on |
| `PORT` | `8787` | Port the API listens on |
| `A11Y_MAX_RECORD_BYTES` | `5242880` (5 MB) | Largest record body accepted |
| `A11Y_MAX_ASSET_BYTES` | `2097152` (2 MB) | Largest image accepted |
| `S3_PREFIX` | none | Key prefix for images in the bucket |
| `AWS_REGION` | none | Used when `S3_REGION` is not set |

Tooling variables: `APP_PORT` and `API_PORT` change the ports of `npm run dev:sync`; `E2E_PORT` and `E2E_PROD` control the end-to-end tests, and `E2E_SYNC_PORT` and `E2E_SYNC_API_PORT` the ports of the synced end-to-end tests; `NEXT_DIST_DIR=.next-sync` builds into `.next-sync/` instead of `.next/` (used by those tests and `npm run dev:sync`); `SCAN_APP_PORT` and `SCAN_API_PORT` the ports of `npm run security:scan`.

### Every variable the code reads (generated)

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

## 7. Administration

### 7.1 Accounts and access

Accounts (creating them, passwords, MFA, blocking someone) live in your identity provider. To restrict who can sign in at all, use the provider's assignment or group rules for the app. Require MFA there.

### 7.2 The organization (synced, `A11Y_ORG=on`)

Organization admins are named in `A11Y_ORG_ADMINS` (token `sub` values or verified emails) or come from `A11Y_ORG_ADMIN_GROUPS`. In the app, **Account → Admin** opens the admin console (`/admin`):

| Task | Where |
| --- | --- |
| Create departments, divisions and teams; rename or remove a unit | Unit tree, then the unit's **Settings** tab, or **Sub-units** |
| Add people by email, from people who have signed in, or with an invitation link | **Add people** |
| Change a role (Member, Publisher, or the unit's admin: Org, Department, Division or Team Admin) or remove someone | **Members** |
| Find someone by name or email | **Members**, then **Search members**, at any level. It searches the chosen unit and every unit inside it |
| Withdraw an invitation link | **Add people**, the link's row |
| Set a storage or item limit for a unit (or, as organization admin, a person) | **Limits** |
| Take down something shared with a unit | **Shared items** |
| Review changes, sign-ins, failed attempts, document views, document edits and data wipes | **Activity**, then choose a list under **Show** (unit admins see changes and views for their units) |

A role applies in its unit and every unit below it. Unit admins can't act above their unit or make anyone an admin above it, an invitation link never grants an admin role, and the API refuses changes that would lock the last admin out. Prefer adding people by email; invitation links are bearer secrets until used up or expired (7 days by default, at most 90). Details: [self-hosting guide](self-hosting.md#organizations-sharing-and-limits).

**Quarterly access review (SOC 2 CC6.2, CC6.3).** List admins and members per unit in the admin console. Add the organization admins named in `A11Y_ORG_ADMINS` and the members of the groups in `A11Y_ORG_ADMIN_GROUPS`: the console doesn't list them unless they were also added to a unit. Compare with HR records, remove leavers, and keep the review record. Use the activity log as evidence. To keep it beyond the database, export it with `GET /v1/org/audit` (paged with `before`, up to 200 entries a page; `list=` picks one list) using an organization admin's token.

### 7.3 Storage limits

Set a default for everyone with `A11Y_DEFAULT_MAX_BYTES` (such as `500MB`) and `A11Y_DEFAULT_MAX_RECORDS`. Unit limits can only tighten their parent's; someone in several units gets the most generous; a personal limit set by an organization admin replaces the units'. A save past the limit is refused, the browser keeps the work, and the sync status tells the user why.

### 7.4 Users' data requests

- **Access and portability:** users download everything from **Settings → Download backup (JSON)**.
- **Deletion:** **Settings → Wipe data** removes the user's records and images from the server and the browser, and withdraws their shares. They stay signed in, and their account (in your identity provider) and organization memberships stay. Their other devices drop their copies on the next sync.
- **Erasure of the organization profile:** removing someone from every unit keeps their row in `a11y_org_users` (name, email, last activity). For an erasure request, delete that row in the database as well, and record the request.
- **Local mode:** nothing is held on any server; users clear their data in **Settings** or in the browser.

### 7.5 Backups and restore (synced)

The browser copies are not a backup. Back up the API's storage:

| Store | Back up with | Restore |
| --- | --- | --- |
| PostgreSQL | Provider snapshots or point-in-time recovery, or `pg_dump --format=custom` | Restore the snapshot, or `pg_restore` into an empty database, then start the API |
| SQLite (`SQLITE_PATH`, default `./data/a11y-studio.sqlite`) | `sqlite3 a11y-studio.sqlite ".backup backup.sqlite"` while running, or a volume snapshot | Stop the API, replace the file, start it |
| Folder images (`BLOB_DIR`) | File or volume backup, taken with the database backup | Restore both from the same point in time |
| S3 images | Bucket versioning, plus replication or lifecycle rules | Restore objects to the same keys |

Images are referenced by their SHA-256, so restoring a database without its images leaves broken pictures; restore both from the same point. Test a restore at least once a year (SOC 2 A1.2) and set a retention period for tombstones and backups.

**After restoring an older backup**, each browser that synced since it was taken puts its newer work back: once a day, when it next tries to change something the server refuses, at sign-out, or at once when the person chooses **Settings → Sync now**. Ask people to do that after a restore. What can't come back this way: work whose browser copy is gone (the person signed out or cleared it), and anything only on the server since the backup, which is units, members, roles, invitations, limits, shares and the activity log. Items removed since the backup reappear.

### 7.6 Monitoring and logs

- **Liveness:** `GET /healthz` returns `200 {"ok":true}` without a token. It checks that the process is up, not that the database is reachable; alert on `5xx` rates from the proxy as well.
- **API logs** go to standard output, one line per request: method, route pattern, status and duration, plus `error …` lines with storage-layer messages. They never contain tokens, ids or content. `error activity log` means an entry could not be written; the request itself succeeded. Keep them, and the host's access and deploy logs, for at least a year.
- **App:** a static site; monitor uptime and TLS expiry at the host or CDN.

### 7.7 Upgrades

1. Read the commits or release notes since your version, especially changes to `docs/api/openapi.yaml`, `server/`, and `next.config.ts`.
2. Back up the database and image storage (section 7.5).
3. Upgrade the API first: rebuild the image (or `npm ci --omit=dev`) and restart. Tables are created at startup with `CREATE TABLE IF NOT EXISTS`; there are no versioned migrations, so a release that changes a table will say how to move existing data. API changes within `/v1` stay compatible with older app builds; a breaking change moves to `/v2`.
4. Rebuild and redeploy the app with the same `NEXT_PUBLIC_A11Y_*` values.
5. Check the headers (section 4) and sign in on `/settings`.

Nothing proposes dependency updates automatically: Dependabot is off, to save GitHub Actions minutes. At least once a month, run `npm outdated` and `npm audit` in the root and in `server/`, and check the actions pinned in `.github/workflows/` for new releases. Prefer versions at least 7 days old, except for security fixes. Then run the checks in `CONTRIBUTING.md` and `npm run security:scan`, and `npm run docs:update`, because the reports list dependency versions.

### 7.8 Security operations

| Task | How | When |
| --- | --- | --- |
| Run the security scans locally | `npm run security:scan` (Docker required); `-- --quick` for passive ZAP only | Before a release, and after security-relevant changes |
| Run CodeQL | Start the Security workflow: `gh workflow run security.yml --ref main` (uses GitHub Actions minutes) | Before a release, and after security-relevant changes |
| Review findings | [Security report](reports/security-report.md); raw HTML reports in `.security-scan/` or the CI artifact `security-scan` | When the report changes |
| Accept or dismiss a finding | Add its key with `status` and `reason` to `docs/reports/security/triage.json`, in a reviewed pull request | Each high or critical finding |
| Scan a deployment | The ZAP baseline (passive) is safe against production: `docker run --rm -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t https://docs.example.org`. Run active scans only against systems you own and only outside production | After the first deployment and major changes |
| Rotate secrets | Database and storage credentials in your secret manager; the app has none | Per your policy, and when staff leave |
| Report a vulnerability | [SECURITY.md](../SECURITY.md) | |

## 8. Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Build fails with `NEXT_PUBLIC_A11Y_… must …` | The synced settings don't make a working setup. The message names the variable. `http://` is allowed only for localhost |
| API exits with `A11Y_AUTH=dev … refused when NODE_ENV=production` | Development sign-in in production. Configure OIDC |
| API exits with `A11Y_ALLOWED_ORIGINS is required` | Set it to the app's origin, such as `https://docs.example.org` |
| Browser console: request blocked by CSP (`connect-src`) | The identity provider's token endpoint is on another origin: add it to `NEXT_PUBLIC_A11Y_CONNECT_SRC` and rebuild |
| `403 Origin not allowed` from the API | The app's origin is missing from `A11Y_ALLOWED_ORIGINS` (scheme, host and port must match) |
| `401 Sign in required` on every call | Token audience or issuer mismatch: compare `OIDC_ISSUER` and `OIDC_AUDIENCE` with the token. With Entra ID, check that the API's `requestedAccessTokenVersion` is `2`. Opaque tokens (Google) need `OIDC_TOKEN_CHECK=userinfo` and `OIDC_AUDIENCE` set to the app's client id |
| API exits with `OIDC_AUDIENCE is required with this issuer` or `OIDC_AUDIENCE can't be checked` | With `OIDC_TOKEN_CHECK=userinfo`, Google needs `OIDC_AUDIENCE` (the app's client id), and other providers can't check one. See the [provider notes](self-hosting.md#1-register-the-app-with-your-identity-provider) |
| Users have to sign in again whenever the access token expires | Refresh tokens aren't issued: enable them (with rotation), and add `offline_access` to `NEXT_PUBLIC_A11Y_OIDC_SCOPE` if the provider needs it. Hidden-iframe renewal can't work, because the CSP blocks frames |
| Admin console missing for an admin | `A11Y_ORG` is off, or the token lacks the `email`/`email_verified` or groups claim that `A11Y_ORG_ADMINS`/`A11Y_ORG_ADMIN_GROUPS` relies on. With Entra ID, use an [app role](self-hosting.md#microsoft-entra-id-and-organizations) |
| The sync status says a storage limit was reached | The user reached their limit (the API replied `413`, code `quota`). Raise it in **Limits**, or ask them to remove items |
| "This browser couldn't save your latest changes" on every page | Browser storage for the site is full or blocked. The notice links to Settings, where the user can download a backup and free space; private browsing may also cause it |
| `npm run security:scan` says Docker is not running | Start Docker Desktop or the daemon |

## 9. Related documents

- [Architecture report](reports/architecture.md)
- [Technology and system requirements](reports/technology-and-system-requirements.md)
- [Security report](reports/security-report.md)
- [Self-hosting guide](self-hosting.md), [API contract](api/openapi.yaml), [`server/README.md`](../server/README.md)
- [SOC 2 readiness](compliance/soc2.md), [SECURITY.md](../SECURITY.md), [CONTRIBUTING.md](../CONTRIBUTING.md)

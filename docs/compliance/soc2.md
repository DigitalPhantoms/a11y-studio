# SOC 2 readiness

SOC 2 is an attestation, not a property of the code. A licensed CPA firm
examines the controls of the organization that runs A11y Studio against the
AICPA Trust Services Criteria (TSC). A Type I report covers one point in time.
A Type II report covers an observation period, usually 3 to 12 months. This
document records the controls the codebase provides, the evidence for each,
and what the organization still has to put in place.

Last reviewed: 2026-12-24.

## System description (scope)

The app can be built in two modes (`app/lib/platform/config.ts`,
[`docs/self-hosting.md`](../self-hosting.md)). **Local mode is the default and
is the system this section describes.** Synced mode, where a self-hosting
organization adds sign-in and a server that stores users' work, is opt-in at
build time and changes the scope; see
[Synced mode](#synced-mode-what-moves-into-scope) below.

- **What it is:** a Next.js web app that builds accessible document templates
  and tagged PDFs.
- **Where user data lives:** only in the user's browser (IndexedDB, through
  `app/lib/platform/local-cache.ts`; `localStorage` where IndexedDB is
  unavailable, and for the theme choice).
  Templates, drafts, documents made without a template (stored as drafts),
  finished documents, uploaded images, imported
  spreadsheets, and PDFs opened for an audit are never sent to a server.
- **Processing:** PDF generation, font subsetting (HarfBuzz WebAssembly),
  PDF preview (pdf.js), and the PDF audit (pdf-lib and pdf.js reading a file
  the user picks, on `/audit-pdf`) all run in the browser. Audited PDFs are
  not stored. The optional audit report is also made in the browser and
  downloaded, not stored.
- **Server:** serves static assets and pre-rendered pages. It has no API
  routes, database, accounts, cookies, analytics, or third-party scripts.
  This holds in both modes: in synced mode the API is a separate service
  (`server/`, or the organization's own), not part of the app.
- **Out of scope for the code (owned by the organization):** hosting
  provider, DNS and TLS, the GitHub organization, and staff laptops.

Because no customer data reaches the server, the criteria that usually
dominate a SOC 2 audit (access control to customer data, encryption at rest,
backups of customer data) mostly don't apply to the application itself. The
audit focuses on change management, vulnerability management, the
integrity of what is served, and the organization's own controls.

## Controls in the codebase

| ID | Control | TSC | Implementation | Evidence |
| --- | --- | --- | --- | --- |
| APP-01 | User content stays on the device (local mode) | C1.1, P4.1 | All processing in the browser; no server routes; no remote store configured by default | `tests/e2e/privacy.spec.ts` |
| APP-02 | Content Security Policy limits scripts, connections and framing to the app's own origin | CC6.6, CC6.8 | `next.config.ts` (`headers()`) | `tests/e2e/security.spec.ts` |
| APP-03 | HTTPS enforced by HSTS (2 years, subdomains) | CC6.7 | `next.config.ts` | `tests/e2e/security.spec.ts` |
| APP-04 | Clickjacking, MIME sniffing, referrer leaks and browser feature abuse blocked | CC6.6 | `X-Frame-Options`, `frame-ancestors`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` (app and reference API) | `tests/e2e/security.spec.ts`, `server/test/api.test.ts` |
| APP-05 | Framework fingerprinting and source exposure reduced | CC6.6 | `poweredByHeader: false`, no production browser source maps | `tests/e2e/security.spec.ts` |
| APP-06 | No dynamic code execution in the PDF viewer | CC6.8 | pdf.js `isEvalSupported: false` (`app/components/document-preview.tsx`) | CSP-violation checks in `tests/e2e/security.spec.ts` |
| APP-07 | User-entered rich text keeps only allowed tags with no attributes, except links restricted to `http`, `https` and `mailto` and a `lang` on `span` that must be a valid language tag | CC6.8 | `sanitizeRichHtml` in `app/lib/rich-text.ts`, used by `app/components/rich-text-editor.tsx` | `tests/unit/rich-text-sanitize.test.ts`, `tests/unit/phrase-language.test.ts`, e2e tests |
| APP-08 | Dependencies scanned; high and critical findings must be fixed before merging | CC7.1 | `npm audit --audit-level=high` for the app and for `server/`, run locally with the security scan, and in `.github/workflows/ci.yml` when started by hand | `docs/reports/security/results.json`, merged pull requests, CI run history |
| APP-09 | Dependencies reviewed by hand at least monthly (`npm outdated`, `npm audit`), preferring releases at least 7 days old except for security fixes; GitHub Actions pinned to commit SHAs. Dependabot is off, to save GitHub Actions minutes | CC7.1, CC9.2 | [Installation and administration guide](../installation-and-administration.md), section 7.7; `.github/workflows/*.yml` | Merged dependency updates, npm audit and Semgrep results in `docs/reports/security-report.md` |
| APP-10 | Every change is linted, type-checked and tested on a production build before merge. The author runs the checks locally; GitHub does not enforce it, because the workflows run only when started by hand | CC8.1 | `CONTRIBUTING.md`, `.github/pull_request_template.md`, `.github/workflows/ci.yml` | Test record in each merged pull request, CI run history |
| APP-11 | Every change has a description, a test record and a security checklist | CC8.1 | `.github/pull_request_template.md` | Merged pull requests |
| APP-12 | Vulnerabilities can be reported privately. No response or fix times are promised, so an organization that hosts the app must set and meet its own | CC2.3, CC7.3 | `SECURITY.md` | GitHub security advisories |
| APP-13 | Users are told what is stored and how to delete it | P1.1, P4.2 | `app/privacy-policy/page.tsx` | Published page |
| APP-14 | No secrets in the repository | CC6.1 | `.gitignore` excludes `.env*` and `*.pem`; the app needs no secrets (it is a public OIDC client); the reference server reads its secrets from the environment only, and `server/.env.example` holds none | Secret scanning (see below) |
| APP-15 | The backend is chosen at build time, local by default; a setup that can't work or uses plain http fails the build; the CSP gains only the configured API and identity provider origins | CC6.6, CC8.1 | `app/lib/platform/config.ts`, `next.config.ts` | `tests/unit/platform-config.test.ts`; exact local-mode `connect-src` in `tests/e2e/security.spec.ts`; `tests/e2e-sync/sync.spec.ts` |
| APP-16 | Synced mode: every API request needs a valid token from the configured provider (signature, issuer, audience when `OIDC_AUDIENCE` is set, expiry, no `none` algorithm; for Google's opaque tokens, that Google issued them to this app, and for other opaque tokens the provider's userinfo reply only); each user reaches only their own records and images; CORS only for the app's origin, without credentials; bodies size-limited; images checked against their hash and file signature; logs hold no tokens, ids or content | CC6.1, CC6.6, CC7.2, C1.1 | `server/src/app.ts`, `server/src/auth.ts` | `server/test/api.test.ts`, `server/test/auth.test.ts`, `server/test/repositories.test.ts`, `tests/e2e-sync/sync.spec.ts` |
| APP-17 | Synced mode: data from the server is validated and sanitized like local data; asset references and record kinds are checked; after sign-in the app returns only to its own paths | CC6.8 | `app/lib/platform/adapters/data-http.ts`, `app/lib/platform/return-path.ts`, the stores' validators, `sanitizeRichHtml` | `tests/unit/platform-config.test.ts`, `tests/unit/data-http.test.ts`, `tests/unit/platform-sync.test.ts` |
| APP-19 | Synced mode with organizations (`A11Y_ORG=on`): only members read or write records and images; every organization action is checked against the unit tree and the caller's role (a role applies in its unit and below; unit admins can't act above their unit, make anyone an admin above it, or lock themselves out; only organization admins set personal limits or see the whole activity log); shared items are served only to the people and units they were shared with, and only the images they use; removing a record, or deleting one's data, withdraws what was shared, and nothing shared by someone who has left can be read | CC6.1, CC6.2, CC6.3, C1.1 | `server/src/org/policy.ts`, `server/src/org/routes.ts` | `server/test/org-policy.test.ts`, `server/test/org-api.test.ts`, `tests/e2e-sync/org.spec.ts`, `tests/e2e-sync/org-levels.spec.ts` |
| APP-20 | Synced mode with organizations: invitation links carry a random 256-bit code stored only as its SHA-256, expire (at most 90 days), can be limited in uses and withdrawn, and are shown once; a link never grants an admin role, and older ones that did are refused; adding by email needs the provider's `email_verified`; the link code travels in the URL fragment, so it never reaches the app's web server | CC6.2 | `server/src/org/routes.ts`, `app/components/org/invite-accept.tsx` | `server/test/org-api.test.ts`, `tests/e2e-sync/org.spec.ts` |
| APP-21 | Synced mode with organizations: an activity log, in separate lists, records changes to units, members, roles, invitations, limits and shares; sign-ins; refused tokens and requests; views of shared items; edits; and data wipes: who and when, by id and never with content, titles or tokens. Admins read changes and views for their units; only organization admins read the rest. Not covered: failed passwords (the provider's log), people opening their own work, and tampering by someone with database access | CC7.2, CC4.1 | `a11y_org_audit` (`server/src/org/sql.ts`), `server/src/org/activity.ts`, `GET /v1/org/audit`, the admin console (`/admin`) | `server/test/org-api.test.ts`, `tests/e2e-sync/org.spec.ts` |
| APP-22 | Synced mode: per-person storage limits (server default, per unit, per person) are enforced before a record or image is stored | A1.1 | `checkQuota` in `server/src/app.ts`, `effectiveLimit` in `server/src/org/policy.ts` | `server/test/org-policy.test.ts`, `server/test/org-api.test.ts` |
| APP-23 | Static and dynamic security testing before each release and after security-relevant changes, started by hand: CodeQL (only in the Security workflow), Semgrep (OWASP Top 10 and others), Gitleaks over the git history, npm audit, and OWASP ZAP baseline, full active and OpenAPI scans of a production build and the reference API; an untriaged high or critical finding fails the scan; triage decisions and results are committed (a workflow run's results are also kept as artifacts for 90 days) | CC7.1, CC4.1, CC8.1 | `.github/workflows/security.yml`, `scripts/security/scan.mjs`, `docs/reports/security/triage.json` | `docs/reports/security-report.md`, `docs/reports/security/results.json`, CI run history and the `security-scan` artifacts |
| APP-24 | The unit tests behind the security controls are themselves tested: StrykerJS makes deliberate bugs in the rich-text sanitizer, the backend settings, the return path after sign-in, the checks on server replies, the token checks and the organization permissions, and the tests must catch them. Run locally after changes to those files; a score below the threshold fails the run | CC8.1, CC4.1 | `scripts/mutation/`, `stryker.config.mjs` | `docs/reports/mutation-report.md`, `docs/reports/mutation/results.json` |
| APP-18 | Users can download all their data, remove it from the browser, and (synced mode) delete it from the server and their other devices (**Wipe data**, which keeps the account and session); signing out removes it from the browser and refuses to drop unsynced changes without a warning | P4.2, P4.3, C1.2 | `/settings` (`app/components/settings-panel.tsx`), `app/lib/platform/runtime.ts`, `DELETE /v1/me/data` | `tests/e2e-sync/sync.spec.ts`, `server/test/api.test.ts`, `tests/unit/platform-sync.test.ts` |

### Why the CSP allows what it allows

Each exception is needed by a feature. Any change to the policy must update
this table.

| Directive | Allows | Needed by |
| --- | --- | --- |
| `script-src 'unsafe-inline'` | Inline scripts | Next.js hydration data in statically rendered pages, and the theme script in `app/layout.tsx`. Nonces would force every page to render on each request. Revisit when `experimental.sri` is stable. |
| `script-src 'wasm-unsafe-eval'` | Compiling WebAssembly | HarfBuzz font subsetting (`app/lib/pdf-engine/pdf/subset.ts`) |
| `script-src 'unsafe-eval'` | `eval` | **Development only.** React's debugging stacks. |
| `style-src 'unsafe-inline'` | Inline styles | React `style` attributes and pdf.js page layout |
| `img-src blob: data:` | Local images | Images users add, stored as data URLs |
| `font-src data:` | Embedded fonts | pdf.js loads the PDF's embedded fonts |
| `connect-src blob: data:` | Reading local blobs | pdf.js reads the generated PDF from a blob URL |
| `connect-src <API origin> <issuer origin>` | The sync API and the OpenID Connect provider | **Synced builds only**, from `NEXT_PUBLIC_A11Y_API_URL`, `NEXT_PUBLIC_A11Y_OIDC_ISSUER` and `NEXT_PUBLIC_A11Y_CONNECT_SRC` (`app/lib/platform/config.ts`). https only, except localhost. Absent from the default build. |
| `worker-src blob:` | Blob workers | pdf.js and the PDF engine workers |

In the default build no third-party origin is allowed anywhere. `next/font`
downloads Geist at build time and serves it from the app's own origin.
`frame-src 'none'` stays in synced builds too, so sign-in tokens are renewed
with refresh tokens rather than hidden iframes.

## Synced mode: what moves into scope

An organization that builds the app with a remote store
(`NEXT_PUBLIC_A11Y_DATA=http`) stores customer content on its own
infrastructure. The criteria this document set aside for local mode then
apply. APP-15 to APP-22 cover the code; the organization must add:

- **Identity provider (CC6.1, CC6.2):** require MFA, define who may sign in
  (assignment or group rules), review access every quarter, and keep the
  provider's SOC 2 report. Accounts (creation, passwords, MFA, blocking) are
  managed in the provider. With organizations on, who is in the organization
  and in which unit is managed in A11y Studio's admin console: name
  organization admins in `A11Y_ORG_ADMINS` or `A11Y_ORG_ADMIN_GROUPS` (the
  console lists them only if they were also added to a unit, so review those
  settings too), review
  memberships and roles every quarter with the activity log, keep invitation
  links short-lived, and prefer adding people by email. Export the activity
  log (`GET /v1/org/audit`) to your log retention if the audit period needs it.
- **API hosting (CC6.6, CC6.7, CC7.2):** TLS only, the API behind a proxy
  with rate limiting, `A11Y_ALLOWED_ORIGINS` set to the app's origin,
  `NODE_ENV=production` (which refuses development sign-in), and logs kept as
  for the app.
- **Database and storage (C1.1, A1.2, CC6.1):** encryption at rest, private
  buckets, network access limited to the API, credentials in a secret
  manager, and backups with tested restores (browsers put work newer than the
  backup back; `tests/unit/platform-sync.test.ts`). Choose and document a retention
  period: tombstones remain until purged.
- **Privacy (P1 to P8):** the Privacy Policy page describes synced builds
  automatically, including what organization admins and members can see of
  each other; confirm it matches your deployment, and record deletion
  requests handled outside the app. Members' names, emails and last activity
  are kept in `a11y_org_users`; removing someone from every unit does not
  delete that row, so handle erasure requests in the database too. The
  activity log (`a11y_org_audit`) records when people sign in and edit, and
  nothing removes old entries: set a retention period, delete older rows on a
  schedule, and check whether local law requires telling staff.
- **Vendors (CC9.2):** add the identity provider, the database, and the
  storage provider to the vendor list.
- **Change management (CC8.1):** run `npm run test:e2e:sync` and the server
  tests on every change. The CI workflow does this when started by hand.

## What the organization must do

The code can't provide these. An auditor will ask for each one.

### Before engaging an auditor

1. **Pick the scope.** Choose the Trust Services Criteria: Security is
   required. Confidentiality and Privacy fit this product well. Availability
   matters only if you sign uptime commitments.
2. **Write the policies** and have them approved: information security,
   acceptable use, access control, change management, vulnerability
   management, incident response, vendor management, business continuity and
   disaster recovery, data classification and retention, risk assessment, and
   a code of conduct. A compliance platform (for example Vanta, Drata or
   Secureframe) supplies templates and collects evidence automatically.
3. **Run a risk assessment** and record it in a risk register. Review it every
   year.

### GitHub (change management, CC8.1 and CC6.1)

- Protect `main`: require a pull request, at least one approval from someone
  other than the author, an up-to-date branch, and no force pushes or
  deletions. Apply the rule to administrators too.
- The workflows run only when started by hand, to save GitHub Actions minutes,
  so they can't be required status checks. An auditor may ask how you know the
  checks ran: keep the results in each pull request, and start CI and Security
  on a schedule you choose (for example, before each release). Restoring the
  automatic triggers and requiring the checks is the stronger control.
- Require two-factor authentication for every member of the organization.
- Do the monthly dependency review (APP-09) and record it, even when nothing
  needs updating: nothing reminds you.
- Turn on Dependabot alerts (they only notify; Dependabot security updates,
  which open pull requests, are off to save Actions minutes), secret scanning and
  push protection, and private vulnerability reporting.
- Add a `CODEOWNERS` file once there is more than one maintainer.
- Review who has write and admin access every quarter, and record the review.

### Hosting and operations (CC6, CC7, A1)

- Use a host that has its own SOC 2 Type II report (for example Vercel, AWS,
  Azure, or Netlify). Collect the report every year and review its
  complementary user entity controls.
- Serve only over HTTPS. Restrict who can deploy, and use SSO and 2FA on the
  hosting account.
- Deploy only from `main` through the hosting provider's Git integration, so
  every production change traces to a reviewed pull request.
- Turn on uptime monitoring and alerts, and keep access and deploy logs for at
  least one year.
- Write an incident response plan and test it once a year (a tabletop
  exercise is enough).

### People (CC1)

- Background checks, security awareness training at hire and every year, and
  signed acceptance of the policies.
- On- and offboarding checklists that grant and remove access.
- Managed devices with disk encryption, screen lock and automatic updates.

### Vendors (CC9.2)

- Keep a list of vendors (GitHub, the hosting provider, the domain registrar,
  the compliance platform) with their SOC 2 reports or security reviews.

## Keeping this current

- Update this document in the same pull request as any change that affects a
  control: headers, CSP, data storage, network requests, CI, or dependencies
  with security impact.
- Review the whole document every year, and before each audit period.
- The [security report](../reports/security-report.md) and the other reports
  listed in `README.md` are regenerated from the code and the latest scans
  (`npm run docs:update`, `npm run security:scan`); `npm run docs:check` checks that
  they are current.
- The rules agents and contributors follow are in `AGENTS.md` under
  "SOC 2 rules for every change".

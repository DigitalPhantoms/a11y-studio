# Security report

Static (SAST) and dynamic (DAST) security testing of A11y Studio and its reference sync API, with every finding and the decision taken on it.

The tables marked _generated_ come from the latest scan, recorded in [`security/results.json`](security/results.json), and from the decisions in [`security/triage.json`](security/triage.json). `npm run security:scan` reruns the scans and regenerates them; the Security workflow runs them, and CodeQL, only when someone starts it. Started on main, it opens a pull request with the new results. The analysis in section 5 is written by people: review it whenever the generated tables change.

Commit IDs and pull requests from before this repository was published refer to its private development history, which is not part of this repository.

## 1. Summary

_Analysis of the scan of 2026-12-29 (commit `d26b4c4`), the first since the Create Document page was added. It raised no new low, medium or higher finding; one more informational cache note (10049) was already covered by a recorded decision. ZAP's reports don't name `/create-document`, so a separate ZAP baseline (passive) scan was pointed at that page the same day: 0 failures, and only warnings that already have a decision. CodeQL was not part of it: it runs only in the Security workflow, last on 2026-12-23. Rewrite this section when the generated results change._

**No open critical or high findings.** CodeQL's first run in CI raised five high results, in three places, that the local scanners missed: the API's image type check, the rich-text sanitizer (three locations) and the docs generator. All are fixed, with regression tests. Two lower results are false positives. See section 5.5. Semgrep, Gitleaks, npm audit and ZAP found nothing in the application or API code.

- **SAST:** Semgrep reports no matches in `app/`, `server/`, `scripts/`, configuration or CI. The first scan found GitHub Actions pinned to tags rather than commit SHAs and Dependabot without a cooldown; both are fixed (section 5.4). Gitleaks found no secrets in the git history.
- **Dependencies:** npm audit reports no vulnerabilities in either lockfile. The one moderate advisory (`semver`, through `next` > `sharp`) is fixed.
- **DAST, app:** ZAP's active rules (XSS, injection, path traversal, SSRF and others) found nothing exploitable in the production build. What remains is the CSP's `'unsafe-inline'` (a documented, accepted trade-off), the absent `Cross-Origin-Embedder-Policy` (accepted), test-environment noise and informational notes.
- **DAST, API:** every operation in the OpenAPI contract was attacked with a valid token. It answered malformed and unknown input with `400` and `404`, never `5xx`, and disclosed no error details. Only informational notes remain.

**Risk rating: low.**

## 2. Scope

| Target | What was tested | How it was run |
| --- | --- | --- |
| Source code | `app/`, `server/`, `scripts/`, configuration, `Dockerfile`, CI workflows. Test files, fixtures, `public/` and build output are excluded | Semgrep, CodeQL |
| Git history | Every commit on the scanned branch | Gitleaks |
| Dependencies | Both lockfiles: the app (`package-lock.json`) and the reference API (`server/package-lock.json`), direct and transitive | npm audit (GitHub Advisory Database) |
| The app | A production build (`next build`, `next start`) in its default local mode, the build that is deployed | OWASP ZAP baseline (passive) and full scan (active), each with the traditional and AJAX spiders |
| The reference API | `server/` with an in-memory database, organizations on, every route in [`docs/api/openapi.yaml`](../api/openapi.yaml), signed in as an organization admin with development sign-in so authorization-protected routes are reached | OWASP ZAP API scan (active) |

**Out of scope:** a synced build of the app (it differs from the scanned build only in two `connect-src` origins, checked by `tests/e2e-sync/sync.spec.ts`), real identity providers, databases, buckets and hosting, which belong to each deployment (see the [installation and administration guide](../installation-and-administration.md#78-security-operations)), and manual penetration testing.

## 3. Method

| Type | Tool | Configuration | Finds |
| --- | --- | --- | --- |
| SAST | Semgrep | Rule packs `p/owasp-top-ten`, `p/typescript`, `p/javascript`, `p/react`, `p/nodejs`, `p/secrets`, `p/dockerfile`; metrics off | Injection, XSS sinks, unsafe APIs, weak crypto, insecure config, supply-chain risks in CI |
| SAST | CodeQL | `javascript-typescript`, `security-extended` queries, in the Security workflow only (GitHub). Code scanning needs GitHub Advanced Security on a private repository, so results are kept as the `codeql-sarif` artifact, and a result with security severity 7.0 or more fails the job (`scripts/security/codeql-gate.mjs`) | Data-flow vulnerabilities (taint from source to sink) |
| Secrets | Gitleaks | Whole git history, findings redacted | Keys, tokens, passwords committed at any point |
| SCA | npm audit | Both lockfiles | Known vulnerable packages |
| DAST | OWASP ZAP baseline | Spider and AJAX spider, passive rules only | Missing or weak headers, information disclosure, cookie and cache issues |
| DAST | OWASP ZAP full scan | Spider and AJAX spider, then every active rule (injection, XSS, path traversal, SSRF, and others), 30-minute cap | Exploitable flaws in what the server returns |
| DAST | OWASP ZAP API scan | OpenAPI import, a bearer token added to every request, active rules | Injection, error leakage and missing headers on every API operation |

**Severity.** ZAP risk (High, Medium, Low, Informational), Semgrep severity (ERROR as high, WARNING as medium, INFO as low), and npm advisory severity are used as reported. Critical and high findings block: the scan fails (`--gate`) until each is fixed or has a recorded decision.

**Triage.** A decision is an entry in [`security/triage.json`](security/triage.json), keyed by the finding's key, with a `status` (`accepted`, `false-positive`, `mitigated` or `fixed`) and a `reason`. Decisions are made in reviewed pull requests. A finding with no decision is _Open_.

## 4. Results (generated)

<!-- generated:security-summary -->
Results recorded in [`security/results.json`](security/results.json). Last run: 2026-12-29, commit `d26b4c4`, full mode.

| Type | Tool | Version | Target | Scanned | High+ | Medium | Low | Info | Blocking |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SAST | Semgrep | 1.189.0 | Source code (p/owasp-top-ten, p/typescript, p/javascript, p/react, p/nodejs, p/secrets, p/dockerfile) | 2026-12-29 (`d26b4c4`, full) | 0 | 0 | 0 | 0 | 0 |
| SAST | Gitleaks | v8.30.1 | Every commit in the git history | 2026-12-29 (`d26b4c4`, full) | 0 | 0 | 0 | 0 | 0 |
| SCA | npm audit (app) | 10.9.2 | package-lock.json, 739 packages | 2026-12-29 (`d26b4c4`, full) | 0 | 0 | 0 | 0 | 0 |
| SCA | npm audit (server) | 10.9.2 | server/package-lock.json, 45 packages | 2026-12-29 (`d26b4c4`, full) | 0 | 0 | 0 | 0 | 0 |
| DAST | OWASP ZAP baseline | 2.17.1 | Production build, local mode: spider + AJAX spider, passive rules | 2026-12-29 (`d26b4c4`, full) | 0 | 2 | 2 | 3 | 0 |
| DAST | OWASP ZAP full scan | 2.17.1 | Production build, local mode: spider + AJAX spider, active attack rules | 2026-12-29 (`d26b4c4`, full) | 0 | 3 | 2 | 5 | 0 |
| DAST | OWASP ZAP API scan | 2.17.1 | Reference API (server/), every route in docs/api/openapi.yaml, active rules, as an organization admin | 2026-12-29 (`d26b4c4`, full) | 0 | 0 | 0 | 3 | 0 |
<!-- /generated:security-summary -->

## 5. Analysis

### 5.1 Content Security Policy allows inline script and style (medium, accepted)

ZAP rule 10055 flags `script-src 'unsafe-inline'` and `style-src 'unsafe-inline'`. Both are deliberate and documented in the [SOC 2 CSP table](../compliance/soc2.md#why-the-csp-allows-what-it-allows). Pre-rendered Next.js pages carry inline hydration data, and nonces would force every page to render on each request, which rules out static hosting. The risk this exception carries, script injection, is limited in other ways:

- No third-party script origin is allowed, and `object-src`, `frame-src` and `base-uri` are locked down.
- The app has no raw HTML sinks: no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `new Function`. A code search confirmed this for the scanned commit, and Semgrep's React and XSS rules found none.
- All rich text passes through `sanitizeRichHtml` (tested in `tests/unit/rich-text-sanitize.test.ts`).
- User content never reaches the server, so there is no stored XSS path through it.

Revisit this when Next.js subresource integrity (`experimental.sri`) is stable.

### 5.2 Cross-origin headers (low)

- **`Cross-Origin-Resource-Policy` (app and API): fixed.** Both now send `same-origin`, so other sites can't embed their responses as no-cors resources (a defense against Spectre-style cross-site leaks). CORP doesn't apply to CORS requests, so the app's calls to the API are unaffected; the synced end-to-end tests confirm it.
- **`Cross-Origin-Embedder-Policy` missing (app): accepted.** COEP exists to enable cross-origin isolation, which the app doesn't need. `require-corp` could break the `blob:` workers and the PDF viewer.

### 5.3 Test-environment and informational findings

- **HTTP Only Site (10106):** comes from scanning a local `http://` server. Production must use HTTPS, and the app sends HSTS (mitigated).
- **Timestamp disclosure (10096):** numeric constants in the bundled pdf.js worker (false positive).
- **localStorage (120000):** only the theme preference, which the Privacy Policy discloses.
- **Cacheable content (10049), User Agent Fuzzer (10104), client error codes (100000), session identifier (10112):** expected behavior, described in the findings table.

### 5.4 Fixed since the first scan

The first scan (2026-12-23) raised these. Each fix was confirmed by a full rescan.

| Finding | Fix |
| --- | --- |
| Semgrep: GitHub Actions pinned to mutable tags (8 matches in `ci.yml`) | Every action in `.github/workflows/` is pinned to a commit SHA with a version comment |
| Semgrep: Dependabot without a cooldown (3) | `cooldown: { default-days: 7 }` on each ecosystem in `.github/dependabot.yml`. The file has since been removed, because dependency updates are now manual |
| npm audit: `semver` ReDoS (moderate, transitive) | `npm audit fix`, a lockfile-only update to 7.8.6 |
| ZAP 90004-1: `Cross-Origin-Resource-Policy` missing (app and API) | `same-origin` in `next.config.ts` and `server/src/app.ts`, asserted in `tests/e2e/security.spec.ts` and `server/test/api.test.ts` |

### 5.5 CodeQL (first run in CI, 2026-12-23)

CodeQL runs only in the Security workflow, and its results are kept as the `codeql-sarif` artifact (they are not in `results.json`). Its first run reported 7 results:

| Result | Severity | Verdict | Fix |
| --- | --- | --- | --- |
| `js/unvalidated-dynamic-method-call`, `server/src/app.ts` (image type check) | High (7.5) | **Real.** The check looked up the `Content-Type` header in a plain object, so `constructor` reached `Object.prototype` and let any bytes pass as an image; `__proto__` caused a 500. Impact limited to the uploader's own account, served with `nosniff` and `default-src 'none'` | Own keys only (`Object.hasOwn`); test in `server/test/api.test.ts` |
| `js/incomplete-multi-character-sanitization`, `app/lib/rich-text.ts` (×2 at line 60, 1 at line 104) | High (7.8) | **Hardening.** The tag allowlist already dropped reassembled `<script>` tags, but a stray `<` in text (an unclosed tag) passed through unescaped. No current sink executes it | The sanitizer is now one pass over tags and text: dangerous elements are dropped with their contents during that pass (an unclosed one drops the rest), never removed from the string with a regex, so no removal can join pieces into a new tag; `<` and `>` in text are escaped; a `>` inside a quoted attribute stays in its tag. Plain text is built from the text pieces the same way. Tests in `tests/unit/rich-text-sanitize.test.ts` |
| `js/incomplete-sanitization`, `scripts/docs/generate.mjs` | High (7.8) | **Real, not security-relevant.** Markdown table cells didn't escape backslashes | Backslashes escaped first |
| `js/xss-through-exception`, `server/src/app.ts` | Medium (6.1) | **False positive.** Error replies are JSON with `nosniff` and `default-src 'none'` | None |
| `js/missing-origin-check`, `app/lib/pdf-engine/worker.ts` | Medium (5.0) | **False positive.** Only the page that created a dedicated Worker can message it | None |

The two new tests fail on the code before the fix and pass after it.

### 5.6 Beyond the scanners

- **SQL injection.** The API scan used the in-memory store, so ZAP's SQL rules never reached SQL. A manual review of `server/src/repos/` and `server/src/org/sql.ts` found that every value is a bound parameter. The only interpolated fragments are constant column lists and generated `?` placeholder runs.
- **Authorization.** The API scan ran as an organization admin, so it shows that routes resist malformed input, not that one user can't reach another's data. That is tested directly: per-user isolation in `server/test/api.test.ts`, role and unit rules in `server/test/org-policy.test.ts` and `server/test/org-api.test.ts`, and end to end in `tests/e2e-sync/`.
- **Not covered:** real identity providers and their token settings, deployed infrastructure (TLS, proxies, buckets, databases), and business-logic abuse that needs a person. Before handling sensitive data in synced mode, commission a manual penetration test of the deployment.

## 6. All findings (generated)

<!-- generated:security-findings -->
| Severity | Tool | Finding | CWE | Where | Status | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| medium | OWASP ZAP baseline | CSP: script-src unsafe-inline | CWE-693 | 5 URLs, e.g. / | Accepted risk | Next.js inlines hydration data in pre-rendered pages, and the theme script must run before first paint; nonces would force every page to render per request. Mitigated by allowing no third-party script origin, no raw HTML sinks (no dangerouslySetInnerHTML, innerHTML, eval or new Function), and sanitizeRichHtml on all rich text. Revisit when Next.js SRI is stable. See the CSP table in docs/compliance/soc2.md. |
| medium | OWASP ZAP baseline | CSP: style-src unsafe-inline | CWE-693 | 5 URLs, e.g. / | Accepted risk | React style attributes and pdf.js page layout need inline styles. Styles are set through React style objects, never raw CSS strings from user input, and script injection stays blocked by script-src. |
| medium | OWASP ZAP full scan | CSP: script-src unsafe-inline | CWE-693 | 5 URLs, e.g. / | Accepted risk | Next.js inlines hydration data in pre-rendered pages, and the theme script must run before first paint; nonces would force every page to render per request. Mitigated by allowing no third-party script origin, no raw HTML sinks (no dangerouslySetInnerHTML, innerHTML, eval or new Function), and sanitizeRichHtml on all rich text. Revisit when Next.js SRI is stable. See the CSP table in docs/compliance/soc2.md. |
| medium | OWASP ZAP full scan | CSP: style-src unsafe-inline | CWE-693 | 5 URLs, e.g. / | Accepted risk | React style attributes and pdf.js page layout need inline styles. Styles are set through React style objects, never raw CSS strings from user input, and script injection stays blocked by script-src. |
| medium | OWASP ZAP full scan | HTTP Only Site | CWE-311 | 1 URL, e.g. /?_rsc=1owm3 | Mitigated | The scan targets a local http server. Production must be served over HTTPS (installation and administration guide, section 4), and the app sends HSTS for two years with includeSubDomains. |
| low | OWASP ZAP baseline | Timestamp Disclosure - Unix | CWE-497 | 1 URL, e.g. /_next/static/media/pdf.worker.min.3rhk85vwt0vjb.mjs | False positive | Numeric constants inside the bundled pdf.js worker (pdf.worker.min.mjs), not timestamps from the server. |
| low | OWASP ZAP baseline | Cross-Origin-Embedder-Policy Header Missing or Invalid | CWE-693 | 5 URLs, e.g. / | Accepted risk | Cross-Origin-Embedder-Policy enables cross-origin isolation (SharedArrayBuffer, precise timers), which the app does not use. The app loads no cross-origin resources and already sends Cross-Origin-Opener-Policy: same-origin. require-corp would risk breaking blob: workers and the PDF viewer for no gain. |
| low | OWASP ZAP full scan | Timestamp Disclosure - Unix | CWE-497 | 1 URL, e.g. /_next/static/media/pdf.worker.min.3rhk85vwt0vjb.mjs | False positive | Numeric constants inside the bundled pdf.js worker (pdf.worker.min.mjs), not timestamps from the server. |
| low | OWASP ZAP full scan | Cross-Origin-Embedder-Policy Header Missing or Invalid | CWE-693 | 5 URLs, e.g. / | Accepted risk | Cross-Origin-Embedder-Policy enables cross-origin isolation (SharedArrayBuffer, precise timers), which the app does not use. The app loads no cross-origin resources and already sends Cross-Origin-Opener-Policy: same-origin. require-corp would risk breaking blob: workers and the PDF viewer for no gain. |
| info | OWASP ZAP API scan | A Client Error response code was returned by the server | CWE-388 | 50 URLs, e.g. /v1/org/invites/inviteId | Accepted risk | Expected. ZAP sends placeholder ids and malformed input; the API answers 400 (validation) and 404 (unknown id), with no 5xx replies and no error details disclosed. |
| info | OWASP ZAP API scan | Non-Storable Content | CWE-524 | 5 URLs, e.g. /v1/me/data | Accepted risk | Informational and intended. Every API reply carries Cache-Control: no-store so that no cache keeps users' records. |
| info | OWASP ZAP API scan | Session Management Response Identified |  | 1 URL, e.g. /v1/me | Accepted risk | Informational. ZAP took the userId in GET /v1/me for a session identifier. It is the token's subject, not a secret; sessions are bearer tokens, never cookies. |
| info | OWASP ZAP baseline | Non-Storable Content | CWE-524 | 2 URLs, e.g. /robots.txt | Accepted risk | Informational. robots.txt and sitemap.xml are not stored by caches; neither holds sensitive data. |
| info | OWASP ZAP baseline | Storable and Cacheable Content | CWE-524 | 5 URLs, e.g. / | Accepted risk | Informational and intended. Content-hashed assets under /_next/static are immutable for a year, and pre-rendered pages are cacheable; none holds user data, which never reaches the server. |
| info | OWASP ZAP baseline | Information Disclosure - Information in Browser localStorage | CWE-359 | 10 URLs, e.g. / | Accepted risk | The only value in localStorage on these pages is the theme preference (a11y-studio-theme: light or dark), disclosed in the Privacy Policy. Keeping work on the device is the app's design. |
| info | OWASP ZAP full scan | Non-Storable Content | CWE-524 | 2 URLs, e.g. /robots.txt | Accepted risk | Informational. robots.txt and sitemap.xml are not stored by caches; neither holds sensitive data. |
| info | OWASP ZAP full scan | Storable but Non-Cacheable Content | CWE-524 | 1 URL, e.g. /favicon.ico?favicon.117ezoe8m31dk.ico | Accepted risk | Informational. The favicon must be revalidated; it holds no sensitive data. |
| info | OWASP ZAP full scan | Storable and Cacheable Content | CWE-524 | 5 URLs, e.g. / | Accepted risk | Informational and intended. Content-hashed assets under /_next/static are immutable for a year, and pre-rendered pages are cacheable; none holds user data, which never reaches the server. |
| info | OWASP ZAP full scan | User Agent Fuzzer | CWE-0 | 5 URLs, e.g. / | Accepted risk | Informational. ZAP recorded the replies to varied User-Agent headers. The app has no access control that depends on the user agent, so there is nothing to bypass. |
| info | OWASP ZAP full scan | Information Disclosure - Information in Browser localStorage | CWE-359 | 8 URLs, e.g. / | Accepted risk | The only value in localStorage on these pages is the theme preference (a11y-studio-theme: light or dark), disclosed in the Privacy Policy. Keeping work on the device is the app's design. |
<!-- /generated:security-findings -->

## 7. Security controls in place

These are verified on every change by tests, independent of the scans:

| Control | Evidence |
| --- | --- |
| Security headers and CSP, exact local-mode `connect-src` | `tests/e2e/security.spec.ts` |
| No user content leaves the browser in local mode | `tests/e2e/privacy.spec.ts` |
| Rich-text sanitizing (tags, attributes, link schemes, `lang`) | `tests/unit/rich-text-sanitize.test.ts`, `tests/unit/phrase-language.test.ts` |
| API token checks, per-user isolation, CORS, size limits, image checks | `server/test/api.test.ts`, `server/test/repositories.test.ts` |
| Organization permissions, invitations, sharing, limits | `server/test/org-policy.test.ts`, `server/test/org-api.test.ts`, `tests/e2e-sync/org.spec.ts`, `tests/e2e-sync/org-levels.spec.ts` |
| Synced build CSP, sign-out, account isolation | `tests/e2e-sync/sync.spec.ts` |

The full control list, mapped to SOC 2 criteria, is in [`docs/compliance/soc2.md`](../compliance/soc2.md); the current headers and CSP are in the [architecture report](architecture.md#security-headers-and-csp-generated).

## 8. Running the scans

```bash
npm run security:scan                 # everything; needs Docker; about 30 to 45 minutes
npm run security:scan -- --quick      # passive ZAP scans only
npm run security:scan -- --only=sast  # Semgrep, Gitleaks, npm audit (a few minutes)
npm run security:scan -- --gate       # exit 1 on an untriaged high or critical finding
```

The script starts its own production build and API on local ports, and scans only those. Raw HTML and JSON reports are written to `.security-scan/` (CI keeps them for 90 days as the `security-scan` artifact). To scan a deployment you own, see the [installation and administration guide](../installation-and-administration.md#78-security-operations).

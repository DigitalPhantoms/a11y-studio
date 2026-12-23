## What changed and why

<!-- One or two sentences. Link the issue if there is one. -->

## How it was tested

<!-- Commands run, tests added or changed. -->

## Security and compliance checklist

See [docs/compliance/soc2.md](../docs/compliance/soc2.md). Tick each item, or explain why it does not apply.

- [ ] User content still never leaves the browser in the default build: no new network requests, server routes, analytics, or third-party scripts, fonts, or images. (Synced mode sends it only to the configured API, through `app/lib/platform`.)
- [ ] If this touches `app/lib/platform`, `server/`, or `docs/api/openapi.yaml`: `npm run test:e2e:sync` passes and `docs/self-hosting.md` is up to date.
- [ ] No change to the Content Security Policy or security headers in `next.config.ts`, or the change is justified in `docs/compliance/soc2.md`.
- [ ] No new `dangerouslySetInnerHTML`, `eval`, `new Function`, or `innerHTML` with user content.
- [ ] New dependencies are needed, maintained, and pass `npm audit --audit-level=high`.
- [ ] No secrets, keys, or personal data in code, tests, fixtures, or logs.
- [ ] If what is stored in the browser changed, the Privacy Policy page is updated.
- [ ] `npm run docs:update` was run, and the hand-written parts of the reports in `docs/reports/` and `docs/installation-and-administration.md` match this change.
- [ ] If this is security-relevant: `npm run security:scan` was run, and each new high or critical finding is fixed or has a decision in `docs/reports/security/triage.json`.
- [ ] The checks in `CONTRIBUTING.md` pass locally (or in a CI run started by hand), with the results above, and a reviewer other than the author approved.

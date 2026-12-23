# Security Policy

## Supported versions

Only the version currently deployed from `main` receives security fixes.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
(the **Report a vulnerability** button on the repository's **Security** tab).
Do not open a public issue.

Include what you found, steps to reproduce it, and the impact you expect.

## What to expect

| Step | Target |
| --- | --- |
| Acknowledge the report | 3 business days |
| Assess severity and confirm or decline | 10 business days |
| Fix critical and high severity issues | 30 days |
| Fix medium and low severity issues | 90 days |

We will tell you when the issue is fixed and, if you want, credit you in the
advisory.

## Scope

A11y Studio runs in the browser. Templates, drafts, and documents are stored in
the browser (IndexedDB, or `localStorage` where IndexedDB is unavailable), and PDFs are generated on the device. Reports
about the content of a user's own browser storage on a device they control are
out of scope, unless another site or user can reach that content.

The optional sync support is in scope: the sync engine and adapters in
`app/lib/platform/`, and the reference API in `server/` (for example a way to
read or change another user's records or images, bypass token checks, or
reach the API from an origin that is not allowed). With organizations on,
that includes reaching an item that was not shared with you, acting as an
admin of a unit you don't manage, reusing an invitation link that was used
up, expired or withdrawn, and the activity log recording content. Misconfiguration of a
particular deployment, such as its identity provider or bucket permissions,
is the responsibility of whoever runs it; see `docs/self-hosting.md`.

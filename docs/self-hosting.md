# Self-hosting A11y Studio

A11y Studio runs in two modes:

| | Local mode (default) | Synced mode |
| --- | --- | --- |
| Where work is saved | Only in the visitor's browser | In each user's account on your server, with a copy in the browser |
| Accounts | None | Your identity provider (OpenID Connect) |
| Server | Static pages only | The app, plus an API that speaks [`docs/api/openapi.yaml`](api/openapi.yaml) |
| Network requests for user content | None | Only to your API |
| Setup | `npm run build` | Environment variables at build time, plus the API |

Local mode needs no configuration and is what you get unless you opt in. PDFs
are made in the browser in both modes; documents are never sent anywhere to
be rendered.

## How the pieces fit

```
Browser                                         Your infrastructure
┌──────────────────────────────────┐
│ A11y Studio (static Next.js app) │  OIDC (PKCE)   ┌─────────────────────────┐
│                                  │ ─────────────▶ │ Identity provider       │
│  editor ⇄ browser cache          │                │ Auth0, Okta, Entra ID,  │
│             ⇅ sync engine        │                │ Keycloak, Cognito, ...  │
│                                  │  Bearer token  └─────────────────────────┘
│  app/lib/platform/adapters ──────┼──────────────▶ ┌─────────────────────────┐
└──────────────────────────────────┘   HTTPS/JSON   │ Sync API (server/ or    │
                                                    │ your own)               │
                                                    │  records → SQLite /     │
                                                    │            PostgreSQL   │
                                                    │  images  → database /   │
                                                    │            folder / S3  │
                                                    └─────────────────────────┘
```

- **The app** stays a static site with no API routes and no secrets. You
  choose its backend when you build it, with `NEXT_PUBLIC_A11Y_*` variables
  (`app/lib/platform/config.ts`). Each value is inlined into the browser
  bundle, so changing one needs a rebuild.
- **Sign-in** uses OpenID Connect with PKCE. The app is a public client with
  no client secret, and it never sees a password.
- **The sync engine** (`app/lib/platform/sync.ts`) works offline first. The
  editor always reads and writes the browser copy, and changes are pushed
  and pulled in the background. Each template, each template's document
  drafts, each finished document and the builder draft is a separate record,
  so editing different items on two devices never collides. If both devices
  change the same item, an edit beats a removal, and otherwise the last
  device to sync wins.
- **Images** are uploaded once each, by SHA-256, and records refer to them as
  `a11y-asset:sha256-…`. The editor and PDF engine still see ordinary data
  URLs.
- **The API** is a small contract ([`docs/api/openapi.yaml`](api/openapi.yaml)).
  `server/` is a reference implementation in Node.js. You can use it, run it
  in a container, or write your own in any language.

## Quick start on your own machine

This uses development sign-in (type any name, no password). Use it only for
trying things out. The quickest way is one command from the repository root,
which starts the API (saving to `server/data/`) and the app together:

```bash
cd server && npm install && cd ..
npm run dev:sync              # app on http://localhost:3030
npm run dev:sync -- --memory  # same, but forget everything when stopped
```

It builds into `.next-sync/`, so it can run next to a normal `npm run dev`.
Organizations are on: sign in as **admin** to open the admin console
(`/admin`), and as anyone else in another browser profile or a private window
to be a member and try sharing. Everyone who signs in joins as a member; add
`-- --invite-only` to try invitations instead.

To run the two parts yourself instead:

```bash
# Terminal 1: the API
cd server
npm install
A11Y_AUTH=dev A11Y_DB=memory A11Y_ALLOWED_ORIGINS=http://localhost:3000 npm start

# Terminal 2: the app, built to use it
NEXT_PUBLIC_A11Y_AUTH=dev \
NEXT_PUBLIC_A11Y_DATA=http \
NEXT_PUBLIC_A11Y_API_URL=http://127.0.0.1:8787 \
npm run dev
```

Open <http://localhost:3000/settings>, sign in with a name, and open the same
page in a second browser profile with the same name to see work sync.

On Windows PowerShell, set each variable first (`$env:A11Y_AUTH="dev"`) and
then run the command.

## Production setup

### 1. Register the app with your identity provider

Create a **single-page application** (public client, authorization code flow
with PKCE, no client secret) with:

- Redirect URI: `https://<your app>/auth/callback`
- Post-logout redirect URI: `https://<your app>/`
- Allowed web origin (CORS): `https://<your app>`
- Refresh tokens: enabled, with rotation, if the provider offers it. The app
  renews tokens with refresh tokens. It can't use hidden-iframe renewal,
  because its Content Security Policy blocks frames. Some providers need
  `offline_access` in the scope for this.

If your provider issues access tokens for a named API (Auth0, Okta custom
authorization servers, Entra ID), create one and use its identifier as the
audience on both sides.

| Provider | Issuer (`…_OIDC_ISSUER`) | Notes |
| --- | --- | --- |
| Auth0 | `https://<tenant>.auth0.com/` | Set the audience to your API identifier. |
| Okta | `https://<org>.okta.com/oauth2/default` | Use a custom authorization server for an audience. |
| Microsoft Entra ID | `https://login.microsoftonline.com/<tenant-id>/v2.0` | Expose an API and request its scope (`api://<id>/access`) in `NEXT_PUBLIC_A11Y_OIDC_SCOPE`. In the API's app manifest, set `requestedAccessTokenVersion` to `2`: the default is version 1, whose issuer doesn't match, so every request gets a `401`. Set `OIDC_AUDIENCE` to the API's client id. See [Microsoft Entra ID and organizations](#microsoft-entra-id-and-organizations). |
| Keycloak | `https://<host>/realms/<realm>` | Add an audience mapper if you check the audience. |
| Authentik, Zitadel | The provider's issuer URL | |
| Amazon Cognito | `https://cognito-idp.<region>.amazonaws.com/<pool-id>` | Cognito access tokens have no `aud`, so leave `OIDC_AUDIENCE` empty. |
| Google | `https://accounts.google.com` | Access tokens are opaque: set `OIDC_TOKEN_CHECK=userinfo` and `OIDC_AUDIENCE` to the app's client id on the server. The API then asks Google which app each token was issued to, and refuses other apps' tokens. |

With `OIDC_TOKEN_CHECK=userinfo` and any provider but Google, the API can't tell
which app a token was issued to, so it refuses to start if `OIDC_AUDIENCE` is
set. Use that only with an issuer that nobody else can register apps with, and
prefer `jwt` with an audience. The issuer can be written with or without its
final slash.

If the provider's token endpoint is on a different origin from its issuer,
add that origin to `NEXT_PUBLIC_A11Y_CONNECT_SRC`.

### 2. Run the API

Settings are in [`server/.env.example`](../server/.env.example). Secrets
(`DATABASE_URL`, storage keys) stay on the server; never put them in a
`NEXT_PUBLIC_` variable.

| Choose | Variable | Options |
| --- | --- | --- |
| Sign-in check | `A11Y_AUTH` | `oidc` (default): `OIDC_ISSUER`, optional `OIDC_AUDIENCE`, `OIDC_TOKEN_CHECK=jwt\|userinfo`, `OIDC_JWKS_URL` |
| Records | `A11Y_DB` | `sqlite` (default, `SQLITE_PATH`), `postgres` (`DATABASE_URL`: RDS, Aurora, Azure, Cloud SQL, Neon, Supabase, ...), `memory` (testing) |
| Images | `A11Y_BLOB` | `database` (default, same database), `fs` (`BLOB_DIR`, for a mounted volume), `s3` (`S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`: AWS S3, Cloudflare R2, MinIO, Backblaze B2, Spaces, GCS, ...) |
| App origin | `A11Y_ALLOWED_ORIGINS` | Required. The app's origin, for CORS. |
| Organizations | `A11Y_ORG` | `off` (default) or `on`. See [Organizations, sharing and limits](#organizations-sharing-and-limits) |
| Limits | `A11Y_DEFAULT_MAX_BYTES`, `A11Y_DEFAULT_MAX_RECORDS` | Per-person storage and item limits. None by default |

With Docker:

```bash
docker build -t a11y-studio-server server
docker run -p 8787:8787 -v a11y-data:/app/data \
  -e A11Y_ALLOWED_ORIGINS=https://docs.example.org \
  -e OIDC_ISSUER=https://login.example.org/realms/main \
  -e OIDC_AUDIENCE=a11y-studio-api \
  a11y-studio-server
```

Put it behind HTTPS: a reverse proxy, a load balancer, or a platform that
terminates TLS. The app refuses a plain-http API URL except on localhost.
Add rate limiting at the proxy. The server logs only the method, route
pattern, status and duration: no tokens, ids or content.

### 3. Build the app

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

The build fails with a message if the settings can't work (for example an
API with no sign-in, or an `http://` URL that isn't localhost). The Content
Security Policy gains exactly two origins in `connect-src`: your API and your
issuer. Nothing else in the policy changes.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NEXT_PUBLIC_A11Y_DATA` | `local` | `local` or `http` |
| `NEXT_PUBLIC_A11Y_AUTH` | `none` | `none`, `oidc`, or `dev` (testing only) |
| `NEXT_PUBLIC_A11Y_API_URL` | | Base URL of the sync API |
| `NEXT_PUBLIC_A11Y_OIDC_ISSUER` | | Your provider's issuer URL |
| `NEXT_PUBLIC_A11Y_OIDC_CLIENT_ID` | | The app's client id |
| `NEXT_PUBLIC_A11Y_OIDC_SCOPE` | `openid profile email` | Scopes to request |
| `NEXT_PUBLIC_A11Y_OIDC_AUDIENCE` | | Sent as `audience`, for providers that need it |
| `NEXT_PUBLIC_A11Y_CONNECT_SRC` | | Extra origins the browser may connect to, space-separated |

## What users see

- **Header:** a **Sign in** button, or their name and the sync status (for
  example "Saved to your account" or "Offline: saved in this browser").
- **Settings** (`/settings`): where work is saved, the last sync, **Sync now**,
  **Sign out**, **Download backup (JSON)**, and **Wipe data**. Wiping
  removes everything from the server, including images, and from the browser.
  The account and its memberships stay, and the user stays signed in. Their
  other devices remove their copies on the next sync.
- **Signing out** pushes any unsynced changes first, then removes the user's
  work from the browser. If changes can't be pushed, the user is warned and
  stays signed in unless they choose to discard those changes.
- **Signed out** in synced mode, the app works like local mode. Work made
  then is added to the account at the next sign-in.
- **With organizations on:** **Share** buttons in the Template Library and the
  Document Library, **Shared with Me** in the **My Workspace** menu
  (`/shared`), **Admin** in the **Account** menu for admins (`/admin`), and
  an Organization section on Settings showing
  the person's units, roles, storage and limit, where they can also paste an
  invitation link.

Accounts themselves (creating them, passwords, multi-factor authentication,
blocking someone) are managed in your identity provider. To restrict who can
sign in at all, use the provider's assignment or group rules for the app. Who
is in the organization, and in which unit, is managed in the admin console.

## Organizations, sharing and limits

These are optional, and only for synced builds. Turn them on in the API
(`A11Y_ORG=on`); the app needs no new setting, because it reads them from
`GET /v1/me`.

**Structure.** One installation holds one organization. Under it are
**departments**, under those **divisions**, and under those **teams**. People
can belong to any number of units, each with a role. A role applies in the
unit and in every unit below it:

| Role | What they can do |
| --- | --- |
| Admin | Add and remove people, change roles, create invitations, add, rename and remove sub-units, set limits, read the activity log, and take down anything shared with the unit |
| Publisher | Share with the unit and the units below it, and take down what was shared with them |
| Member | Use what is shared with the unit, and share with the units they belong to |

An admin of a department manages its divisions and teams, but not the
department next to it or the organization above. Admins named in the server's
settings are admins of the whole organization.

The app names admins after the level of their unit, and each can make others
admins only at that level and below:

| Admin | Can add, promote or remove admins of |
| --- | --- |
| Org Admin | The organization and every department, division and team |
| Department Admin | Their department, and its divisions and teams |
| Division Admin | Their division and its teams |
| Team Admin | Their team |

Publishers and Members can't change anyone's role. An invitation link never makes
someone an admin, because anyone holding it could use it: an admin changes the
person's role after they join, or adds them by email.

**Joining.** Your identity provider still decides who can sign in. With
organizations on, only members can save work to the server, and someone
becomes a member when:

- an admin adds them by email (at once if they have signed in before;
  otherwise the first time they sign in with that address, which the provider
  must confirm with `email_verified`);
- they open an **invitation link** an admin created (`/invite#<code>`). Links
  expire (7 days by default, at most 90), can be limited to a number of uses,
  and can be withdrawn. They add people as Members or Publishers, never admins.
  Only a hash of the code is stored;
- their verified email is at a domain in `A11Y_ORG_JOIN_DOMAINS`; or
- `A11Y_ORG_JOIN=open`, which adds everyone who signs in as a member of the
  organization.

**Sharing.** Members share a template or a finished document with a person in
the organization, or with a unit. Something shared with a unit reaches everyone
in it and in the units below it. Recipients see the owner's latest synced
version under **Shared with Me** (`/shared`), grouped by level (Org, Department,
Division and Team Templates and Documents, then items shared directly with
them; an item shared more than one way is listed once, at its broadest level),
and can copy it into their own
library. A copy is theirs from then on. Sharing stops when the owner withdraws
it, removes the item, deletes their data, or leaves the organization (it
resumes if they are added again, unless someone took the share down).
Recipients can't change the original.

**Limits.** Each person's storage (bytes of saved JSON plus images) and number
of saved items can be capped. The server default (`A11Y_DEFAULT_MAX_BYTES`,
`A11Y_DEFAULT_MAX_RECORDS`) applies to everyone. Admins can set a limit on a
unit, which can only tighten the limit above it; someone in several units gets
the most generous of theirs. Organization admins can set a limit for one person
that replaces their units' limits. A save that would pass the limit is refused,
the browser keeps the work, and the sync status says why.

**The admin console** (`/admin`) shows the units the signed-in person manages
in a tree on the left. The chosen unit has a breadcrumb back to the top, says
why the person may manage it, and has tabs: Members (role, last activity and
storage used, with details per person and a search by name or email), Add people (by email, from those who
have signed in, or with an invitation link), its sub-units, Limits, Shared
items, Activity and Settings (rename or remove). The unit and tab are kept in
the address, so Back, reload and a copied link return to the same place.

**The activity log** has a separate list for each kind of event. It records who
did what and when, by id, never the content or title of anyone's work.

| List | What it records | Who sees it |
| --- | --- | --- |
| Organization changes | Units, members, roles, invitations, limits and shares | Admins, for their units |
| Document views | Shared items opened or copied by someone other than their owner | Admins, for items shared with their units; organization admins, all |
| Sign-ins | A person's first request, or their first after 30 minutes away | Organization admins |
| Failed attempts | Requests with a missing, invalid or expired token, or refused because of a role, membership, invitation or share | Organization admins |
| Document edits | Templates, documents and drafts created, changed or removed when they sync, private ones included | Organization admins |
| Data wipes | **Wipe data** on the Settings page, with how much was removed | Organization admins |

What it can't show: wrong passwords and MFA failures happen at your identity
provider, so look in its log. People opening their own work, and work not yet
synced, never reach the server. The app saves as people type, so repeats of one
event within ten minutes are counted in one later entry (counts still waiting
are lost if the server is killed rather than stopped). No route changes or
deletes entries, but someone with write access to the database could, and
nothing removes old ones: export the log to separate storage, and set a
retention period.

| Variable | Default | Meaning |
| --- | --- | --- |
| `A11Y_ORG` | `off` | `on` turns on organizations, sharing and the admin console |
| `A11Y_ORG_NAME` | `Organization` | The organization's name when it is first created (admins can rename it) |
| `A11Y_ORG_ADMINS` | | Organization admins: user ids (the token's `sub`) or verified email addresses, comma-separated. Required with `A11Y_ORG=on` unless `A11Y_ORG_ADMIN_GROUPS` is set |
| `A11Y_ORG_ADMIN_GROUPS` | | Groups whose members are organization admins |
| `A11Y_GROUPS_CLAIM` | `groups` | The token claim that lists the user's groups (`roles`, `cognito:groups`, ...) |
| `A11Y_ORG_JOIN` | `invite` | `invite`, or `open` to add everyone who signs in as a member |
| `A11Y_ORG_JOIN_DOMAINS` | | Email domains whose people join as members when they first sign in |
| `A11Y_DEFAULT_MAX_BYTES` | none | Per-person storage limit, such as `500MB` or `2GB`. Applies with or without organizations |
| `A11Y_DEFAULT_MAX_RECORDS` | none | Per-person limit on saved items |

For adding people by email and for admin groups, the access token (or, with
`OIDC_TOKEN_CHECK=userinfo`, the userinfo reply) must carry `email`,
`email_verified` and, if you use groups, the groups claim. Many providers leave
these out of access tokens by default. Add them with a claim mapping or an
action: in Auth0 an Action, in Okta a custom claim on the authorization server,
in Keycloak a protocol mapper on the client, and
in Cognito a pre-token-generation trigger.

### Microsoft Entra ID and organizations

Entra ID's [documented token claims](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference)
don't include `email_verified`, and Microsoft says never to use `email` to
decide access. So with Entra, don't rely on anything here that needs a verified
email: adding people by email, email addresses in `A11Y_ORG_ADMINS`, or
`A11Y_ORG_JOIN_DOMAINS`. Instead:

- **Name admins with an app role.** Define a role on the API's app
  registration, assign it to people or a group, set `A11Y_GROUPS_CLAIM=roles`,
  and put the role's value in `A11Y_ORG_ADMIN_GROUPS`. The `groups` claim also
  works, with group object ids, but Entra leaves it out of the token for anyone
  in more than 200 groups, who would then lose the admin role.
- **Add people** with an invitation link, or by choosing them after they have
  signed in. Or set `A11Y_ORG_JOIN=open` and require assignment to the app in
  Entra, so that only the people you assign can join.

An app role or group makes someone an organization admin only. Units, and roles
in them, are managed in the admin console; nothing syncs from Entra.

The organization tables live in the same database as the records
(`a11y_org_*`). To keep them elsewhere, implement `OrgRepository` in
`server/src/org/types.ts`, or a `SqlDriver` for another SQL database in
`server/src/org/sql.ts`.


## Plugging in another backend

There are two places to plug in, depending on how much you want to change.

**Keep the app, replace the server.** Implement
[`docs/api/openapi.yaml`](api/openapi.yaml) in any language or platform (a
serverless function, Rails, Django, Go, .NET...). The rules that matter:
check the bearer token, scope everything to the token's `sub`, make writes
conditional on `baseVersion`, list changes in commit order, and keep
tombstones. The Organization and Sharing routes are optional: return
`org: null` from `GET /v1/me` and the app hides them. Point `NEXT_PUBLIC_A11Y_API_URL` at it. To test it, run
`playwright.sync.config.ts` against it.

**Keep the server, add a database or storage.** Implement `RecordRepository`
or `BlobRepository` in `server/src/types.ts`, add a case to
`server/src/registry.ts` and an option to `server/src/config.ts`, and add it
to the lists in `server/test/repositories.test.ts`. The same contract tests
then run against it.

**Talk to a hosted backend directly from the browser** (for example Supabase
or Firebase, with no API of your own). Implement `RemoteStore` and
`AssetStore` (and `AuthProvider` if it has its own sign-in) from
`app/lib/platform/types.ts` in a new file under `app/lib/platform/adapters/`.
Then add its name to `DataKind` or `AuthKind` in `app/lib/platform/config.ts`,
load it in `app/lib/platform/runtime.ts`, and have
`validatePlatformConfig` return its origins so the CSP allows them. The sync
engine, the settings page and the cache need no change.
`tests/unit/platform-sync.test.ts` shows how to test an adapter against the
engine.

## Security and compliance notes

- The default build's controls in [`docs/compliance/soc2.md`](compliance/soc2.md)
  are unchanged. Turning on synced mode puts your API, database, storage and
  identity provider in scope. That section of the document lists what you
  then own.
- Rich text and every record are validated and sanitized when the app reads
  them, whether they come from the browser, an imported file, or the server.
- Tokens are kept in `localStorage` (prefix `a11y-studio-oidc.`) so every tab
  shares a sign-in. They are removed at sign-out. Keep the CSP strict:
  it's what limits where a token could be sent.
- `NEXT_PUBLIC_A11Y_AUTH=dev` lets anyone sign in as anyone. The reference
  server refuses it when `NODE_ENV=production`.
- With organizations on, admins see the names, email addresses, last activity
  and storage use of the people in the units they manage, organization admins
  see when people sign in and edit (not what they wrote), and members can find
  each other by name or email to share. Tell your users (the Privacy Policy
  page of a synced build says so). Every permission check is in
  `server/src/org/policy.ts`, tested in `server/test/org-policy.test.ts` and
  `server/test/org-api.test.ts`.
- Invitation links are bearer secrets until they are used up or expire: send
  them privately, prefer adding people by email, and keep them short-lived.
- Shared items are served only to the people and units they were shared with,
  and only the images a shared item uses. Recipients' copies are validated and
  sanitized like an imported file.

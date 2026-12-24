# A11y Studio reference API

The optional backend for self-hosted A11y Studio builds that sync users' work.
It implements [`docs/api/openapi.yaml`](../docs/api/openapi.yaml) with Node.js
22.13+ and no web framework.

- **Sign-in check:** any OpenID Connect provider (JWT access tokens checked
  against the provider's keys, or `userinfo` for opaque tokens). There is also
  `dev` sign-in for local testing, refused in production.
- **Records:** SQLite (built in, the default), PostgreSQL, or memory.
- **Images:** the same database, a folder, or any S3-compatible store.
- **Optional:** organizations (departments, divisions, teams, roles,
  invitations, an activity log), sharing between members, and per-person
  storage limits (`A11Y_ORG=on`, `A11Y_DEFAULT_MAX_*`).

```bash
npm install
cp .env.example .env    # then edit it, or set the variables another way
npm run start:env   # npm start reads only the real environment
```

Node doesn't read `.env` on its own. Use `node --env-file=.env ...`, your
process manager, or Docker's `--env-file`. With Docker:
`docker build -t a11y-studio-server .`

Setup, every setting, and how to add another database or storage service are
covered in [`docs/self-hosting.md`](../docs/self-hosting.md). Tests are in
`test/`: run them from the repository root with `npm run test:unit`.

| File | What it does |
| --- | --- |
| `src/main.ts` | Starts the server |
| `src/config.ts` | Reads the settings from the environment |
| `src/types.ts` | The interfaces a backend implements |
| `src/registry.ts` | Picks the configured adapters |
| `src/app.ts` | The HTTP API |
| `src/http.ts` | Request and response helpers |
| `src/auth.ts` | Token checks |
| `src/repos/` | memory, SQLite, PostgreSQL |
| `src/blobs/` | folder, S3 |
| `src/org/policy.ts` | Who may do what in an organization, and which limit applies |
| `src/org/routes.ts` | The organization and sharing API |
| `src/org/activity.ts` | The activity log's lists, and counting repeated events |
| `src/org/sql.ts` | The organization tables, for SQLite and PostgreSQL |

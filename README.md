# BeWelcome v2 — modern rebuild (Node.js + PostgreSQL + React)

A modern, from-scratch rebuild of the BeWelcome hospitality-exchange platform.
This repository contains the first Version 1 foundation: a Node.js/TypeScript
API backed by PostgreSQL 16 + PostGIS, and a React + TypeScript web client,
packaged with Docker Compose for local use.

## Repository scope

This repository is the **canonical home for the modern BeWelcome application
code**: the Node.js/TypeScript backend, React frontend, database migrations,
Docker/Compose setup, tests, and the `security/` folder. It contains **only new
application code** and app-level documentation (`README.md`, `AGENTS.md`,
`SECURITY.md`, `security/**`).

Legacy BeWelcome PHP code, rewrite research, the PHP codebase mapper and
mapping tooling, and analysis/data/design/verification deliverables are
maintained separately and are intentionally **not** part of this repository.
Do not add legacy clones, analysis artifacts, or research docs here.

- Contribution and agent rules: [AGENTS.md](AGENTS.md) (TDD required for code
  changes, branch + PR workflow, no secrets/.env/certs committed, loopback dev
  ports, tests and security audit).
- Security baseline, hardening, tests and residual risks — start with the
  [end-to-end security architecture map](security/ARCHITECTURE.md), then
  [security/README.md](security/README.md),
  [security/THREAT_MODEL.md](security/THREAT_MODEL.md),
  [security/CHECKLIST.md](security/CHECKLIST.md), and [SECURITY.md](SECURITY.md).
- One-command local stack: [`./start.sh`](#quick-start) (also covered below).
- License: not yet specified.

## Status

This is a **V1 foundation**, not a finished BeWelcome replacement and not
production-ready.

**Included right now:**

- **Auth and sessions**: signup (auto-login on creation), signup confirmation
  key flow, login/logout, server-side sessions with `HttpOnly` cookies, opaque
  Bearer tokens, remember-me rotation, session-bound CSRF tokens, role guards,
  and password change. Passwords use Argon2id via Node 24's built-in
  `node:crypto`; legacy BeWelcome SHA-1 hashes can be verified and are
  transparently rehashed on successful login. Forgot-password and reset-password
  flows exist.
- **Member search APIs**: full member search
  (`GET /api/v1/search/members`), location suggestions, member autocomplete
  suggestions, public quicksearch compatibility, member preview, wiki search
  and wiki suggestions, plus groups, forums, activities and inbox search
  endpoints.
- **Member area**: public member profiles, own profile editing, account and
  preferences, password change, profile comments, private profile notes,
  friendships, and the visitor list (read-only).
- **Public content APIs and pages**: about, safety, legal pages
  (privacy/terms/data-rights by locale), FAQ, and community news with comments.
  Copy is interim English/static placeholder text.
- **Frontend routes**: `/`, `/search/locations`, `/search/members` (redirect),
  `/wiki/search`, `/login`, `/signup`, `/forgot-password`,
  `/reset-password/$username/$token`, `/members/$username` and its guarded
  own-member pages (`/edit`, `/preferences`, `/account`, `/password/change`,
  `/notes`, `/friendships`, `/visitors`), `/about`, `/safety`, `/privacy`,
  `/terms`, `/privacy/$locale`, `/terms/$locale`, `/terms/new/$locale`,
  `/datarights/$locale`, `/faq`, `/faq/$category`, `/communitynews`,
  `/communitynews/$id`, and a 404 page.

**Not implemented yet:**

- Messaging, groups, forums, trips, and activities **user interfaces** (some
  search/read APIs exist without full feature UIs)
- Admin UI and moderation tools
- ETL / legacy data import (no demo or seed data is included)
- Email delivery (signup confirmation and password-reset emails are written to
  the `bw.email_outbox` table; no worker sends them)
- Photo/media uploads, map UI, full internationalization, OAuth/mobile token
  flows, rate limiting/captcha
- Full parity with the legacy PHP application

## Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 24, TypeScript, Fastify 5, Zod 4, `pg`, Argon2id (built-in `node:crypto`), Vitest |
| Frontend | React 19, TypeScript, Vite 7, TanStack Router + TanStack Query, React Hook Form + Zod, Tailwind CSS 4, Vitest + Testing Library + MSW |
| Database | PostgreSQL 16 + PostGIS 3.4 (`postgis/postgis:16-3.4`); extensions `pgcrypto`, `citext`, `pg_trgm`, `unaccent`, `postgis` |
| Containers | Multi-stage Node 24 images for backend and frontend build; unprivileged nginx 1.27 Alpine (`nginxinc/nginx-unprivileged`, port 8080) serves the frontend and proxies `/api/` |

## Quick start

Requirements: Docker (Docker Engine or Docker Desktop) with Docker Compose
(`docker compose`, or legacy `docker-compose`) and an internet connection for
the first build. The first run downloads base images and installs Node
dependencies inside Docker, so it can take a few minutes.

```bash
./start.sh
```

This single command builds the backend and frontend images, starts the database,
backend, and frontend, and waits until the API health endpoint and the frontend
are reachable (up to 120 seconds; on failure it prints Compose status and logs
and exits non-zero). Once the stack is healthy it also opens
<http://127.0.0.1:5173/> in your default desktop browser (non-blocking; uses
`xdg-open` on Linux, `open` on macOS, and `wslview` or `cmd.exe` on WSL). Set
`BROWSER` to override the launcher. If no browser launcher or desktop session
is available, it prints a note and leaves the stack running.

To skip browser auto-open (headless, CI or tests), pass `--no-open` or set
`NO_OPEN=1`:

```bash
./start.sh --no-open
NO_OPEN=1 ./start.sh
```

Then open (or let the script open):

- Frontend: <http://localhost:5173>
- API health (direct): <http://localhost:3000/api/v1/health>
- API health (through the frontend proxy): <http://localhost:5173/api/v1/health>

What happens on startup:

1. `db` starts PostgreSQL 16 with PostGIS and a healthcheck.
2. `backend` builds the TypeScript API, waits for the database to become
   healthy, runs `node dist/db/migrateCli.js` (idempotent; applies
   `0001_baseline_schema.sql` and `0002_search_expansion.sql`), then starts
   `node dist/server.js`.
3. `frontend` builds the React app and serves it with nginx, proxying `/api/`
   to `http://backend:3000`.

The database starts **empty** — there is no seed or demo data. Open
<http://localhost:5173/signup> to create the first account; signup logs you in
automatically.

Useful commands:

```bash
./start.sh --no-open       # start without opening a browser
./start.sh logs            # follow logs from all services
./start.sh stop            # stop the stack, keep database data
./start.sh stop --volumes  # stop the stack and DELETE the database volume
```

Manual fallback without the script: `docker compose up --build` (or
`docker compose up --build -d` to run detached).

### Configuration

All services bind to `127.0.0.1` only (database `55432`, API `3000`, frontend
`5173`). Docker Compose reads variables from the shell or an optional `.env`
file (see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `POSTGRES_DB` | `bewelcome` | Database name |
| `POSTGRES_USER` | `bewelcome` | Database user |
| `POSTGRES_PASSWORD` | `bewelcome_dev_password` | Development-only database password; replace with a long random secret in any shared/production deployment |
| `SESSION_COOKIE_SECURE` | `false` in Compose | Adds `Secure` to auth cookies; set `true` behind HTTPS |
| `ENABLE_HSTS` | `false` | Sends `Strict-Transport-Security` from the API; enable only when served over HTTPS |
| `TRUST_PROXY` | `false` | Trusts `X-Forwarded-*` headers; enable only behind a trusted reverse proxy |
| `BODY_LIMIT_BYTES` | `1048576` | API request body limit (1 MiB; allowed range 256..10485760) |

The defaults are for local development only. If you change `POSTGRES_PASSWORD`
after the volume has been initialized, PostgreSQL keeps the old password until
the volume is recreated or the role is altered. See
[security/README.md](security/README.md) and [SECURITY.md](SECURITY.md) for the
security baseline, TLS example and open items.

### Data persistence

Database files live in the named volume `bewelcome_db_data` and are kept across
`./start.sh` rebuilds/restarts and `./start.sh stop`. To stop the stack and
delete the volume, run:

```bash
./start.sh stop --volumes
```

The equivalent raw Compose commands are `docker compose down` (stop, keep data)
and `docker compose down -v` (stop, delete data).

## Local development without Docker

Requirements: Node.js 24 for the backend (frontend supports Node >= 20.19) and
a reachable PostgreSQL 16+ server with PostGIS installed.

### 1. Database

Create a fresh database on PostgreSQL 16+ with PostGIS available, then run the
migrations from `backend/`:

```bash
cd backend
npm ci
export DATABASE_URL='postgresql://bewelcome:your_password@127.0.0.1:5432/bewelcome'
npm run migrate
```

The migration runner applies `migrations/*.sql` in order inside transactions,
records filenames and SHA-256 checksums in `bw_meta.schema_migrations`, and
refuses to run if an already-applied migration changed.

### 2. Backend

The backend reads configuration from process environment variables only (it
does not load `.env` files):

```bash
cd backend
npm ci
export DATABASE_URL='postgresql://bewelcome:your_password@127.0.0.1:5432/bewelcome'
export PORT=3000            # optional, default 3000
export HOST=127.0.0.1       # optional, default 127.0.0.1
npm run dev
```

Other optional backend variables:

- `NODE_ENV` (default `development`), `LOG_LEVEL` (default `info`)
- `SESSION_COOKIE_SECURE` (defaults to `true` when `NODE_ENV=production`),
  `SESSION_COOKIE_SAME_SITE` (`Lax` or `Strict`), `SESSION_COOKIE_NAME`
  (default `bw_session`), `REMEMBER_COOKIE_NAME` (default `bw_remember`)
- `SESSION_TTL_SECONDS`, `REMEMBER_TTL_SECONDS`, `PASSWORD_RESET_TTL_SECONDS`
- `ARGON2_MEMORY_KIB`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM`,
  `ARGON2_TAG_LENGTH`
- `ENABLE_HSTS` (default `false`), `TRUST_PROXY` (default `false`),
  `BODY_LIMIT_BYTES` (default `1048576`)

### 3. Frontend

```bash
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>. Vite proxies `/api` to `http://127.0.0.1:3000`.
Set the public build-time variable `VITE_API_BASE_URL` only if the API is
served from a different origin/path (default `/api/v1`).

## Tests, typecheck and build

```bash
# Backend
cd backend
npm test            # Vitest; live-DB tests are skipped unless TEST_DATABASE_URL is set
npm run typecheck
npm run build       # emits dist/
npm run start       # node dist/server.js

# Frontend
cd frontend
npm test
npm run typecheck
npm run build       # emits dist/
npm run preview
```

The backend live PostgreSQL suite runs with a disposable test database:

```bash
TEST_DATABASE_URL='postgresql://bewelcome:your_password@127.0.0.1:5432/bewelcome_test' npm test
```

It applies migrations idempotently, seeds temporary rows, and deletes them
afterward; only point it at a disposable database.

## Project structure

```text
.
├── backend/
│   ├── src/
│   │   ├── auth/          # sessions, cookies, CSRF, Argon2id, roles, auth service
│   │   ├── db/            # pg pool, migration runner and CLI
│   │   ├── http/          # response envelope, error codes
│   │   ├── repositories/  # SQL repositories (locations, members, social, public content)
│   │   ├── routes/        # Fastify route registration
│   │   ├── search/        # suggestions, preview, wiki/groups/forums/activities/inbox search
│   │   └── validation/    # Zod schemas and query parsers
│   ├── tests/             # Vitest suites (unit, route, SQL-builder, optional live DB)
│   ├── migrations/        # 0001 baseline schema, 0002 search expansion, runner notes
│   ├── Dockerfile
│   └── .dockerignore
├── frontend/
│   ├── src/
│   │   ├── api/           # typed fetch client and DTO types
│   │   ├── auth/          # session hooks, guards, header controls
│   │   ├── features/      # auth, members, search UI
│   │   ├── pages/         # Home and 404 pages
│   │   ├── test/          # Vitest + Testing Library + MSW suites
│   │   ├── router.tsx     # TanStack Router route tree
│   │   └── styles.css     # Tailwind CSS entry and design tokens
│   ├── Dockerfile
│   ├── nginx.conf         # SPA fallback + /api/ reverse proxy + security headers
│   └── .dockerignore
├── security/
│   ├── ARCHITECTURE.md    # main end-to-end ASCII security architecture map
│   ├── README.md          # security overview, checks, residual risks, reporting
│   ├── THREAT_MODEL.md    # assets, actors, trust boundaries, threats, residual risks
│   ├── CHECKLIST.md       # OWASP-style checklist with Done/Partial/Open status
│   ├── nginx/             # production TLS example + dev TLS proxy config/README
│   ├── scripts/           # generate-dev-cert.sh (self-signed, gitignored)
│   ├── tests/             # security-audit.mjs (dependency-free static audit)
│   └── docker-compose.tls.yml  # optional local HTTPS Compose override
├── start.sh              # one-command build, start, readiness check, browser open
├── docker-compose.yml
├── .env.example
├── AGENTS.md             # repository scope and contribution/agent rules
├── SECURITY.md           # security policy and private reporting placeholder
└── README.md
```

## Security and status notes

- **Security documentation and checks:** start with the
  [end-to-end security architecture map](security/ARCHITECTURE.md), then
  [security/README.md](security/README.md) for the full overview,
  [security/THREAT_MODEL.md](security/THREAT_MODEL.md),
  [security/CHECKLIST.md](security/CHECKLIST.md), the production TLS nginx
  example in [security/nginx/README.md](security/nginx/README.md), and
  [SECURITY.md](SECURITY.md) for reporting. Run the baseline checks with
  `node security/tests/security-audit.mjs` and `cd backend && npx vitest run
  tests/security.test.ts`. **No system can be guaranteed 100% secure** — the
  docs list residual risks and open items honestly.
- **No secrets are committed.** `.env` and `.env.*` are ignored (except
  `.env.example`); certificates and private keys are gitignored and not
  committed; the example file contains development placeholders only. Backend
  configuration comes from environment variables.
- **Change defaults in production.** Replace the Compose database password
  (and alter/recreate the role if the volume already exists), serve over HTTPS
  with real certificates and `SESSION_COOKIE_SECURE=true` / `ENABLE_HSTS=true`
  (see `security/docker-compose.tls.yml` for a local HTTPS override), and run
  the API behind a properly configured reverse proxy
  (`security/nginx/bewelcome-tls.conf`). The security headers,
  `no-new-privileges`, dropped capabilities and non-root runtime users are
  enabled by default in the containers.
- **Email is not wired.** Signup confirmation and password reset generate
  records in `bw.email_outbox`, but nothing sends them, so users cannot receive
  confirmation or reset links out of the box. The outbox contains raw one-time
  tokens and must be protected until a mail worker exists.
- **Open decisions and security gaps remain.** Rate limiting/captcha,
  OAuth/mobile token flows, secret management, backups/monitoring, WAF/DDoS
  protection, admin/ETL security and an independent penetration test are not
  in place; see [security/CHECKLIST.md](security/CHECKLIST.md#open-gaps-summary-must-be-addressed-before-production).
  Content/i18n storage, privacy retention/export workflows and other product
  decisions are also not finalized. Treat this codebase as an experimental V1
  foundation.
- **License:** not yet specified.

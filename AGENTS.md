# AGENTS.md — BeWelcome v2

This repository is the canonical home for the modern BeWelcome application:
Node.js/TypeScript backend, React/TypeScript frontend, database migrations,
Docker/Compose setup, tests, and the `security/` folder.

## Repository scope

- This repository contains **only new application code, tests, migrations,
  Docker and security material**.
- Legacy BeWelcome PHP code, rewrite research, the mapping tool, analysis data,
  design docs and verification reports are maintained separately and must **not**
  be added here. Do not copy or push legacy/analysis/research artifacts into
  this repository.
- Keep app documentation (`README.md`, `AGENTS.md`, `SECURITY.md`,
  `security/**`) accurate when behavior changes.

## Development rules

- **TDD is required for code changes:** add a failing test first, implement the
  fix or feature, and make it pass. Do not weaken existing tests or assertions.
- Work on a **branch** and open a **pull request** for this shared repository;
  merge via PR after checks pass. Do not force-push shared branches.
- **No secrets committed:** never commit `.env`, `.env.*` (except
  `.env.example` placeholders), tokens, private keys, certificates, or real
  credentials. Certificates and private keys are gitignored.
- **Docker and dev ports bind to loopback only** (`127.0.0.1`) by default; keep
  database, API and frontend ports off public interfaces unless a task
  explicitly changes deployment hardening.
- Run the relevant checks before requesting review:
  - Backend: `cd backend && npm test && npm run typecheck && npm run build`
    (set `TEST_DATABASE_URL` only for a disposable PostgreSQL database to run
    the live-DB suite).
  - Frontend: `cd frontend && npm test && npm run typecheck && npm run build`.
  - Security baseline: `node security/tests/security-audit.mjs` and
    `cd backend && npx vitest run tests/security.test.ts`.
  - Compose validation (when Docker files change): `docker compose config`.
- The one-command local stack is `./start.sh` (see `README.md`); it starts an
  empty database and does not seed demo data.

## Security

Security hardening, the threat model, OWASP-style checklist, TLS examples, the
static audit script, backend security tests, and residual/open risks live in
[`security/`](security/) (start with [`security/README.md`](security/README.md)
and [`security/CHECKLIST.md`](security/CHECKLIST.md)). The project is an
experimental V1 foundation, not production-ready; no system is guaranteed 100%
secure.

## License

No license has been specified yet. Do not assume or add one without owner
approval.

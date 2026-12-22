# BeWelcome v2 — Security

This folder documents and tests the security baseline of the BeWelcome v2
repository. The project is an experimental Version 1 foundation, not a
finished production service.

**No system can be guaranteed 100% secure.** This repository implements a
strong, auditable baseline of preventive controls, tests and honest residual
risk documentation, but it is not a security certification, not a guarantee
against compromise, and not a substitute for an independent penetration test
or a production hardening review.

## Security architecture map

**Start here:** [ARCHITECTURE.md](ARCHITECTURE.md) is the main end-to-end
security map of the project. It contains one authoritative ASCII schema linking
untrusted actors, nginx/TLS edge, React SPA, Fastify request hardening, the
staged auth/CSRF/RBAC/validation/SQL pipeline, PostgreSQL/PostGIS, Docker
runtime, assurance layers and integrated auth sub-flows, plus enforced-vs-open
tables. Read it alongside:

- [THREAT_MODEL.md](THREAT_MODEL.md) — assets, actors, trust boundaries, threats,
  mitigations and residual risks.
- [CHECKLIST.md](CHECKLIST.md) — Done / Partial / Open checklist with evidence.
- [nginx/README.md](nginx/README.md) — production TLS example and local HTTPS
  development override.
- [SECURITY.md](../SECURITY.md) — security policy and reporting placeholder.

## How to run the checks

Requirements: Node.js 24 for the backend, Node.js >= 20.19 for the frontend,
Docker with Compose for container validation. Run from the repository root.

```bash
# 1. Dependency-free static baseline audit (must exit 0)
node security/tests/security-audit.mjs

# 2. Backend security tests (route/header/CSRF/RBAC/cookie/config checks)
cd backend
npm ci
npx vitest run tests/security.test.ts
npm test                 # full backend suite (live-DB tests skipped by default)
npm run typecheck
npm run build
cd ..

# 3. Frontend checks
cd frontend
npm ci
npm test
npm run typecheck
npm run build
cd ..

# 4. Docker / Compose validation
docker compose config >/dev/null
docker compose -f docker-compose.yml -f security/docker-compose.tls.yml config >/dev/null

# 5. Optional local HTTPS override (self-signed dev cert, gitignored output)
security/scripts/generate-dev-cert.sh
docker compose -f docker-compose.yml -f security/docker-compose.tls.yml up --build -d
curl -k -I https://127.0.0.1:9443/
curl -k -i https://127.0.0.1:9443/api/v1/health
docker compose -f docker-compose.yml -f security/docker-compose.tls.yml down -v

# 6. Default local stack and header smoke check
./start.sh
curl -sSI http://127.0.0.1:5173/ | grep -iE 'content-security-policy|x-frame-options|x-content-type-options|referrer-policy|permissions-policy|server'
curl -sSI http://127.0.0.1:3000/api/v1/health | grep -iE 'content-security-policy|cache-control|x-content-type-options'
./start.sh stop --volumes
```

The audit script is a static guardrail over the repository files; it does not
send attacks, scan containers or prove runtime behavior. The backend tests use
`app.inject()` with fakes and do not require a live database.

## What is covered

| Area | Implementation | Tests / references |
|---|---|---|
| HTTP security headers | `backend/src/http/security.ts` (`onSend` hook: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, tight API CSP, `Cache-Control: no-store` on `/api/v1/`, opt-in HSTS, defensive `X-Powered-By` removal) | `backend/tests/security.test.ts` |
| Request limits and proxy trust | Fastify `bodyLimit` (default 1 MiB, `BODY_LIMIT_BYTES` 256..10 MiB), `trustProxy` default `false` (`TRUST_PROXY`), nginx `client_max_body_size 1m` and timeouts | `backend/src/http/security.ts`, `backend/src/app.ts`, nginx configs |
| Safe errors | Central error handler returns strict envelopes for 400/404/413/415/4xx and generic 500 (`INTERNAL_ERROR`), never stack/SQL/paths; malformed JSON handled | `backend/src/app.ts`, `backend/tests/errors.test.ts`, `backend/tests/security.test.ts` |
| Auth / sessions / remember-me | Opaque random tokens stored as SHA-256 hashes, server-side sessions, session-bound CSRF, remember-me selector/validator rotation, HTTP-only cookies with configurable `Secure` and `SameSite`, `__Host-` validation | `backend/src/auth/**`, `backend/tests/auth.test.ts`, `backend/tests/authConfig.test.ts` |
| CSRF | `requireCsrf` for cookie-authenticated unsafe methods (`X-CSRF-Token` vs session hash); Bearer requests are not cookie-authenticated and skip CSRF; invalid/missing token returns `403 CSRF_TOKEN_INVALID` | `backend/src/auth/middleware.ts`, route files, `backend/tests/security.test.ts` |
| Passwords / reset tokens | Argon2id via built-in `node:crypto` (OWASP baseline 19 MiB, t=2, p=1), timing-safe compare, legacy SHA-1 verify + rehash on login, single-use hashed time-limited reset tokens, session revocation on reset, generic forgot-password responses | `backend/src/auth/password.ts`, `backend/src/auth/service.ts`, `backend/tests/auth.test.ts` |
| RBAC and ownership | Roles derived from volunteer rights (`ROLE_USER`, `ROLE_ADMIN_<RIGHT>`, `ROLE_ADMIN`), `requireRole` any-of with empty-list deny, `requireSelf`, owner-only notes/account/preferences, forum moderation limited to moderator roles | `backend/src/auth/roles.ts`, `backend/src/auth/middleware.ts`, `backend/src/search/forumsSearch.ts`, `backend/tests/authRoles.test.ts`, `backend/tests/security.test.ts` |
| Member privacy | Public profile serializer omits email, birthdate, legal names and applies `show_*`/`hide_attribute` flags; self-only member endpoints; note ownership checks; comments visibility filter | `backend/src/routes/memberProfile.ts`, `backend/src/routes/memberSocial.ts`, `backend/tests/member-profile.test.ts`, `backend/tests/member-social.test.ts` |
| SQL injection | `pg` positional parameters and `SqlParams` placeholders, `escapeLikePattern`, strict Zod validation and allowlists for enum/order values, no SQL in route files | `backend/src/repositories/**`, `backend/src/validation/**`, `backend/tests/*sql*.test.ts` |
| XSS / browser | React escaping, same-origin API, nginx CSP (`script-src 'self'`, no inline scripts, `frame-ancestors 'none'`), API CSP `default-src 'none'`, `nosniff` | `frontend/nginx.conf`, `security/nginx/*.conf` |
| TLS / edge proxy | Production host nginx example: 80 ACME + 80→443 redirect, TLS 1.2/1.3 only, ECDHE AEAD ciphers, session cache/timeout, tickets off, HSTS, security headers, upstream header hiding, request limits. Dev TLS override uses a self-signed gitignored cert | `security/nginx/bewelcome-tls.conf`, `security/nginx/bewelcome-tls-docker.conf`, `security/docker-compose.tls.yml`, `security/nginx/README.md` |
| Containers | Backend runs as `USER node` with `NODE_ENV=production`; frontend uses `nginxinc/nginx-unprivileged:1.27-alpine` listening on 8080; all services `security_opt: no-new-privileges:true`, backend/frontend `cap_drop: ALL`, all ports bound to `127.0.0.1`, healthchecks | `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml` |
| Secrets / config | No secrets or certificates tracked; `.env` ignored; `.env.example` has development placeholders and warnings; backend reads environment only; request log redaction paths for auth/cookie/CSRF/password/token fields; request logging disabled by default | `.gitignore`, `.env.example`, `backend/src/http/security.ts`, `backend/src/server.ts`, `security/tests/security-audit.mjs` |
| Documentation | Main end-to-end ASCII security map (`ARCHITECTURE.md`), this README, threat model, checklist, nginx guide, root `SECURITY.md` | `security/ARCHITECTURE.md`, `security/THREAT_MODEL.md`, `security/CHECKLIST.md`, `SECURITY.md` |

## What is NOT covered (open items)

See `security/CHECKLIST.md` and `security/THREAT_MODEL.md` for the full list and
residual risks. Key open items:

- **Rate limiting, lockout and CAPTCHA are not implemented** in the backend or
  the example nginx config; login/signup/forgot/reset endpoints can be abused
  for brute force or resource exhaustion. Argon2 cost slows guesses but does
  not throttle them.
- **No OAuth / mobile token issuance** is implemented; the opaque Bearer path
  exists for existing sessions only.
- **Email sending is not wired**: signup confirmation and password-reset tokens
  are placed in `bw.email_outbox` and no worker sends them; the outbox contains
  raw one-time tokens and must be protected/cleaned when an email worker is
  added.
- **No WAF, DDoS protection, centralized logging/SIEM, alerting or
  monitoring** is configured; no automated backups, restore drills, backup
  encryption or point-in-time recovery are configured.
- **No secret manager**: secrets live in environment variables / Compose
  interpolation, and the default development PostgreSQL password
  (`bewelcome_dev_password`) must be changed for any shared or production
  deployment (and the role altered/recreated if the volume exists).
- **Runtime PostgreSQL role is not least-privilege**: the backend uses the
  database owner role and runs migrations, so it holds DDL rights at runtime.
  Production should split migration and runtime roles, restrict network access
  and enable TLS to the database.
- **Docker Compose is a development setup**: images are not pinned by digest,
  containers are not read-only with tmpfs, and no image/supply-chain scanning
  (SBOM, signing, `npm audit` in CI, Dependabot) is configured.
- **No MFA/step-up for all sensitive actions**, no admin UI/moderation tools or
  ETL import yet; any future admin/ETL feature needs its own server-side RBAC,
  audit logging, input validation and least-privilege design.
- **File uploads and outbound requests do not exist yet**; both are future
  attack surfaces that must be designed securely when added.
- **No independent penetration test, fuzzing, live-DB security test or
  production runbook review** has been performed. Live PostgreSQL validation
  and the formal owner gates remain open.

## Residual risk statement

The controls above reduce common web-application risks, but residual risk
remains from misconfiguration, deployment drift, unthrottled endpoints,
dependency vulnerabilities, operational gaps (backups, monitoring, secrets
management), and the experimental status of the codebase. Deploy only after
completing the open items relevant to your threat model, changing development
credentials, terminating TLS with real certificates, and performing your own
review. No system can be guaranteed 100% secure.

## Reporting a security issue

Reporting: please do not open a public issue for a suspected vulnerability.
Use the private reporting channel configured by the repository maintainers:

> **[SECURITY CONTACT PLACEHOLDER — maintainers must add a monitored security
> contact (for example a private email address or GitHub private vulnerability
> reporting) before production use.]**

Include a description, affected version/commit, reproduction steps, impact and
any suggested fix. No real contact address is fabricated in this repository;
configure a monitored channel before publishing or deploying.

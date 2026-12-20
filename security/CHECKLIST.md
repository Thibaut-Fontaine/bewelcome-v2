# BeWelcome v2 — Security Checklist

Status values: **Done** (implemented and tested/audited), **Partial**
(implemented with known gaps or only partially verified), **Open** (not done).
File references are relative to the repository root. This checklist is a
baseline, not a certification and not a claim of 100% security.

## 1. Authentication, sessions, cookies

| Item | Status | Evidence / notes |
|---|---|---|
| Password storage uses Argon2id with per-password random salt and OWASP baseline params | Done | `backend/src/auth/password.ts` (Node `node:crypto` Argon2id, m=19456, t=2, p=1), `backend/tests/authPassword.test.ts` |
| Password comparison is timing-safe; login timing/account enumeration reduced with dummy verify and generic errors | Done | `backend/src/auth/password.ts`, `backend/src/auth/service.ts`, `backend/tests/auth.test.ts` |
| Legacy SHA-1 BeWelcome hashes verified read-only and rehashed on successful login | Partial | `backend/src/auth/password.ts`, `backend/tests/auth.test.ts`; un-migrated accounts keep weak hashes until next login |
| Sessions use opaque random tokens; only SHA-256 hashes stored server-side | Done | `backend/src/auth/tokens.ts`, `backend/src/auth/service.ts`, `backend/src/auth/authRepository.ts`, `backend/tests/auth.test.ts` |
| Session cookies `HttpOnly`, `SameSite=Lax/Strict`, `Secure` configurable via `SESSION_COOKIE_SECURE`; `__Host-` names require Secure | Done | `backend/src/auth/cookies.ts`, `backend/src/auth/authConfig.ts`, `backend/tests/security.test.ts`; default `false` in local Compose for HTTP, set `true` in production/TLS override |
| Session expiry, revocation on logout/password reset, disabled-account rejection | Done | `backend/src/auth/service.ts`, `backend/src/auth/authRepository.ts`, `backend/tests/auth.test.ts` |
| Remember-me uses selector + hashed validator, rotates on use, revokes on logout | Done | `backend/src/auth/service.ts`, `backend/src/auth/middleware.ts`, `backend/tests/auth.test.ts`; 1-year default TTL is long — review for production |
| Session token never returned in response bodies / HTML | Done | `backend/tests/auth.test.ts`, `backend/tests/security.test.ts` |
| Session management UI (list/revoke devices), concurrent-session limits, session binding | Open | Not implemented |
| MFA / step-up for all sensitive operations | Partial | Current-password verification on password change; no MFA/TOTP/WebAuthn |
| OAuth / mobile token issuance flows | Open | Not implemented; opaque Bearer session tokens exist only for already-issued sessions (documented V1 gap) |
| Login/signup/reset **rate limiting**, lockout, CAPTCHA, IP throttling | Open | **Absent in backend and example nginx**; Argon2 cost only slows guessing and can be abused for DoS; `ipHash` passed as `null` on login |
| Password reset tokens single-use, hashed, expiring, invalidate previous, revoke sessions | Done | `backend/src/auth/service.ts`, `backend/tests/auth.test.ts` (default 2-day TTL via `PASSWORD_RESET_TTL_SECONDS`) |
| Signup confirmation key stored hashed and single-use | Done | `backend/src/auth/service.ts`, `backend/tests/auth.test.ts` |
| Email sending/outbox processing | Open | No mail worker; `bw.email_outbox` contains raw confirmation/reset tokens awaiting future sending; protect/clean when worker is added |

## 2. CSRF, CORS, headers, browser security

| Item | Status | Evidence / notes |
|---|---|---|
| CSRF token bound to session, hashed at rest, enforced on cookie-auth unsafe methods via `X-CSRF-Token` | Done | `backend/src/auth/middleware.ts`, routes in `backend/src/routes/{auth,memberProfile,memberSocial,publicContent}.ts`, `backend/tests/security.test.ts`, `backend/tests/auth.test.ts` |
| Missing/invalid CSRF token returns safe `403 CSRF_TOKEN_INVALID`; Bearer auth skips CSRF (no ambient cookie) | Done | `backend/src/auth/middleware.ts`, `backend/tests/security.test.ts` |
| Remember-only logout allowed without session CSRF (no auth state side effects) | Partial | `backend/src/auth/middleware.ts` (`allowRememberOnly`), tested in `backend/tests/auth.test.ts`; documented residual risk |
| Backend security headers on all API responses: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, CSP `default-src 'none'` | Done | `backend/src/http/security.ts`, `backend/src/app.ts`, `backend/tests/security.test.ts` |
| `X-Powered-By` absent/removed | Done | No Fastify header by default; defensive removal in `backend/src/http/security.ts`; tested in `backend/tests/security.test.ts`; hidden at nginx |
| `Cache-Control: no-store` on `/api/v1/` auth/private/member responses | Done | `backend/src/http/security.ts` sets it for all `/api/v1/` responses; tested in `backend/tests/security.test.ts` |
| HSTS sent only when `ENABLE_HSTS=true` (verified HTTPS deployments) | Done | `backend/src/http/security.ts` (`loadSecurityConfig`), `security/docker-compose.tls.yml`; prod nginx sets HSTS directly |
| `TRUST_PROXY` default `false`; enable only behind trusted reverse proxy | Done | `backend/src/http/security.ts`, `backend/src/app.ts`, tested in `backend/tests/security.test.ts`; nginx TLS example documented with `TRUST_PROXY=true` |
| Frontend nginx security headers, CSP for SPA, `server_tokens off`, request limits, hidden upstream headers | Done | `frontend/nginx.conf`; static validation in `security/tests/security-audit.mjs`; smoke check via `./start.sh` |
| CSP allows `style-src 'unsafe-inline'` (React inline styles) | Partial | `frontend/nginx.conf`, `security/nginx/*.conf`; scripts remain same-origin only; no Trusted Types/nonces |
| CORS policy | Open (not configured) | Same-origin `/api/v1` via nginx; no CORS plugin. If API is ever served cross-origin, add an explicit allowlist — never wildcard with credentials |
| XSS sanitization for future rich HTML | Open | User content is plain text and React escapes today; no HTML sanitizer configured because no rich HTML exists; re-evaluate before adding it |
| CSRF/CSP/header E2E browser regression test | Open | Static + `app.inject()` + curl smoke only; no Playwright/Cypress in repo |

## 3. Authorization, privacy, input handling

| Item | Status | Evidence / notes |
|---|---|---|
| Roles derived server-side from `bw.right_volunteers` level != 0 joined to `bw.rights`; `ROLE_USER`, `ROLE_ADMIN_<RIGHT>`, `ROLE_ADMIN` | Done | `backend/src/auth/roles.ts`, `backend/src/auth/authRepository.ts`, `backend/tests/authRoles.test.ts` |
| `requireRole` any-of and denies empty role requirement list; `requireSelf` case-insensitive username self-check; both return 401/403 safely | Done | `backend/src/auth/middleware.ts`, `backend/tests/authRoles.test.ts`, `backend/tests/security.test.ts` |
| Forum moderation restricted to `ROLE_ADMIN_FORUMMODERATOR`/`ROLE_ADMIN_ADMIN`; generic `ROLE_ADMIN` from unrelated rights does not grant moderation | Done | `backend/src/search/forumsSearch.ts`, `backend/tests/security.test.ts`, `backend/tests/search-forums-activities-inbox.test.ts` |
| Self-only profile edit/account/preferences/password; owner-only notes; participant checks on comments/friendships; visitors self-only | Done | `backend/src/routes/memberProfile.ts`, `backend/src/routes/memberSocial.ts`, `backend/tests/member-profile.test.ts`, `backend/tests/member-social.test.ts`, `backend/tests/security.test.ts` |
| Public profile serializer hides email, birthdate, legal names, respects show/hide flags | Done | `backend/src/routes/memberProfile.ts` (`serializePublicProfile`), `backend/tests/member-profile.test.ts` |
| `getRoles` broad `ROLE_ADMIN` may be misused by future tools | Partial | Documented in `security/THREAT_MODEL.md`; future admin routes must require specific `ROLE_ADMIN_*` roles or scoped checks |
| Admin UI / moderation tools / ETL importer | Open | Not implemented; future scope requires server-side RBAC, audit logs, step-up, least privilege, input validation, dry-run/backups |
| SQL injection: parameterized `pg` queries, `SqlParams`, escaped LIKE patterns, strict Zod validation/allowlists, no SQL in routes | Done | `backend/src/repositories/**`, `backend/src/validation/**`, `backend/src/auth/authRepository.ts`, static check in `security/tests/security-audit.mjs`; no live-DB SQLi fuzz test |
| Input size/format limits: query string max lengths, strict schemas, pagination bounds, request body limits | Done | `backend/src/validation/**`, `backend/src/http/security.ts` (`BODY_LIMIT_BYTES`, default 1 MiB), `frontend/nginx.conf` (`client_max_body_size 1m`) |
| File uploads | Open (absent) | No upload endpoints/multipart parsing; design securely (type sniffing, limits, isolated storage, AV, no SVG/HTML) before adding |
| Outbound requests / SSRF | Open (absent) | No outbound HTTP calls; future email/geocoding/webhooks require allowlists, private-IP blocking, redirect/timeout limits and egress controls |

## 4. Errors, logging and PII

| Item | Status | Evidence / notes |
|---|---|---|
| Central error handler returns strict safe envelopes for 400/404/413/415/4xx and generic 500 `INTERNAL_ERROR` without stack/SQL/file paths | Done | `backend/src/app.ts`, `backend/tests/security.test.ts`, `backend/tests/errors.test.ts` |
| Malformed JSON returns 400 `MALFORMED_JSON`; oversized body 413; unsupported media type 415; unknown method/route safe 404 | Done | `backend/src/app.ts`, `backend/tests/security.test.ts`, `backend/tests/errors.test.ts` |
| Request logging disabled by default to avoid query-string/search PII | Done | `backend/src/app.ts` (`disableRequestLogging` default true) |
| Log redaction for `authorization`, `cookie`, `proxy-authorization`, `x-csrf-token`, `set-cookie`, password/current/token/registration_key/password_confirmation body fields | Done | `backend/src/http/security.ts` (`REQUEST_LOG_REDACT_PATHS`), `backend/src/server.ts`, tested in `backend/tests/security.test.ts` |
| Log retention/access control, centralized logging/SIEM, alerting, audit trail for security events | Open | Not implemented; no monitoring stack; operator must secure logs |
| PII classification/retention/export/delete workflows | Open | Product/legal decisions open; interim static legal copy; no retention jobs |
| IP hashing / login attempt logging | Open | `ipHash: null` on login; no audit table/rate-limit data in current flow |

## 5. Secrets, configuration, database

| Item | Status | Evidence / notes |
|---|---|---|
| No tracked `.env*` (except `.env.example`), certificates, private keys or high-confidence secret tokens | Done | `.gitignore`, `security/tests/security-audit.mjs`; audit scans tracked/non-ignored files |
| `.gitignore` covers `.env*`, `node_modules/`, `dist/`, coverage, logs, `security/certs/`, `*.pem`, `*.key`, `*.crt` | Done | `.gitignore` |
| `.env.example` documents security env vars and warns to change dev DB password; contains no real secrets | Done | `.env.example`; change `POSTGRES_PASSWORD` in production and alter/recreate role if volume exists |
| Backend reads configuration from environment only; validation errors do not echo unrelated secret env values | Done | `backend/src/config.ts`, `backend/src/auth/authConfig.ts`, `backend/src/http/security.ts`, `backend/tests/config.test.ts`, `backend/tests/authConfig.test.ts`, `backend/tests/security.test.ts` |
| Default development Postgres password must be changed in production | Open (operator action) | `docker-compose.yml` / `.env.example` use `bewelcome_dev_password` default; documented warning; not enforced automatically |
| Secret manager / encrypted secrets / rotation automation | Open | No Vault/SOPS/sealed secrets; Compose env values visible to Docker inspect; manual rotation |
| Database bound to loopback; named persistent volume | Done | `docker-compose.yml` (`127.0.0.1:55432:5432`, `bewelcome_db_data`) |
| DB least-privilege runtime role separate from migration/owner role | Open | Backend connects as `POSTGRES_USER` owner and runs migrations; production should split roles and grant only required DML |
| TLS to PostgreSQL (`sslmode`) | Open | Compose local network plain; production should require TLS and verify certificates |
| Automated backups, encryption at rest, PITR, restore drills | Open | Only named volume; no backup job or restore test; `./start.sh stop --volumes` deletes volume |
| DB audit logging / row-level security | Open | Not configured |

## 6. TLS, edge proxy and containers

| Item | Status | Evidence / notes |
|---|---|---|
| Production nginx TLS example: 80 ACME + redirect, TLS 1.2/1.3 only, strong ECDHE AEAD ciphers, session cache/timeout, tickets off, OCSP stapling | Done | `security/nginx/bewelcome-tls.conf`, `security/nginx/README.md`, static audit |
| HSTS, security headers and CSP at nginx; cert paths are placeholders (no real certs/keys committed) | Done | `security/nginx/bewelcome-tls.conf`, `security/nginx/bewelcome-tls-docker.conf` |
| Local HTTPS dev override and gitignored self-signed cert generator | Done | `security/docker-compose.tls.yml`, `security/scripts/generate-dev-cert.sh`, `security/nginx/README.md`, `security/certs/` in `.gitignore` |
| Default `./start.sh` local HTTP flow preserved | Done | `docker-compose.yml` frontend `127.0.0.1:5173:8080`, backend/db ports; startup smoke tested |
| Backend Dockerfile runs as non-root `node` with `NODE_ENV=production` | Done | `backend/Dockerfile` |
| Frontend Dockerfile runs unprivileged nginx on port 8080 | Done | `frontend/Dockerfile` (`nginxinc/nginx-unprivileged:1.27-alpine`); pull/build validation reported in PR |
| Compose: `no-new-privileges` on db/backend/frontend, `cap_drop: ALL` on backend/frontend, healthchecks, loopback ports, no privileged/host network | Done | `docker-compose.yml`, static audit |
| Containers read-only rootfs, tmpfs, resource limits (CPU/RAM/PID), seccomp/AppArmor custom profiles, userns | Open | Not configured in Compose (development defaults) |
| Images pinned by digest and signed/attested | Open | Tags only (`node:24-bookworm-slim`, `nginxinc/nginx-unprivileged:1.27-alpine`, `postgis/postgis:16-3.4`, `nginx:1.27-alpine` in TLS override) |
| WAF / DDoS protection / rate limiting at edge | Open | No WAF, CDN, `limit_req` or `limit_conn` configured in example nginx (operators should add them) |
| Certificate issuance/renewal automation | Open (operator) | ACME challenge location provided; renewal/certbot not automated here |
| HSTS preload submission | Open | Not submitted (only enable HSTS after HTTPS is stable) |

## 7. Dependencies, supply chain, testing and documentation

| Item | Status | Evidence / notes |
|---|---|---|
| Lockfiles committed and `npm ci` used in Docker builds | Done | `backend/package-lock.json`, `frontend/package-lock.json`, Dockerfiles |
| No unrequested SaaS/WAF/paid scanners or telemetry | Done | Repository dependencies limited to local npm packages |
| Automated dependency vulnerability scanning / SBOM / Dependabot / CI pipeline | Open | No `.github/workflows` or SCA tool in repo; run `npm audit` manually; add CI hardening when authorized |
| Dependency audit (`npm audit`) clean | Open | Not run/proven in this task; lockfile transitives may have advisories |
| Security tests in backend for headers, cache, errors, body limit, proxy trust, CSRF, RBAC/self, cookies, config/redaction | Done | `backend/tests/security.test.ts` (Vitest, `app.inject()` fakes; TDD red/green) |
| Static baseline audit script, nonzero exit on failure | Done | `security/tests/security-audit.mjs`; run `node security/tests/security-audit.mjs` |
| Docker Compose config validation (base + TLS override) | Done | `docker compose config`, `docker compose -f docker-compose.yml -f security/docker-compose.tls.yml config` (see PR validation) |
| Independent penetration test, fuzzing, DAST, live-DB security test, load test | Open | None performed; live PostgreSQL/V-01 and formal security review remain open |
| Security documentation: overview, threat model, checklist, reporting | Done | `security/README.md`, `security/THREAT_MODEL.md`, `security/CHECKLIST.md`, `security/nginx/README.md`, `SECURITY.md` |
| Monitored security reporting contact configured | Open | Placeholder only in `security/README.md` and `SECURITY.md`; configure before production |

## Open gaps summary (must be addressed before production)

1. **Rate limiting / brute-force protection / CAPTCHA** — absent; add
   backend throttling/lockout/audit and edge `limit_req`.
2. **OAuth / mobile token flows** — not issued.
3. **Email sending / outbox worker** — absent; outbox holds raw tokens.
4. **Default dev Postgres password** — must be changed in production; use a
   secret manager.
5. **DB least privilege / TLS / backups** — runtime owner role, no DB TLS, no
   backup or restore automation.
6. **WAF / DDoS / monitoring / centralized logs / alerting** — none configured.
7. **Supply chain / CI** — no automated audit/SBOM/image digest pinning/CI
   security checks.
8. **MFA / step-up / session management** — not implemented beyond current
   password check on password change.
9. **MFA-ready admin/ETL security** — future scope; no admin UI/ETL yet.
10. **Independent security review / penetration test** — not performed; no
    system can be guaranteed 100% secure.

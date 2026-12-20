# BeWelcome v2 — Threat Model

Status: Version 1 foundation (M7–M10 progress in the legacy analysis track;
this repository is the V1 foundation and is **not production-ready**).

This threat model is a working document for the current codebase. It lists
assets, actors, trust boundaries, threats with implemented mitigations, and
explicit residual risks. It is not a guarantee that the system is secure.

## Assets

- Member accounts, credentials (Argon2id password hashes and legacy SHA-1
  hashes pending rehash-on-login), emails, birthdates, legal names, addresses
  if imported later, preferences, private profile notes, friendships, visitor
  history and comments.
- Authentication material: session tokens, remember-me selector/validator
  pairs, CSRF tokens, signup confirmation keys, password-reset tokens, and the
  `bw.email_outbox` payloads that may contain one-time tokens before email
  delivery exists.
- Authorization data: `bw.rights`, `bw.right_volunteers`, derived roles
  (`ROLE_USER`, `ROLE_ADMIN_<RIGHT>`, `ROLE_ADMIN`) and ownership of member
  resources.
- Application integrity: backend/API source, frontend bundle, SQL migrations,
  database schema and data, Dockerfiles/Compose configuration, nginx configs.
- Operational secrets: `DATABASE_URL`/`POSTGRES_PASSWORD`, environment
  configuration, TLS private keys/certificates (not in repo).
- Availability of the API, database and frontend for legitimate members.

## Actors

- Anonymous internet visitor (can read public profiles, public content, health
  endpoint, submit signup/login/forgot/reset requests).
- Authenticated member (cookie session or opaque Bearer token; may read/write
  own data and permitted public/member content).
- Volunteer/admin with rights (derived `ROLE_ADMIN_*` roles; future admin tools
  and moderation).
- Malicious or compromised member attempting horizontal/vertical privilege
  escalation, CSRF, XSS, enumeration, spam or resource exhaustion.
- External attacker / bot (credential stuffing, brute force, DoS, secret
  scanning, dependency supply-chain attack).
- Operator/deployer (configures Compose, nginx, certificates, database,
  backups, secrets) — trusted but can misconfigure.
- Future components not yet present: email worker, ETL importer, admin UI,
  uploads, OAuth/mobile clients.

## Trust boundaries

1. **Browser ↔ nginx/frontend** (HTTP in local `./start.sh`; HTTPS expected in
   production via `security/nginx/bewelcome-tls.conf`). Browser-supplied
   headers, cookies, JSON bodies, URLs and paths are untrusted.
2. **nginx ↔ backend API** (`/api/` proxy to `backend:3000` or
   `127.0.0.1:3000`). Backend must not blindly trust `X-Forwarded-*` unless
   `TRUST_PROXY=true` is set behind a trusted proxy. In local Compose the
   backend is also bound to `127.0.0.1:3000`.
3. **Backend ↔ PostgreSQL** (`db:5432` in Compose, loopback `55432` on host).
   SQL and migration files cross this boundary; database errors must not cross
   back to clients.
4. **Container ↔ host/kernel**: Docker daemon, container privileges,
   capabilities, mounted volumes, network namespaces.
5. **Repository/build ↔ runtime**: source, lockfiles, base images, npm
   registry supply chain, build args/env and secrets.
6. **Future boundaries**: email outbox → SMTP provider, ETL legacy data →
   PostgreSQL, admin UI → privileged APIs, file uploads → storage.

## Threats and mitigations

| # | Threat | Mitigations implemented | Residual risk / open items |
|---|---|---|---|
| 1 | **Auth/session theft or fixation; remember-me theft** | Opaque random session tokens (256-bit class) stored only as SHA-256 hashes; server-side session records with expiry/revocation; remember-me selector + hashed validator rotated on use, logout revokes/clears; login rotates to a fresh session; cookies `HttpOnly`, configurable `SameSite=Lax/Strict`, `Secure` via `SESSION_COOKIE_SECURE` (default true under `NODE_ENV=production`, overridden false in local HTTP Compose), `__Host-` prefix validation; no session token in response bodies; no fallback to cookies when an `Authorization` header is present; disabled accounts rejected and sessions revoked | No session-binding to IP/user-agent fingerprint; no absolute/concurrent-session limits beyond TTLs; stolen cookie remains usable until expiry/revocation; `COOKIE_SECURE=false` is intentionally allowed for local HTTP and must be `true` in production; remember-me lifetime defaults to 1 year; no device/session management UI |
| 2 | **CSRF** | Session-bound CSRF token hashed in DB; `requireCsrf` enforced on cookie-authenticated unsafe methods (`POST`/`PUT`/`PATCH`/`DELETE`) via `X-CSRF-Token`; Bearer auth does not use cookies ambiently and skips CSRF; `SameSite=Lax` default; invalid/missing token returns `403 CSRF_TOKEN_INVALID`; tests cover missing/wrong token and Bearer bypass | Remember-only logout is allowed without a session CSRF token (only revokes the remember token, no rotation/session creation); `SameSite=None` is not supported; future state-changing GET endpoints must not be added; CSRF token is returned in JSON for the SPA and must stay out of logs (redaction configured) |
| 3 | **Password attacks / credential stuffing; password-reset token abuse; enumeration** | Argon2id via Node `node:crypto` (default m=19456 KiB, t=2, p=1, 16-byte random salt), `timingSafeEqual`; legacy SHA-1 BeWelcome hashes verified read-only and rehashed to Argon2id on login; generic `401` for wrong password/unknown user and dummy Argon2 verify to reduce timing/account enumeration; identical generic forgot-password response; reset tokens random, hashed (SHA-256) in DB, single-use, expiring (default 2 days), new request invalidates previous, reset revokes sessions/remember tokens; strict Zod password validation | **No rate limiting/lockout/CAPTCHA** — online guessing and Argon2 CPU/memory exhaustion are possible; password policy strength beyond schema limits is not enforceable server-side beyond length checks; legacy SHA-1 verification remains for un-migrated accounts; outbox stores raw reset/confirmation tokens for the future mail worker; no breached-password check |
| 4 | **Privilege escalation / broken access control (RBAC, IDOR)** | Roles derived server-side from `bw.right_volunteers` (level != 0 joined to `bw.rights`) into `ROLE_ADMIN_<RIGHT>` plus `ROLE_ADMIN`; `requireRole` is any-of and denies empty requirement lists; `requireSelf('username')` guards own profile/account/preferences/password; notes are owner-scoped in queries and handlers; comments/friendships check author/participant/target relationships; visitors self-only; forum moderation checks only `ROLE_ADMIN_FORUMMODERATOR` / `ROLE_ADMIN_ADMIN` (generic `ROLE_ADMIN` from unrelated rights does not grant it); public profile serializer drops sensitive fields; `canViewMemberPreview` checks roles/status | No admin UI/moderation tools or ETL yet; role checks are hand-written per route — new routes must add guards and tests; `ROLE_ADMIN` is broad (any volunteer right derives it) and must not be used as a proxy for specific tool roles; no centralized audit log of privilege changes; no MFA/step-up except current-password verification for password change; user IDs/ownership checks must be re-reviewed for every new feature; live DB membership/right joins not security-tested here |
| 5 | **Member privacy / field hiding failures** | `serializePublicProfile` never returns email, address, birthdate, legal/birth names, and respects `show_name/show_age/show_gender` + `hide_attribute` bits (NAME_HIDDEN bit 1, etc.); public display-name fallback; account/preferences/notes/friendships/visitors handlers enforce auth/self/participant rules; comment visibility and author-status filtering; tests assert email/birthdate absence and flag hiding | Privacy retention/export/delete workflows are open product decisions; imported legacy data may include addresses/PII not yet modeled; search/member preview APIs must continue to respect privacy flags; no field-level access audit logging; no data encryption at rest/column-level encryption configured |
| 6 | **SQL injection** | `pg` parameterized queries with `$1..$n` positional parameters and `SqlParams`; `escapeLikePattern` for LIKE/ILIKE wildcards; no string-concatenated user values; dynamic fragments are internal constants or validated identifiers; Zod strict schemas and allowlists (enum/order/direction/distance/gender/age/items) in validation; repositories own SQL and route files execute no SQL | Static audit only; no automated SQLi fuzzing or query-shape tests against live PostgreSQL for every new query; future query builders must keep parameterizing even for `ORDER BY`/interval/array values; migrations are trusted code with DB owner privileges; live `V-01` database gate remains open in the wider project |
| 7 | **XSS / content injection / clickjacking** | React escapes rendered text; frontend served with CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`; API responses use `default-src 'none'`; `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`; nginx `server_tokens off`; Bearer/session tokens not exposed in HTML | `style-src 'unsafe-inline'` is required for React inline styles and weakens style isolation; no Trusted Types or strict-dynamic/nonces; no sanitizer configured for future rich user HTML (comments/profiles are plain text today and must remain escaped); no browser E2E security test; CSP depends on deployment using the provided nginx configs; external content/inline scripts would break or require review |
| 8 | **File uploads** | None implemented: no upload endpoints, no multipart parser, no user files, JSON body limit 1 MiB. | Absent feature, not a solved risk: if photos/media are added, require MIME/magic-byte validation, size/count limits, random storage names outside webroot, image re-encoding/AV scanning, access control, and CSP-safe serving (no user-controlled HTML/SVG) |
| 9 | **SSRF / outbound requests** | No outbound HTTP client or user-controlled URL fetching in backend; backend talks only to PostgreSQL via `DATABASE_URL`; frontend API base is same-origin `/api/v1` by default; no CORS plugin (same-origin via nginx). | Absent feature, not a solved risk: future email worker, geocoding, link previews, image fetching or webhooks must enforce URL allowlists/schemes, block metadata/private IPs, cap redirects/timeouts and use egress controls; if API is exposed cross-origin, add an explicit CORS allowlist instead of wildcard |
| 10 | **HTTP headers / TLS / proxy misconfiguration** | Backend `onSend` hook adds hardened headers to all responses including errors/404, removes `X-Powered-By` defensively, `Cache-Control: no-store` on all `/api/v1/` responses, HSTS only when `ENABLE_HSTS=true`; `BODY_LIMIT_BYTES` and `TRUST_PROXY` configurable (trust proxy false by default); `frontend/nginx.conf` hardened headers/CSP/limits/unprivileged port; production TLS example with 80→443 redirect, HSTS, TLS 1.2/1.3 only, ECDHE AEAD ciphers, session cache/timeout, tickets off, OCSP stapling, hidden upstream headers; local `./start.sh` remains HTTP with `Secure=false` explicitly | Deployment can override configs or terminate TLS elsewhere; HSTS must only be enabled behind verified HTTPS; no HSTS preload submission; local HTTP has no TLS by design; certificate issuance/renewal and OCSP resolver are operators' responsibility; base frontend nginx has no TLS (TLS example separate); duplicate-header regressions possible if configs are edited without tests |
| 11 | **Docker / container privilege escalation** | Backend runtime `USER node`, `NODE_ENV=production`; frontend `nginxinc/nginx-unprivileged:1.27-alpine` (uid 101, internal port 8080); all Compose services `security_opt: no-new-privileges:true`; backend/frontend `cap_drop: ALL`; all published ports bound `127.0.0.1`; healthchecks; `.dockerignore` excludes `.env`, tests, `.git`, node_modules; DB keeps entrypoint capabilities needed to chown/drop to postgres but has no-new-privileges | Containers are not read-only-rootfs with tmpfs, no explicit seccomp/AppArmor profiles beyond Docker defaults, no user-namespace remapping, no memory/CPU/PID limits; images referenced by tags not digests; DB container starts as root in entrypoint then drops to postgres; Docker socket/daemon compromise is out of scope; Compose is development-oriented |
| 12 | **Secrets / configuration leakage** | No secrets or certificates committed (audit checks tracked `.env*` except `.env.example`, key extensions, private key blocks, common token formats); `.env`/`.env.*` ignored; `.env.example` contains only development placeholders with change warnings; backend reads env only (no `.env` loader); config validation errors avoid echoing unrelated env values; request logging disabled by default and redacts `authorization`, `cookie`, `x-csrf-token`, `proxy-authorization`, `set-cookie` and password/token/registration body fields; `.dockerignore` excludes `.env*` | No secret manager/Vault/SOPS/sealed secrets; Compose environment values (including DB password/`DATABASE_URL`) are visible to Docker inspect/process env; **development default PostgreSQL password must be changed in production** (and existing volume role updated/recreated); rotating DB password is manual; logs/backups CI artifacts need secret hygiene; error logs may still contain sensitive operational detail server-side |
| 13 | **Database least privilege / backups** | DB bound to `127.0.0.1:55432`; named volume `bewelcome_db_data`; container healthcheck; migrations are fixed SQL files with checksums/advisory lock; backend SQL parameterized; DB password supplied via env with dev default warning | Runtime backend uses the DB owner/`POSTGRES_USER` role and executes migrations, so it has DDL/owner privileges — not least privilege; no separate migration vs runtime role; no TLS (`sslmode`) configured to DB in Compose; no backup automation, encryption, PITR or restore tests; volume deletion `./start.sh stop --volumes` is destructive by design; no row-level security; no DB audit logging |
| 14 | **Rate limiting / brute force / abuse** | Argon2 cost + generic error responses raise cost and reduce enumeration; request body limits on backend/nginx; pagination/query length validation; `SameSite` cookies. | **No rate limiting, account lockout, CAPTCHA, IP reputation or anomaly detection** in backend or example nginx; login/signup/forgot/reset/comments/notes/friendships can be spammed; Argon2 memory per request enables CPU/RAM DoS; no `limit_req`/`limit_conn` configured (operators should add at the edge); no alerting; `ipHash` is `null` on login (no IP throttling data) |
| 15 | **Logging / PII** | Request logging disabled by default (`disableRequestLogging: true`) to avoid query-string/search PII; logger redaction list for auth headers, cookies, CSRF, set-cookie and password/token body fields; errors logged server-side with generic client response; audit script checks redaction paths | No log retention/access-control policy, no centralized/immutable logging, no PII classification for future logs; server-side error logs may include stack traces (acceptable for operators, must be protected); user-agent truncated to 512 chars and may be stored; no login auditing/alerting; logger disabled in tests does not validate runtime Pino output end-to-end |
| 16 | **Dependency / supply chain** | Small runtime dependency set (Fastify, `pg`, Zod; React/TanStack/Vite on frontend), `package-lock.json` committed, `npm ci` in Dockerfiles, `.dockerignore` excludes local node_modules/dist, no `postinstall` third-party scripts added, no SaaS/telemetry | No automated `npm audit`/`pip`-equivalent/SBOM/SCA in repo, no Dependabot/Renovate config, no CI workflow in repo, base images not pinned by digest, no image signing/attestation/provenance, build pulls from Docker Hub/npm at build time; lockfile transitives can have latent CVEs; operator must run audits/updates |
| 17 | **DoS / resource exhaustion** | Fastify `bodyLimit` default 1 MiB (configurable 256 B..10 MiB via `BODY_LIMIT_BYTES`); nginx `client_max_body_size 1m` and client/proxy timeouts; query/pagination validation limits; no file uploads; DB pool configured (see `backend/src/db/pool.ts`) | No request-rate/connection limits, no global request timeout in Fastify config, no CDN/WAF/DDoS protection, no memory/CPU/PID limits on containers; expensive search/DB queries and Argon2 can exhaust resources; huge header count/length relies on server defaults; no load testing |
| 18 | **Error leakage / information disclosure** | Central Fastify error handler maps malformed JSON (400), validation (422), 404, 413, 415, generic 4xx and 500 to strict `{ errors: [...] }` envelopes; 500 logs server-side and returns generic message, never stack/SQL/file paths; `setNotFoundHandler` returns generic 404; tests assert no `FST_ERR`, stack, SQL, paths; nginx `server_tokens off`; audit checks handler | New routes/handlers could send raw errors or extra detail; Fastify 5xx errors thrown before handler in unusual plugin paths rely on handler; debug logs/profiling could expose internals if enabled; live server diagnostics/reason phrases not tested against production logger output |
| 19 | **Admin / ETL / future scope** | No admin UI, moderation tools, ETL importer, bulk operations, OAuth/mobile token flows or file uploads currently exist; role guard primitives are present; forum moderation role scoping tested; member preview has role checks | Future admin/ETL features are high-risk: require server-side RBAC per action, separate admin surface/network, MFA/SSO/step-up, audit trails, dry-run/rollback for imports, least-privilege DB roles, PII minimization and retention, validation of legacy data, rate limits, CSRF protections, tests. Legacy SHA-1 hashes and imported PII/spam must be handled carefully; no legacy import authorization exists here |

## Additional notes

- **Transport in local development**: `./start.sh` serves plain HTTP on
  `127.0.0.1` and sets `SESSION_COOKIE_SECURE=false` deliberately so the local
  flow works. Do not expose it to a network and do not reuse that setting in
  production.
- **No 100% guarantee**: the controls above are a baseline. Misconfiguration,
  unknown vulnerabilities in dependencies, unhandled business-logic abuse,
  operational failures (lost backups, leaked logs, weak operator secrets) and
  future features can defeat them.

## Residual risk register

| Risk | Severity | Status | Follow-up |
|---|---|---|---|
| No login/signup/reset rate limiting or CAPTCHA; Argon2 DoS | High | Open | Add backend rate limiting/lockout/audit + edge `limit_req`, CAPTCHA for signup/reset, capacity limits |
| No email worker; raw tokens in `bw.email_outbox` | Medium | Open | Build mail worker with token expiry/single-use, restrict outbox access, purge sent/expired payloads |
| Default dev Postgres password; runtime DB owner role | High in production | Open | Force override, secret manager, separate migration vs runtime role, DB TLS, backups/PITR |
| No backups/monitoring/centralized logging/alerting | High | Open | Operational runbooks and automated encrypted backups with restore tests |
| No WAF/DDoS protection/container resource limits | Medium | Open | Edge rate/connection limits, CDN/WAF if needed, Compose resource limits |
| Base/dev images not digest-pinned; no SCA/SBOM/CI yet | Medium | Open | Add CI checks, dependency scanning, image digest pinning and signing |
| Legacy SHA-1 hash verification until rehash; no MFA | Medium | Partial | Rehash on login (done), track migration coverage, plan MFA/step-up |
| CSP allows `style-src 'unsafe-inline'`; no E2E browser header check | Low–Medium | Partial | Consider CSS refactor/nonces, add E2E header regression test |
| Docker compose dev hardening (non-read-only FS, DB root entrypoint) | Medium | Partial | Production orchestrator hardening: read-only rootfs, tmpfs, seccomp, userns, pin digests |
| No independent penetration test / fuzzing / live SQLi test | Medium | Open | Commission independent review before production |
| Admin UI / ETL / uploads / OAuth future scope | High when added | Open | Threat-model and implement with RBAC, audit, validation, least privilege |

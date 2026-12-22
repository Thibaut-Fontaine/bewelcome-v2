# BeWelcome v2 — Security Architecture

Status: Version 1 foundation (not production-ready). This is the main,
authoritative end-to-end security map for the repository. It shows how the
browser, nginx/TLS edge, React SPA, Fastify API, auth pipeline, PostgreSQL/PostGIS
data zone, Docker runtime and assurance layer fit together, and where known
gaps remain.

**No system can be guaranteed 100% secure.** This document is a baseline map of
implemented controls and residual risk, not a security certification or a
substitute for an independent review.

## Legend

- **`[ENFORCED]`** — implemented in the current code, configuration or tests
  (with the relevant evidence referenced below). A control marked enforced can
  still be misconfigured in deployment.
- **`[OPEN]`** — not implemented, only partially covered, or an operational /
  future-scope risk. See the open-gaps table below.
- **`==== TRUST BOUNDARY ...`** — a boundary where data, headers, credentials
  or queries cross between components with different trust levels. Inputs are
  untrusted until parsed, validated, authorized and safely serialized on the
  server.
- **Arrows (`|`, `v`, `^`, `->`)** — request/response direction, pipeline order
  or a sub-flow reusing the same request path.

## End-to-end security map

The single schema below is the authoritative security map of the whole project.
Read it top-to-bottom for a request and left-to-right within each box; stages
1–10 are explained in the next section, and stage 11 contains the integrated
auth sub-flows.

```text
+----------------------------------------------------------------------------------------------------------------+
| BEWELCOME v2 -- END-TO-END SECURITY ARCHITECTURE MAP (Version 1 foundation; not production-ready)              |
| Legend: [ENFORCED] implemented in code/config/tests; [OPEN] known gap/residual risk; ==== trust boundary.      |
| No system can be guaranteed 100% secure. This map describes the current repository, not a certification.       |
+----------------------------------------------------------------------------------------------------------------+
                        (HTTPS in production; local ./start.sh is HTTP on 127.0.0.1 only)
                                                        |
                                                        v
+----------------------------------------------------------------------------------------------------------------+
| 1. UNTRUSTED ACTORS / EXTERNAL ZONE                                                                            |
| anonymous visitor | authenticated member | volunteer/admin | malicious or compromised member | attacker/bot    |
| Untrusted input: URLs, query strings, JSON bodies, headers, cookies (bw_session, bw_remember), Bearer token,   |
| X-CSRF-Token. Trusted only after server-side validation, hashing, authorization and safe serialization.        |
| [OPEN] no MFA/step-up for all sensitive actions; no OAuth/mobile issuance; no rate limiting/lockout/CAPTCHA    |
+----------------------------------------------------------------------------------------------------------------+
                                                        |
                                                        v
============================== TRUST BOUNDARY 1: BROWSER/INTERNET <-> NGINX EDGE ============================
                                                        v
+----------------------------------------------------------------------------------------------------------------+
| 2. NGINX EDGE / TLS TERMINATION (prod example security/nginx/bewelcome-tls.conf; local frontend/nginx.conf)    |
| [ENFORCED] TLSv1.2 + TLSv1.3 only; ECDHE AEAD ciphers; session cache; tickets off; OCSP; 80->443 + ACME        |
| [ENFORCED] HSTS 1y includeSubDomains; nosniff; X-Frame-Options DENY; Referrer-Policy; Permissions-Policy; CSP  |
|             SPA: script-src self, frame-ancestors none; /api/: default-src none; assets immutable              |
| [ENFORCED] server_tokens off; client_max_body_size 1m; client/proxy timeouts; hide upstream Server/X-Powered   |
| [ENFORCED] /api/ -> backend 127.0.0.1:3000 or backend:3000 (X-Forwarded-*); static SPA + /assets/              |
| [OPEN] CSP style-src unsafe-inline (React inline styles); no Trusted Types/nonces; no WAF/DDoS; no limit_req/  |
|        limit_conn; no browser/E2E security header test; local HTTP has no TLS by design                        |
+----------------------------------------------------------------------------------------------------------------+
      | static SPA / + /assets/                                ^ API /api/v1 (same-origin fetch)
      v                                                        |
      (React executes in browser; API calls re-enter nginx /api/ proxy)
+----------------------------------------------------------------------------------------------------------------+
| 3. REACT APP (browser runtime; served as static SPA)                                                           |
| [ENFORCED] React escapes rendered plain text (no rich HTML/sanitizer needed because none exists yet);          |
|             no tokens/passwords/secrets in HTML or localStorage; CSRF token cached in JS memory only;          |
|             fetch credentials:include; API_BASE_URL defaults to same-origin /api/v1; X-CSRF-Token on unsafe    |
|             mutations; logout/401/password reset clear CSRF cache and user query caches                        |
| [ENFORCED] RequireAuth guards /search/locations, /wiki/search and own-member pages -> /login?returnTo=...;     |
|             sanitizeReturnTo accepts same-origin relative paths only, rejects //, \, control chars, auth loops |
| [OPEN] no browser E2E security regression suite; CSP inline-style relaxation above applies to this bundle      |
+----------------------------------------------------------------------------------------------------------------+
                            browser API call /api/v1 re-enters nginx edge /api/ proxy
                                                        |
                                                        v
========================== TRUST BOUNDARY 2: EDGE <-> BACKEND API (Fastify) =============================
                        API request enters /api/: trusted proxy only when TRUST_PROXY=true
                                                        |
                                                        v
+----------------------------------------------------------------------------------------------------------------+
| 4. FASTIFY REQUEST HARDENING [ENFORCED] (all routes, errors and 404; backend/src/app.ts, http/security.ts)     |
| bodyLimit 1 MiB default (BODY_LIMIT_BYTES 256 B..10 MiB) | trustProxy=false default | onSend headers on every  |
| response: nosniff, DENY, strict-origin-when-cross-origin, Permissions-Policy, API CSP default-src none,        |
| X-Powered-By removed, Cache-Control:no-store on /api/v1/, HSTS only if ENABLE_HSTS=true                        |
| safe error envelopes: 400 MALFORMED_JSON, 404, 413, 415, generic 4xx, 500 INTERNAL_ERROR; never stack/SQL/     |
| paths | request logging disabled by default; logger redacts authorization/cookie/proxy-auth/X-CSRF-Token/      |
| Set-Cookie and password,current,token,registration_key,password_confirmation body fields                       |
| [OPEN] no global request timeout; error logs may hold operational detail; no log retention/SIEM/alerting       |
+----------------------------------------------------------------------------------------------------------------+
                                                        |
                                                        v
+----------------------------------------------------------------------------------------------------------------+
| 5. AUTHENTICATION / AUTHORIZATION PIPELINE (preHandler chain + repositories; backend/src/auth/*, routes/*)     |
|                                                                                                                |
| STAGE 1 -- CREDENTIAL SOURCE [ENFORCED] (middleware.ts resolveRequestAuth)                                     |
|  (1a) Authorization: Bearer <opaque> present -> regex parse; NEVER falls back to cookies if header present     |
|  (1b) else session cookie bw_session (or __Host-bw_session) -> resolveSession                                  |
|  (1c) else remember cookie bw_remember=selector.validator -> rotate/create session or validate_only (logout)   |
|  Cookie attributes: HttpOnly; SameSite=Lax (Strict optional); Secure via SESSION_COOKIE_SECURE (default true   |
|  under NODE_ENV=production, local Compose false, TLS override true); __Host- prefix requires Secure; Path=/    |
|                                                                                                                |
| STAGE 2 -- HASHED TOKEN LOOKUP / EXPIRY / REVOCATION / STATUS [ENFORCED] (service/tokens/authRepository)       |
|  session: raw token max 256 -> SHA-256 hex -> SELECT bw.auth_sessions token_hash; reject absent, revoked,      |
|  expired (auto-revoke), or member status outside ALLOWED_LOGIN_STATUSES (Active, OutOfRemind, Activated,       |
|  MailConfirmed, MailToConfirm -> otherwise revoke); touch last_seen_at; load volunteer rights -> derive roles  |
|  remember: parse selector.validator (max 256) -> lookup bw.remember_me_tokens by selector -> reject revoked/   |
|  expired -> constant-time SHA-256 validator match -> allowed status -> rights; rotate selector + validator     |
|  on use and issue fresh session+CSRF; session tokens, CSRF tokens, validators, reset/registration keys hashed  |
| [OPEN] no session-binding/device UI/absolute-concurrent caps; 1-year default remember TTL; password change     |
|  leaves sessions active; login ipHash is null; no audit trail of auth events; no MFA/step-up                   |
|                                                                                                                |
| STAGE 3 -- CSRF GATE [ENFORCED] (requireCsrf; unsafe = POST/PUT/PATCH/DELETE)                                  |
|  requires request.auth -> cookie auth only -> X-CSRF-Token SHA-256 constant-time compare to session            |
|  csrf_token_hash; missing/wrong -> 403 CSRF_TOKEN_INVALID; Bearer skips CSRF (no ambient cookie);              |
|  logout remember-only context allowed without session CSRF (validate_only, no auth side effects)               |
|                                                                                                                |
| STAGE 4 -- ROLES / RBAC + SELF-OWNERSHIP GUARDS [ENFORCED] (roles.ts, middleware.ts, routes/*)                 |
|  roles derived server-side: ROLE_USER; each volunteer right (level != 0) -> ROLE_ADMIN_<RIGHT> and ROLE_ADMIN  |
|  requireRole(any-of; empty list denies) primitive; forum moderation checks only ROLE_ADMIN_FORUMMODERATOR /    |
|  ROLE_ADMIN_ADMIN (broad ROLE_ADMIN does not grant); requireSelf compares :username case-insensitively         |
|  route guards: requireAuth/requireCsrf/requireSelf for profile/account/preferences/password/notes/visitors;    |
|  participant/owner rules in handlers+SQL for friendships/comments/notes/visitors; forum visibility filters;    |
|  member preview role/status checks; public profile serializer applies privacy flags                            |
| [OPEN] checks are hand-written per route; no admin UI/ETL yet; no centralized privilege audit;                 |
|  no uploads/outbound HTTP/CORS plugin today (future features need their own threat model and guards)           |
|                                                                                                                |
| STAGE 5 -- VALIDATION [ENFORCED] (backend/src/validation/*, search/validation.ts)                              |
|  strict Zod schemas (unknown fields rejected), enum/order/direction/allowlists, query/path/password/username/  |
|  email bounds, pagination caps; failures -> 422 VALIDATION_FAILED safe envelopes                               |
+----------------------------------------------------------------------------------------------------------------+
                                                        |
                                                        v
+----------------------------------------------------------------------------------------------------------------+
| 6. HANDLERS + REPOSITORIES + SQL [ENFORCED] (routes execute no SQL; repositories own queries)                  |
| [ENFORCED] pg positional parameters via SqlParams ($1..$n); escapeLikePattern for LIKE/ILIKE; dynamic SQL      |
|             fragments are internal constants or validated allowlists; no user value concatenated into SQL      |
| [ENFORCED] privacy output: serializePublicProfile omits email, address, birthdate, legal names and birth       |
|             parts; respects show_name/show_age/show_gender + hide_attribute bits (NAME_HIDDEN bit 1);          |
|             display_name = short_name -> visible trimmed name -> username; account/email self-only;            |
|             comments visibility/author-status filtered; user content remains plain text                        |
| [OPEN] no automated SQLi fuzzing/live-DB query-shape security test; no field-level PII access audit log        |
+----------------------------------------------------------------------------------------------------------------+
                                                        |
                                                        v
=================== TRUST BOUNDARY 3: BACKEND (Fastify) <-> POSTGRESQL/POSTGIS ====================
                                db:5432 in Compose; host port 127.0.0.1:55432 only
                                                        |
                                                        v
+----------------------------------------------------------------------------------------------------------------+
| 7. POSTGRESQL 16 + POSTGIS DATA ZONE [ENFORCED schema / OPEN production hardening] (migrations 0001 + 0002)    |
| [ENFORCED] token hashes stored: bw.auth_sessions(token_hash, csrf_token_hash, expires_at, revoked_at),         |
| bw.remember_me_tokens(selector lookup, validator_hash, expires_at, revoked_at),                                |
|             bw.password_resets(token_hash, expires_at, used_at); bw.members.registration_key hashed +          |
| cleared on confirm; password reset revokes all sessions + remember tokens; logout revokes both                 |
| [ENFORCED] password storage: Argon2id (m=19456 KiB, t=2, p=1, 16-byte salt, timing-safe compare); legacy       |
|             BeWelcome SHA-1 verified read-only and rehashed on successful login; dummy verify unknown user;    |
|             generic login/forgot responses; reset token single-use, expiring (default 2 days), prior reset     |
|             invalidated; password change verifies current password (step-up)                                   |
| [ENFORCED] migrations: ordered SQL, SHA-256 checksums in bw_meta.schema_migrations, advisory lock, per-file    |
|             transaction/rollback, idempotent re-run; trusted migrations are code reviewed before deploy        |
| [OPEN] runtime uses DB owner/POSTGRES_USER role and runs migrations (DDL rights at runtime; no separate        |
|        least-privilege runtime role); no DB TLS/sslmode configured; default dev PostgreSQL password must be    |
|        changed in production; no automated backups/encryption/PITR/restore drills; no RLS/DB audit logging     |
| [OPEN] bw.email_outbox stores RAW signup-confirmation and password-reset tokens in payload JSON; no mail       |
|        worker/sender exists yet; outbox must be restricted, expired and purged before delivery is wired        |
+----------------------------------------------------------------------------------------------------------------+
                                                        |
                                                        v
+----------------------------------------------------------------------------------------------------------------+
| 8. RESPONSE PATH [ENFORCED]                                                                                    |
| handler -> success { data, meta } or error { errors:[{ code, message, field? }] } -> onSend security headers   |
| + Cache-Control:no-store on /api/v1/ -> nginx hides upstream headers and emits one consistent header set ->    |
| React renders plain text, maps errors to safe field/form messages; raw session/Bearer tokens are never in      |
| response bodies; CSRF token is only returned by login/signup/GET auth/csrf JSON; cookies set by auth routes    |
+----------------------------------------------------------------------------------------------------------------+

==================== CROSS-CUTTING: RUNTIME + ASSURANCE (protects/verifies every layer above) ====================
+----------------------------------------------------------------------------------------------------------------+
| 9. DOCKER / COMPOSE RUNTIME ENVELOPE [ENFORCED baseline / OPEN production hardening]                           |
| [ENFORCED] db postgis/postgis:16-3.4: no-new-privileges, healthcheck, 127.0.0.1:55432:5432, named volume;      |
|             entrypoint starts as root then drops to postgres (capabilities not dropped for db service)         |
| [ENFORCED] backend node:24-bookworm-slim: USER node, NODE_ENV=production, cap_drop ALL, no-new-privileges,     |
|             healthcheck, 127.0.0.1:3000; frontend nginx-unprivileged:1.27-alpine (uid 101, :8080):             |
|             cap_drop ALL, no-new-privileges, healthcheck, 127.0.0.1:5173; TLS override tls service             |
|             nginx:1.27-alpine: no-new-privileges, 127.0.0.1:9443, read-only config/cert mounts                 |
| [OPEN] no read-only rootfs/tmpfs, CPU/RAM/PID limits, custom seccomp/AppArmor/userns, or digest-pinned/        |
|        signed images; Compose is development-oriented; Docker daemon/socket compromise is out of scope         |
+----------------------------------------------------------------------------------------------------------------+

======================== TRUST BOUNDARY 4: CONTAINERS <-> HOST / KERNEL ===========================
====================== TRUST BOUNDARY 5: REPOSITORY / BUILD <-> RUNTIME (npm + images) =====================
+----------------------------------------------------------------------------------------------------------------+
| 10. ASSURANCE LAYER [ENFORCED docs/static checks/tests; OPEN independent assurance]                            |
| [ENFORCED] docs: security/ARCHITECTURE.md (this map), security/README.md, THREAT_MODEL.md, CHECKLIST.md,       |
|             nginx/README.md, SECURITY.md; configs: nginx prod + dev TLS, TLS Compose override;                 |
|             static audit security/tests/security-audit.mjs: 15/15 checks PASS (tracked env/cert/key/token      |
|             scan, ignore rules, non-root, Compose hardening, headers, errors/redaction, cookies, CSRF, RBAC,   |
|             SQL parameterization, nginx/TLS, docs); backend/tests/security.test.ts: 15 test cases covering     |
|             headers, no-store, safe errors/limits, trust proxy, CSRF/Bearer, self/owner/RBAC, cookies,         |
|             config/redaction; auth/member/frontend tests cover reset, remember, guards and returnTo            |
| [ENFORCED] no secrets/certificates tracked; .env/.env.* (except .env.example), keys/certs, security/certs/     |
|             gitignored; .dockerignore excludes env/tests/.git/node_modules; env-only config (no .env loader)   |
| [OPEN] no independent penetration test, DAST/fuzzing, live-DB SQLi security test, load test or browser E2E     |
|        header regression; no CI, automated npm audit/SCA, SBOM, dependency scanning or image signing;          |
|        no monitored security contact (placeholder only); no secret manager/Vault/SOPS; no security             |
|        certification. This baseline reduces risk but cannot prove security or guarantee 100% protection.       |
+----------------------------------------------------------------------------------------------------------------+

+----------------------------------------------------------------------------------------------------------------+
| 11. AUTH SUB-FLOWS (all reuse pipeline stages above; arrows show the same request path, not bypasses)          |
|                                                                                                                |
| LOGIN      POST /api/v1/auth/login -> STAGE 5 Zod -> Argon2id verify (dummy verify unknown user; generic 401)  |
|            -> allowed status? -> legacy SHA-1 rehash if needed -> STAGE 1/2 create fresh session + CSRF        |
|            (+ optional remember selector/validator) -> Set-Cookie bw_session (+ bw_remember) -> JSON session   |
|            + csrf_token. [OPEN] no rate limit/lockout/CAPTCHA; ip_hash null; Argon2 CPU/RAM DoS possible       |
|                                                                                                                |
| SIGNUP     POST /api/v1/auth/signup -> STAGE 5 Zod strict -> Argon2id hash -> transaction: bw.members          |
|            status MailToConfirm + hashed registration key, bw.email_outbox raw key -> auto-login session/CSRF  |
|            cookie -> pending-confirmation UI. Confirm: POST /auth/signup/confirm/:username/:key -> hash        |
|            compare -> status update + key NULL (single-use). [OPEN] no mail worker sends outbox raw token      |
|                                                                                                                |
| LOGOUT     POST /api/v1/auth/logout -> STAGE 1 rememberMe=validate_only -> STAGE 3 allowRememberOnly ->        |
|            require session/Bearer/remember-only -> revoke bw.auth_sessions + bw.remember_me_tokens(selector)   |
|            -> clear bw_session + bw_remember cookies. Remember-only logout skips session CSRF (documented)     |
|                                                                                                                |
| REMEMBER   request without valid session + bw_remember -> STAGE 1/2 lookup selector, check revoked/expiry,     |
|            constant-time validator hash, member status -> rotate selector/validator + create fresh session/    |
|            CSRF -> Set-Cookie new session + remember. Login rotates session; logout revokes remember token     |
|                                                                                                                |
| PASSWORD   forgot: POST /auth/password/forgot -> generic 200 known/unknown -> hash token, expires (2 days),    |
| RESET      invalidate prior unused resets + tx outbox raw token [OPEN mail]; reset: POST /auth/password/       |
|            reset/:username/:token -> STAGE 5 Zod -> Argon2id new hash -> tx consume single-use token, update   |
|            password, revoke ALL sessions + remember tokens -> clear cookies. [OPEN] no rate limit/CAPTCHA      |
|                                                                                                                |
| PASSWORD   change: PATCH /members/:username/password -> requireAuth + STAGE 3 CSRF + requireSelf -> verify     |
| CHANGE     current password (step-up) -> Argon2id hash update. [OPEN] existing sessions deliberately kept      |
|                                                                                                                |
| PUBLIC     signup/login/forgot/reset are CSRF-exempt because no ambient session is required; they still pass   |
| AUTH       STAGE 5 validation, safe errors, hashing and response serialization. Signup/login/forgot/reset      |
|            have NO rate limiting/lockout/CAPTCHA (see table below)                                             |
+----------------------------------------------------------------------------------------------------------------+
```

## How to read the pipeline

1. **External actors and untrusted input.** Anonymous visitors, authenticated
   members, volunteers/admins and attackers all enter through the same public
   surface. Cookies (`bw_session`, `bw_remember`), `Authorization`,
   `X-CSRF-Token`, URLs, query strings and JSON bodies are untrusted. There is
   no MFA/step-up gate for all sensitive actions, no rate limiting/lockout/
   CAPTCHA and no OAuth/mobile token issuance yet.
2. **Nginx edge and TLS.** The production example
   [`nginx/bewelcome-tls.conf`](nginx/bewelcome-tls.conf) provides port 80 ACME
   + redirect, TLS 1.2/1.3 with ECDHE AEAD ciphers, HSTS, CSP/browser headers,
   `server_tokens off`, 1 MiB body limit, timeouts, upstream header hiding and
   `/api/` proxying. The local stack uses
   [`frontend/nginx.conf`](../frontend/nginx.conf) over HTTP on localhost; the
   optional TLS override ([`docker-compose.tls.yml`](docker-compose.tls.yml))
   enables HTTPS, `Secure` cookies, HSTS and `TRUST_PROXY` for development.
   CSP still permits `style-src 'unsafe-inline'`; there is no WAF/DDoS or
   `limit_req`/`limit_conn` configuration.
3. **React SPA.** Static assets are served by nginx; the SPA calls same-origin
   `/api/v1` with `credentials: 'include'`. Route guards
   ([`RequireAuth.tsx`](../frontend/src/auth/RequireAuth.tsx)) protect member
   routes and redirect to `/login?returnTo=...`; `sanitizeReturnTo`
   ([`session.ts`](../frontend/src/auth/session.ts)) accepts only same-origin
   relative paths. The CSRF token is cached in JS memory only
   ([`client.ts`](../frontend/src/api/client.ts)); no secrets are stored in
   HTML/localStorage, and the UI renders plain-text content with React escaping.
4. **Fastify request hardening.** Every API request passes through the
   Fastify configuration in [`app.ts`](../backend/src/app.ts) and
   [`security.ts`](../backend/src/http/security.ts): 1 MiB default body limit
   (`BODY_LIMIT_BYTES` 256 B–10 MiB), `trustProxy=false` by default, security
   headers on all responses (including 404/errors), `Cache-Control: no-store`
   on `/api/v1/`, HSTS only when `ENABLE_HSTS=true`, removed `X-Powered-By`,
   strict safe error envelopes, request logging disabled by default and logger
   redaction configured in [`server.ts`](../backend/src/server.ts).
5. **Auth resolution pipeline — stage 1, credential source.** In
   [`middleware.ts`](../backend/src/auth/middleware.ts):
   (1a) an `Authorization: Bearer <opaque>` header is parsed and checked as a
   session token, with **no fallback to cookies** when the header is present;
   (1b) otherwise the session cookie (`bw_session` by default, optionally
   `__Host-`-prefixed) is resolved; (1c) otherwise the remember-me cookie
   (`bw_remember`, `selector.validator`) is used, rotating into a fresh session
   or validating without rotation on logout. Cookies are `HttpOnly`,
   `SameSite=Lax` (or `Strict`), `Secure` when configured (default true under
   `NODE_ENV=production`, overridden false in local HTTP Compose and true in
   the TLS override), and `__Host-` names require `Secure`.
6. **Auth resolution pipeline — stage 2, hashed lookup, expiry, revocation
   and status.** Session, CSRF, reset and validator tokens are opaque random
   values stored as SHA-256 hashes; remember-me also has a lookup selector
   stored separately ([`tokens.ts`](../backend/src/auth/tokens.ts),
   [`authRepository.ts`](../backend/src/auth/authRepository.ts)). Sessions are
   looked up by `bw.auth_sessions.token_hash`; absent, revoked, expired
   (auto-revoked) and disallowed-status accounts are rejected. Remember-me
   tokens are looked up by selector, rejected if revoked/expired, compared to
   `validator_hash` in constant time, then rotated on use. Member status must be
   in the allowed login set; volunteer rights (`bw.right_volunteers` joined to
   `bw.rights`) derive roles. Raw session/Bearer tokens never appear in
   response bodies; only hashes are stored. Open items: no session-binding/
   device UI/concurrent-session caps, one-year default remember TTL, password
   change leaves sessions active, `ipHash` is `null` on login, no MFA/step-up.
7. **Auth resolution pipeline — stage 3, CSRF gate.** `requireCsrf`
   ([`middleware.ts`](../backend/src/auth/middleware.ts)) applies to
   cookie-authenticated unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`):
   `X-CSRF-Token` is compared in constant time against the session's stored
   `csrf_token_hash`; missing/invalid returns `403 CSRF_TOKEN_INVALID`. Bearer
   requests do not use ambient cookies and skip CSRF. Remember-only logout is
   allowed without session CSRF because it validates without rotation and only
   revokes the remember token; this is a documented residual risk.
8. **Auth resolution pipeline — stage 4, roles/RBAC and guards.** Roles are
   derived server-side in [`roles.ts`](../backend/src/auth/roles.ts):
   `ROLE_USER`, `ROLE_ADMIN_<RIGHT>` for each volunteer right (`level != 0`) and
   broad `ROLE_ADMIN` when any right exists. `requireRole` is an any-of guard
   that denies an empty requirement list; forum moderation uses only
   `ROLE_ADMIN_FORUMMODERATOR` / `ROLE_ADMIN_ADMIN`
   ([`forumsSearch.ts`](../backend/src/search/forumsSearch.ts)), not generic
   `ROLE_ADMIN`. `requireSelf` checks the route username case-insensitively.
   Member profile/account/preferences/password/notes/visitors routes use
   `requireAuth`/`requireCsrf`/`requireSelf`; ownership, participant and
   visibility checks live in handlers and SQL. Open items: guards are
   hand-written per route, no admin UI/moderation tools/ETL yet, no centralized
   privilege audit, no uploads/outbound HTTP/CORS plugin today.
9. **Auth resolution pipeline — stage 5, validation.** Strict Zod schemas
   reject unknown fields and bound usernames, emails, passwords, path params,
   query values, enum/order/direction allowlists and pagination; failures return
   safe `422 VALIDATION_FAILED` envelopes
   ([`authSchemas.ts`](../backend/src/validation/authSchemas.ts)).
10. **Handlers, repositories, SQL and privacy output.** Route handlers execute
    no SQL; repositories own parameterized queries using `SqlParams` positional
    placeholders (`$1..$n`) and `escapeLikePattern` for `LIKE`/`ILIKE`
    ([`sqlUtils.ts`](../backend/src/repositories/sqlUtils.ts)). Public profile
    serialization ([`memberProfile.ts`](../backend/src/routes/memberProfile.ts))
    omits email, address, birthdate, legal names and birth parts and applies
    `show_name`/`show_age`/`show_gender` plus `hide_attribute` bits
    (`NAME_HIDDEN` bit 1); display name falls back from `short_name` to visible
    trimmed `name` to username. Comments/friendships/notes enforce owner/
    participant/visibility rules. Open items: no automated SQLi fuzzing or
    live-DB query-shape security test, no field-level PII access audit.
11. **PostgreSQL/PostGIS data zone.** Migrations `0001` and `0002` define the
    schema. `bw.auth_sessions` and `bw.password_resets` store token hashes,
    `bw.remember_me_tokens` stores a lookup selector plus validator hash, and
    `bw.members.registration_key` stores a hash cleared on confirmation;
    password reset revokes all sessions and remember tokens, logout revokes the
    presented ones, and disallowed-status sessions are rejected/revoked on
    access; password reset tokens are single-use, expiring and invalidate prior
    unused requests;
    passwords use Argon2id (m=19456 KiB, t=2, p=1, 16-byte salt) with legacy
    BeWelcome SHA-1 verify-only + rehash on login
    ([`password.ts`](../backend/src/auth/password.ts)). The migration runner
    ([`migrate.ts`](../backend/src/db/migrate.ts)) uses SHA-256 checksums in
    `bw_meta.schema_migrations`, an advisory lock, per-migration transactions/
    rollback and idempotent re-runs. Open items: runtime uses the DB owner/
    `POSTGRES_USER` role and executes DDL migrations (not least privilege); no
    DB TLS/`sslmode`; the development default PostgreSQL password must be
    changed; no automated backups/encryption/PITR/restore drills; no RLS/DB
    audit logging; `bw.email_outbox` contains raw signup-confirmation/reset
    tokens with no mail worker or sender yet.
12. **Response path.** Handlers return `{ data, meta }` or safe
    `{ errors: [...] }` envelopes; the `onSend` hook adds headers and
    `Cache-Control: no-store` on `/api/v1/`; nginx hides upstream copies and
    emits one consistent header set; React renders plain text and maps errors
    to safe field/form messages. Cookies are set only by auth routes; the CSRF
    token is returned in login/signup/`GET /auth/csrf` JSON.
13. **Docker runtime and assurance layers.** Compose runs backend as `USER
    node`, frontend as unprivileged nginx on port 8080, and applies
    `no-new-privileges` to db/backend/frontend; backend/frontend drop all
    capabilities; all published ports bind `127.0.0.1`; healthchecks are
    defined. The db image starts as root in its entrypoint then drops to
    postgres (capabilities are not dropped there). Assurance consists of the
    security docs, nginx/TLS configs, `security/tests/security-audit.mjs`
    (15/15 static checks passed at time of writing),
    [`backend/tests/security.test.ts`](../backend/tests/security.test.ts)
    (15 test cases using `app.inject()` fakes) and auth/member/frontend tests.
    These are baseline checks, not runtime proof: no independent penetration
    test, DAST/fuzzing, live-DB SQLi test, load test or browser E2E security
    test has been performed, and the reporting contact remains a placeholder.
14. **Auth sub-flows (stage 11 in the diagram).** All reuse the same pipeline:
    - **Login:** Zod → Argon2id verify (dummy verify for unknown identifiers;
      generic `401`) → allowed status → rehash legacy SHA-1 if needed → fresh
      session + CSRF (+ optional remember token) → set HttpOnly cookies → return
      session JSON + `csrf_token`.
    - **Signup:** Zod → Argon2id hash → transaction creating a `MailToConfirm`
      member with hashed registration key and a `bw.email_outbox` row with the
      raw key → auto-login session/CSRF cookie. Confirmation compares the hashed
      key, updates status and clears the key (single-use). No sender exists.
    - **Logout:** `validate_only` remember-me resolution (no rotation), CSRF
      gate with `allowRememberOnly`, revoke session + remember token, clear both
      cookies.
    - **Remember-me:** on a request with no valid session, look up selector,
      reject revoked/expired, constant-time validator check, status check,
      rotate selector/validator, create fresh session + CSRF and set new cookies.
    - **Password reset:** forgot-password always returns generic `200`, hashes
      the token, sets 2-day expiry, invalidates earlier unused resets and writes
      the raw token to the outbox (mail open). Reset validates path/body,
      consumes the single-use token in a transaction, updates the Argon2id
      hash, revokes all member sessions/remember tokens and clears cookies.
    - **Password change:** `requireAuth` + CSRF + `requireSelf`, verify current
      password (step-up), write new Argon2id hash; existing sessions are
      deliberately kept for now (open policy decision).

## Enforced vs open

### Enforced controls

| Area | Implemented controls | Primary references | Evidence / validation |
|---|---|---|---|
| Edge/TLS/headers | Production nginx example: 80 ACME + 301→443, TLS 1.2/1.3 only, ECDHE AEAD ciphers, session cache/timeout, tickets off, OCSP, HSTS, nosniff/DENY/Referrer-Policy/Permissions-Policy, SPA and API CSP, `server_tokens off`, 1 MiB body cap, timeouts, hidden upstream headers; local `frontend/nginx.conf` has headers/CSP/limits; dev TLS override exists | [`nginx/bewelcome-tls.conf`](nginx/bewelcome-tls.conf), [`nginx/bewelcome-tls-docker.conf`](nginx/bewelcome-tls-docker.conf), [`frontend/nginx.conf`](../frontend/nginx.conf), [`nginx/README.md`](nginx/README.md) | Static audit checks (15/15 suite) |
| API response hardening | All responses (including 404/errors): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, API CSP `default-src 'none'`, `Cache-Control: no-store` on `/api/v1/`, defensive `X-Powered-By` removal; HSTS only when `ENABLE_HSTS=true` | [`backend/src/http/security.ts`](../backend/src/http/security.ts), [`backend/src/app.ts`](../backend/src/app.ts) | `security.test.ts` header/no-store/HSTS cases |
| Request limits and proxy trust | Fastify `bodyLimit` default 1 MiB (`BODY_LIMIT_BYTES` 256 B–10 MiB); `trustProxy=false` default; nginx `client_max_body_size 1m`; malformed JSON/oversized body safe envelopes | [`backend/src/http/security.ts`](../backend/src/http/security.ts), [`backend/src/app.ts`](../backend/src/app.ts) | `security.test.ts`, `errors.test.ts` |
| Safe errors and redaction | Strict `{ errors: [...] }` envelopes for 400/404/413/415/generic 4xx and generic 500 `INTERNAL_ERROR` without stack/SQL/paths; request logging disabled by default; logger redacts auth/cookie/CSRF/Set-Cookie and password/token/registration fields | [`backend/src/app.ts`](../backend/src/app.ts), [`backend/src/http/security.ts`](../backend/src/http/security.ts), [`backend/src/server.ts`](../backend/src/server.ts) | `security.test.ts`, `errors.test.ts` |
| Sessions, cookies, remember-me | Opaque random session/CSRF/reset/validator tokens stored as SHA-256 hashes (remember selector is a separate lookup id); server-side sessions with expiry/revocation; cookies `HttpOnly`, `SameSite=Lax/Strict`, configurable `Secure`, `__Host-` validation; session-bound CSRF; remember selector/validator rotation; login rotates session; disabled accounts rejected; tokens never returned in response bodies; Bearer path has no cookie fallback | [`middleware.ts`](../backend/src/auth/middleware.ts), [`service.ts`](../backend/src/auth/service.ts), [`authConfig.ts`](../backend/src/auth/authConfig.ts), [`tokens.ts`](../backend/src/auth/tokens.ts), [`cookies.ts`](../backend/src/auth/cookies.ts) | `auth.test.ts`, `authConfig.test.ts`, `security.test.ts` |
| Passwords and one-time tokens | Argon2id (`m=19456 KiB`, `t=2`, `p=1`, 16-byte random salt, timing-safe compare); legacy SHA-1 verify + rehash on login; dummy verify + generic login errors; generic forgot response; reset tokens hashed, single-use, 2-day default expiry, prior reset invalidated, sessions/remember revoked; signup key hashed single-use; password change verifies current password | [`password.ts`](../backend/src/auth/password.ts), [`service.ts`](../backend/src/auth/service.ts), [`authRepository.ts`](../backend/src/auth/authRepository.ts), [`authSchemas.ts`](../backend/src/validation/authSchemas.ts) | `auth.test.ts`, `authPassword.test.ts` |
| CSRF | `X-CSRF-Token` required on cookie-authenticated unsafe methods; SHA-256 constant-time match against session `csrf_token_hash`; missing/wrong → `403 CSRF_TOKEN_INVALID`; Bearer skips CSRF; remember-only logout exception documented | [`middleware.ts`](../backend/src/auth/middleware.ts), [`routes/auth.ts`](../backend/src/routes/auth.ts), [`routes/memberProfile.ts`](../backend/src/routes/memberProfile.ts), [`routes/memberSocial.ts`](../backend/src/routes/memberSocial.ts), [`routes/publicContent.ts`](../backend/src/routes/publicContent.ts) | `security.test.ts`, `auth.test.ts` |
| RBAC, ownership, privacy | Roles derived server-side (`ROLE_USER`, `ROLE_ADMIN_<RIGHT>`, `ROLE_ADMIN`); `requireRole` any-of/empty-denies; forum moderation limited to moderator roles; `requireSelf`; owner/participant/visibility checks; public profile hides email/birthdate/legal names and honors display flags; display-name fallback | [`roles.ts`](../backend/src/auth/roles.ts), [`middleware.ts`](../backend/src/auth/middleware.ts), [`forumsSearch.ts`](../backend/src/search/forumsSearch.ts), [`routes/memberProfile.ts`](../backend/src/routes/memberProfile.ts), [`routes/memberSocial.ts`](../backend/src/routes/memberSocial.ts) | `authRoles.test.ts`, `member-profile.test.ts`, `member-social.test.ts`, `security.test.ts` |
| Input validation and SQL injection | Strict Zod schemas rejecting unknown fields, enum/order/direction allowlists, bounded query/path/password/username/email and pagination; repositories use `pg` positional parameters via `SqlParams` and `escapeLikePattern`; route files contain no SQL | [`validation/authSchemas.ts`](../backend/src/validation/authSchemas.ts), [`repositories/sqlUtils.ts`](../backend/src/repositories/sqlUtils.ts), [`migrations/0001_baseline_schema.sql`](../backend/migrations/0001_baseline_schema.sql) | Static audit SQL check; SQL/validation tests |
| Migrations | Ordered SQL (`0001`, `0002`), SHA-256 checksums in `bw_meta.schema_migrations`, advisory lock, per-migration transaction/rollback, idempotent re-runs, checksum-mismatch refusal | [`backend/src/db/migrate.ts`](../backend/src/db/migrate.ts), [`migrations/`](../backend/migrations/) | Migration tests and static audit |
| Containers | Backend `USER node` + `NODE_ENV=production`; frontend unprivileged nginx on 8080; `no-new-privileges` on db/backend/frontend; `cap_drop: ALL` on backend/frontend; all published ports on `127.0.0.1`; healthchecks; named DB volume; TLS override `tls` service with `no-new-privileges` and read-only config/cert mounts | [`docker-compose.yml`](../docker-compose.yml), [`backend/Dockerfile`](../backend/Dockerfile), [`frontend/Dockerfile`](../frontend/Dockerfile), [`docker-compose.tls.yml`](docker-compose.tls.yml) | Static audit Docker/Compose checks |
| Secrets and configuration | No tracked secrets/certificates/private keys; `.env`/`.env.*` ignored except `.env.example`; `.dockerignore` excludes env/tests/`.git`/`node_modules`; backend reads environment only (no `.env` loader); config errors avoid echoing unrelated secrets | [`.gitignore`](../.gitignore), [`.env.example`](../.env.example), [`backend/src/config.ts`](../backend/src/config.ts), [`backend/src/auth/authConfig.ts`](../backend/src/auth/authConfig.ts) | Static audit secret/ignore checks |
| Assurance | `security/ARCHITECTURE.md` (this map), `security/README.md`, `THREAT_MODEL.md`, `CHECKLIST.md`, nginx guide and `SECURITY.md`; static security audit; backend security tests; auth/member/frontend tests; reporting guidance | [`README.md`](README.md), [`THREAT_MODEL.md`](THREAT_MODEL.md), [`CHECKLIST.md`](CHECKLIST.md), [`tests/security-audit.mjs`](tests/security-audit.mjs), [`SECURITY.md`](../SECURITY.md) | `node security/tests/security-audit.mjs`: **15/15 checks passed**; `backend/tests/security.test.ts`: 15 tests |

### Open gaps / residual risks

| Gap | Current state and risk | Required follow-up |
|---|---|---|
| Rate limiting, lockout, CAPTCHA (High) | Absent in backend and example nginx; login `ipHash` is `null`; Argon2 cost slows guessing but enables CPU/RAM DoS; signup/forgot/reset/comments/notes can be spammed; no `limit_req`/`limit_conn` | Add backend throttling/lockout/audit, edge `limit_req`/`limit_conn`, CAPTCHA for signup/reset, resource/capacity limits and alerting |
| MFA, step-up, session management (Medium) | Only current-password verification on password change; no TOTP/WebAuthn/MFA; no session list/revoke UI, binding or concurrent-session caps; 1-year default remember TTL; password change leaves sessions active | Define MFA/step-up policy, add session management/revocation and caps, review remember TTL and password-change session revocation |
| OAuth / mobile token issuance (Open) | No OAuth2/OIDC or mobile token flow; opaque Bearer works only for already-issued sessions; `auth_refresh_tokens`/`oauth_clients` tables are unused scaffolding | Design/implement OAuth/mobile issuance with PKCE, scoped/rotating refresh tokens, revocation and tests |
| Email outbox raw tokens (Medium) | No mail worker/sender; signup confirmation and password-reset raw tokens are stored in `bw.email_outbox.payload` and never delivered/cleaned; outbox access is not separately restricted | Add mail worker with expiry, single-use enforcement, restricted outbox access, encrypted/redacted payload handling and purge/retention |
| Secrets management / default dev DB password (High in production) | Environment/Compose variables only (visible to Docker inspect); no Vault/SOPS/secret manager; manual rotation; development default PostgreSQL password must be overridden and existing volume role updated | Use a secret manager or encrypted secret delivery, force non-default credentials, document rotation, keep `.env`/certs untracked |
| DB least privilege, TLS, backups, audit (High) | Backend uses DB owner/`POSTGRES_USER` role and runs migrations (DDL at runtime); no `sslmode`/DB TLS in Compose; no automated backups/encryption/PITR/restore drills; no RLS or DB audit logging; volume `bewelcome_db_data` is the only persistence | Split migration and runtime roles with minimal DML grants; require verified DB TLS in production; add encrypted backups, PITR and restore tests; evaluate RLS/DB audit |
| WAF/DDoS/SIEM/monitoring (Medium) | No WAF/CDN/DDoS protection, no centralized/immutable logs, retention/access policy, login auditing, alerting or monitoring stack | Add edge rate/connection limits and WAF/CDN if warranted; define log retention/redaction/access, security-event audit, alerting and monitoring |
| Supply chain / CI (Medium) | No CI workflows, automated `npm audit`/SCA, SBOM or dependency scanning; base images use tags not digests; no image signing/attestation/provenance; lockfiles exist and Dockerfiles use `npm ci` | Add CI with dependency audit/SCA, SBOM generation, digest pinning and image signing/provenance |
| CSP and browser testing (Low–Medium) | CSP permits `style-src 'unsafe-inline'` for React inline styles; no Trusted Types/nonces; no browser E2E header/CSP regression test; static audit and `app.inject()` tests only | Reduce inline styles or add nonces/hashes where feasible; evaluate Trusted Types; add browser E2E header/CSP checks |
| Compose production hardening (Medium) | Containers are not read-only-rootfs with tmpfs; no CPU/RAM/PID limits, custom seccomp/AppArmor or user namespaces; db starts as root entrypoint then drops to postgres; Compose is development-oriented | Use a production orchestrator/profile with read-only rootfs/tmpfs, resource limits, seccomp/AppArmor, userns considerations and digest-pinned images |
| Independent assurance (Medium) | No independent penetration test, DAST, fuzzing, live-DB SQLi security test, load test or browser E2E security test; audit is static and backend security tests use fakes; security reporting contact is a placeholder | Commission independent review/pentest, run DAST/fuzzing/live-DB/load tests, configure a monitored private reporting channel before production |
| Privacy lifecycle and future features (High when added) | No PII retention/export/delete workflows or field-level access audit; no encryption at rest; no admin UI/moderation tools/ETL, uploads, outbound HTTP/SSRF surface or CORS plugin exist yet (absent, not solved); legal copy is interim | Make retention/export/delete product/legal decisions; threat-model each future feature with server-side RBAC, audit, upload validation, egress allowlists and explicit CORS allowlist (never wildcard with credentials) |

## Assurance status

- `node security/tests/security-audit.mjs` — **15/15 checks passed** at the time
  of writing. This is a dependency-free static guardrail over repository files;
  it does not send attacks, scan containers or prove runtime behavior.
- `backend/tests/security.test.ts` — **15 test cases** using Vitest and
  `app.inject()` with fakes (no live database), covering headers, no-store,
  safe errors and limits, body limit, trust proxy, CSRF/Bearer behavior,
  self/owner/RBAC guards, cookies/session secrecy, config and log redaction.
  Other backend/frontend tests cover auth, roles, privacy, error envelopes,
  route guards, safe `returnTo` and CSRF client behavior.
- **Not performed:** independent penetration test, DAST/fuzzing, live-DB SQLi
  security test, load test, browser E2E security header test or production
  runbook review. No system can be guaranteed 100% secure.

## Related documents

- [`README.md`](README.md) — security overview, checks, covered controls and
  residual risks.
- [`THREAT_MODEL.md`](THREAT_MODEL.md) — assets, actors, trust boundaries,
  threats, mitigations and residual risks.
- [`CHECKLIST.md`](CHECKLIST.md) — Done/Partial/Open actionable checklist.
- [`nginx/README.md`](nginx/README.md) — production TLS example and local HTTPS
  development override.
- [`../SECURITY.md`](../SECURITY.md) — reporting policy and security contact
  placeholder.

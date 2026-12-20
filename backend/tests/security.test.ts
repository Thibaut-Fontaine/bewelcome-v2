import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { deriveRoles } from '../src/auth/roles.js';
import { requireAuth, requireRole } from '../src/auth/middleware.js';
import { PasswordHasher } from '../src/auth/password.js';
import { isForumModerator } from '../src/search/forumsSearch.js';
import { makeTestAuthConfig } from './auth-helpers.js';
import {
  DEFAULT_SESSION_MAX_AGE_MS,
  FIXED_NOW,
  FakeLocationRepository,
  TEST_CSRF_TOKEN,
  TEST_SESSION_TOKEN,
  makeTestApp,
} from './helpers.js';
import {
  FakeMemberProfileRepository,
  FakeMemberSocialRepository,
} from './member-fakes.js';

const PASSWORD = 'correct horse battery staple';

function assertHardenedHeaders(response: LightMyRequestResponse): void {
  expect(response.headers['x-content-type-options']).toBe('nosniff');
  expect(response.headers['x-frame-options']).toBe('DENY');
  expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(String(response.headers['permissions-policy'])).toContain('camera=()');
  expect(String(response.headers['permissions-policy'])).toContain('microphone=()');
  expect(String(response.headers['permissions-policy'])).toContain('geolocation=()');
  expect(String(response.headers['permissions-policy'])).toContain('payment=()');
  expect(response.headers['content-security-policy']).toBe(
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  expect(response.headers['x-powered-by']).toBeUndefined();
}

function assertNoInternals(body: string): void {
  for (const forbidden of [
    'FST_ERR',
    'TypeError',
    'Error:',
    'node_modules',
    '/app/',
    '/home/',
    'SELECT ',
    'INSERT ',
    'bw.members',
    'ECONNREFUSED',
    'at Object.',
    'stack',
  ]) {
    expect(body, `response leaked ${forbidden}`).not.toContain(forbidden);
  }
}

function setup() {
  const profileRepo = new FakeMemberProfileRepository();
  profileRepo.seed({
    id: 42,
    username: 'alice',
    email: 'alice@example.com',
    name: 'Alice Martin',
    shortName: 'Ali',
    status: 'Active',
    aboutMe: 'Original',
  });
  profileRepo.seed({
    id: 43,
    username: 'bob',
    email: 'bob@example.com',
    name: 'Bob Durand',
    shortName: '',
    status: 'Active',
  });
  const socialRepo = new FakeMemberSocialRepository(profileRepo.profiles);
  const ctx = makeTestApp({
    memberProfileRepository: profileRepo as never,
    memberSocialRepository: socialRepo as never,
  });
  ctx.authRepository.seedMember({
    id: 43,
    username: 'bob',
    email: 'bob@example.com',
    name: 'Bob',
    status: 'Active',
    locale: 'en',
  });
  ctx.authRepository.seedSession({
    memberId: 43,
    rawToken: 'test-session-token-bob',
    csrfToken: 'test-csrf-token-bob',
    createdAt: ctx.now(),
    expiresAt: new Date(ctx.now().getTime() + DEFAULT_SESSION_MAX_AGE_MS),
  });
  return {
    ctx,
    profileRepo,
    socialRepo,
    bobCookie: `${ctx.authConfig.sessionCookieName}=test-session-token-bob`,
    bobCsrf: 'test-csrf-token-bob',
  };
}

describe('security hardening', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  describe('security response headers', () => {
    it('sets hardening headers on successful API, 404 and 500 responses', async () => {
      const locationRepository = new FakeLocationRepository();
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(health.statusCode).toBe(200);
      assertHardenedHeaders(health);

      const missing = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
      expect(missing.statusCode).toBe(404);
      assertHardenedHeaders(missing);

      locationRepository.failWith = new Error(
        'connect ECONNREFUSED 10.0.0.5; SELECT password FROM bw.members at /app/dist/repo.js:12:3',
      );
      const failed = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places?term=Berlin',
      });
      expect(failed.statusCode).toBe(500);
      assertHardenedHeaders(failed);
      expect(failed.json()).toEqual({
        errors: [{ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' }],
      });
      assertNoInternals(failed.body);
    });

    it('does not send HSTS over plain HTTP by default and sends it only when enabled', async () => {
      const plain = makeTestApp();
      app = plain.app;
      const plainHealth = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(plainHealth.headers['strict-transport-security']).toBeUndefined();
      await app.close();

      const hstsCtx = makeTestApp({ securityConfig: { enableHsts: true } } as never);
      app = hstsCtx.app;
      const hstsHealth = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(hstsHealth.headers['strict-transport-security']).toBe(
        'max-age=31536000; includeSubDomains',
      );
    });

    it('sets Cache-Control: no-store on auth and private member responses including auth errors', async () => {
      const { ctx, bobCookie } = setup();
      app = ctx.app;

      const anonMe = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
      expect(anonMe.statusCode).toBe(401);
      expect(anonMe.headers['cache-control']).toBe('no-store');
      assertHardenedHeaders(anonMe);

      const failedLogin = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'nobody', password: 'wrong-password' },
      });
      expect(failedLogin.statusCode).toBe(401);
      expect(failedLogin.headers['cache-control']).toBe('no-store');

      const friendships = await app.inject({
        method: 'GET',
        url: '/api/v1/members/alice/friendships',
        headers: { cookie: bobCookie },
      });
      expect(friendships.statusCode).toBe(200);
      expect(friendships.headers['cache-control']).toBe('no-store');

      const account = await app.inject({
        method: 'GET',
        url: '/api/v1/members/alice/account',
        headers: { cookie: ctx.sessionCookie },
      });
      expect(account.statusCode).toBe(200);
      expect(account.headers['cache-control']).toBe('no-store');
    });
  });

  describe('safe errors and request limits', () => {
    it('returns strict safe envelopes for malformed JSON, validation, 404, 415 and 500', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const malformed = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'content-type': 'application/json' },
        payload: '{"username": "alice", ',
      });
      expect(malformed.statusCode).toBe(400);
      expect(malformed.json()).toEqual({
        errors: [{ code: 'MALFORMED_JSON', message: 'Malformed JSON request body.' }],
      });
      assertNoInternals(malformed.body);

      const invalid = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: {},
      });
      expect(invalid.statusCode).toBe(422);
      expect(invalid.json().errors[0]).toMatchObject({ code: 'VALIDATION_FAILED' });
      assertNoInternals(invalid.body);
      assertHardenedHeaders(invalid);

      const unsupported = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'content-type': 'application/xml' },
        payload: '<login><username>alice</username></login>',
      });
      expect(unsupported.statusCode).toBe(415);
      expect(unsupported.json()).toEqual({
        errors: [
          { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported media type.' },
        ],
      });
      assertNoInternals(unsupported.body);

      const missing = await app.inject({ method: 'GET', url: '/api/v1/unknown-route' });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({
        errors: [{ code: 'NOT_FOUND', message: 'Route not found.' }],
      });
      assertNoInternals(missing.body);
    });

    it('enforces the configured request body limit with a safe 413 envelope', async () => {
      const ctx = makeTestApp({ securityConfig: { bodyLimitBytes: 512 } } as never);
      app = ctx.app;

      const oversized = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'alice', password: 'x'.repeat(2000) },
      });
      expect(oversized.statusCode).toBe(413);
      expect(oversized.json()).toEqual({
        errors: [
          { code: 'PAYLOAD_TOO_LARGE', message: 'Request payload is too large.' },
        ],
      });
      assertNoInternals(oversized.body);
      assertHardenedHeaders(oversized);
    });

    it('returns safe 404 envelopes for unsupported methods on known paths', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      for (const [method, url] of [
        ['POST', '/api/v1/health'],
        ['DELETE', '/api/v1/members/alice'],
        ['PUT', '/api/v1/auth/login'],
      ] as const) {
        const response = await app.inject({ method, url });
        expect([404, 405]).toContain(response.statusCode);
        expect(response.json()).toEqual({
          errors: [{ code: 'NOT_FOUND', message: expect.any(String) }],
        });
        assertNoInternals(response.body);
        assertHardenedHeaders(response);
      }
    });

    it('honours TRUST_PROXY only when explicitly enabled', async () => {
      const untrusted = makeTestApp();
      untrusted.app.get('/__test/ip', async (request) => ({ ip: request.ip }));
      app = untrusted.app;
      const withoutProxy = await app.inject({
        method: 'GET',
        url: '/__test/ip',
        headers: { 'x-forwarded-for': '203.0.113.7' },
      });
      expect(withoutProxy.json().ip).not.toBe('203.0.113.7');
      await app.close();

      const trusted = makeTestApp({ securityConfig: { trustProxy: true } } as never);
      trusted.app.get('/__test/ip', async (request) => ({ ip: request.ip }));
      app = trusted.app;
      const withProxy = await app.inject({
        method: 'GET',
        url: '/__test/ip',
        headers: { 'x-forwarded-for': '203.0.113.7' },
      });
      expect(withProxy.json().ip).toBe('203.0.113.7');
    });
  });

  describe('authentication, CSRF and authorization guards', () => {
    it('requires authentication on protected routes and rejects invalid credentials', async () => {
      const { ctx } = setup();
      app = ctx.app;

      const anonMe = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
      expect(anonMe.statusCode).toBe(401);
      expect(anonMe.json()).toEqual({
        errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }],
      });

      const anonPatch = await app.inject({
        method: 'PATCH',
        url: '/api/v1/members/alice',
        payload: { about_me: 'hacked' },
      });
      expect(anonPatch.statusCode).toBe(401);
      expect(anonPatch.json().errors[0]).toMatchObject({ code: 'UNAUTHORIZED' });

      const badCookie = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: 'bw_session=invalid-session-token' },
      });
      expect(badCookie.statusCode).toBe(401);

      const badBearerWithCookie = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: {
          cookie: ctx.sessionCookie,
          authorization: 'Bearer definitely-not-a-session',
        },
      });
      expect(badBearerWithCookie.statusCode).toBe(401);
    });

    it('requires a valid session-bound CSRF token on cookie-auth unsafe endpoints', async () => {
      const { ctx } = setup();
      app = ctx.app;

      const missing = await app.inject({
        method: 'PATCH',
        url: '/api/v1/members/alice',
        headers: { cookie: ctx.sessionCookie },
        payload: { about_me: 'no csrf' },
      });
      expect(missing.statusCode).toBe(403);
      expect(missing.json()).toEqual({
        errors: [{ code: 'CSRF_TOKEN_INVALID', message: 'Missing or invalid CSRF token.' }],
      });

      const wrong = await app.inject({
        method: 'PATCH',
        url: '/api/v1/members/alice',
        headers: { cookie: ctx.sessionCookie, 'x-csrf-token': 'wrong-token' },
        payload: { about_me: 'wrong csrf' },
      });
      expect(wrong.statusCode).toBe(403);
      expect(wrong.json().errors[0]).toMatchObject({ code: 'CSRF_TOKEN_INVALID' });

      const logoutMissing = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: ctx.sessionCookie },
      });
      expect(logoutMissing.statusCode).toBe(403);
      expect(logoutMissing.json().errors[0]).toMatchObject({ code: 'CSRF_TOKEN_INVALID' });

      const valid = await app.inject({
        method: 'PATCH',
        url: '/api/v1/members/alice',
        headers: {
          cookie: ctx.sessionCookie,
          'x-csrf-token': TEST_CSRF_TOKEN,
        },
        payload: { about_me: 'valid csrf' },
      });
      expect(valid.statusCode).toBe(200);
    });

    it('allows Bearer auth on unsafe endpoints without CSRF and does not fall back to cookies', async () => {
      const { ctx } = setup();
      app = ctx.app;

      const bearerPatch = await app.inject({
        method: 'PATCH',
        url: '/api/v1/members/alice',
        headers: { authorization: `Bearer ${TEST_SESSION_TOKEN}` },
        payload: { about_me: 'bearer update' },
      });
      expect(bearerPatch.statusCode).toBe(200);
      expect(bearerPatch.json().data.about_me).toBe('bearer update');

      const forged = await app.inject({
        method: 'PATCH',
        url: '/api/v1/members/alice',
        headers: {
          cookie: ctx.sessionCookie,
          authorization: 'Bearer forged-token',
        },
        payload: { about_me: 'should fail' },
      });
      expect(forged.statusCode).toBe(401);
    });

    it('enforces self-only and owner-only authorization on member profile, account, preferences and notes', async () => {
      const { ctx, socialRepo, bobCookie } = setup();
      app = ctx.app;

      const crossProfile = await app.inject({
        method: 'PATCH',
        url: '/api/v1/members/bob',
        headers: { cookie: ctx.sessionCookie, 'x-csrf-token': TEST_CSRF_TOKEN },
        payload: { about_me: 'not mine' },
      });
      expect(crossProfile.statusCode).toBe(403);
      expect(crossProfile.json().errors[0]).toMatchObject({ code: 'FORBIDDEN' });

      const ownAccount = await app.inject({
        method: 'GET',
        url: '/api/v1/members/alice/account',
        headers: { cookie: ctx.sessionCookie },
      });
      expect(ownAccount.statusCode).toBe(200);

      const otherAccount = await app.inject({
        method: 'GET',
        url: '/api/v1/members/alice/account',
        headers: { cookie: bobCookie },
      });
      expect(otherAccount.statusCode).toBe(403);
      expect(otherAccount.json().errors[0]).toMatchObject({ code: 'FORBIDDEN' });

      const otherPreferences = await app.inject({
        method: 'GET',
        url: '/api/v1/members/alice/preferences',
        headers: { cookie: bobCookie },
      });
      expect(otherPreferences.statusCode).toBe(403);

      const bobNote = await socialRepo.createNote({
        ownerMemberId: 43,
        memberId: 42,
        category: 'Home',
        comment: 'Bob private note about Alice',
        now: FIXED_NOW,
      });
      const aliceNotes = await app.inject({
        method: 'GET',
        url: '/api/v1/members/bob/notes',
        headers: { cookie: ctx.sessionCookie },
      });
      expect(aliceNotes.statusCode).toBe(200);
      expect(aliceNotes.body).not.toContain('Bob private note');
      expect(aliceNotes.json().data.items).toEqual([]);

      const tamperNote = await app.inject({
        method: 'PATCH',
        url: `/api/v1/members/alice/notes/${bobNote.id}`,
        headers: { cookie: ctx.sessionCookie, 'x-csrf-token': TEST_CSRF_TOKEN },
        payload: { comment: 'tampered' },
      });
      expect(tamperNote.statusCode).toBe(403);
      expect(tamperNote.json().errors[0]).toMatchObject({ code: 'FORBIDDEN' });
    });

    it('enforces role guards and keeps forum moderation scoped to moderator roles', async () => {
      const { ctx } = setup();
      app = ctx.app;
      const guardDeps = {
        authService: ctx.authService,
        authConfig: ctx.authConfig,
        now: ctx.now,
      };
      app.get(
        '/__test/security/admin',
        { preHandler: [requireAuth(guardDeps), requireRole(['ROLE_ADMIN_ADMIN'])] },
        async () => ({ data: { ok: true } }),
      );

      const denied = await app.inject({
        method: 'GET',
        url: '/__test/security/admin',
        headers: { cookie: ctx.sessionCookie },
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().errors[0]).toMatchObject({ code: 'FORBIDDEN' });

      ctx.authRepository.setRights(42, ['Admin']);
      const allowed = await app.inject({
        method: 'GET',
        url: '/__test/security/admin',
        headers: { cookie: ctx.sessionCookie },
      });
      expect(allowed.statusCode).toBe(200);

      const nonModeratorAdminRoles = deriveRoles(['Words', 'SafetyTeam']);
      expect(nonModeratorAdminRoles).toContain('ROLE_ADMIN');
      expect(isForumModerator(nonModeratorAdminRoles)).toBe(false);
      expect(isForumModerator(deriveRoles(['ForumModerator']))).toBe(true);
      expect(isForumModerator(deriveRoles(['Admin']))).toBe(true);
    });
  });

  describe('cookies and session secrecy', () => {
    it('honours HttpOnly, SameSite and Secure cookie config and never exposes the raw session token', async () => {
      const authConfig = makeTestAuthConfig({
        cookieSecure: true,
        cookieSameSite: 'Strict',
      });
      const ctx = makeTestApp({ authConfig });
      app = ctx.app;
      const hasher = new PasswordHasher(authConfig.argon2);
      ctx.authRepository.seedMember({
        id: 7,
        username: 'bob',
        email: 'bob@example.com',
        password: await hasher.hash(PASSWORD),
        status: 'Active',
        name: 'Bob',
        locale: 'en',
      });

      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'bob', password: PASSWORD },
      });
      expect(login.statusCode).toBe(200);
      const rawCookies = login.headers['set-cookie'];
      const cookies = Array.isArray(rawCookies) ? rawCookies.map(String) : [String(rawCookies)];
      const sessionCookie = cookies.find((cookie) => cookie.startsWith('bw_session='));
      expect(sessionCookie).toBeDefined();
      expect(sessionCookie).toContain('HttpOnly');
      expect(sessionCookie).toContain('SameSite=Strict');
      expect(sessionCookie).toContain('Secure');
      expect(sessionCookie).toContain('Path=/');

      const sessionToken = decodeURIComponent(
        sessionCookie!.split(';')[0]!.slice('bw_session='.length),
      );
      expect(sessionToken.length).toBeGreaterThanOrEqual(32);
      expect(login.body).not.toContain(sessionToken);
      expect(login.body).not.toContain(PASSWORD);
      expect(login.body).not.toContain('bob@example.com');
      expect(login.body).not.toContain('password_hash');
      expect(login.headers['cache-control']).toBe('no-store');
      assertHardenedHeaders(login);
    });
  });

  describe('security configuration and logging redaction', () => {
    it('loads security defaults and env overrides and rejects invalid values without leaking secrets', async () => {
      const security = await import('../src/http/security.js');

      expect(security.loadSecurityConfig({})).toEqual({
        enableHsts: false,
        hstsMaxAgeSeconds: 31_536_000,
        trustProxy: false,
        bodyLimitBytes: 1_048_576,
      });

      expect(
        security.loadSecurityConfig({
          ENABLE_HSTS: 'true',
          TRUST_PROXY: '1',
          BODY_LIMIT_BYTES: '2048',
        }),
      ).toEqual({
        enableHsts: true,
        hstsMaxAgeSeconds: 31_536_000,
        trustProxy: true,
        bodyLimitBytes: 2048,
      });

      for (const env of [
        { BODY_LIMIT_BYTES: '0' },
        { BODY_LIMIT_BYTES: 'not-a-number' },
        { BODY_LIMIT_BYTES: String(1024 * 1024 * 1024) },
        { ENABLE_HSTS: 'maybe' },
        { TRUST_PROXY: 'sometimes' },
      ]) {
        expect(() => security.loadSecurityConfig(env)).toThrow();
      }

      try {
        security.loadSecurityConfig({
          BODY_LIMIT_BYTES: 'bad',
          DATABASE_URL: 'postgres://user:very-secret@localhost:5432/db',
        });
        throw new Error('expected loadSecurityConfig to throw');
      } catch (error) {
        expect(String(error)).not.toContain('very-secret');
        expect(String(error)).not.toContain('postgres://');
      }
    });

    it('exports log redaction paths for credentials, cookies, CSRF tokens and request secrets', async () => {
      const security = await import('../src/http/security.js');
      const paths = security.REQUEST_LOG_REDACT_PATHS as readonly string[];
      for (const path of [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-csrf-token"]',
        'res.headers["set-cookie"]',
        'req.body.password',
        'req.body.current',
        'req.body.token',
      ]) {
        expect(paths).toContain(path);
      }
    });
  });
});

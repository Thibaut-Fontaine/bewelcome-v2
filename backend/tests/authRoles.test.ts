import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  requireAuth,
  requireCsrf,
  requireRole,
  requireSelf,
} from '../src/auth/middleware.js';
import { deriveRoles } from '../src/auth/roles.js';
import {
  TEST_CSRF_TOKEN,
  TEST_SESSION_TOKEN,
  makeTestApp,
} from './helpers.js';

describe('deriveRoles', () => {
  it('grants ROLE_USER to every member and derives ROLE_ADMIN_<RIGHT> from positive-level rights', () => {
    expect(deriveRoles([])).toEqual(['ROLE_USER']);
    expect(deriveRoles(['Admin'])).toEqual([
      'ROLE_USER',
      'ROLE_ADMIN_ADMIN',
      'ROLE_ADMIN',
    ]);
    expect(deriveRoles(['wiki', 'SafetyTeam', 'NewMembersBeWelcome'])).toEqual([
      'ROLE_USER',
      'ROLE_ADMIN_WIKI',
      'ROLE_ADMIN_SAFETYTEAM',
      'ROLE_ADMIN_NEWMEMBERSBEWELCOME',
      'ROLE_ADMIN',
    ]);
  });

  it('deduplicates roles case-insensitively and ignores blank names', () => {
    expect(deriveRoles(['Words', 'words', '  ', ''])).toEqual([
      'ROLE_USER',
      'ROLE_ADMIN_WORDS',
      'ROLE_ADMIN',
    ]);
  });
});

describe('auth guards', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  function registerGuardedRoutes(ctx: ReturnType<typeof makeTestApp>) {
    const deps = {
      authService: ctx.authService,
      authConfig: ctx.authConfig,
      now: ctx.now,
    };
    ctx.app.get(
      '/__test/protected',
      { preHandler: requireAuth(deps) },
      async (request) => ({
        data: {
          member_id: request.member?.id,
          username: request.member?.username,
          method: request.auth?.method,
          roles: request.auth?.roles,
        },
      }),
    );
    ctx.app.post(
      '/__test/unsafe',
      { preHandler: [requireAuth(deps), requireCsrf(deps)] },
      async (request) => ({ data: { method: request.auth?.method } }),
    );
    ctx.app.get(
      '/__test/admin',
      {
        preHandler: [
          requireAuth(deps),
          requireRole(['ROLE_ADMIN_ADMIN']),
        ],
      },
      async () => ({ data: { ok: true } }),
    );
    ctx.app.get(
      '/__test/admin-or-words',
      {
        preHandler: [
          requireAuth(deps),
          requireRole(['ROLE_ADMIN_ADMIN', 'ROLE_ADMIN_WORDS']),
        ],
      },
      async () => ({ data: { ok: true } }),
    );
    ctx.app.get(
      '/__test/self/:username',
      {
        preHandler: [requireAuth(deps), requireSelf('username')],
      },
      async (request) => ({ data: { username: request.member?.username } }),
    );
  }

  it('requireAuth attaches request.member for cookie and bearer sessions, and rejects anonymous with 401', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    registerGuardedRoutes(ctx);

    const anon = await app.inject({ method: 'GET', url: '/__test/protected' });
    expect(anon.statusCode).toBe(401);
    expect(anon.json()).toEqual({
      errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }],
    });

    const cookie = await app.inject({
      method: 'GET',
      url: '/__test/protected',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(cookie.statusCode).toBe(200);
    expect(cookie.json().data).toEqual({
      member_id: 42,
      username: 'alice',
      method: 'cookie',
      roles: ['ROLE_USER'],
    });

    const bearer = await app.inject({
      method: 'GET',
      url: '/__test/protected',
      headers: { authorization: `Bearer ${TEST_SESSION_TOKEN}` },
    });
    expect(bearer.statusCode).toBe(200);
    expect(bearer.json().data).toMatchObject({
      member_id: 42,
      method: 'bearer',
    });
  });

  it('requireRole allows members holding any requested derived right and forbids others with 403', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    registerGuardedRoutes(ctx);

    const forbidden = await app.inject({
      method: 'GET',
      url: '/__test/admin',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json()).toEqual({
      errors: [{ code: 'FORBIDDEN', message: 'Insufficient permissions.' }],
    });

    ctx.authRepository.setRights(42, ['Admin']);
    const admin = await app.inject({
      method: 'GET',
      url: '/__test/admin',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(admin.statusCode).toBe(200);
    expect(admin.json().data).toEqual({ ok: true });
  });

  it('requireRole with several roles is any-of (OR)', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    registerGuardedRoutes(ctx);
    ctx.authRepository.setRights(42, ['Words']);

    const allowed = await app.inject({
      method: 'GET',
      url: '/__test/admin-or-words',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(allowed.statusCode).toBe(200);

    ctx.authRepository.setRights(42, []);
    const denied = await app.inject({
      method: 'GET',
      url: '/__test/admin-or-words',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().errors[0]).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('requireRole returns 401 when it is used without an authenticated request context', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    ctx.app.get(
      '/__test/role-only',
      { preHandler: requireRole(['ROLE_ADMIN_ADMIN']) },
      async () => ({ data: { ok: true } }),
    );

    const response = await app.inject({ method: 'GET', url: '/__test/role-only' });
    expect(response.statusCode).toBe(401);
    expect(response.json().errors[0]).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('requireSelf compares the route username case-insensitively against the authenticated member', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    registerGuardedRoutes(ctx);

    const own = await app.inject({
      method: 'GET',
      url: '/__test/self/ALICE',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(own.statusCode).toBe(200);
    expect(own.json().data).toEqual({ username: 'alice' });

    const other = await app.inject({
      method: 'GET',
      url: '/__test/self/bob',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(other.statusCode).toBe(403);
    expect(other.json().errors[0]).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('requireCsrf enforces X-CSRF-Token only for cookie-auth unsafe requests', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    registerGuardedRoutes(ctx);

    const missing = await app.inject({
      method: 'POST',
      url: '/__test/unsafe',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(missing.statusCode).toBe(403);
    expect(missing.json()).toEqual({
      errors: [
        {
          code: 'CSRF_TOKEN_INVALID',
          message: 'Missing or invalid CSRF token.',
        },
      ],
    });

    const wrong = await app.inject({
      method: 'POST',
      url: '/__test/unsafe',
      headers: { cookie: ctx.sessionCookie, 'x-csrf-token': 'wrong' },
    });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json().errors[0]).toMatchObject({ code: 'CSRF_TOKEN_INVALID' });

    const valid = await app.inject({
      method: 'POST',
      url: '/__test/unsafe',
      headers: { cookie: ctx.sessionCookie, 'x-csrf-token': TEST_CSRF_TOKEN },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json().data).toEqual({ method: 'cookie' });

    // Bearer requests skip CSRF entirely.
    const bearer = await app.inject({
      method: 'POST',
      url: '/__test/unsafe',
      headers: { authorization: `Bearer ${TEST_SESSION_TOKEN}` },
    });
    expect(bearer.statusCode).toBe(200);
    expect(bearer.json().data).toEqual({ method: 'bearer' });
  });

  it('requireAuth without a session/rights lookup failure returns a safe 500', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    registerGuardedRoutes(ctx);
    ctx.authRepository.failWith = new Error(
      'SELECT * FROM bw.auth_sessions WHERE token_hash = $1 secret',
    );

    const response = await app.inject({
      method: 'GET',
      url: '/__test/protected',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('SELECT');
    expect(response.body).not.toContain('secret');
    expect(response.json()).toEqual({
      errors: [{ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' }],
    });
  });
});

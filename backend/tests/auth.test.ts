import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PasswordHasher, legacyPasswordHash } from '../src/auth/password.js';
import { sha256Hex } from '../src/auth/tokens.js';
import {
  FIXED_NOW,
  createClock,
  makeTestApp,
} from './helpers.js';
import type { InMemoryAuthRepository } from './auth-helpers.js';

const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a brand new passphrase';

type TestCtx = ReturnType<typeof makeTestApp>;

function headerList(
  response: { headers: Record<string, unknown> },
  name: string,
): string[] {
  const raw = response.headers[name];
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw.map(String) : [String(raw)];
}

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  return headerList(response, 'set-cookie');
}

function findSetCookie(
  response: { headers: Record<string, unknown> },
  name: string,
): string | undefined {
  return setCookies(response).find((cookie) => cookie.startsWith(`${name}=`));
}

function cookiePair(
  response: { headers: Record<string, unknown> },
  name: string,
): string | undefined {
  const cookie = findSetCookie(response, name);
  return cookie?.split(';')[0];
}

function cookieValue(
  response: { headers: Record<string, unknown> },
  name: string,
): string | undefined {
  const pair = cookiePair(response, name);
  return pair?.slice(name.length + 1);
}

async function seedMember(
  ctx: TestCtx,
  overrides: {
    id?: number;
    username?: string;
    email?: string;
    password?: string;
    passwordHash?: string;
    status?: string;
    name?: string | null;
    locale?: string | null;
  } = {},
) {
  const hasher = new PasswordHasher(ctx.authConfig.argon2);
  const passwordHash =
    overrides.passwordHash ?? (await hasher.hash(overrides.password ?? PASSWORD));
  return ctx.authRepository.seedMember({
    id: overrides.id ?? 7,
    username: overrides.username ?? 'bob',
    email: overrides.email ?? 'bob@example.com',
    name: overrides.name === undefined ? 'Bob' : overrides.name,
    status: overrides.status ?? 'Active',
    locale: overrides.locale === undefined ? 'en' : overrides.locale,
    password: passwordHash,
  });
}

function loginPayload(overrides: Record<string, unknown> = {}) {
  return { username: 'bob', password: PASSWORD, ...overrides };
}

function signupPayload(overrides: Record<string, unknown> = {}) {
  return {
    username: 'newbie',
    email: 'newbie@example.com',
    password: PASSWORD,
    terms_privacy: true,
    locale: 'en',
    accommodation: 'yes',
    hosting_interest: '2',
    ...overrides,
  };
}

describe('auth routes and service', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  describe('POST /api/v1/auth/login', () => {
    it('logs in with username, sets an HttpOnly SameSite=Lax session cookie and returns AuthSession', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7, username: 'bob', locale: 'de', name: 'Bob' });

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body).toEqual({
        data: {
          authenticated: true,
          member: { id: '7', username: 'bob', name: 'Bob' },
          roles: ['ROLE_USER'],
          csrf_token: expect.any(String),
          locale: 'de',
          translation_mode: false,
        },
        meta: {
          request_id: expect.any(String),
          timestamp: '2026-12-20T12:00:00.000Z',
        },
      });
      expect(body.data.csrf_token.length).toBeGreaterThanOrEqual(32);

      const sessionCookie = findSetCookie(response, 'bw_session');
      expect(sessionCookie).toBeDefined();
      expect(sessionCookie).toContain('HttpOnly');
      expect(sessionCookie).toContain('SameSite=Lax');
      expect(sessionCookie).toContain('Path=/');
      expect(sessionCookie).toContain('Max-Age=604800');
      expect(sessionCookie).not.toContain('Secure');
      expect(findSetCookie(response, 'bw_remember')).toBeUndefined();

      const sessionToken = cookieValue(response, 'bw_session')!;
      expect(sessionToken.length).toBeGreaterThanOrEqual(32);
      expect(body.data.csrf_token).not.toBe(sessionToken);

      // No secrets or credentials in the response body.
      expect(response.body).not.toContain(PASSWORD);
      expect(response.body).not.toContain('bob@example.com');
      expect(response.body).not.toContain(sessionToken);
      expect(response.body).not.toContain('password');

      // Stored session is hashed, never the raw cookie value.
      const stored = [...ctx.authRepository.sessions.values()];
      expect(stored).toHaveLength(2); // default alice + bob
      const bobSession = stored.find((s) => s.memberId === 7);
      expect(bobSession?.tokenHash).toBe(sha256Hex(sessionToken));
      expect(stored.some((s) => s.tokenHash === sessionToken)).toBe(false);

      // last_active is touched on login.
      expect(ctx.authRepository.getMember(7)?.lastActive?.toISOString()).toBe(
        FIXED_NOW.toISOString(),
      );

      const me = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: `bw_session=${sessionToken}` },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().data.member).toEqual({ id: '7', username: 'bob', name: 'Bob' });
    });

    it('logs in by email case-insensitively', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7, username: 'bob', email: 'Bob@Example.COM' });

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ username: 'BOB@EXAMPLE.COM' }),
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.member.username).toBe('bob');
    });

    it('supports remember_me by issuing a separate one-year remember cookie and hashing its validator', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });

      expect(response.statusCode).toBe(200);
      const rememberCookie = findSetCookie(response, 'bw_remember');
      expect(rememberCookie).toBeDefined();
      expect(rememberCookie).toContain('HttpOnly');
      expect(rememberCookie).toContain('SameSite=Lax');
      expect(rememberCookie).toContain('Path=/');
      expect(rememberCookie).toContain('Max-Age=31536000');
      expect(findSetCookie(response, 'bw_session')).toContain('Max-Age=604800');

      const raw = cookieValue(response, 'bw_remember')!;
      expect(raw).toMatch(/^[0-9a-f]{32}\.[A-Za-z0-9_-]+$/);
      const [selector, validator] = raw.split('.');
      expect(ctx.authRepository.rememberTokens.size).toBe(1);
      const stored = [...ctx.authRepository.rememberTokens.values()][0]!;
      expect(stored.selector).toBe(selector);
      expect(stored.validatorHash).toBe(sha256Hex(validator!));
      expect(response.body).not.toContain(raw);
      expect(response.body).not.toContain(validator!);
    });

    it('returns the same generic 401 for a wrong password and an unknown identifier', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });

      const wrongPassword = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ password: 'wrong password' }),
      });
      const unknownUser = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ username: 'nobody@example.com' }),
      });

      const expected = {
        errors: [
          {
            code: 'AUTH_INVALID_CREDENTIALS',
            message: 'Invalid username or password.',
          },
        ],
      };
      expect(wrongPassword.statusCode).toBe(401);
      expect(unknownUser.statusCode).toBe(401);
      expect(wrongPassword.json()).toEqual(expected);
      expect(unknownUser.json()).toEqual(expected);
      expect(setCookies(wrongPassword)).toEqual([]);
      expect(setCookies(unknownUser)).toEqual([]);
    });

    it('allows pending signup statuses and rejects disabled statuses after a valid password', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      let id = 100;
      for (const status of ['Active', 'OutOfRemind', 'MailToConfirm', 'MailConfirmed', 'Activated']) {
        await seedMember(ctx, { id: id++, username: `ok${id}`, email: `ok${id}@example.com`, status });
      }
      for (const status of ['Banned', 'SuspendedBeta', 'AskToLeave', 'TakenOut', 'Rejected']) {
        await seedMember(ctx, { id: id++, username: `no${id}`, email: `no${id}@example.com`, status });
      }

      for (const memberId of [100, 101, 102, 103, 104]) {
        const member = ctx.authRepository.getMember(memberId)!;
        const response = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { username: member.username, password: PASSWORD },
        });
        expect(response.statusCode, member.username).toBe(200);
      }
      for (const memberId of [105, 106, 107, 108, 109]) {
        const member = ctx.authRepository.getMember(memberId)!;
        const response = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { username: member.username, password: PASSWORD },
        });
        expect(response.statusCode, member.username).toBe(403);
        expect(response.json()).toEqual({
          errors: [
            { code: 'ACCOUNT_DISABLED', message: 'This account cannot sign in.' },
          ],
        });
        expect(setCookies(response)).toEqual([]);
      }
    });

    it('verifies legacy SHA-1 hashes and transparently rehashes to Argon2id on successful login', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      const legacy = legacyPasswordHash(PASSWORD);
      await seedMember(ctx, { id: 7, passwordHash: legacy });

      expect(legacy).toMatch(/^\*[0-9A-F]{40}$/);
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      expect(response.statusCode).toBe(200);

      const updated = ctx.authRepository.getMember(7)!;
      expect(updated.password).not.toBe(legacy);
      expect(updated.password).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/);

      const hasher = new PasswordHasher(ctx.authConfig.argon2);
      expect((await hasher.verify(PASSWORD, updated.password)).valid).toBe(true);

      const secondLogin = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      expect(secondLogin.statusCode).toBe(200);
    });

    it.each([
      [{ password: undefined }, 'password'],
      [{ username: undefined }, 'username'],
      [{ username: '   ' }, 'username'],
      [{ remember_me: 'yes' }, 'remember_me'],
      [{ unexpected: true }, 'unexpected'],
    ])('rejects invalid login body %j with 422 field %s', async (override, field) => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const payload = loginPayload(override);
      if (payload.password === undefined) delete (payload as Record<string, unknown>).password;
      if (payload.username === undefined) delete (payload as Record<string, unknown>).username;

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload,
      });

      expect(response.statusCode).toBe(422);
      expect(response.json().errors).toEqual([
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          field,
          message: expect.any(String),
        }),
      ]);
      expect(response.body).not.toContain(PASSWORD);
      expect(
        ctx.authRepository.calls.some((c) => c.startsWith('findMemberByLoginIdentifier')),
      ).toBe(false);
    });

    it('returns a safe 500 envelope when the auth repository fails', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      ctx.authRepository.failWith = new Error(
        'ERROR: SELECT password FROM bw.members WHERE email = $1 secret',
      );

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });

      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        errors: [
          { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
        ],
      });
      expect(response.body).not.toContain('SELECT');
      expect(response.body).not.toContain('secret');
      expect(response.body).not.toContain(PASSWORD);
    });
  });

  describe('GET /api/v1/auth/me and CSRF bootstrap', () => {
    it('returns 401 UNAUTHORIZED without a session or bearer token', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const response = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }],
      });
    });

    it('returns the authenticated session for a cookie and for an opaque bearer token', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      ctx.authRepository.setRights(7, ['Admin', 'Words', 'wiki']);

      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;
      const lookup = async (headers: Record<string, string>) =>
        app!.inject({ method: 'GET', url: '/api/v1/auth/me', headers });

      const viaCookie = await lookup({ cookie: sessionPair });
      expect(viaCookie.statusCode).toBe(200);
      expect(viaCookie.json()).toEqual({
        data: {
          authenticated: true,
          member: { id: '7', username: 'bob', name: 'Bob' },
          roles: [
            'ROLE_USER',
            'ROLE_ADMIN_ADMIN',
            'ROLE_ADMIN_WORDS',
            'ROLE_ADMIN_WIKI',
            'ROLE_ADMIN',
          ],
          locale: 'en',
          translation_mode: false,
        },
        meta: {
          request_id: expect.any(String),
          timestamp: '2026-12-20T12:00:00.000Z',
        },
      });

      const sessionToken = sessionPair.slice('bw_session='.length);
      const viaBearer = await lookup({ authorization: `Bearer ${sessionToken}` });
      expect(viaBearer.statusCode).toBe(200);
      expect(viaBearer.json().data.member).toEqual({
        id: '7',
        username: 'bob',
        name: 'Bob',
      });
      expect(setCookies(viaBearer)).toEqual([]);
    });

    it('rotates the CSRF token via GET /api/v1/auth/csrf for authenticated cookie and bearer sessions', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });

      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;
      const firstCsrf = login.json().data.csrf_token as string;

      const csrfOne = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/csrf',
        headers: { cookie: sessionPair },
      });
      expect(csrfOne.statusCode).toBe(200);
      const secondCsrf = csrfOne.json().data.csrf_token as string;
      expect(secondCsrf).toEqual(expect.any(String));
      expect(secondCsrf).not.toBe(firstCsrf);
      expect(Object.keys(csrfOne.json().data)).toEqual(['csrf_token']);

      const stored = [...ctx.authRepository.sessions.values()].find(
        (s) => s.memberId === 7,
      )!;
      expect(stored.csrfTokenHash).toBe(sha256Hex(secondCsrf));

      const csrfTwo = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/csrf',
        headers: { cookie: sessionPair },
      });
      const thirdCsrf = csrfTwo.json().data.csrf_token as string;
      expect(thirdCsrf).not.toBe(secondCsrf);

      const sessionToken = sessionPair.slice('bw_session='.length);
      const viaBearer = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/csrf',
        headers: { authorization: `Bearer ${sessionToken}` },
      });
      expect(viaBearer.statusCode).toBe(200);
      expect(viaBearer.json().data.csrf_token).toEqual(expect.any(String));
    });

    it('returns 401 for /auth/csrf without authentication', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      const response = await app.inject({ method: 'GET', url: '/api/v1/auth/csrf' });
      expect(response.statusCode).toBe(401);
      expect(response.json().errors[0]).toMatchObject({ code: 'UNAUTHORIZED' });
    });

    it('returns 401 and revokes the session when the member becomes disabled mid-session', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;

      ctx.authRepository.members.get(7)!.status = 'Banned';
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionPair },
      });

      expect(response.statusCode).toBe(401);
      expect(response.json().errors[0]).toMatchObject({ code: 'UNAUTHORIZED' });
      const session = [...ctx.authRepository.sessions.values()].find(
        (s) => s.memberId === 7,
      )!;
      expect(session.revokedAt).not.toBeNull();
    });
  });

  describe('session expiry and remember-me (injectable clock)', () => {
    it('accepts a session just before expiry and rejects it at/after expiry', async () => {
      const clock = createClock(FIXED_NOW);
      const ctx = makeTestApp({ now: clock.now });
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;

      clock.advance(604_799);
      const before = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionPair },
      });
      expect(before.statusCode).toBe(200);

      clock.advance(1);
      const atExpiry = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionPair },
      });
      expect(atExpiry.statusCode).toBe(401);
    });

    it('re-establishes an expired session from the remember cookie, rotates the remember token and sets a fresh session', async () => {
      const clock = createClock(FIXED_NOW);
      const ctx = makeTestApp({ now: clock.now });
      app = ctx.app;
      await seedMember(ctx, { id: 7 });

      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });
      const originalSession = cookiePair(login, 'bw_session')!;
      const originalRemember = cookiePair(login, 'bw_remember')!;

      clock.advance(604_800 + 60);
      const expired = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: originalSession },
      });
      expect(expired.statusCode).toBe(401);

      const resumed = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: originalRemember },
      });
      expect(resumed.statusCode).toBe(200);
      expect(resumed.json().data.member.username).toBe('bob');

      const freshSession = cookiePair(resumed, 'bw_session')!;
      const rotatedRemember = cookiePair(resumed, 'bw_remember')!;
      expect(freshSession).toBeDefined();
      expect(freshSession).not.toBe(originalSession);
      expect(rotatedRemember).toBeDefined();
      expect(rotatedRemember).not.toBe(originalRemember);
      expect(findSetCookie(resumed, 'bw_remember')).toContain('Max-Age=31536000');

      const withFresh = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: freshSession },
      });
      expect(withFresh.statusCode).toBe(200);

      // Rotated selector means the old remember cookie is dead.
      const reusedOld = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: originalRemember },
      });
      expect(reusedOld.statusCode).toBe(401);

      // The rotated remember cookie still works later.
      clock.advance(604_800 + 60);
      const again = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: rotatedRemember },
      });
      expect(again.statusCode).toBe(200);
    });

    it('rejects expired or tampered remember tokens', async () => {
      const clock = createClock(FIXED_NOW);
      const ctx = makeTestApp({ now: clock.now });
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });
      const remember = cookiePair(login, 'bw_remember')!;
      const [selector, validator] = remember.slice('bw_remember='.length).split('.');

      const tampered = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: `bw_remember=${selector}.${validator}tampered` },
      });
      expect(tampered.statusCode).toBe(401);

      clock.advance(31_536_000 + 1);
      const expired = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: remember },
      });
      expect(expired.statusCode).toBe(401);
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    it('requires a valid CSRF token for cookie-auth logout, then revokes the session and clears the cookie', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;
      const csrf = login.json().data.csrf_token as string;

      const missing = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: sessionPair },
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
        url: '/api/v1/auth/logout',
        headers: { cookie: sessionPair, 'x-csrf-token': 'wrong-token' },
      });
      expect(wrong.statusCode).toBe(403);

      // Still authenticated after failed CSRF attempts.
      const stillMe = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionPair },
      });
      expect(stillMe.statusCode).toBe(200);

      // Token rotation invalidates the login-issued CSRF token.
      const rotated = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/csrf',
        headers: { cookie: sessionPair },
      });
      const newCsrf = rotated.json().data.csrf_token as string;

      const stale = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: sessionPair, 'x-csrf-token': csrf },
      });
      expect(stale.statusCode).toBe(403);

      const loggedOut = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: sessionPair, 'x-csrf-token': newCsrf },
      });
      expect(loggedOut.statusCode).toBe(200);
      expect(loggedOut.json()).toEqual({
        data: {},
        meta: {
          request_id: expect.any(String),
          timestamp: '2026-12-20T12:00:00.000Z',
        },
      });

      const cleared = findSetCookie(loggedOut, 'bw_session');
      expect(cleared).toBeDefined();
      expect(cleared).toContain('Max-Age=0');
      expect(cleared).toContain('HttpOnly');
      expect(cleared).toContain('SameSite=Lax');

      const after = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionPair },
      });
      expect(after.statusCode).toBe(401);

      const session = [...ctx.authRepository.sessions.values()].find(
        (s) => s.memberId === 7,
      )!;
      expect(session.revokedAt).not.toBeNull();
    });

    it('allows bearer logout without CSRF and revokes the presented session', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload(),
      });
      const sessionToken = cookieValue(login, 'bw_session')!;

      const logout = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { authorization: `Bearer ${sessionToken}` },
      });
      expect(logout.statusCode).toBe(200);
      expect(logout.json().data).toEqual({});

      const me = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { authorization: `Bearer ${sessionToken}` },
      });
      expect(me.statusCode).toBe(401);
    });

    it('revokes the remember token on logout and clears both cookies', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;
      const rememberPair = cookiePair(login, 'bw_remember')!;
      const csrf = login.json().data.csrf_token as string;

      const logout = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: {
          cookie: `${sessionPair}; ${rememberPair}`,
          'x-csrf-token': csrf,
        },
      });
      expect(logout.statusCode).toBe(200);
      expect(findSetCookie(logout, 'bw_session')).toContain('Max-Age=0');
      expect(findSetCookie(logout, 'bw_remember')).toContain('Max-Age=0');
      expect([...ctx.authRepository.rememberTokens.values()][0]!.revokedAt).not.toBeNull();

      const resumed = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: rememberPair },
      });
      expect(resumed.statusCode).toBe(401);
    });

    it('requires authentication for logout', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
      });
      expect(response.statusCode).toBe(401);
      expect(response.json().errors[0]).toMatchObject({ code: 'UNAUTHORIZED' });
    });

    it('revokes a remember-me token on logout with only a remember cookie, without rotating it or creating a session', async () => {
      const clock = createClock(FIXED_NOW);
      const ctx = makeTestApp({ now: clock.now, seedDefaultAuth: false });
      app = ctx.app;
      await seedMember(ctx, { id: 7 });

      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });
      const rememberPair = cookiePair(login, 'bw_remember')!;
      const sessionsBefore = ctx.authRepository.sessions.size;
      const token = [...ctx.authRepository.rememberTokens.values()][0]!;
      const selectorBefore = token.selector;

      // Session expired; only the remember cookie is presented.
      clock.advance(604_800 + 60);
      const logout = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: rememberPair },
      });

      expect(logout.statusCode).toBe(200);
      expect(ctx.authRepository.sessions.size).toBe(sessionsBefore);
      expect(token.selector).toBe(selectorBefore);
      expect(token.revokedAt).not.toBeNull();
      expect(findSetCookie(logout, 'bw_session')).toContain('Max-Age=0');
      expect(findSetCookie(logout, 'bw_remember')).toContain('Max-Age=0');
      expect(String(logout.headers['set-cookie'])).not.toContain('Max-Age=31536000');

      const after = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: rememberPair },
      });
      expect(after.statusCode).toBe(401);
    });

    it('does not rotate remember tokens, create sessions or set cookies when logout CSRF fails', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;
      const rememberPair = cookiePair(login, 'bw_remember')!;
      const token = [...ctx.authRepository.rememberTokens.values()][0]!;
      const selectorBefore = token.selector;
      const sessionsBefore = ctx.authRepository.sessions.size;

      const failed = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: `${sessionPair}; ${rememberPair}` },
      });

      expect(failed.statusCode).toBe(403);
      expect(failed.json().errors[0].code).toBe('CSRF_TOKEN_INVALID');
      expect(failed.headers['set-cookie']).toBeUndefined();
      expect(ctx.authRepository.sessions.size).toBe(sessionsBefore);
      expect(token.selector).toBe(selectorBefore);
      expect(token.revokedAt).toBeNull();

      const stillMe = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionPair },
      });
      expect(stillMe.statusCode).toBe(200);
    });

    it('revokes the remember token without side effects when the session cookie is expired and CSRF is missing', async () => {
      const clock = createClock(FIXED_NOW);
      const ctx = makeTestApp({ now: clock.now, seedDefaultAuth: false });
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;
      const rememberPair = cookiePair(login, 'bw_remember')!;
      const token = [...ctx.authRepository.rememberTokens.values()][0]!;
      const selectorBefore = token.selector;

      clock.advance(604_800 + 60);
      const sessionsBefore = ctx.authRepository.sessions.size;
      const logout = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: `${sessionPair}; ${rememberPair}` },
      });

      expect(logout.statusCode).toBe(200);
      expect(ctx.authRepository.sessions.size).toBe(sessionsBefore);
      expect(token.selector).toBe(selectorBefore);
      expect(token.revokedAt).not.toBeNull();
      expect(String(logout.headers['set-cookie'])).not.toContain('Max-Age=31536000');
    });
  });

  describe('POST /api/v1/auth/signup and confirm', () => {
    it('creates a MailToConfirm member with Argon2id hash, queues one confirmation email and logs the member in', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: signupPayload(),
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.data.member).toEqual({
        id: expect.any(String),
        username: 'newbie',
        name: 'newbie',
      });
      expect(body.data.session).toEqual({
        authenticated: true,
        member: body.data.member,
        roles: ['ROLE_USER'],
        csrf_token: expect.any(String),
        locale: 'en',
        translation_mode: false,
      });
      expect(body.meta).toEqual({
        request_id: expect.any(String),
        timestamp: '2026-12-20T12:00:00.000Z',
      });

      const sessionCookie = findSetCookie(response, 'bw_session');
      expect(sessionCookie).toContain('HttpOnly');
      expect(sessionCookie).toContain('SameSite=Lax');

      const memberId = Number(body.data.member.id);
      const member = ctx.authRepository.getMember(memberId)!;
      expect(member.status).toBe('MailToConfirm');
      expect(member.password).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/);
      expect(member.password).not.toContain(PASSWORD);
      const hasher = new PasswordHasher(ctx.authConfig.argon2);
      expect((await hasher.verify(PASSWORD, member.password)).valid).toBe(true);

      expect(ctx.authRepository.outbox).toHaveLength(1);
      const email = ctx.authRepository.outbox[0]!;
      expect(email.templateKey).toBe('auth.signup_confirm');
      expect(email.recipientMemberId).toBe(memberId);
      expect(email.toEmail).toBe('newbie@example.com');
      expect(email.locale).toBe('en');
      expect(email.payload).toMatchObject({ username: 'newbie' });
      const rawKey = email.payload.registration_key as string;
      expect(rawKey).toMatch(/^[a-z0-9]{64}$/);
      expect(JSON.stringify(email.payload)).not.toContain(PASSWORD);
      expect(JSON.stringify(email.payload)).not.toContain(member.password);

      // Only the hash is stored on the member; the raw key never appears in responses.
      expect(member.registrationKeyHash).toBe(sha256Hex(rawKey));
      expect(member.registrationKeyHash).not.toBe(rawKey);
      expect(response.body).not.toContain(rawKey);
      expect(response.body).not.toContain(PASSWORD);
      expect(response.body).not.toContain('newbie@example.com');

      // Signup auto-login works immediately with the returned cookie.
      const me = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionCookie!.split(';')[0]! },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().data.member.username).toBe('newbie');

      // And the new account can log in with its password.
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'newbie', password: PASSWORD },
      });
      expect(login.statusCode).toBe(200);
    });

    it('stores registration key hash and confirms signup via body + path registration_key', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const signup = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: signupPayload(),
      });
      expect(signup.statusCode).toBe(200);
      const rawKey = ctx.authRepository.outbox[0]!.payload.registration_key as string;
      const memberId = Number(signup.json().data.member.id);

      const mismatch = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/signup/confirm/newbie/${rawKey}`,
        payload: { registration_key: 'different-key' },
      });
      expect(mismatch.statusCode).toBe(422);
      expect(mismatch.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'registration_key',
      });

      const wrong = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup/confirm/newbie/wrong-key',
        payload: { registration_key: 'wrong-key' },
      });
      expect(wrong.statusCode).toBe(422);
      expect(wrong.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'registration_key',
      });

      const confirmed = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/signup/confirm/newbie/${rawKey}`,
        payload: { registration_key: rawKey },
      });
      expect(confirmed.statusCode).toBe(200);
      expect(confirmed.json().data).toEqual({
        member: { id: String(memberId), username: 'newbie', name: 'newbie' },
        session: {
          authenticated: false,
          member: { id: String(memberId), username: 'newbie', name: 'newbie' },
          roles: [],
        },
      });

      const member = ctx.authRepository.getMember(memberId)!;
      expect(member.status).toBe('MailConfirmed');
      expect(member.registrationKeyHash).toBeNull();

      const replay = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/signup/confirm/newbie/${rawKey}`,
        payload: { registration_key: rawKey },
      });
      expect(replay.statusCode).toBe(422);
      expect(replay.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'registration_key',
      });
    });

    it('confirms an Activated account to Active', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      const { id } = await seedMember(ctx, { id: 9, username: 'activated', email: 'activated@example.com', status: 'Activated' });
      const rawKey = 'a'.repeat(64);
      ctx.authRepository.members.get(id)!.registrationKeyHash = sha256Hex(rawKey);

      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/signup/confirm/activated/${rawKey}`,
        payload: { registration_key: rawKey },
      });
      expect(response.statusCode).toBe(200);
      expect(ctx.authRepository.getMember(id)?.status).toBe('Active');
      expect(ctx.authRepository.getMember(id)?.registrationKeyHash).toBeNull();
    });

    it('rejects duplicate usernames and emails case-insensitively with 422 field errors', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7, username: 'taken', email: 'taken@example.com' });

      const duplicateUsername = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: signupPayload({ username: 'TAKEN', email: 'fresh@example.com' }),
      });
      expect(duplicateUsername.statusCode).toBe(422);
      expect(duplicateUsername.json()).toEqual({
        errors: [
          {
            code: 'VALIDATION_FAILED',
            message: 'Username is already taken.',
            field: 'username',
          },
        ],
      });

      const duplicateEmail = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: signupPayload({ username: 'freshname', email: 'TAKEN@Example.com' }),
      });
      expect(duplicateEmail.statusCode).toBe(422);
      expect(duplicateEmail.json()).toEqual({
        errors: [
          {
            code: 'VALIDATION_FAILED',
            message: 'Email address is already registered.',
            field: 'email',
          },
        ],
      });
      expect(ctx.authRepository.outbox).toHaveLength(0);
    });

    it.each([
      [{ username: 'abc' }, 'username'],
      [{ username: '1abcd' }, 'username'],
      [{ username: 'ab--cd' }, 'username'],
      [{ username: 'retired_bob' }, 'username'],
      [{ username: 'x'.repeat(21) }, 'username'],
      [{ email: 'not-an-email' }, 'email'],
      [{ password: 'short' }, 'password'],
      [{ password: '        ' }, 'password'],
      [{ terms_privacy: false }, 'terms_privacy'],
      [{ terms_privacy: 'yes' }, 'terms_privacy'],
      [{ accommodation: 'maybe' }, 'accommodation'],
      [{ hosting_interest: 'abc' }, 'hosting_interest'],
      [{ unexpected: 'field' }, 'unexpected'],
      [{ locale: '' }, 'locale'],
    ])('rejects invalid signup body %j with 422 field %s', async (override, field) => {
      const ctx = makeTestApp();
      app = ctx.app;
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: signupPayload(override),
      });
      expect(response.statusCode).toBe(422);
      expect(response.json().errors).toEqual([
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          field,
          message: expect.any(String),
        }),
      ]);
      expect(ctx.authRepository.outbox).toHaveLength(0);
      expect(response.body).not.toContain(PASSWORD);
    });

    it('returns a safe 500 when signup persistence fails', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      ctx.authRepository.failWith = new Error('INSERT INTO bw.members failed secret');
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/signup',
        payload: signupPayload(),
      });
      expect(response.statusCode).toBe(500);
      expect(response.json().errors[0]).toMatchObject({ code: 'INTERNAL_ERROR' });
      expect(response.body).not.toContain('INSERT');
      expect(response.body).not.toContain('secret');
    });
  });

  describe('forgot / reset password', () => {
    async function requestReset(appInstance: FastifyInstance, identifier = 'bob') {
      return appInstance.inject({
        method: 'POST',
        url: '/api/v1/auth/password/forgot',
        payload: { username: identifier },
      });
    }

    function latestResetToken(repo: InMemoryAuthRepository): string {
      const email = [...repo.outbox]
        .reverse()
        .find((entry) => entry.templateKey === 'auth.password_reset');
      return email!.payload.token as string;
    }

    it('returns the same generic 200 for known and unknown identifiers and only enqueues mail for known ones', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7, username: 'bob', email: 'bob@example.com' });

      const known = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/password/forgot',
        payload: { username: 'BOB' },
      });
      const unknown = await requestReset(app, 'nobody@example.com');

      expect(known.statusCode).toBe(200);
      expect(unknown.statusCode).toBe(200);
      expect(known.json().data).toEqual({});
      expect(unknown.json().data).toEqual({});
      expect(unknown.json().meta.timestamp).toBe(known.json().meta.timestamp);
      expect(known.headers['set-cookie']).toBeUndefined();

      expect(ctx.authRepository.outbox).toHaveLength(1);
      const email = ctx.authRepository.outbox[0]!;
      expect(email.templateKey).toBe('auth.password_reset');
      expect(email.recipientMemberId).toBe(7);
      expect(email.toEmail).toBe('bob@example.com');
      const token = email.payload.token as string;
      expect(token).toMatch(/^[a-z0-9]{64}$/);
      expect(email.payload).toMatchObject({ username: 'bob' });
      expect(JSON.stringify(email.payload)).not.toContain(PASSWORD);

      expect(ctx.authRepository.passwordResets).toHaveLength(1);
      const reset = ctx.authRepository.passwordResets[0]!;
      expect(reset.memberId).toBe(7);
      expect(reset.tokenHash).toBe(sha256Hex(token));
      expect(reset.tokenHash).not.toBe(token);
      expect(reset.usedAt).toBeNull();
      expect(reset.expiresAt.toISOString()).toBe(
        new Date(FIXED_NOW.getTime() + 172_800_000).toISOString(),
      );

      // Also resolves by email.
      const byEmail = await requestReset(app, 'bob@example.com');
      expect(byEmail.statusCode).toBe(200);
      expect(ctx.authRepository.outbox).toHaveLength(2);
    });

    it('invalidates the previous reset token when a new one is requested', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });

      await requestReset(app);
      const firstToken = latestResetToken(ctx.authRepository);
      await requestReset(app);
      const secondToken = latestResetToken(ctx.authRepository);
      expect(secondToken).not.toBe(firstToken);
      expect(ctx.authRepository.passwordResets[0]!.usedAt).not.toBeNull();

      const firstAttempt = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/bob/${firstToken}`,
        payload: { password: NEW_PASSWORD },
      });
      expect(firstAttempt.statusCode).toBe(422);
      expect(firstAttempt.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'token',
      });

      const secondAttempt = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/bob/${secondToken}`,
        payload: { password: NEW_PASSWORD },
      });
      expect(secondAttempt.statusCode).toBe(200);
    });

    it('resets the password with a single-use token, revokes sessions and remember tokens and allows login with the new password', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });

      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: loginPayload({ remember_me: true }),
      });
      const sessionPair = cookiePair(login, 'bw_session')!;
      const rememberPair = cookiePair(login, 'bw_remember')!;

      await requestReset(app);
      const token = latestResetToken(ctx.authRepository);

      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/bob/${token}`,
        payload: { password: NEW_PASSWORD },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        data: {},
        meta: {
          request_id: expect.any(String),
          timestamp: '2026-12-20T12:00:00.000Z',
        },
      });

      const member = ctx.authRepository.getMember(7)!;
      const hasher = new PasswordHasher(ctx.authConfig.argon2);
      expect((await hasher.verify(NEW_PASSWORD, member.password)).valid).toBe(true);
      expect((await hasher.verify(PASSWORD, member.password)).valid).toBe(false);
      expect(member.password).toMatch(/^\$argon2id\$/);
      expect(ctx.authRepository.passwordResets.every((r) => r.usedAt !== null)).toBe(true);

      // All sessions and remember tokens of the member are revoked.
      const oldMe = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: sessionPair },
      });
      expect(oldMe.statusCode).toBe(401);
      const oldRemember = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: rememberPair },
      });
      expect(oldRemember.statusCode).toBe(401);
      const sessions = [...ctx.authRepository.sessions.values()].filter(
        (s) => s.memberId === 7,
      );
      expect(sessions.length).toBeGreaterThan(0);
      expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);
      expect(
        [...ctx.authRepository.rememberTokens.values()].every(
          (t) => t.revokedAt !== null,
        ),
      ).toBe(true);

      // Single use: replaying the same token fails.
      const replay = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/bob/${token}`,
        payload: { password: 'yet another passphrase' },
      });
      expect(replay.statusCode).toBe(422);
      expect(replay.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'token',
      });

      // Old password fails, new password succeeds.
      const oldLogin = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'bob', password: PASSWORD },
      });
      expect(oldLogin.statusCode).toBe(401);
      const newLogin = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'bob', password: NEW_PASSWORD },
      });
      expect(newLogin.statusCode).toBe(200);
    });

    it('rejects wrong username and expired tokens, and does not consume the token when the new password is invalid', async () => {
      const clock = createClock(FIXED_NOW);
      const ctx = makeTestApp({ now: clock.now });
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      await requestReset(app);
      const token = latestResetToken(ctx.authRepository);
      const before = ctx.authRepository.getMember(7)!.password;

      const wrongUsername = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/alice/${token}`,
        payload: { password: NEW_PASSWORD },
      });
      expect(wrongUsername.statusCode).toBe(422);
      expect(wrongUsername.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'token',
      });

      const shortPassword = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/bob/${token}`,
        payload: { password: 'short' },
      });
      expect(shortPassword.statusCode).toBe(422);
      expect(shortPassword.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'password',
      });
      expect(ctx.authRepository.passwordResets[0]!.usedAt).toBeNull();
      expect(ctx.authRepository.getMember(7)!.password).toBe(before);

      clock.advance(172_800 + 1);
      const expired = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/bob/${token}`,
        payload: { password: NEW_PASSWORD },
      });
      expect(expired.statusCode).toBe(422);
      expect(expired.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'token',
      });
      expect(ctx.authRepository.getMember(7)!.password).toBe(before);
    });

    it('validates forgot and reset request bodies with 422 strict errors', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const forgotMissing = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/password/forgot',
        payload: {},
      });
      expect(forgotMissing.statusCode).toBe(422);
      expect(forgotMissing.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'username',
      });

      const forgotUnknown = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/password/forgot',
        payload: { username: 'bob', unexpected: 1 },
      });
      expect(forgotUnknown.statusCode).toBe(422);
      expect(forgotUnknown.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'unexpected',
      });

      const resetMissing = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/password/reset/bob/token',
        payload: {},
      });
      expect(resetMissing.statusCode).toBe(422);
      expect(resetMissing.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'password',
      });

      const resetUnknown = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/password/reset/bob/token',
        payload: { password: NEW_PASSWORD, unexpected: true },
      });
      expect(resetUnknown.statusCode).toBe(422);
      expect(resetUnknown.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'unexpected',
      });
    });

    it('returns safe 500 envelopes when forgot/reset persistence fails', async () => {
      const ctx = makeTestApp();
      app = ctx.app;
      await seedMember(ctx, { id: 7 });
      await requestReset(app);
      const token = latestResetToken(ctx.authRepository);
      ctx.authRepository.failWith = new Error(
        'UPDATE bw.password_resets failed; SELECT token_hash FROM bw.password_resets secret',
      );

      const forgot = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/password/forgot',
        payload: { username: 'bob' },
      });
      expect(forgot.statusCode).toBe(500);
      expect(forgot.body).not.toContain('SELECT');
      expect(forgot.body).not.toContain('secret');

      const reset = await app.inject({
        method: 'POST',
        url: `/api/v1/auth/password/reset/bob/${token}`,
        payload: { password: NEW_PASSWORD },
      });
      expect(reset.statusCode).toBe(500);
      expect(reset.body).not.toContain('SELECT');
      expect(reset.body).not.toContain('secret');
    });
  });
});

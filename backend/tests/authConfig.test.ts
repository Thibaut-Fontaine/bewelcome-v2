import { describe, expect, it } from 'vitest';
import { loadAuthConfig } from '../src/auth/authConfig.js';

describe('loadAuthConfig', () => {
  it('uses safe local defaults and no secrets when the environment is empty', () => {
    expect(loadAuthConfig({})).toEqual({
      sessionCookieName: 'bw_session',
      rememberCookieName: 'bw_remember',
      cookieSecure: false,
      cookieSameSite: 'Lax',
      sessionTtlSeconds: 604_800,
      rememberTtlSeconds: 31_536_000,
      passwordResetTtlSeconds: 172_800,
      argon2: {
        memoryCost: 19_456,
        timeCost: 2,
        parallelism: 1,
        tagLength: 32,
      },
    });
  });

  it('defaults cookieSecure=true in production and allows explicit overrides', () => {
    expect(loadAuthConfig({ NODE_ENV: 'production' }).cookieSecure).toBe(true);
    expect(
      loadAuthConfig({ NODE_ENV: 'production', SESSION_COOKIE_SECURE: 'false' })
        .cookieSecure,
    ).toBe(false);
    expect(
      loadAuthConfig({ NODE_ENV: 'development', SESSION_COOKIE_SECURE: '1' })
        .cookieSecure,
    ).toBe(true);
  });

  it('reads cookie names, same-site, TTLs and Argon2 parameters from the environment', () => {
    const config = loadAuthConfig({
      SESSION_COOKIE_NAME: '__Host-bw_session',
      REMEMBER_COOKIE_NAME: 'bw_remember_dev',
      SESSION_COOKIE_SECURE: 'true',
      SESSION_COOKIE_SAME_SITE: 'Strict',
      SESSION_TTL_SECONDS: '3600',
      REMEMBER_TTL_SECONDS: '86400',
      PASSWORD_RESET_TTL_SECONDS: '600',
      ARGON2_MEMORY_KIB: '8192',
      ARGON2_TIME_COST: '3',
      ARGON2_PARALLELISM: '2',
      ARGON2_TAG_LENGTH: '64',
    });

    expect(config).toMatchObject({
      sessionCookieName: '__Host-bw_session',
      rememberCookieName: 'bw_remember_dev',
      cookieSecure: true,
      cookieSameSite: 'Strict',
      sessionTtlSeconds: 3600,
      rememberTtlSeconds: 86400,
      passwordResetTtlSeconds: 600,
      argon2: {
        memoryCost: 8192,
        timeCost: 3,
        parallelism: 2,
        tagLength: 64,
      },
    });
  });

  it.each([
    ['SESSION_TTL_SECONDS', '0'],
    ['SESSION_TTL_SECONDS', '-5'],
    ['SESSION_TTL_SECONDS', 'abc'],
    ['SESSION_TTL_SECONDS', '1.5'],
    ['REMEMBER_TTL_SECONDS', '0'],
    ['PASSWORD_RESET_TTL_SECONDS', 'nope'],
    ['SESSION_COOKIE_SAME_SITE', 'None'],
    ['SESSION_COOKIE_SAME_SITE', 'lax'],
    ['SESSION_COOKIE_SECURE', 'maybe'],
    ['SESSION_COOKIE_NAME', 'has space'],
    ['SESSION_COOKIE_NAME', 'has;semicolon'],
    ['REMEMBER_COOKIE_NAME', ''],
    ['ARGON2_MEMORY_KIB', 'abc'],
    ['ARGON2_TIME_COST', '0'],
    ['ARGON2_PARALLELISM', '0'],
    ['ARGON2_TAG_LENGTH', '4'],
  ])('rejects invalid %s=%s', (name, value) => {
    expect(() => loadAuthConfig({ [name]: value })).toThrow(new RegExp(name));
  });

  it('requires SESSION_COOKIE_SECURE=true for __Host- cookie names', () => {
    expect(() =>
      loadAuthConfig({ SESSION_COOKIE_NAME: '__Host-bw_session' }),
    ).toThrow(/SESSION_COOKIE_SECURE/);
    expect(() =>
      loadAuthConfig({
        SESSION_COOKIE_NAME: '__Host-bw_session',
        SESSION_COOKIE_SECURE: 'true',
      }),
    ).not.toThrow();
  });

  it('never includes unrelated secret environment values in validation errors', () => {
    const secret = 'postgres://user:very-secret@localhost:5432/db';
    try {
      loadAuthConfig({ SESSION_TTL_SECONDS: 'bad', DATABASE_URL: secret });
      throw new Error('expected loadAuthConfig to throw');
    } catch (error) {
      expect(String(error)).not.toContain('very-secret');
      expect(String(error)).not.toContain(secret);
    }
  });
});

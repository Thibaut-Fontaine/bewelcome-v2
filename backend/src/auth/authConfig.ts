import { ARGON2_DEFAULTS, type Argon2Params } from './password.js';

/**
 * Auth/session configuration loaded strictly from process environment
 * variables (no .env file is read). Defaults are safe for local development;
 * production deployments should use SESSION_COOKIE_SECURE=true (the default
 * when NODE_ENV=production) and may use a __Host- cookie name.
 */
export interface AuthConfig {
  sessionCookieName: string;
  rememberCookieName: string;
  cookieSecure: boolean;
  cookieSameSite: 'Lax' | 'Strict';
  sessionTtlSeconds: number;
  rememberTtlSeconds: number;
  passwordResetTtlSeconds: number;
  argon2: Argon2Params;
}

const MAX_TTL_SECONDS = 10 * 365 * 24 * 60 * 60; // 10 years
const MAX_ARGON2_MEMORY_KIB = 1_048_576; // 1 GiB
const COOKIE_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function parsePositiveInt(
  env: NodeJS.ProcessEnv,
  name: string,
  defaultValue: number,
  min: number,
  max: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${name}: must be an integer between ${min} and ${max}.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name}: must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function parseBoolean(
  env: NodeJS.ProcessEnv,
  name: string,
  defaultValue: boolean,
): boolean {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new Error(`Invalid ${name}: must be a boolean (true, false, 1 or 0).`);
}

function parseCookieName(
  env: NodeJS.ProcessEnv,
  name: string,
  defaultValue: string,
): string {
  const raw = env[name];
  const value = raw === undefined ? defaultValue : raw.trim();
  if (
    value === '' ||
    value.length > 128 ||
    !COOKIE_NAME_PATTERN.test(value)
  ) {
    throw new Error(
      `Invalid ${name}: must be a non-empty cookie name using RFC 6265 token characters (max 128).`,
    );
  }
  return value;
}

export function loadAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const nodeEnv = (env.NODE_ENV ?? '').trim();
  const cookieSecure = parseBoolean(env, 'SESSION_COOKIE_SECURE', nodeEnv === 'production');

  const rawSameSite =
    env.SESSION_COOKIE_SAME_SITE === undefined
      ? 'Lax'
      : env.SESSION_COOKIE_SAME_SITE.trim();
  if (rawSameSite !== 'Lax' && rawSameSite !== 'Strict') {
    throw new Error('Invalid SESSION_COOKIE_SAME_SITE: must be Lax or Strict.');
  }

  const sessionCookieName = parseCookieName(env, 'SESSION_COOKIE_NAME', 'bw_session');
  const rememberCookieName = parseCookieName(env, 'REMEMBER_COOKIE_NAME', 'bw_remember');

  if (sessionCookieName.startsWith('__Host-') && !cookieSecure) {
    throw new Error(
      'Invalid SESSION_COOKIE_NAME: __Host- cookies require SESSION_COOKIE_SECURE=true.',
    );
  }
  if (rememberCookieName.startsWith('__Host-') && !cookieSecure) {
    throw new Error(
      'Invalid REMEMBER_COOKIE_NAME: __Host- cookies require SESSION_COOKIE_SECURE=true.',
    );
  }

  return {
    sessionCookieName,
    rememberCookieName,
    cookieSecure,
    cookieSameSite: rawSameSite,
    sessionTtlSeconds: parsePositiveInt(
      env,
      'SESSION_TTL_SECONDS',
      7 * 24 * 60 * 60,
      1,
      MAX_TTL_SECONDS,
    ),
    rememberTtlSeconds: parsePositiveInt(
      env,
      'REMEMBER_TTL_SECONDS',
      365 * 24 * 60 * 60,
      1,
      MAX_TTL_SECONDS,
    ),
    passwordResetTtlSeconds: parsePositiveInt(
      env,
      'PASSWORD_RESET_TTL_SECONDS',
      2 * 24 * 60 * 60, // legacy reset link validity: 2 days
      1,
      MAX_TTL_SECONDS,
    ),
    argon2: {
      memoryCost: parsePositiveInt(
        env,
        'ARGON2_MEMORY_KIB',
        ARGON2_DEFAULTS.memoryCost,
        8,
        MAX_ARGON2_MEMORY_KIB,
      ),
      timeCost: parsePositiveInt(env, 'ARGON2_TIME_COST', ARGON2_DEFAULTS.timeCost, 1, 20),
      parallelism: parsePositiveInt(
        env,
        'ARGON2_PARALLELISM',
        ARGON2_DEFAULTS.parallelism,
        1,
        16,
      ),
      tagLength: parsePositiveInt(
        env,
        'ARGON2_TAG_LENGTH',
        ARGON2_DEFAULTS.tagLength,
        16,
        64,
      ),
    },
  };
}

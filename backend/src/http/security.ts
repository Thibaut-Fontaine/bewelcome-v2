import type { FastifyInstance } from 'fastify';

export const DEFAULT_BODY_LIMIT_BYTES = 1_048_576; // 1 MiB
export const MIN_BODY_LIMIT_BYTES = 256;
export const MAX_BODY_LIMIT_BYTES = 10 * 1_048_576; // 10 MiB
export const HSTS_MAX_AGE_SECONDS = 31_536_000; // 1 year

export interface SecurityConfig {
  /** Send Strict-Transport-Security. Keep false for plain local HTTP. */
  enableHsts: boolean;
  hstsMaxAgeSeconds: number;
  /** Trust X-Forwarded-* headers. Only enable behind a trusted reverse proxy. */
  trustProxy: boolean;
  /** Fastify request body limit in bytes. */
  bodyLimitBytes: number;
}

export const DEFAULT_SECURITY_CONFIG: SecurityConfig = Object.freeze({
  enableHsts: false,
  hstsMaxAgeSeconds: HSTS_MAX_AGE_SECONDS,
  trustProxy: false,
  bodyLimitBytes: DEFAULT_BODY_LIMIT_BYTES,
});

/**
 * Paths that must never be written into the request log. Covers credentials,
 * session cookies, CSRF tokens, bearer tokens and sensitive request fields.
 */
export const REQUEST_LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["proxy-authorization"]',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.current',
  'req.body.token',
  'req.body.registration_key',
  'req.body.password_confirmation',
] as const;

function parseBooleanEnv(
  env: NodeJS.ProcessEnv,
  name: string,
  defaultValue: boolean,
): boolean {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new Error(`Invalid ${name}: must be a boolean (true, false, 1 or 0).`);
}

function parseBodyLimitEnv(env: NodeJS.ProcessEnv): number {
  const raw = env.BODY_LIMIT_BYTES;
  if (raw === undefined || raw.trim() === '') return DEFAULT_BODY_LIMIT_BYTES;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `Invalid BODY_LIMIT_BYTES: must be an integer between ${MIN_BODY_LIMIT_BYTES} and ${MAX_BODY_LIMIT_BYTES}.`,
    );
  }
  const value = Number(trimmed);
  if (
    !Number.isSafeInteger(value) ||
    value < MIN_BODY_LIMIT_BYTES ||
    value > MAX_BODY_LIMIT_BYTES
  ) {
    throw new Error(
      `Invalid BODY_LIMIT_BYTES: must be an integer between ${MIN_BODY_LIMIT_BYTES} and ${MAX_BODY_LIMIT_BYTES}.`,
    );
  }
  return value;
}

/**
 * Loads HTTP hardening configuration from process environment variables.
 * Error messages never echo other environment values (such as DATABASE_URL).
 */
export function loadSecurityConfig(
  env: NodeJS.ProcessEnv = process.env,
): SecurityConfig {
  return {
    enableHsts: parseBooleanEnv(env, 'ENABLE_HSTS', false),
    hstsMaxAgeSeconds: HSTS_MAX_AGE_SECONDS,
    trustProxy: parseBooleanEnv(env, 'TRUST_PROXY', false),
    bodyLimitBytes: parseBodyLimitEnv(env),
  };
}

/**
 * Adds baseline security headers to every response (including errors and 404s)
 * and prevents caching of API responses. All headers are static strings, so no
 * user input is ever reflected into a header.
 */
export function registerSecurityHeaders(
  app: FastifyInstance,
  config: SecurityConfig,
): void {
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');
    reply.header(
      'permissions-policy',
      'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
    );
    reply.header(
      'content-security-policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (config.enableHsts) {
      reply.header(
        'strict-transport-security',
        `max-age=${config.hstsMaxAgeSeconds}; includeSubDomains`,
      );
    }
    // Fastify does not add X-Powered-By by default; remove it defensively.
    if (reply.getHeader('x-powered-by') !== undefined) {
      reply.removeHeader('x-powered-by');
    }
    // API responses are dynamic and may contain member or session data.
    const path = request.url.split('?')[0] ?? '';
    if (path.startsWith('/api/v1/')) {
      reply.header('cache-control', 'no-store');
    }
    return payload;
  });
}

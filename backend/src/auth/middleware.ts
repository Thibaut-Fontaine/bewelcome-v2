import type {
  FastifyReply,
  FastifyRequest,
  preHandlerHookHandler,
} from 'fastify';
import { ERROR_CODES, errorEnvelope } from '../http/errors.js';
import type { AuthConfig } from './authConfig.js';
import {
  appendSetCookie,
  parseCookieHeader,
  rememberCookieHeader,
  sessionCookieHeader,
} from './cookies.js';
import { hasAnyRole } from './roles.js';
import type { AuthService } from './service.js';
import { parseRememberValue, tokenMatchesHash } from './tokens.js';
import type { AuthContext } from './types.js';

export interface AuthGuardDeps {
  authService: AuthService;
  authConfig: AuthConfig;
  now?: () => Date;
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function attachAuth(request: FastifyRequest, context: AuthContext): void {
  request.auth = context;
  request.member = context.member;
}

export interface ResolveAuthOptions {
  /**
   * How to handle a remember-me cookie when no valid session/bearer exists:
   * - 'rotate' (default): rotate the remember token, create a fresh session and
   *   set cookies on the reply.
   * - 'validate_only': validate the remember token and return a remember-only
   *   context (sessionId null) WITHOUT rotating it or creating a session/cookie.
   *   Used by logout and other paths that must not cause auth side effects.
   */
  rememberMe?: 'rotate' | 'validate_only';
}

/**
 * Resolves authentication for a request:
 *   1. `Authorization: Bearer <opaque token>` (CSRF not required; no fallback
 *      to cookies when an Authorization header is present).
 *   2. Web session cookie (hashed opaque token looked up in bw.auth_sessions).
 *   3. Remember-me cookie fallback (rotates selector/validator, creates a fresh
 *      session, and sets new cookies on the reply; or validate-only on logout).
 * Returns null when anonymous/invalid. Does not send an error response.
 */
export async function resolveRequestAuth(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AuthGuardDeps,
  options: ResolveAuthOptions = {},
): Promise<AuthContext | null> {
  const now = deps.now ? deps.now() : new Date();
  const authorization = request.headers.authorization;

  if (typeof authorization === 'string' && authorization.trim() !== '') {
    const match = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(authorization.trim());
    if (!match) return null;
    const resolved = await deps.authService.resolveSession(match[1]!, now);
    if (!resolved) return null;
    const context: AuthContext = { method: 'bearer', ...resolved };
    attachAuth(request, context);
    return context;
  }

  const cookies = parseCookieHeader(request.headers.cookie);

  const sessionToken = cookies.get(deps.authConfig.sessionCookieName);
  if (sessionToken) {
    const resolved = await deps.authService.resolveSession(sessionToken, now);
    if (resolved) {
      const rememberRaw = cookies.get(deps.authConfig.rememberCookieName);
      const rememberParsed = rememberRaw ? parseRememberValue(rememberRaw) : null;
      const context: AuthContext = {
        method: 'cookie',
        ...resolved,
        rememberSelector: rememberParsed?.selector ?? null,
      };
      attachAuth(request, context);
      return context;
    }
  }

  const rememberValue = cookies.get(deps.authConfig.rememberCookieName);
  if (rememberValue) {
    if (options.rememberMe === 'validate_only') {
      const validated = await deps.authService.resolveRememberMe(rememberValue, now);
      if (validated) {
        const context: AuthContext = {
          method: 'cookie',
          sessionId: null,
          sessionTokenHash: '',
          csrfTokenHash: null,
          member: validated.member,
          roles: validated.roles,
          rememberSelector: validated.selector,
          rememberOnly: true,
        };
        attachAuth(request, context);
        return context;
      }
    } else {
      const issued = await deps.authService.loginFromRememberMe(rememberValue, now);
      if (issued) {
        appendSetCookie(
          reply,
          sessionCookieHeader(deps.authConfig, issued.sessionToken),
        );
        if (issued.rememberCookieValue) {
          appendSetCookie(
            reply,
            rememberCookieHeader(deps.authConfig, issued.rememberCookieValue),
          );
        }
        const context: AuthContext = {
          method: 'cookie',
          ...issued.auth,
          rememberSelector: parseRememberValue(rememberValue)?.selector ?? null,
        };
        attachAuth(request, context);
        return context;
      }
    }
  }

  return null;
}

/**
 * Require session cookie or Bearer auth. Populates request.member and
 * request.auth. Missing/invalid/expired authentication -> 401 UNAUTHORIZED.
 */
export function requireAuth(
  deps: AuthGuardDeps,
  options: ResolveAuthOptions = {},
): preHandlerHookHandler {
  return async (request, reply) => {
    const context = await resolveRequestAuth(request, reply, deps, options);
    if (!context) {
      return reply.code(401).send(
        errorEnvelope({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Authentication required.',
        }),
      );
    }
  };
}

export interface CsrfGuardOptions {
  /**
   * Allow cookie-authenticated unsafe requests whose context is remember-only
   * (logout). There is no session-bound CSRF token in that case; no auth side
   * effects occur because the token is only validated, never rotated.
   */
  allowRememberOnly?: boolean;
}

/**
 * CSRF guard for cookie-authenticated unsafe requests (POST/PUT/PATCH/DELETE).
 * Requires `X-CSRF-Token` to match the session-bound CSRF hash; Bearer auth
 * (and safe methods) are skipped. Must run after requireAuth.
 */
export function requireCsrf(
  deps: AuthGuardDeps,
  options: CsrfGuardOptions = {},
): preHandlerHookHandler {
  void deps;
  return async (request, reply) => {
    const auth = request.auth;
    if (!auth) {
      return reply.code(401).send(
        errorEnvelope({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Authentication required.',
        }),
      );
    }
    if (auth.method !== 'cookie' || !UNSAFE_METHODS.has(request.method.toUpperCase())) {
      return;
    }
    if (auth.rememberOnly && options.allowRememberOnly) {
      return;
    }
    const rawHeader = request.headers['x-csrf-token'];
    const headerToken = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const valid =
      typeof headerToken === 'string' &&
      headerToken.length > 0 &&
      auth.csrfTokenHash !== null &&
      tokenMatchesHash(headerToken, auth.csrfTokenHash);
    if (!valid) {
      return reply.code(403).send(
        errorEnvelope({
          code: ERROR_CODES.CSRF_TOKEN_INVALID,
          message: 'Missing or invalid CSRF token.',
        }),
      );
    }
  };
}

/**
 * Role guard skeleton reading the role list resolved server-side from
 * bw.right_volunteers/bw.rights (ROLE_ADMIN_<RIGHT> + ROLE_ADMIN). Multiple
 * requested roles are any-of (OR). Must run after requireAuth.
 */
export function requireRole(roles: readonly string[]): preHandlerHookHandler {
  const required = [...roles];
  return async (request, reply) => {
    const auth = request.auth;
    if (!auth) {
      return reply.code(401).send(
        errorEnvelope({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Authentication required.',
        }),
      );
    }
    if (!hasAnyRole(auth.roles, required)) {
      return reply.code(403).send(
        errorEnvelope({
          code: ERROR_CODES.FORBIDDEN,
          message: 'Insufficient permissions.',
        }),
      );
    }
  };
}

/**
 * Self-ownership guard skeleton for future member-scoped routes: compares the
 * named route param (default `username`, case-insensitive like citext) with
 * the authenticated member's username. Must run after requireAuth.
 */
export function requireSelf(paramName = 'username'): preHandlerHookHandler {
  return async (request, reply) => {
    const auth = request.auth;
    if (!auth) {
      return reply.code(401).send(
        errorEnvelope({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Authentication required.',
        }),
      );
    }
    const params = request.params as Record<string, unknown> | undefined;
    const raw = params?.[paramName];
    const requested = typeof raw === 'string' ? raw : '';
    if (
      requested === '' ||
      requested.toLowerCase() !== auth.member.username.toLowerCase()
    ) {
      return reply.code(403).send(
        errorEnvelope({
          code: ERROR_CODES.FORBIDDEN,
          message: 'Insufficient permissions.',
        }),
      );
    }
  };
}

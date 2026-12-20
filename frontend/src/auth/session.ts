import { queryOptions } from '@tanstack/react-query';
import { getCurrentSession } from '../api/client';
import type { AuthSession, MemberSummary } from '../api/types';

/**
 * Auth session state (M8 foundation).
 *
 * Canonical contract paths (backend/src/routes/auth.ts):
 * - GET /api/v1/auth/me -> 200 { data: AuthSession } or 401 UNAUTHORIZED
 * - GET /api/v1/auth/csrf -> 200 { data: { csrf_token } }; requires a session
 * `/auth/me` does not return csrf_token; login/signup do.
 */

export const AUTH_SESSION_QUERY_KEY = ['auth', 'me'] as const;
export const DEFAULT_RETURN_TO = '/search/locations';

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated' | 'unavailable';

export function anonymousAuthSession(): AuthSession {
  return { authenticated: false, member: null, roles: [] };
}

/**
 * Validate a post-login return path. Only same-origin relative paths are
 * accepted (no absolute/protocol-relative URLs, backslash tricks, control
 * characters or non-path values); everything else falls back to `fallback`.
 */
export function sanitizeReturnTo(raw: string | null | undefined, fallback: string = DEFAULT_RETURN_TO): string {
  if (typeof raw !== 'string') return fallback;
  const value = raw.trim();
  if (value === '' || !value.startsWith('/') || value.startsWith('//')) return fallback;
  if (value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const origin = typeof window !== 'undefined' && window.location ? window.location.origin : 'http://localhost';
    const url = new URL(value, origin);
    if (url.origin !== origin) return fallback;
    // Avoid auth-page redirect loops if a stale returnTo points at an auth screen.
    if (
      url.pathname === '/login' ||
      url.pathname === '/signup' ||
      url.pathname === '/forgot-password' ||
      url.pathname.startsWith('/reset-password')
    ) {
      return fallback;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

/** True when the normalized session represents an authenticated member. */
export function isAuthenticatedSession(session: AuthSession | null | undefined): boolean {
  return Boolean(session?.authenticated === true && session.member);
}

/** Extract the safe member summary from a session (null when anonymous). */
export function getSessionMember(session: AuthSession | null | undefined): MemberSummary | null {
  if (!isAuthenticatedSession(session)) return null;
  return session?.member ?? null;
}

/** Shared TanStack Query options for GET /api/v1/auth/me. */
export function sessionQueryOptions() {
  return queryOptions({
    queryKey: AUTH_SESSION_QUERY_KEY,
    queryFn: ({ signal }) => getCurrentSession(signal),
    staleTime: 30_000,
  });
}

import type { FastifyReply } from 'fastify';
import type { AuthConfig } from './authConfig.js';

export interface CookieSerializeOptions {
  maxAgeSeconds: number;
  secure: boolean;
  sameSite: 'Lax' | 'Strict';
  path?: string;
  httpOnly?: boolean;
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieSerializeOptions,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? '/'}`,
    `Max-Age=${Math.floor(options.maxAgeSeconds)}`,
  ];
  if (options.httpOnly !== false) {
    parts.push('HttpOnly');
  }
  parts.push(`SameSite=${options.sameSite}`);
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function serializeClearedCookie(
  name: string,
  options: { secure: boolean; sameSite: 'Lax' | 'Strict'; path?: string },
): string {
  const parts = [
    `${name}=`,
    `Path=${options.path ?? '/'}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    `SameSite=${options.sameSite}`,
  ];
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

/** Parses a Cookie request header into a name -> decoded value map. */
export function parseCookieHeader(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (typeof header !== 'string' || header.trim() === '') {
    return cookies;
  }
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (trimmed === '') continue;
    const separator = trimmed.indexOf('=');
    if (separator <= 0) continue;
    const name = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    if (name === '' || cookies.has(name)) continue;
    let value = rawValue;
    try {
      value = decodeURIComponent(rawValue);
    } catch {
      value = rawValue;
    }
    cookies.set(name, value);
  }
  return cookies;
}

/** Appends a Set-Cookie header without clobbering previous cookies. */
export function appendSetCookie(reply: FastifyReply, cookie: string): void {
  const existing = reply.getHeader('set-cookie');
  if (existing === undefined) {
    reply.header('set-cookie', cookie);
    return;
  }
  if (Array.isArray(existing)) {
    reply.header('set-cookie', [...existing.map(String), cookie]);
    return;
  }
  reply.header('set-cookie', [String(existing), cookie]);
}

export function sessionCookieHeader(config: AuthConfig, rawToken: string): string {
  return serializeCookie(config.sessionCookieName, rawToken, {
    maxAgeSeconds: config.sessionTtlSeconds,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
    httpOnly: true,
  });
}

export function rememberCookieHeader(config: AuthConfig, rawValue: string): string {
  return serializeCookie(config.rememberCookieName, rawValue, {
    maxAgeSeconds: config.rememberTtlSeconds,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
    httpOnly: true,
  });
}

export function clearSessionCookieHeader(config: AuthConfig): string {
  return serializeClearedCookie(config.sessionCookieName, {
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
  });
}

export function clearRememberCookieHeader(config: AuthConfig): string {
  return serializeClearedCookie(config.rememberCookieName, {
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
  });
}

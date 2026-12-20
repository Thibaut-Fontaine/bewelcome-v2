import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** SHA-256 hex digest (used to store opaque session/CSRF/reset tokens hashed). */
export function sha256Hex(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hashToken(raw: string): string {
  return sha256Hex(raw);
}

/** Cryptographically random URL-safe token (default 256 bits). */
export function randomBase64Url(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

/** Cryptographically random lowercase hex token (default 256 bits). */
export function randomHex(byteLength = 32): string {
  return randomBytes(byteLength).toString('hex');
}

/** Constant-time comparison for equal-length hex/string digests. */
export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Checks a raw token against a stored SHA-256 hex digest in constant time. */
export function tokenMatchesHash(rawToken: string, storedHashHex: string): boolean {
  if (storedHashHex.length === 0) return false;
  return constantTimeEqualHex(sha256Hex(rawToken), storedHashHex);
}

/** Remember-me cookie value: `<32-hex selector>.<base64url validator>`. */
export function formatRememberValue(selector: string, validator: string): string {
  return `${selector}.${validator}`;
}

export function parseRememberValue(
  raw: string,
): { selector: string; validator: string } | null {
  if (raw.length > 256) return null;
  const separator = raw.indexOf('.');
  if (separator <= 0 || separator !== raw.lastIndexOf('.')) return null;
  const selector = raw.slice(0, separator);
  const validator = raw.slice(separator + 1);
  if (!/^[0-9a-f]{32}$/.test(selector)) return null;
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(validator)) return null;
  return { selector, validator };
}

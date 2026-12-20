import { describe, expect, it } from 'vitest';
import { DEFAULT_RETURN_TO, sanitizeReturnTo } from '../auth/session';

describe('sanitizeReturnTo', () => {
  it('accepts same-origin relative paths including query strings', () => {
    expect(sanitizeReturnTo('/search/locations')).toBe('/search/locations');
    expect(sanitizeReturnTo('/search/locations?keywords=vegan&page=2')).toBe(
      '/search/locations?keywords=vegan&page=2',
    );
  });

  it('rejects absolute and protocol-relative URLs', () => {
    expect(sanitizeReturnTo('https://evil.example/phish')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('http://evil.example')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('//evil.example/phish')).toBe(DEFAULT_RETURN_TO);
  });

  it('rejects script URLs, backslash tricks and non-path values', () => {
    expect(sanitizeReturnTo('javascript:alert(1)')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('/\\evil.example')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('search/locations')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo(undefined)).toBe(DEFAULT_RETURN_TO);
  });

  it('uses a caller-supplied fallback', () => {
    expect(sanitizeReturnTo('https://evil.example', '/login')).toBe('/login');
  });
});

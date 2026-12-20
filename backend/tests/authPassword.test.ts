import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ARGON2_DEFAULTS,
  PasswordHasher,
  legacyPasswordHash,
} from '../src/auth/password.js';

const FAST = { memoryCost: 1024, timeCost: 1, parallelism: 1, tagLength: 32 };
const PASSWORD = 'correct horse battery staple';

describe('PasswordHasher (Argon2id via node:crypto)', () => {
  it('hashes with Argon2id in a self-describing PHC-style format with a random salt', async () => {
    const hasher = new PasswordHasher(FAST);
    const first = await hasher.hash(PASSWORD);
    const second = await hasher.hash(PASSWORD);

    expect(first).toMatch(
      /^\$argon2id\$v=19\$m=1024,t=1,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/,
    );
    expect(second).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain(PASSWORD);
  });

  it('verifies the correct password and rejects a wrong one', async () => {
    const hasher = new PasswordHasher(FAST);
    const stored = await hasher.hash(PASSWORD);

    expect(await hasher.verify(PASSWORD, stored)).toEqual({
      valid: true,
      needsRehash: false,
    });
    expect(await hasher.verify('wrong password', stored)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('accepts unicode and long passwords and emits default OWASP-baseline parameters', async () => {
    expect(ARGON2_DEFAULTS).toEqual({
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
      tagLength: 32,
    });
    const hasher = new PasswordHasher(FAST);
    const password = `pässwörd-🔐-${'x'.repeat(200)}`;
    const stored = await hasher.hash(password);
    expect((await hasher.verify(password, stored)).valid).toBe(true);
  });

  it('flags needsRehash when the stored Argon2 parameters differ from the current policy', async () => {
    const oldHasher = new PasswordHasher(FAST);
    const stored = await oldHasher.hash(PASSWORD);
    const strongerHasher = new PasswordHasher({ ...FAST, memoryCost: 2048, timeCost: 2 });

    expect(await strongerHasher.verify(PASSWORD, stored)).toEqual({
      valid: true,
      needsRehash: true,
    });
    expect(await strongerHasher.verify('nope', stored)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('does not throw or accept malformed or plaintext stored values', async () => {
    const hasher = new PasswordHasher(FAST);
    for (const stored of [
      '',
      'plaintext-password',
      '$argon2id$v=19$m=abc,t=1,p=1$c2FsdA$aGFzaA',
      '$argon2id$v=19$m=1024,t=1,p=1$!!!$!!!',
      '$argon2id$v=19$m=999999999,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNo',
      '$2y$10$not-supported',
    ]) {
      expect(await hasher.verify(PASSWORD, stored)).toEqual({
        valid: false,
        needsRehash: false,
      });
    }
  });
});

describe('legacy password hash adapter (OQ-09)', () => {
  function phpLegacyHash(password: string): string {
    const inner = createHash('sha1').update(Buffer.from(password, 'utf8')).digest();
    const outer = createHash('sha1').update(inner).digest('hex').toUpperCase();
    return `*${outer}`;
  }

  it('matches the legacy PHP LegacyPasswordHasher format', () => {
    expect(legacyPasswordHash('secret')).toBe(phpLegacyHash('secret'));
    expect(legacyPasswordHash('secret')).toMatch(/^\*[0-9A-F]{40}$/);
    expect(legacyPasswordHash('secret')).not.toContain('secret');
  });

  it('verifies a legacy hash and reports needsRehash=true', async () => {
    const hasher = new PasswordHasher(FAST);
    const stored = phpLegacyHash('legacy-password');

    expect(await hasher.verify('legacy-password', stored)).toEqual({
      valid: true,
      needsRehash: true,
    });
    expect(await hasher.verify('wrong', stored)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('treats legacy-looking garbage safely', async () => {
    const hasher = new PasswordHasher(FAST);
    expect((await hasher.verify('x', '*NOT-HEX')).valid).toBe(false);
    expect((await hasher.verify('x', '*deadbeef')).valid).toBe(false);
  });
});

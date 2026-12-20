import {
  argon2 as argon2Callback,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { PasswordHasher as PasswordHasherInterface } from './types.js';

export interface Argon2Params {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
  tagLength: number;
}

/** OWASP Password Storage Cheat Sheet baseline for Argon2id (19 MiB, t=2, p=1). */
export const ARGON2_DEFAULTS: Readonly<Argon2Params> = Object.freeze({
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  tagLength: 32,
});

const PHC_ARGON2ID_PATTERN =
  /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/]{16,128})\$([A-Za-z0-9+/]{16,128})$/;
const LEGACY_PATTERN = /^\*[0-9A-Fa-f]{40}$/;

function encodeB64(buffer: Buffer): string {
  return buffer.toString('base64').replace(/=+$/, '');
}

function decodeB64(value: string): Buffer | null {
  if (!/^[A-Za-z0-9+/]+$/.test(value)) return null;
  const buffer = Buffer.from(value, 'base64');
  return buffer.length > 0 ? buffer : null;
}

function deriveArgon2(
  params: Argon2Params,
  message: Buffer,
  nonce: Buffer,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2Callback(
      'argon2id',
      {
        message,
        nonce,
        parallelism: params.parallelism,
        tagLength: params.tagLength,
        memory: params.memoryCost,
        passes: params.timeCost,
      },
      (error, derivedKey) => {
        if (error) {
          reject(error);
        } else {
          resolve(derivedKey);
        }
      },
    );
  });
}

/**
 * Legacy BeWelcome PHP `LegacyPasswordHasher` format:
 * `'*' . strtoupper(sha1(sha1(pw, true)))`.
 * Kept read-only for verify+rehash on successful login; never written for new
 * passwords.
 */
export function legacyPasswordHash(password: string): string {
  const inner = createHash('sha1').update(Buffer.from(password, 'utf8')).digest();
  const outer = createHash('sha1').update(inner).digest('hex').toUpperCase();
  return `*${outer}`;
}

export interface PasswordVerifyResult {
  valid: boolean;
  needsRehash: boolean;
}

/**
 * Argon2id password hasher backed by Node 24's built-in `node:crypto` Argon2
 * implementation (no native npm dependency), with a legacy verifier/rehash
 * adapter for BeWelcome's old SHA-1 format.
 */
export class PasswordHasher implements PasswordHasherInterface {
  constructor(private readonly params: Argon2Params = { ...ARGON2_DEFAULTS }) {}

  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const tag = await deriveArgon2(this.params, Buffer.from(password, 'utf8'), salt);
    const { memoryCost, timeCost, parallelism } = this.params;
    return `$argon2id$v=19$m=${memoryCost},t=${timeCost},p=${parallelism}$${encodeB64(salt)}$${encodeB64(tag)}`;
  }

  async verify(password: string, stored: string): Promise<PasswordVerifyResult> {
    if (stored.startsWith('$argon2id$')) {
      return this.verifyArgon2(password, stored);
    }
    if (LEGACY_PATTERN.test(stored)) {
      const expected = legacyPasswordHash(password);
      const valid = timingSafeEqual(
        Buffer.from(stored.toUpperCase(), 'utf8'),
        Buffer.from(expected, 'utf8'),
      );
      return { valid, needsRehash: valid };
    }
    return { valid: false, needsRehash: false };
  }

  private async verifyArgon2(
    password: string,
    stored: string,
  ): Promise<PasswordVerifyResult> {
    const match = PHC_ARGON2ID_PATTERN.exec(stored);
    if (!match) return { valid: false, needsRehash: false };

    const memoryCost = Number(match[1]);
    const timeCost = Number(match[2]);
    const parallelism = Number(match[3]);
    const salt = decodeB64(match[4]!);
    const expectedTag = decodeB64(match[5]!);
    if (
      salt === null ||
      expectedTag === null ||
      !Number.isSafeInteger(memoryCost) ||
      memoryCost < 8 ||
      memoryCost > 262_144 ||
      timeCost < 1 ||
      timeCost > 20 ||
      parallelism < 1 ||
      parallelism > 16 ||
      salt.length < 8 ||
      salt.length > 64 ||
      expectedTag.length < 16 ||
      expectedTag.length > 64
    ) {
      return { valid: false, needsRehash: false };
    }

    const storedParams: Argon2Params = {
      memoryCost,
      timeCost,
      parallelism,
      tagLength: expectedTag.length,
    };
    try {
      const actualTag = await deriveArgon2(
        storedParams,
        Buffer.from(password, 'utf8'),
        salt,
      );
      if (actualTag.length !== expectedTag.length) {
        return { valid: false, needsRehash: false };
      }
      const valid = timingSafeEqual(actualTag, expectedTag);
      const needsRehash =
        valid &&
        (memoryCost !== this.params.memoryCost ||
          timeCost !== this.params.timeCost ||
          parallelism !== this.params.parallelism ||
          expectedTag.length !== this.params.tagLength);
      return { valid, needsRehash };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }
}

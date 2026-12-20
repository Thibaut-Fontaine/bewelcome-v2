import { randomUUID } from 'node:crypto';
import type { AuthConfig } from './authConfig.js';
import { PasswordHasher } from './password.js';
import { deriveRoles } from './roles.js';
import {
  formatRememberValue,
  parseRememberValue,
  randomBase64Url,
  randomHex,
  sha256Hex,
  tokenMatchesHash,
} from './tokens.js';
import {
  AccountConflictError,
  type AuthMember,
  type AuthRepository,
  type AuthSessionRecord,
  type OutboxEmailInput,
  type PasswordHasher as PasswordHasherLike,
} from './types.js';

/** Legacy `Member::isDeniedAccess()` allowlist (develop MemberStatusType). */
export const ALLOWED_LOGIN_STATUSES = [
  'Active',
  'OutOfRemind',
  'Activated',
  'MailConfirmed',
  'MailToConfirm',
] as const;

export function isAllowedLoginStatus(status: string): boolean {
  return (ALLOWED_LOGIN_STATUSES as readonly string[]).includes(status);
}

export interface MemberSummary {
  id: string;
  username: string;
  name: string;
}

export function toMemberSummary(member: AuthMember): MemberSummary {
  return {
    id: String(member.id),
    username: member.username,
    name: member.name ?? member.username,
  };
}

export interface SessionAuth {
  sessionId: string;
  sessionTokenHash: string;
  csrfTokenHash: string | null;
  member: AuthMember;
  roles: string[];
}

export interface IssuedAuth {
  sessionToken: string;
  csrfToken: string;
  rememberCookieValue: string | null;
  auth: SessionAuth;
}

export type LoginOutcome =
  | { ok: true; issued: IssuedAuth }
  | { ok: false; reason: 'invalid' | 'disabled' };

export type SignupOutcome =
  | { ok: true; issued: IssuedAuth; member: AuthMember }
  | { ok: false; conflictField: 'username' | 'email' };

export interface SignupInput {
  username: string;
  email: string;
  password: string;
  locale: string | null;
  accommodation: 'yes' | 'no' | null;
  hostingInterest: number | null;
}

export interface AuthServiceOptions {
  repository: AuthRepository;
  config: AuthConfig;
  hasher?: PasswordHasherLike;
  now?: () => Date;
}

export const SIGNUP_CONFIRM_TEMPLATE = 'auth.signup_confirm';
export const PASSWORD_RESET_TEMPLATE = 'auth.password_reset';

/**
 * Core authentication/session business logic, independent of HTTP and SQL.
 * Session, CSRF, remember-me and password-reset tokens are opaque random
 * values whose hashes (SHA-256) are persisted in their auth tables. Signup
 * confirmation keys and password-reset tokens are additionally placed in the
 * bw.email_outbox payload for the future mail worker; they are never returned
 * in API responses or logs.
 */
export class AuthService {
  private readonly repository: AuthRepository;
  private readonly config: AuthConfig;
  private readonly hasher: PasswordHasherLike;
  private readonly nowFn: () => Date;
  private dummyHashPromise: Promise<string> | null = null;

  constructor(options: AuthServiceOptions) {
    this.repository = options.repository;
    this.config = options.config;
    this.hasher = options.hasher ?? new PasswordHasher(options.config.argon2);
    this.nowFn = options.now ?? (() => new Date());
  }

  async login(input: {
    identifier: string;
    password: string;
    rememberMe?: boolean;
    ipHash?: string | null;
    userAgent?: string | null;
  }): Promise<LoginOutcome> {
    const now = this.nowFn();
    const member = await this.repository.findMemberByLoginIdentifier(input.identifier);
    if (!member) {
      // Equalize work for unknown identifiers against Argon2 verification.
      const dummy = await this.getDummyHash();
      await this.hasher.verify(input.password, dummy);
      return { ok: false, reason: 'invalid' };
    }

    const verified = await this.hasher.verify(input.password, member.password);
    if (!verified.valid) {
      return { ok: false, reason: 'invalid' };
    }
    if (!isAllowedLoginStatus(member.status)) {
      return { ok: false, reason: 'disabled' };
    }

    let current = member;
    if (verified.needsRehash) {
      const passwordHash = await this.hasher.hash(input.password);
      await this.repository.updateMemberPassword(member.id, passwordHash);
      current = { ...member, password: passwordHash };
    }

    await this.repository.updateMemberLastActive(member.id, now);
    current = { ...current, lastActive: now };

    const issued = await this.createSessionAuth(current, now, {
      rememberMe: input.rememberMe ?? false,
      ipHash: input.ipHash ?? null,
      userAgent: input.userAgent ?? null,
    });
    return { ok: true, issued };
  }

  /**
   * Resolves an opaque session token (from the web cookie or a Bearer header)
   * to an authenticated context. Returns null for unknown, revoked, expired or
   * account-disabled sessions.
   */
  async resolveSession(rawToken: string, nowArg?: Date): Promise<SessionAuth | null> {
    const now = nowArg ?? this.nowFn();
    if (rawToken.length === 0 || rawToken.length > 256) return null;
    const found = await this.repository.findSessionByTokenHash(sha256Hex(rawToken));
    if (!found) return null;

    const { session, member } = found;
    if (session.revokedAt !== null) return null;
    if (session.expiresAt.getTime() <= now.getTime()) {
      await this.repository.revokeSession(session.id, now);
      return null;
    }
    if (!isAllowedLoginStatus(member.status)) {
      await this.repository.revokeSession(session.id, now);
      return null;
    }

    await this.repository.touchSession(session.id, now);
    const rights = await this.repository.getRightsForMember(member.id);
    return {
      sessionId: session.id,
      sessionTokenHash: session.tokenHash,
      csrfTokenHash: session.csrfTokenHash,
      member,
      roles: deriveRoles(rights),
    };
  }

  /** Rotates and returns a fresh CSRF token bound to a session. */
  async issueCsrfToken(sessionId: string): Promise<string> {
    const token = randomBase64Url(32);
    await this.repository.updateSessionCsrfHash(sessionId, sha256Hex(token));
    return token;
  }

  /** Returns true when the supplied CSRF header matches the stored session hash. */
  verifyCsrfToken(auth: SessionAuth, headerToken: string): boolean {
    if (
      auth.csrfTokenHash === null ||
      headerToken.length === 0 ||
      headerToken.length > 256
    ) {
      return false;
    }
    return tokenMatchesHash(headerToken, auth.csrfTokenHash);
  }

  /**
   * Validates a remember-me cookie WITHOUT rotating the token or creating a
   * session. Used by logout so it can revoke the presented token without
   * side effects (and without failing when no session cookie is valid).
   */
  async resolveRememberMe(
    rawCookieValue: string,
    nowArg?: Date,
  ): Promise<{ member: AuthMember; roles: string[]; selector: string } | null> {
    const now = nowArg ?? this.nowFn();
    const parsed = parseRememberValue(rawCookieValue);
    if (!parsed) return null;

    const record = await this.repository.findRememberTokenBySelector(parsed.selector);
    if (!record) return null;
    if (record.revokedAt !== null) return null;
    if (record.expiresAt.getTime() <= now.getTime()) return null;
    if (!tokenMatchesHash(parsed.validator, record.validatorHash)) return null;

    const member = await this.repository.findMemberById(record.memberId);
    if (!member || !isAllowedLoginStatus(member.status)) return null;

    const rights = await this.repository.getRightsForMember(member.id);
    return { member, roles: deriveRoles(rights), selector: parsed.selector };
  }

  /**
   * Re-establishes a session from a valid remember-me cookie, rotating the
   * selector/validator pair on every use (legacy one-year remember-me).
   */
  async loginFromRememberMe(
    rawCookieValue: string,
    nowArg?: Date,
  ): Promise<IssuedAuth | null> {
    const now = nowArg ?? this.nowFn();
    const parsed = parseRememberValue(rawCookieValue);
    if (!parsed) return null;

    const record = await this.repository.findRememberTokenBySelector(parsed.selector);
    if (!record) return null;
    if (record.revokedAt !== null) return null;
    if (record.expiresAt.getTime() <= now.getTime()) return null;
    if (!tokenMatchesHash(parsed.validator, record.validatorHash)) return null;

    const member = await this.repository.findMemberById(record.memberId);
    if (!member || !isAllowedLoginStatus(member.status)) return null;

    const newSelector = randomHex(16);
    const newValidator = randomBase64Url(32);
    await this.repository.rotateRememberToken(
      record.id,
      newSelector,
      sha256Hex(newValidator),
      now,
    );

    const issued = await this.createSessionAuth(member, now, { rememberMe: false });
    return {
      ...issued,
      rememberCookieValue: formatRememberValue(newSelector, newValidator),
    };
  }

  async logout(
    sessionId: string | null,
    rememberCookieValue?: string | null,
  ): Promise<void> {
    const now = this.nowFn();
    if (sessionId !== null) {
      await this.repository.revokeSession(sessionId, now);
    }
    if (rememberCookieValue) {
      const parsed = parseRememberValue(rememberCookieValue);
      if (parsed) {
        await this.repository.revokeRememberTokenBySelector(parsed.selector, now);
      }
    }
  }

  /**
   * Creates a MailToConfirm member with a hashed password and a hashed
   * registration key, enqueues the confirmation email and logs the member in
   * (legacy SignupController auto-login). No email is actually sent.
   */
  async signup(input: SignupInput): Promise<SignupOutcome> {
    const now = this.nowFn();
    const passwordHash = await this.hasher.hash(input.password);
    const registrationKey = randomHex(32);
    const registrationKeyHash = sha256Hex(registrationKey);

    const email: OutboxEmailInput = {
      templateKey: SIGNUP_CONFIRM_TEMPLATE,
      recipientMemberId: null,
      toEmail: input.email,
      locale: input.locale ?? 'en',
      payload: {
        username: input.username,
        email: input.email,
        registration_key: registrationKey,
        confirm_path: `/api/v1/auth/signup/confirm/${encodeURIComponent(input.username)}/${registrationKey}`,
      },
      idempotencyKey: `signup-confirm:${randomUUID()}`,
    };

    let member: AuthMember;
    try {
      member = await this.repository.createMemberWithOutbox({
        username: input.username,
        email: input.email,
        passwordHash,
        locale: input.locale,
        accommodation: input.accommodation,
        hostingInterest: input.hostingInterest,
        registrationKeyHash,
        outboxEmail: email,
      });
    } catch (error) {
      if (error instanceof AccountConflictError) {
        return { ok: false, conflictField: error.field };
      }
      throw error;
    }

    const issued = await this.createSessionAuth(member, now, { rememberMe: false });
    return { ok: true, issued, member };
  }

  async confirmSignup(username: string, rawKey: string): Promise<AuthMember | null> {
    const now = this.nowFn();
    return this.repository.confirmSignup(username, sha256Hex(rawKey), now);
  }

  /**
   * Generic anti-enumeration password reset request: silently succeeds for
   * unknown identifiers; for known members stores a hashed single-use token
   * (invalidating earlier unused ones) and enqueues a reset email row.
   */
  async forgotPassword(identifier: string): Promise<void> {
    const now = this.nowFn();
    const member = await this.repository.findMemberByLoginIdentifier(identifier);
    if (!member) return;

    const token = randomHex(32);
    const tokenHash = sha256Hex(token);
    const expiresAt = new Date(
      now.getTime() + this.config.passwordResetTtlSeconds * 1000,
    );
    await this.repository.createPasswordReset({
      memberId: member.id,
      tokenHash,
      expiresAt,
      now,
      email: {
        templateKey: PASSWORD_RESET_TEMPLATE,
        recipientMemberId: member.id,
        toEmail: member.email,
        locale: member.locale ?? 'en',
        payload: { username: member.username, token },
        idempotencyKey: `password-reset:${member.id}:${randomUUID()}`,
      },
    });
  }

  /**
   * Consumes a single-use reset token, updates the password hash and revokes
   * all sessions/remember-me tokens for the member (repository transaction).
   */
  async resetPassword(
    username: string,
    rawToken: string,
    newPassword: string,
  ): Promise<boolean> {
    const now = this.nowFn();
    const member = await this.repository.findMemberByUsername(username);
    if (!member) return false;
    const newPasswordHash = await this.hasher.hash(newPassword);
    const consumed = await this.repository.consumePasswordReset({
      memberId: member.id,
      tokenHash: sha256Hex(rawToken),
      newPasswordHash,
      now,
    });
    return consumed !== null;
  }

  /**
   * Changes the password for an authenticated member after verifying the
   * current password (step-up). The new hash is always written as Argon2id.
   * Existing sessions are deliberately left in place for this slice (session
   * revocation policy remains an open security decision).
   */
  async changePassword(
    memberId: number,
    currentPassword: string,
    newPassword: string,
  ): Promise<'ok' | 'invalid_current' | 'not_found'> {
    const member = await this.repository.findMemberById(memberId);
    if (!member) return 'not_found';
    const verified = await this.hasher.verify(currentPassword, member.password);
    if (!verified.valid) return 'invalid_current';
    const passwordHash = await this.hasher.hash(newPassword);
    await this.repository.updateMemberPassword(memberId, passwordHash);
    return 'ok';
  }

  private async createSessionAuth(
    member: AuthMember,
    now: Date,
    options: { rememberMe: boolean; ipHash?: string | null; userAgent?: string | null },
  ): Promise<IssuedAuth> {
    const sessionId = randomUUID();
    const sessionToken = randomBase64Url(32);
    const csrfToken = randomBase64Url(32);
    const expiresAt = new Date(
      now.getTime() + this.config.sessionTtlSeconds * 1000,
    );
    const userAgent = options.userAgent ? options.userAgent.slice(0, 512) : null;

    await this.repository.createSession({
      id: sessionId,
      memberId: member.id,
      tokenHash: sha256Hex(sessionToken),
      csrfTokenHash: sha256Hex(csrfToken),
      expiresAt,
      createdAt: now,
      ipHash: options.ipHash ?? null,
      userAgent,
    });

    let rememberCookieValue: string | null = null;
    if (options.rememberMe) {
      const selector = randomHex(16);
      const validator = randomBase64Url(32);
      await this.repository.createRememberToken({
        memberId: member.id,
        selector,
        validatorHash: sha256Hex(validator),
        expiresAt: new Date(now.getTime() + this.config.rememberTtlSeconds * 1000),
        createdAt: now,
        deviceInfo: userAgent,
      });
      rememberCookieValue = formatRememberValue(selector, validator);
    }

    const rights = await this.repository.getRightsForMember(member.id);
    return {
      sessionToken,
      csrfToken,
      rememberCookieValue,
      auth: {
        sessionId,
        sessionTokenHash: sha256Hex(sessionToken),
        csrfTokenHash: sha256Hex(csrfToken),
        member,
        roles: deriveRoles(rights),
      },
    };
  }

  private async getDummyHash(): Promise<string> {
    if (this.dummyHashPromise === null) {
      this.dummyHashPromise = this.hasher.hash('bewelcome-dummy-password-value');
    }
    return this.dummyHashPromise;
  }
}

export type { AuthSessionRecord };

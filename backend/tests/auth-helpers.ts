import { randomUUID } from 'node:crypto';
import type { AuthConfig } from '../src/auth/authConfig.js';
import type {
  AuthMember,
  AuthRepository,
  AuthSessionRecord,
  ConsumePasswordResetInput,
  CreatePasswordResetInput,
  CreateRememberTokenInput,
  CreateSessionInput,
  MemberSignupInput,
  OutboxEmailInput,
  RememberTokenRecord,
  SessionWithMember,
} from '../src/auth/types.js';
import { AccountConflictError } from '../src/auth/types.js';
import { sha256Hex } from '../src/auth/tokens.js';

export const FAST_ARGON2 = {
  memoryCost: 1024,
  timeCost: 1,
  parallelism: 1,
  tagLength: 32,
} as const;

export function makeTestAuthConfig(overrides: Partial<AuthConfig> = {}): AuthConfig {
  return {
    sessionCookieName: 'bw_session',
    rememberCookieName: 'bw_remember',
    cookieSecure: false,
    cookieSameSite: 'Lax',
    sessionTtlSeconds: 604_800,
    rememberTtlSeconds: 31_536_000,
    passwordResetTtlSeconds: 172_800,
    argon2: { ...FAST_ARGON2 },
    ...overrides,
  };
}

export interface StoredPasswordReset {
  id: number;
  memberId: number;
  tokenHash: string;
  generated: Date;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface StoredOutboxEmail extends OutboxEmailInput {
  recipientMemberId: number | null;
}

function cloneMember(member: AuthMember): AuthMember {
  return { ...member };
}

function cloneSession(session: AuthSessionRecord): AuthSessionRecord {
  return { ...session };
}

function cloneRemember(token: RememberTokenRecord): RememberTokenRecord {
  return { ...token };
}

/**
 * In-memory AuthRepository used by route/middleware unit tests. Mirrors the
 * Postgres repository semantics (hashed sessions/tokens, single-use resets,
 * unique login identifiers) without requiring a live database.
 */
interface StoredMember extends AuthMember {
  registrationKeyHash?: string | null;
  confirmedAt?: Date;
}

interface StoredRememberToken extends RememberTokenRecord {
  lastUsedAt?: Date;
}

export class InMemoryAuthRepository implements AuthRepository {
  public readonly members = new Map<number, StoredMember>();
  public readonly rights = new Map<number, string[]>();
  public readonly sessions = new Map<string, AuthSessionRecord>();
  public readonly rememberTokens = new Map<string, StoredRememberToken>();
  public readonly passwordResets: StoredPasswordReset[] = [];
  public readonly outbox: StoredOutboxEmail[] = [];
  public calls: string[] = [];
  public failWith: Error | null = null;
  private nextMemberId = 1000;
  private nextResetId = 1;

  private maybeFail(): void {
    if (this.failWith) {
      throw this.failWith;
    }
  }

  seedMember(member: Partial<AuthMember> & { username: string; email: string }): AuthMember {
    const id = member.id ?? this.nextMemberId++;
    const full: StoredMember = {
      id,
      username: member.username,
      email: member.email,
      password: member.password ?? '!',
      status: member.status ?? 'Active',
      name: member.name ?? null,
      locale: member.locale ?? 'en',
      lastActive: member.lastActive ?? null,
      hideAttribute: member.hideAttribute ?? null,
    };
    this.members.set(id, full);
    if (member.id !== undefined) {
      this.nextMemberId = Math.max(this.nextMemberId, id + 1);
    }
    if (!this.rights.has(id)) {
      this.rights.set(id, []);
    }
    return cloneMember(full);
  }

  setRights(memberId: number, names: string[]): void {
    this.rights.set(memberId, [...names]);
  }

  seedSession(input: {
    memberId: number;
    rawToken: string;
    csrfToken?: string | null;
    createdAt: Date;
    expiresAt: Date;
    revokedAt?: Date | null;
  }): AuthSessionRecord {
    const id = randomUUID();
    const session: AuthSessionRecord = {
      id,
      memberId: input.memberId,
      tokenHash: sha256Hex(input.rawToken),
      csrfTokenHash:
        input.csrfToken === undefined || input.csrfToken === null
          ? null
          : sha256Hex(input.csrfToken),
      createdAt: input.createdAt,
      lastSeenAt: input.createdAt,
      expiresAt: input.expiresAt,
      revokedAt: input.revokedAt ?? null,
    };
    this.sessions.set(id, session);
    return cloneSession(session);
  }

  seedRememberToken(input: {
    memberId: number;
    selector: string;
    validator: string;
    createdAt: Date;
    expiresAt: Date;
    revokedAt?: Date | null;
  }): RememberTokenRecord {
    const id = randomUUID();
    const token: StoredRememberToken = {
      id,
      memberId: input.memberId,
      selector: input.selector,
      validatorHash: sha256Hex(input.validator),
      expiresAt: input.expiresAt,
      createdAt: input.createdAt,
      revokedAt: input.revokedAt ?? null,
    };
    this.rememberTokens.set(id, token);
    return cloneRemember(token);
  }

  getMember(id: number): AuthMember | undefined {
    const member = this.members.get(id);
    return member ? cloneMember(member) : undefined;
  }

  findMemberById(id: number): Promise<AuthMember | null> {
    this.calls.push(`findMemberById:${id}`);
    this.maybeFail();
    const member = this.members.get(id);
    return Promise.resolve(member ? cloneMember(member) : null);
  }

  findMemberByLoginIdentifier(identifier: string): Promise<AuthMember | null> {
    this.calls.push(`findMemberByLoginIdentifier:${identifier}`);
    this.maybeFail();
    const needle = identifier.toLowerCase();
    for (const member of this.members.values()) {
      if (
        member.username.toLowerCase() === needle ||
        member.email.toLowerCase() === needle
      ) {
        return Promise.resolve(cloneMember(member));
      }
    }
    return Promise.resolve(null);
  }

  findMemberByUsername(username: string): Promise<AuthMember | null> {
    this.calls.push(`findMemberByUsername:${username}`);
    this.maybeFail();
    const needle = username.toLowerCase();
    for (const member of this.members.values()) {
      if (member.username.toLowerCase() === needle) {
        return Promise.resolve(cloneMember(member));
      }
    }
    return Promise.resolve(null);
  }

  getRightsForMember(memberId: number): Promise<string[]> {
    this.calls.push(`getRightsForMember:${memberId}`);
    this.maybeFail();
    return Promise.resolve([...(this.rights.get(memberId) ?? [])]);
  }

  createSession(input: CreateSessionInput): Promise<void> {
    this.calls.push('createSession');
    this.maybeFail();
    if ([...this.sessions.values()].some((s) => s.tokenHash === input.tokenHash)) {
      throw new Error('duplicate session token hash');
    }
    const session: AuthSessionRecord = {
      id: input.id,
      memberId: input.memberId,
      tokenHash: input.tokenHash,
      csrfTokenHash: input.csrfTokenHash,
      createdAt: input.createdAt,
      lastSeenAt: input.createdAt,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
    if (this.sessions.has(session.id)) {
      throw new Error('duplicate session id');
    }
    this.sessions.set(session.id, session);
    return Promise.resolve();
  }

  findSessionByTokenHash(tokenHash: string): Promise<SessionWithMember | null> {
    this.calls.push('findSessionByTokenHash');
    this.maybeFail();
    for (const session of this.sessions.values()) {
      if (session.tokenHash === tokenHash) {
        const member = this.members.get(session.memberId);
        if (!member) return Promise.resolve(null);
        return Promise.resolve({
          session: cloneSession(session),
          member: cloneMember(member),
        });
      }
    }
    return Promise.resolve(null);
  }

  touchSession(sessionId: string, now: Date): Promise<void> {
    this.calls.push(`touchSession:${sessionId}`);
    this.maybeFail();
    const session = this.sessions.get(sessionId);
    if (session) session.lastSeenAt = now;
    return Promise.resolve();
  }

  updateSessionCsrfHash(sessionId: string, csrfTokenHash: string): Promise<void> {
    this.calls.push(`updateSessionCsrfHash:${sessionId}`);
    this.maybeFail();
    const session = this.sessions.get(sessionId);
    if (session) session.csrfTokenHash = csrfTokenHash;
    return Promise.resolve();
  }

  revokeSession(sessionId: string, now: Date): Promise<void> {
    this.calls.push(`revokeSession:${sessionId}`);
    this.maybeFail();
    const session = this.sessions.get(sessionId);
    if (session && session.revokedAt === null) session.revokedAt = now;
    return Promise.resolve();
  }

  updateMemberLastActive(memberId: number, now: Date): Promise<void> {
    this.calls.push(`updateMemberLastActive:${memberId}`);
    this.maybeFail();
    const member = this.members.get(memberId);
    if (member) member.lastActive = now;
    return Promise.resolve();
  }

  updateMemberPassword(memberId: number, passwordHash: string): Promise<void> {
    this.calls.push(`updateMemberPassword:${memberId}`);
    this.maybeFail();
    const member = this.members.get(memberId);
    if (member) member.password = passwordHash;
    return Promise.resolve();
  }

  createRememberToken(input: CreateRememberTokenInput): Promise<void> {
    this.calls.push('createRememberToken');
    this.maybeFail();
    if ([...this.rememberTokens.values()].some((t) => t.selector === input.selector)) {
      throw new Error('duplicate remember selector');
    }
    const token: RememberTokenRecord = {
      id: randomUUID(),
      memberId: input.memberId,
      selector: input.selector,
      validatorHash: input.validatorHash,
      expiresAt: input.expiresAt,
      createdAt: input.createdAt,
      revokedAt: null,
    };
    this.rememberTokens.set(token.id, token);
    return Promise.resolve();
  }

  findRememberTokenBySelector(selector: string): Promise<RememberTokenRecord | null> {
    this.calls.push(`findRememberTokenBySelector:${selector}`);
    this.maybeFail();
    for (const token of this.rememberTokens.values()) {
      if (token.selector === selector) {
        return Promise.resolve(cloneRemember(token));
      }
    }
    return Promise.resolve(null);
  }

  rotateRememberToken(
    id: string,
    newSelector: string,
    newValidatorHash: string,
    now: Date,
  ): Promise<void> {
    this.calls.push(`rotateRememberToken:${id}`);
    this.maybeFail();
    const token = this.rememberTokens.get(id);
    if (token) {
      token.selector = newSelector;
      token.validatorHash = newValidatorHash;
      token.lastUsedAt = now;
    }
    return Promise.resolve();
  }

  revokeRememberTokenBySelector(selector: string, now: Date): Promise<void> {
    this.calls.push(`revokeRememberTokenBySelector:${selector}`);
    this.maybeFail();
    for (const token of this.rememberTokens.values()) {
      if (token.selector === selector && token.revokedAt === null) {
        token.revokedAt = now;
      }
    }
    return Promise.resolve();
  }

  private pushOutbox(email: OutboxEmailInput, fallbackRecipient: number | null): void {
    const recipientMemberId = email.recipientMemberId ?? fallbackRecipient;
    if (this.outbox.some((e) => e.idempotencyKey === email.idempotencyKey)) {
      throw new Error('duplicate outbox idempotency key');
    }
    this.outbox.push({ ...email, payload: { ...email.payload }, recipientMemberId });
  }

  createMemberWithOutbox(input: MemberSignupInput): Promise<AuthMember> {
    this.calls.push('createMemberWithOutbox');
    this.maybeFail();
    const username = input.username.toLowerCase();
    const email = input.email.toLowerCase();
    for (const member of this.members.values()) {
      if (member.username.toLowerCase() === username) {
        throw new AccountConflictError('username');
      }
      if (member.email.toLowerCase() === email) {
        throw new AccountConflictError('email');
      }
    }
    const id = this.nextMemberId++;
    const member: StoredMember = {
      id,
      username: input.username,
      email: input.email,
      password: input.passwordHash,
      status: 'MailToConfirm',
      name: null,
      locale: input.locale,
      lastActive: null,
      hideAttribute: null,
    };
    member.registrationKeyHash = input.registrationKeyHash;
    this.members.set(id, member);
    this.rights.set(id, []);
    this.pushOutbox(input.outboxEmail, id);
    return Promise.resolve(cloneMember(member));
  }

  confirmSignup(
    username: string,
    registrationKeyHash: string,
    now: Date,
  ): Promise<AuthMember | null> {
    this.calls.push(`confirmSignup:${username}`);
    this.maybeFail();
    const needle = username.toLowerCase();
    for (const member of this.members.values()) {
      if (member.username.toLowerCase() !== needle) continue;
      if (member.registrationKeyHash === undefined || member.registrationKeyHash === null) {
        return Promise.resolve(null);
      }
      if (member.registrationKeyHash !== registrationKeyHash) {
        return Promise.resolve(null);
      }
      if (!['MailToConfirm', 'MailConfirmed', 'Activated'].includes(member.status)) {
        return Promise.resolve(null);
      }
      member.status = member.status === 'Activated' ? 'Active' : 'MailConfirmed';
      member.registrationKeyHash = null;
      member.confirmedAt = now;
      return Promise.resolve(cloneMember(member));
    }
    return Promise.resolve(null);
  }

  createPasswordReset(input: CreatePasswordResetInput): Promise<void> {
    this.calls.push('createPasswordReset');
    this.maybeFail();
    for (const reset of this.passwordResets) {
      if (reset.memberId === input.memberId && reset.usedAt === null) {
        reset.usedAt = input.now;
      }
    }
    this.passwordResets.push({
      id: this.nextResetId++,
      memberId: input.memberId,
      tokenHash: input.tokenHash,
      generated: input.now,
      expiresAt: input.expiresAt,
      usedAt: null,
    });
    this.pushOutbox(input.email, input.memberId);
    return Promise.resolve();
  }

  consumePasswordReset(input: ConsumePasswordResetInput): Promise<AuthMember | null> {
    this.calls.push('consumePasswordReset');
    this.maybeFail();
    const reset = this.passwordResets.find(
      (r) =>
        r.memberId === input.memberId &&
        r.tokenHash === input.tokenHash &&
        r.usedAt === null &&
        r.expiresAt.getTime() > input.now.getTime(),
    );
    if (!reset) return Promise.resolve(null);
    const member = this.members.get(input.memberId);
    if (!member) return Promise.resolve(null);
    for (const r of this.passwordResets) {
      if (r.memberId === input.memberId && r.usedAt === null) {
        r.usedAt = input.now;
      }
    }
    member.password = input.newPasswordHash;
    for (const session of this.sessions.values()) {
      if (session.memberId === input.memberId && session.revokedAt === null) {
        session.revokedAt = input.now;
      }
    }
    for (const token of this.rememberTokens.values()) {
      if (token.memberId === input.memberId && token.revokedAt === null) {
        token.revokedAt = input.now;
      }
    }
    return Promise.resolve(cloneMember(member));
  }
}

/**
 * Auth domain types shared by the repository, service, middleware and routes.
 * No SQL or HTTP concerns here.
 */

export interface AuthMember {
  id: number;
  username: string;
  email: string;
  password: string;
  status: string;
  name: string | null;
  locale: string | null;
  lastActive: Date | null;
  hideAttribute: number | null;
}

export interface AuthSessionRecord {
  id: string;
  memberId: number;
  tokenHash: string;
  csrfTokenHash: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface SessionWithMember {
  session: AuthSessionRecord;
  member: AuthMember;
}

export interface RememberTokenRecord {
  id: string;
  memberId: number;
  selector: string;
  validatorHash: string;
  expiresAt: Date;
  createdAt: Date;
  revokedAt: Date | null;
}

export interface OutboxEmailInput {
  templateKey: string;
  recipientMemberId?: number | null;
  toEmail: string;
  locale: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
}

export interface CreateSessionInput {
  id: string;
  memberId: number;
  tokenHash: string;
  csrfTokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  ipHash: string | null;
  userAgent: string | null;
}

export interface CreateRememberTokenInput {
  memberId: number;
  selector: string;
  validatorHash: string;
  expiresAt: Date;
  createdAt: Date;
  deviceInfo: string | null;
}

export interface MemberSignupInput {
  username: string;
  email: string;
  passwordHash: string;
  locale: string | null;
  accommodation: 'yes' | 'no' | null;
  hostingInterest: number | null;
  registrationKeyHash: string;
  outboxEmail: OutboxEmailInput;
}

export interface CreatePasswordResetInput {
  memberId: number;
  tokenHash: string;
  expiresAt: Date;
  now: Date;
  email: OutboxEmailInput;
}

export interface ConsumePasswordResetInput {
  memberId: number;
  tokenHash: string;
  newPasswordHash: string;
  now: Date;
}

export class AccountConflictError extends Error {
  constructor(public readonly field: 'username' | 'email') {
    super(`Account ${field} is already in use`);
    this.name = 'AccountConflictError';
  }
}

/**
 * Persistence boundary for identity operations. The Postgres repository uses
 * `bw.members`, `bw.auth_sessions`, `bw.remember_me_tokens`,
 * `bw.password_resets`, `bw.right_volunteers`/`bw.rights`, and
 * `bw.email_outbox`; tests inject an in-memory implementation.
 */
export interface AuthRepository {
  findMemberByLoginIdentifier(identifier: string): Promise<AuthMember | null>;
  findMemberByUsername(username: string): Promise<AuthMember | null>;
  findMemberById(id: number): Promise<AuthMember | null>;
  getRightsForMember(memberId: number): Promise<string[]>;

  createSession(input: CreateSessionInput): Promise<void>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionWithMember | null>;
  touchSession(sessionId: string, now: Date): Promise<void>;
  updateSessionCsrfHash(sessionId: string, csrfTokenHash: string): Promise<void>;
  revokeSession(sessionId: string, now: Date): Promise<void>;
  updateMemberLastActive(memberId: number, now: Date): Promise<void>;
  updateMemberPassword(memberId: number, passwordHash: string): Promise<void>;

  createRememberToken(input: CreateRememberTokenInput): Promise<void>;
  findRememberTokenBySelector(selector: string): Promise<RememberTokenRecord | null>;
  rotateRememberToken(
    id: string,
    newSelector: string,
    newValidatorHash: string,
    now: Date,
  ): Promise<void>;
  revokeRememberTokenBySelector(selector: string, now: Date): Promise<void>;

  createMemberWithOutbox(input: MemberSignupInput): Promise<AuthMember>;
  confirmSignup(
    username: string,
    registrationKeyHash: string,
    now: Date,
  ): Promise<AuthMember | null>;

  createPasswordReset(input: CreatePasswordResetInput): Promise<void>;
  consumePasswordReset(input: ConsumePasswordResetInput): Promise<AuthMember | null>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(
    password: string,
    stored: string,
  ): Promise<{ valid: boolean; needsRehash: boolean }>;
}

export interface AuthContext {
  method: 'cookie' | 'bearer';
  /** Null only for remember-only resolution (logout); normal auth always has a session. */
  sessionId: string | null;
  sessionTokenHash: string;
  csrfTokenHash: string | null;
  member: AuthMember;
  roles: string[];
  /** Presented remember token selector, when cookie auth includes one. */
  rememberSelector?: string | null;
  /** True when authenticated solely by a valid remember-me cookie without creating a session. */
  rememberOnly?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Authenticated member resolved by requireAuth (null for anonymous). */
    member: AuthMember | null;
    /** Full auth context (method, session, roles) resolved by requireAuth. */
    auth: AuthContext | null;
  }
}

import type { Pool, PoolClient } from 'pg';
import {
  AccountConflictError,
  type AuthMember,
  type AuthRepository,
  type AuthSessionRecord,
  type ConsumePasswordResetInput,
  type CreatePasswordResetInput,
  type CreateRememberTokenInput,
  type CreateSessionInput,
  type MemberSignupInput,
  type OutboxEmailInput,
  type RememberTokenRecord,
  type SessionWithMember,
} from './types.js';

interface MemberRow extends Record<string, unknown> {
  id: number | string;
  username: string;
  email: string;
  password: string;
  status: string;
  name: string | null;
  locale: string | null;
  last_active: Date | string | null;
  hide_attribute: number | null;
}

interface SessionRow extends Record<string, unknown> {
  id: string;
  member_id: number | string;
  token_hash: string;
  csrf_token_hash: string | null;
  created_at: Date | string;
  last_seen_at: Date | string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  m_id: number | string;
  m_username: string;
  m_email: string;
  m_password: string;
  m_status: string;
  m_name: string | null;
  m_locale: string | null;
  m_last_active: Date | string | null;
  m_hide_attribute: number | null;
}

interface RememberRow extends Record<string, unknown> {
  id: string;
  member_id: number | string;
  selector: string;
  validator_hash: string;
  expires_at: Date | string;
  created_at: Date | string;
  revoked_at: Date | string | null;
}

const MEMBER_COLUMNS =
  'id, username::text AS username, email::text AS email, password, status::text AS status, name, locale, last_active, hide_attribute';

function toDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  return value instanceof Date ? value : new Date(value);
}

function mapMember(row: MemberRow): AuthMember {
  return {
    id: Number(row.id),
    username: row.username,
    email: row.email,
    password: row.password,
    status: row.status,
    name: row.name,
    locale: row.locale,
    lastActive: toDate(row.last_active),
    hideAttribute: row.hide_attribute,
  };
}

function mapSession(row: SessionRow): SessionWithMember {
  const session: AuthSessionRecord = {
    id: row.id,
    memberId: Number(row.member_id),
    tokenHash: row.token_hash,
    csrfTokenHash: row.csrf_token_hash,
    createdAt: new Date(row.created_at),
    lastSeenAt: new Date(row.last_seen_at),
    expiresAt: new Date(row.expires_at),
    revokedAt: toDate(row.revoked_at),
  };
  const member: AuthMember = {
    id: Number(row.m_id),
    username: row.m_username,
    email: row.m_email,
    password: row.m_password,
    status: row.m_status,
    name: row.m_name,
    locale: row.m_locale,
    lastActive: toDate(row.m_last_active),
    hideAttribute: row.m_hide_attribute,
  };
  return { session, member };
}

function mapRemember(row: RememberRow): RememberTokenRecord {
  return {
    id: row.id,
    memberId: Number(row.member_id),
    selector: row.selector,
    validatorHash: row.validator_hash,
    expiresAt: new Date(row.expires_at),
    createdAt: new Date(row.created_at),
    revokedAt: toDate(row.revoked_at),
  };
}

function uniqueConflictField(error: unknown): 'username' | 'email' | null {
  if (typeof error !== 'object' || error === null) return null;
  const info = error as { code?: unknown; constraint?: unknown; detail?: unknown };
  if (info.code !== '23505') return null;
  const text = `${String(info.constraint ?? '')} ${String(info.detail ?? '')}`.toLowerCase();
  if (text.includes('username')) return 'username';
  if (text.includes('email')) return 'email';
  return null;
}

async function rollbackQuietly(client: PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // Preserve the original error.
  }
}

/**
 * PostgreSQL implementation of AuthRepository. All SQL is parameterized; no
 * raw token, password or validator is ever stored (only hashes).
 */
export class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly pool: Pool) {}

  private async withTransaction<T>(
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await rollbackQuietly(client);
      throw error;
    } finally {
      client.release();
    }
  }

  private async insertOutboxEmail(
    client: PoolClient,
    email: OutboxEmailInput,
    fallbackRecipientMemberId: number | null,
  ): Promise<void> {
    await client.query(
      `INSERT INTO bw.email_outbox
         (template_key, recipient_member_id, to_email, locale, payload, idempotency_key)
       VALUES ($1, $2, $3::citext, $4, $5::jsonb, $6)`,
      [
        email.templateKey,
        email.recipientMemberId ?? fallbackRecipientMemberId,
        email.toEmail,
        email.locale,
        JSON.stringify(email.payload),
        email.idempotencyKey,
      ],
    );
  }

  async findMemberByLoginIdentifier(identifier: string): Promise<AuthMember | null> {
    const result = await this.pool.query<MemberRow>(
      `SELECT ${MEMBER_COLUMNS}
         FROM bw.members
        WHERE username = $1::citext OR email = $1::citext
        LIMIT 1`,
      [identifier],
    );
    const row = result.rows[0];
    return row ? mapMember(row) : null;
  }

  async findMemberByUsername(username: string): Promise<AuthMember | null> {
    const result = await this.pool.query<MemberRow>(
      `SELECT ${MEMBER_COLUMNS}
         FROM bw.members
        WHERE username = $1::citext
        LIMIT 1`,
      [username],
    );
    const row = result.rows[0];
    return row ? mapMember(row) : null;
  }

  async findMemberById(id: number): Promise<AuthMember | null> {
    const result = await this.pool.query<MemberRow>(
      `SELECT ${MEMBER_COLUMNS}
         FROM bw.members
        WHERE id = $1
        LIMIT 1`,
      [id],
    );
    const row = result.rows[0];
    return row ? mapMember(row) : null;
  }

  async getRightsForMember(memberId: number): Promise<string[]> {
    const result = await this.pool.query<{ name: string } & Record<string, unknown>>(
      `SELECT upper(r.name::text) AS name
         FROM bw.right_volunteers rv
         JOIN bw.rights r ON r.id = rv.right_id
        WHERE rv.member_id = $1
          AND rv.level IS NOT NULL
          AND rv.level <> 0
        ORDER BY upper(r.name::text)`,
      [memberId],
    );
    return result.rows.map((row) => row.name);
  }

  async createSession(input: CreateSessionInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO bw.auth_sessions
         (id, member_id, token_hash, csrf_token_hash, ip_hash, user_agent,
          created_at, last_seen_at, expires_at)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $7, $8)`,
      [
        input.id,
        input.memberId,
        input.tokenHash,
        input.csrfTokenHash,
        input.ipHash,
        input.userAgent,
        input.createdAt,
        input.expiresAt,
      ],
    );
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionWithMember | null> {
    const result = await this.pool.query<SessionRow>(
      `SELECT s.id::text AS id,
              s.member_id,
              s.token_hash,
              s.csrf_token_hash,
              s.created_at,
              s.last_seen_at,
              s.expires_at,
              s.revoked_at,
              m.id AS m_id,
              m.username::text AS m_username,
              m.email::text AS m_email,
              m.password AS m_password,
              m.status::text AS m_status,
              m.name AS m_name,
              m.locale AS m_locale,
              m.last_active AS m_last_active,
              m.hide_attribute AS m_hide_attribute
         FROM bw.auth_sessions s
         JOIN bw.members m ON m.id = s.member_id
        WHERE s.token_hash = $1
        LIMIT 1`,
      [tokenHash],
    );
    const row = result.rows[0];
    return row ? mapSession(row) : null;
  }

  async touchSession(sessionId: string, now: Date): Promise<void> {
    await this.pool.query(
      'UPDATE bw.auth_sessions SET last_seen_at = $2 WHERE id = $1::uuid',
      [sessionId, now],
    );
  }

  async updateSessionCsrfHash(
    sessionId: string,
    csrfTokenHash: string,
  ): Promise<void> {
    await this.pool.query(
      'UPDATE bw.auth_sessions SET csrf_token_hash = $2 WHERE id = $1::uuid',
      [sessionId, csrfTokenHash],
    );
  }

  async revokeSession(sessionId: string, now: Date): Promise<void> {
    await this.pool.query(
      `UPDATE bw.auth_sessions
          SET revoked_at = $2
        WHERE id = $1::uuid AND revoked_at IS NULL`,
      [sessionId, now],
    );
  }

  async updateMemberLastActive(memberId: number, now: Date): Promise<void> {
    await this.pool.query('UPDATE bw.members SET last_active = $2 WHERE id = $1', [
      memberId,
      now,
    ]);
  }

  async updateMemberPassword(memberId: number, passwordHash: string): Promise<void> {
    await this.pool.query('UPDATE bw.members SET password = $2 WHERE id = $1', [
      memberId,
      passwordHash,
    ]);
  }

  async createRememberToken(input: CreateRememberTokenInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO bw.remember_me_tokens
         (member_id, selector, validator_hash, expires_at, created_at, device_info)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        input.memberId,
        input.selector,
        input.validatorHash,
        input.expiresAt,
        input.createdAt,
        input.deviceInfo,
      ],
    );
  }

  async findRememberTokenBySelector(
    selector: string,
  ): Promise<RememberTokenRecord | null> {
    const result = await this.pool.query<RememberRow>(
      `SELECT id::text AS id, member_id, selector, validator_hash,
              expires_at, created_at, revoked_at
         FROM bw.remember_me_tokens
        WHERE selector = $1
        LIMIT 1`,
      [selector],
    );
    const row = result.rows[0];
    return row ? mapRemember(row) : null;
  }

  async rotateRememberToken(
    id: string,
    newSelector: string,
    newValidatorHash: string,
    now: Date,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE bw.remember_me_tokens
          SET selector = $2, validator_hash = $3, last_used_at = $4
        WHERE id = $1::uuid AND revoked_at IS NULL`,
      [id, newSelector, newValidatorHash, now],
    );
  }

  async revokeRememberTokenBySelector(selector: string, now: Date): Promise<void> {
    await this.pool.query(
      `UPDATE bw.remember_me_tokens
          SET revoked_at = $2
        WHERE selector = $1 AND revoked_at IS NULL`,
      [selector, now],
    );
  }

  async createMemberWithOutbox(input: MemberSignupInput): Promise<AuthMember> {
    return this.withTransaction(async (client) => {
      let member: AuthMember;
      try {
        const inserted = await client.query<MemberRow>(
          `INSERT INTO bw.members
             (username, email, password, status, locale, registration_key,
              accommodation, hosting_interest, created, updated)
           VALUES ($1, $2, $3, 'MailToConfirm', $4, $5, $6::bw.accommodation_type, $7, $8, $8)
           RETURNING ${MEMBER_COLUMNS}`,
          [
            input.username,
            input.email,
            input.passwordHash,
            input.locale,
            input.registrationKeyHash,
            input.accommodation,
            input.hostingInterest,
            new Date(),
          ],
        );
        member = mapMember(inserted.rows[0]!);
      } catch (error) {
        const field = uniqueConflictField(error);
        if (field) {
          throw new AccountConflictError(field);
        }
        throw error;
      }
      await this.insertOutboxEmail(client, input.outboxEmail, member.id);
      return member;
    });
  }

  async confirmSignup(
    username: string,
    registrationKeyHash: string,
    _now: Date,
  ): Promise<AuthMember | null> {
    const result = await this.pool.query<MemberRow>(
      `UPDATE bw.members
          SET status = (CASE WHEN status = 'Activated' THEN 'Active' ELSE 'MailConfirmed' END)::bw.member_status,
              registration_key = NULL
        WHERE username = $1::citext
          AND registration_key = $2
          AND registration_key IS NOT NULL
          AND status IN ('MailToConfirm', 'MailConfirmed', 'Activated')
        RETURNING ${MEMBER_COLUMNS}`,
      [username, registrationKeyHash],
    );
    const row = result.rows[0];
    return row ? mapMember(row) : null;
  }

  async createPasswordReset(input: CreatePasswordResetInput): Promise<void> {
    await this.withTransaction(async (client) => {
      // A newly requested reset link supersedes any earlier unused link.
      await client.query(
        `UPDATE bw.password_resets
            SET used_at = $2
          WHERE member_id = $1 AND used_at IS NULL`,
        [input.memberId, input.now],
      );
      await client.query(
        `INSERT INTO bw.password_resets (member_id, generated, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [input.memberId, input.now, input.tokenHash, input.expiresAt],
      );
      await this.insertOutboxEmail(client, input.email, input.memberId);
    });
  }

  async consumePasswordReset(
    input: ConsumePasswordResetInput,
  ): Promise<AuthMember | null> {
    return this.withTransaction(async (client) => {
      const found = await client.query<MemberRow>(
        `SELECT m.id,
                m.username::text AS username,
                m.email::text AS email,
                m.password,
                m.status::text AS status,
                m.name,
                m.locale,
                m.last_active,
                m.hide_attribute
           FROM bw.password_resets pr
           JOIN bw.members m ON m.id = pr.member_id
          WHERE pr.member_id = $1
            AND pr.token_hash = $2
            AND pr.used_at IS NULL
            AND pr.expires_at IS NOT NULL
            AND pr.expires_at > $3
          FOR UPDATE OF pr`,
        [input.memberId, input.tokenHash, input.now],
      );
      const row = found.rows[0];
      if (!row) {
        return null;
      }

      // Consume the presented token and all other outstanding reset tokens.
      await client.query(
        `UPDATE bw.password_resets
            SET used_at = $2
          WHERE member_id = $1 AND used_at IS NULL`,
        [input.memberId, input.now],
      );
      await client.query('UPDATE bw.members SET password = $2 WHERE id = $1', [
        input.memberId,
        input.newPasswordHash,
      ]);
      await client.query(
        `UPDATE bw.auth_sessions
            SET revoked_at = $2
          WHERE member_id = $1 AND revoked_at IS NULL`,
        [input.memberId, input.now],
      );
      await client.query(
        `UPDATE bw.remember_me_tokens
            SET revoked_at = $2
          WHERE member_id = $1 AND revoked_at IS NULL`,
        [input.memberId, input.now],
      );
      return mapMember(row);
    });
  }
}

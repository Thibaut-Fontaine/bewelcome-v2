import type { Queryable } from '../db/types.js';
import type { MemberSummary, MessageSummary, SearchSnippet } from './types.js';
import {
  escapeLikePattern,
  memberDisplayNameSql,
  SqlParams,
  type SqlQuery,
} from '../repositories/sqlUtils.js';

export const INBOX_FOLDERS = [
  'conversations',
  'messages',
  'requests',
  'invitations',
  'spam',
  'deleted',
] as const;
export type InboxFolder = (typeof INBOX_FOLDERS)[number];
export type InboxInitiator = 1 | 2 | 3;

export interface InboxSearchQuery {
  viewerId: number;
  q: string;
  folder: InboxFolder;
  page: number;
  perPage: number;
  initiator: InboxInitiator;
  unreadOnly: boolean;
}

export interface InboxSearchItem {
  id: string;
  type: string;
  subject: string;
  status?: string;
  folder?: string;
  unread_count: number;
  participants: MemberSummary[];
  last_message?: MessageSummary;
  created_at: string;
  updated_at: string;
  search_snippet: SearchSnippet | null;
  matched_count: number;
  match_key: string;
}

export interface InboxSearchResult {
  items: InboxSearchItem[];
  total: number;
  page: number;
}

export interface InboxSearchRepository {
  search(query: InboxSearchQuery): Promise<InboxSearchResult>;
}

/** Sanitizes words and builds a prefix-all-terms to_tsquery string (`berl:* & ...`). */
export function buildPrefixTsQuery(q: string): string | null {
  const tokens = q
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `${token.toLowerCase()}:*`).join(' & ');
}

function validateQuery(query: InboxSearchQuery): void {
  if (!(INBOX_FOLDERS as readonly string[]).includes(query.folder)) {
    throw new RangeError(`Unsupported inbox folder: ${String(query.folder)}`);
  }
  if (![1, 2, 3].includes(query.initiator)) {
    throw new RangeError(`Unsupported inbox initiator: ${String(query.initiator)}`);
  }
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw new RangeError('Inbox search page must be a positive integer.');
  }
  if (!Number.isInteger(query.perPage) || query.perPage < 1 || query.perPage > 100) {
    throw new RangeError('Inbox search perPage must be between 1 and 100.');
  }
}

function buildCtes(query: InboxSearchQuery): {
  sql: string;
  params: SqlParams;
  viewerParam: string;
} {
  validateQuery(query);
  const params = new SqlParams();
  const viewerParam = params.add(query.viewerId);

  const notDeleted = `NOT (
    (m.receiver_id = ${viewerParam} AND (
       COALESCE(m.delete_request::text, '') LIKE '%receiverdeleted%'
       OR COALESCE(m.delete_request::text, '') LIKE '%receiverpurged%'))
    OR (m.sender_id = ${viewerParam} AND (
       COALESCE(m.delete_request::text, '') LIKE '%senderdeleted%'
       OR COALESCE(m.delete_request::text, '') LIKE '%senderpurged%'))
  )`;
  const deletedCondition = `(
    (m.receiver_id = ${viewerParam}
      AND COALESCE(m.delete_request::text, '') LIKE '%receiverdeleted%'
      AND COALESCE(m.delete_request::text, '') NOT LIKE '%receiverpurged%')
    OR (m.sender_id = ${viewerParam}
      AND COALESCE(m.delete_request::text, '') LIKE '%senderdeleted%'
      AND COALESCE(m.delete_request::text, '') NOT LIKE '%senderpurged%')
  )`;
  const notSpam = `(m.initiator_id = ${viewerParam} OR m.folder IS NULL OR m.folder::text <> 'Spam')`;

  const conditions: string[] = [
    `(m.sender_id = ${viewerParam} OR m.receiver_id = ${viewerParam})`,
  ];

  switch (query.folder) {
    case 'conversations':
      conditions.push(notDeleted, notSpam);
      break;
    case 'messages':
      conditions.push(notDeleted, notSpam, 'm.request_id IS NULL');
      break;
    case 'requests':
      conditions.push(
        notDeleted,
        notSpam,
        'm.request_id IS NOT NULL',
        'hr.invite_for_leg_id IS NULL',
      );
      break;
    case 'invitations':
      conditions.push(
        notDeleted,
        notSpam,
        'm.request_id IS NOT NULL',
        'hr.invite_for_leg_id IS NOT NULL',
      );
      break;
    case 'spam':
      conditions.push(
        notDeleted,
        `m.receiver_id = ${viewerParam}`,
        "m.folder::text = 'Spam'",
        "(COALESCE(m.spam_info, '') LIKE '%SpamSayMember%' OR COALESCE(m.spam_info, '') LIKE '%SpamBlkWord%')",
      );
      break;
    case 'deleted':
      conditions.push(deletedCondition, notSpam);
      break;
  }

  if (query.initiator === 1) {
    conditions.push(`m.initiator_id = ${viewerParam}`);
  } else if (query.initiator === 3) {
    conditions.push(`m.initiator_id IS DISTINCT FROM ${viewerParam}`);
  }

  if (query.unreadOnly) {
    conditions.push(
      `m.receiver_id = ${viewerParam} AND m.first_read IS NULL`,
    );
  }

  const baseWhere = conditions.join('\n    AND ');

  let searchWhere = '';
  const qTrimmed = query.q.trim();
  if (qTrimmed !== '') {
    const ts = buildPrefixTsQuery(qTrimmed);
    const tsParam = ts !== null ? params.add(ts) : null;
    const patternParam = params.add(`%${escapeLikePattern(qTrimmed)}%`);
    const searchTerms: string[] = [];
    if (ts !== null && tsParam !== null) {
      searchTerms.push(
        `bm.search_vector @@ to_tsquery('simple', ${tsParam})`,
        `bm.subject_search_vector @@ to_tsquery('simple', ${tsParam})`,
      );
    }
    searchTerms.push(
      `COALESCE(bm.message, '') ILIKE ${patternParam} ESCAPE '\\'`,
      `bm.subject_text ILIKE ${patternParam} ESCAPE '\\'`,
      `EXISTS (
        SELECT 1 FROM bw.members o
         WHERE o.id = CASE WHEN bm.sender_id = ${viewerParam} THEN bm.receiver_id ELSE bm.sender_id END
           AND (o.username::text ILIKE ${patternParam} ESCAPE '\\'
                OR COALESCE(o.short_name, '') ILIKE ${patternParam} ESCAPE '\\'
                OR ((COALESCE(o.hide_attribute, 0) & 1) = 0 AND COALESCE(o.name, '') ILIKE ${patternParam} ESCAPE '\\'))
      )`,
    );
    searchWhere = `\n   WHERE ${searchTerms.join('\n     OR ')}`;
  }

  const sql = `WITH base_messages AS (
  SELECT m.id, m.subject_id, m.sender_id, m.receiver_id, m.initiator_id, m.created,
         m.message, m.folder, m.status, m.first_read, m.delete_request, m.request_id,
         m.search_vector,
         s.search_vector AS subject_search_vector,
         COALESCE(s.subject, '') AS subject_text
    FROM bw.messages m
    LEFT JOIN bw.subjects s ON s.id = m.subject_id
    LEFT JOIN bw.hosting_requests hr ON hr.id = m.request_id
   WHERE ${baseWhere}
), matched_messages AS (
  SELECT bm.*,
         CASE WHEN bm.subject_id IS NOT NULL AND bm.subject_id <> 0
              THEN 's' || bm.subject_id::text
              ELSE 'm' || bm.id::text END AS match_key
    FROM base_messages bm${searchWhere}
), ranked AS (
  SELECT mm.*,
         ROW_NUMBER() OVER (PARTITION BY mm.match_key ORDER BY mm.id DESC) AS rn,
         COUNT(*) OVER (PARTITION BY mm.match_key)::int AS matched_count
    FROM matched_messages mm
), threads AS (
  SELECT * FROM ranked WHERE rn = 1
)`;
  return { sql, params, viewerParam };
}

export function buildInboxSearchCountQuery(query: InboxSearchQuery): SqlQuery {
  const { sql, params } = buildCtes(query);
  return {
    text: `${sql}
SELECT count(*)::int AS total
  FROM (SELECT DISTINCT match_key FROM matched_messages) k`,
    params: params.snapshot(),
  };
}

export function buildInboxSearchItemsQuery(
  query: InboxSearchQuery,
  pagination: { limit: number; offset: number },
): SqlQuery {
  const { sql, params, viewerParam } = buildCtes(query);
  const { limit, offset } = pagination;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError('Inbox pagination limit must be between 1 and 100.');
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError('Inbox pagination offset must be non-negative.');
  }
  const limitParam = params.add(limit);
  const offsetParam = params.add(offset);
  return {
    text: `${sql}
SELECT t.id::text AS message_id,
       COALESCE((
         SELECT c.id FROM bw.conversations c
          WHERE (t.subject_id IS NOT NULL AND t.subject_id <> 0 AND c.subject_id = t.subject_id)
             OR ((t.subject_id IS NULL OR t.subject_id = 0) AND c.root_message_id = t.id)
          ORDER BY c.created_at DESC, c.id DESC
          LIMIT 1
       ), t.id::text) AS conversation_id,
       t.match_key,
       t.subject_id::text AS subject_id,
       t.subject_text,
       t.message,
       t.folder::text AS folder,
       t.status::text AS status,
       t.created,
       t.first_read,
       t.matched_count,
       t.sender_id::text AS sender_id,
       sender.username::text AS sender_username,
       ${memberDisplayNameSql('sender')} AS sender_name,
       t.receiver_id::text AS receiver_id,
       receiver.username::text AS receiver_username,
       ${memberDisplayNameSql('receiver')} AS receiver_name,
       (SELECT count(*)::int
          FROM bw.messages um
         WHERE um.receiver_id = ${viewerParam}
           AND um.first_read IS NULL
           AND ((t.subject_id IS NOT NULL AND t.subject_id <> 0 AND um.subject_id = t.subject_id)
                OR ((t.subject_id IS NULL OR t.subject_id = 0) AND um.id = t.id))
           AND NOT (
             (um.receiver_id = ${viewerParam} AND (
                COALESCE(um.delete_request::text, '') LIKE '%receiverdeleted%'
                OR COALESCE(um.delete_request::text, '') LIKE '%receiverpurged%'))
             OR (um.sender_id = ${viewerParam} AND (
                COALESCE(um.delete_request::text, '') LIKE '%senderdeleted%'
                OR COALESCE(um.delete_request::text, '') LIKE '%senderpurged%'))
           )
       ) AS unread_count,
       COALESCE((
         SELECT jsonb_agg(DISTINCT jsonb_build_object(
           'id', p.id::text,
           'username', p.username::text,
           'name', ${memberDisplayNameSql('p')}
         ))
           FROM bw.members p
          WHERE p.id IN (
            SELECT x.sender_id FROM bw.messages x
             WHERE x.sender_id IS NOT NULL
               AND ((t.subject_id IS NOT NULL AND t.subject_id <> 0 AND x.subject_id = t.subject_id)
                    OR ((t.subject_id IS NULL OR t.subject_id = 0) AND x.id = t.id))
            UNION
            SELECT x.receiver_id FROM bw.messages x
             WHERE x.receiver_id IS NOT NULL
               AND ((t.subject_id IS NOT NULL AND t.subject_id <> 0 AND x.subject_id = t.subject_id)
                    OR ((t.subject_id IS NULL OR t.subject_id = 0) AND x.id = t.id))
          )
       ), '[]'::jsonb) AS participants
  FROM threads t
  LEFT JOIN bw.members sender ON sender.id = t.sender_id
  LEFT JOIN bw.members receiver ON receiver.id = t.receiver_id
 ORDER BY t.created DESC, t.id DESC
 LIMIT ${limitParam}::int OFFSET ${offsetParam}::int`,
    params: params.snapshot(),
  };
}

export interface InboxSearchRow extends Record<string, unknown> {
  message_id: string | number;
  conversation_id: string;
  match_key: string;
  subject_id: string | number | null;
  subject_text: string | null;
  message: string | null;
  folder: string | null;
  status: string | null;
  created: Date | string | null;
  first_read: Date | string | null;
  matched_count: number | string;
  sender_id: string | number | null;
  sender_username: string | null;
  sender_name: string | null;
  receiver_id: string | number | null;
  receiver_username: string | null;
  receiver_name: string | null;
  unread_count: number | string;
  participants: unknown;
}

function stripHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function inboxSnippet(text: string, q: string): string {
  const plain = stripHtml(text);
  const words = q
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const lower = plain.toLowerCase();
  let position = -1;
  for (const word of words) {
    const found = lower.indexOf(word.toLowerCase());
    if (found >= 0) {
      position = found;
      break;
    }
  }
  if (position < 0) {
    return plain.length > 120 ? `${plain.slice(0, 120).replace(/\s+$/, '')}…` : plain;
  }
  const start = Math.max(0, position - 40);
  const end = Math.min(plain.length, position + 90);
  const cut = plain.slice(start, end).trim();
  return `${start > 0 ? '…' : ''}${cut}${end < plain.length ? '…' : ''}`;
}

function toIso(value: Date | string | null): string {
  if (value === null) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function normalizeParticipants(raw: unknown): MemberSummary[] {
  let list: unknown = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const participants: MemberSummary[] = [];
  for (const item of list) {
    if (item === null || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (record.id === undefined || record.username === undefined) continue;
    const username = String(record.username);
    participants.push({
      id: String(record.id),
      username,
      name: record.name === null || record.name === undefined ? username : String(record.name),
    });
  }
  return participants;
}

function memberFromRow(
  id: string | number | null,
  username: string | null,
  name: string | null,
): MemberSummary | undefined {
  if (id === null || id === undefined) return undefined;
  const resolvedUsername = username ?? 'unknown';
  return {
    id: String(id),
    username: resolvedUsername,
    name: name ?? resolvedUsername,
  };
}

export function mapInboxSearchRow(row: InboxSearchRow, q: string): InboxSearchItem {
  const matchedCount = Number(row.matched_count ?? 0);
  const subject = row.subject_text ?? '';
  const message = row.message ?? '';
  const created = toIso(row.created);
  const sender = memberFromRow(row.sender_id, row.sender_username, row.sender_name);
  const receiver = memberFromRow(row.receiver_id, row.receiver_username, row.receiver_name);
  const lastMessage: MessageSummary = {
    id: String(row.message_id),
    conversation_id: String(row.conversation_id),
    ...(sender ? { sender } : {}),
    ...(receiver ? { receiver } : {}),
    subject,
    message,
    ...(row.folder ? { folder: row.folder } : {}),
    read: row.first_read !== null && row.first_read !== undefined,
    created_at: created,
    updated_at: created,
  };
  const qTrimmed = q.trim();
  return {
    id: String(row.conversation_id),
    type: String(row.match_key).startsWith('s') ? 'conversation' : 'message',
    subject,
    ...(row.status ? { status: row.status } : {}),
    ...(row.folder ? { folder: row.folder } : {}),
    unread_count: Number(row.unread_count ?? 0),
    participants: normalizeParticipants(row.participants),
    last_message: lastMessage,
    created_at: created,
    updated_at: created,
    search_snippet:
      qTrimmed === ''
        ? null
        : {
            text: inboxSnippet(`${subject} ${message}`, qTrimmed),
            count: matchedCount,
          },
    matched_count: matchedCount,
    match_key: String(row.match_key),
  };
}

export class PostgresInboxSearchRepository implements InboxSearchRepository {
  constructor(private readonly db: Queryable) {}

  async search(query: InboxSearchQuery): Promise<InboxSearchResult> {
    const countSql = buildInboxSearchCountQuery(query);
    const countResult = await this.db.query<{ total: number | string } & Record<string, unknown>>(
      countSql.text,
      countSql.params,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const totalPages = total > 0 ? Math.ceil(total / query.perPage) : 0;
    const page = totalPages === 0 ? 1 : Math.min(query.page, totalPages);
    if (total === 0) {
      return { items: [], total: 0, page };
    }
    const itemsSql = buildInboxSearchItemsQuery(query, {
      limit: query.perPage,
      offset: (page - 1) * query.perPage,
    });
    const itemsResult = await this.db.query<InboxSearchRow>(itemsSql.text, itemsSql.params);
    return {
      items: itemsResult.rows.map((row) => mapInboxSearchRow(row, query.q)),
      total,
      page,
    };
  }
}

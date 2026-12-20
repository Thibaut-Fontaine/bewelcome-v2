import type { Queryable } from '../db/types.js';
import type { MemberSummary } from './types.js';
import {
  memberDisplayNameSql,
  SqlParams,
  type SqlQuery,
} from '../repositories/sqlUtils.js';

export const FORUM_SEARCH_PER_PAGE = 30;

export interface ForumSearchQuery {
  q: string;
  page: number;
  perPage: number;
  viewerId: number;
  isModerator: boolean;
}

export interface ForumSearchHit {
  post_id: string;
  thread_id: string;
  thread_title: string;
  group_name: string | null;
  author: MemberSummary;
  created: string;
  excerpt: string;
  url: string;
  visibility: string | null;
  deleted: boolean;
}

export interface ForumSearchResult {
  items: ForumSearchHit[];
  total: number;
  page: number;
}

export interface ForumSearchRepository {
  search(query: ForumSearchQuery): Promise<ForumSearchResult>;
}

export function isForumModerator(roles: readonly string[]): boolean {
  // Legacy ForumVoter::isModerator() checks only these two specific roles.
  // ROLE_ADMIN is granted to any volunteer right by Member::getRoles() and
  // must not imply forum moderation.
  return (
    roles.includes('ROLE_ADMIN_FORUMMODERATOR') ||
    roles.includes('ROLE_ADMIN_ADMIN')
  );
}

function validateQuery(query: ForumSearchQuery): void {
  if (query.q.trim() === '') {
    throw new RangeError('Forum search query must not be empty.');
  }
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw new RangeError('Forum search page must be a positive integer.');
  }
  if (!Number.isInteger(query.perPage) || query.perPage < 1 || query.perPage > 100) {
    throw new RangeError('Forum search perPage must be between 1 and 100.');
  }
}

function buildFromWhere(query: ForumSearchQuery): { sql: string; params: SqlParams } {
  validateQuery(query);
  const params = new SqlParams();
  const qParam = params.add(query.q.trim());
  const conditions: string[] = [
    `fp.search_vector @@ phraseto_tsquery('simple', unaccent(${qParam}))`,
  ];

  if (!query.isModerator) {
    const viewerParam = params.add(query.viewerId);
    conditions.push("fp.deleted = 'NotDeleted'", "ft.deleted = 'NotDeleted'");
    const memberOfThreadGroup = (alias: string): string =>
      `EXISTS (
        SELECT 1 FROM bw.group_memberships ${alias}
         WHERE ${alias}.group_id = ft.group_id
           AND ${alias}.member_id = ${viewerParam}::int
           AND ${alias}.status = 'In'
      )`;
    // Group forum view permission: members_only groups require current membership.
    conditions.push(
      `(g.id IS NULL OR g.id = 0 OR COALESCE(g.members_only, false) = false OR ${memberOfThreadGroup('gm_view')})`,
    );
    // ForumVoter::POST_VIEW thread visibility (ModeratorOnly excluded for non-moderators).
    conditions.push(
      `(ft.visibility IS NULL OR ft.visibility::text IN ('NoRestriction', 'MembersOnly') OR (ft.visibility::text = 'GroupOnly' AND (ft.group_id IS NULL OR ft.group_id = 0 OR ${memberOfThreadGroup('gm_thread')})))`,
    );
    // ForumVoter::POST_VIEW post visibility.
    conditions.push(
      `(fp.postvisibility IS NULL OR fp.postvisibility::text IN ('NoRestriction', 'MembersOnly') OR (fp.postvisibility::text = 'GroupOnly' AND (ft.group_id IS NULL OR ft.group_id = 0 OR ${memberOfThreadGroup('gm_post')})))`,
    );
  }

  const sql = `FROM bw.forum_posts fp
JOIN bw.forum_threads ft ON ft.id = fp.thread_id
LEFT JOIN bw.groups g ON g.id = ft.group_id
LEFT JOIN bw.members author ON author.id = fp.author_id
WHERE ${conditions.join('\n  AND ')}`;
  return { sql, params };
}

export function buildForumSearchCountQuery(query: ForumSearchQuery): SqlQuery {
  const { sql, params } = buildFromWhere(query);
  return {
    text: `SELECT count(*)::int AS total\n${sql}`,
    params: params.snapshot(),
  };
}

export function buildForumSearchItemsQuery(
  query: ForumSearchQuery,
  pagination: { limit: number; offset: number },
): SqlQuery {
  const { sql, params } = buildFromWhere(query);
  const { limit, offset } = pagination;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError('Forum pagination limit must be between 1 and 100.');
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError('Forum pagination offset must be non-negative.');
  }
  const limitParam = params.add(limit);
  const offsetParam = params.add(offset);
  return {
    text: `SELECT fp.id::text AS post_id,
       fp.thread_id::text AS thread_id,
       ft.title AS thread_title,
       CASE WHEN ft.group_id IS NULL OR ft.group_id = 0 THEN NULL ELSE g.name END AS group_name,
       fp.created,
       fp.message,
       fp.postvisibility::text AS visibility,
       fp.deleted::text AS deleted,
       ft.group_id::text AS group_id,
       fp.author_id::text AS author_id,
       author.username::text AS author_username,
       ${memberDisplayNameSql('author')} AS author_name
${sql}
ORDER BY fp.created DESC, fp.id DESC
LIMIT ${limitParam}::int OFFSET ${offsetParam}::int`,
    params: params.snapshot(),
  };
}

export interface ForumSearchRow extends Record<string, unknown> {
  post_id: string | number;
  thread_id: string | number;
  thread_title: string | null;
  group_name: string | null;
  created: Date | string | null;
  message: string | null;
  visibility: string | null;
  deleted: string | null;
  group_id: string | number | null;
  author_id: string | number | null;
  author_username: string | null;
  author_name: string | null;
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

export function forumExcerpt(message: string | null): string {
  const text = stripHtml(message ?? '');
  return text.length > 400 ? text.slice(0, 400) : text;
}

function toIso(value: Date | string | null): string {
  if (value === null) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

export function mapForumSearchRow(row: ForumSearchRow): ForumSearchHit {
  const postId = String(row.post_id);
  const threadId = String(row.thread_id);
  const groupId = row.group_id === null || row.group_id === undefined ? null : String(row.group_id);
  const authorUsername =
    row.author_username && row.author_username !== ''
      ? String(row.author_username)
      : 'unknown';
  const authorName =
    row.author_name && row.author_name !== '' ? String(row.author_name) : authorUsername;
  const url =
    groupId !== null && groupId !== '0'
      ? `/group/${encodeURIComponent(groupId)}/forum/s${encodeURIComponent(threadId)}#post${encodeURIComponent(postId)}`
      : `/forums/s${encodeURIComponent(threadId)}#post${encodeURIComponent(postId)}`;
  return {
    post_id: postId,
    thread_id: threadId,
    thread_title: row.thread_title ?? '',
    group_name: row.group_name ?? null,
    author: {
      id: row.author_id === null || row.author_id === undefined ? '0' : String(row.author_id),
      username: authorUsername,
      name: authorName,
    },
    created: toIso(row.created),
    excerpt: forumExcerpt(row.message),
    url,
    visibility: row.visibility ?? null,
    deleted: row.deleted === 'Deleted',
  };
}

export class PostgresForumSearchRepository implements ForumSearchRepository {
  constructor(private readonly db: Queryable) {}

  async search(query: ForumSearchQuery): Promise<ForumSearchResult> {
    const countSql = buildForumSearchCountQuery(query);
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
    const itemsSql = buildForumSearchItemsQuery(query, {
      limit: query.perPage,
      offset: (page - 1) * query.perPage,
    });
    const itemsResult = await this.db.query<ForumSearchRow>(itemsSql.text, itemsSql.params);
    return {
      items: itemsResult.rows.map(mapForumSearchRow),
      total,
      page,
    };
  }
}

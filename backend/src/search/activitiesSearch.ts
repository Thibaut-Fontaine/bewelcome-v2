import type { Queryable } from '../db/types.js';
import type { MemberLocation, MemberSummary } from './types.js';
import {
  escapeLikePattern,
  memberDisplayNameSql,
  SqlParams,
  type SqlQuery,
} from '../repositories/sqlUtils.js';

export const ACTIVITY_SEARCH_PER_PAGE = 20;

export interface ActivitySearchQuery {
  q: string;
  page: number;
  perPage: number;
}

export interface ActivityResult {
  id: string;
  title: string;
  description: string;
  address: string;
  location?: MemberLocation;
  starts: string | null;
  ends: string | null;
  online: boolean;
  status: string;
  created_by?: MemberSummary;
  attendees_count: number;
  created_at: string | null;
}

export interface ActivitySearchResult {
  items: ActivityResult[];
  total: number;
  page: number;
}

export interface ActivitySearchRepository {
  search(query: ActivitySearchQuery): Promise<ActivitySearchResult>;
}

function validateQuery(query: ActivitySearchQuery): void {
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw new RangeError('Activity search page must be a positive integer.');
  }
  if (!Number.isInteger(query.perPage) || query.perPage < 1 || query.perPage > 100) {
    throw new RangeError('Activity search perPage must be between 1 and 100.');
  }
}

function buildFromWhere(query: ActivitySearchQuery): { sql: string; params: SqlParams } {
  validateQuery(query);
  const params = new SqlParams();
  const patternParam = params.add(`%${escapeLikePattern(query.q.trim())}%`);
  const sql = `FROM bw.activities a
JOIN bw.locations l ON l.id = a.location_id
LEFT JOIN bw.locations c ON c.id = l.country_id
LEFT JOIN bw.members cb ON cb.id = a.created_by_id
WHERE a.status = 0
  AND (a.ends >= now() OR a.starts >= now())
  AND (a.search_text ILIKE ${patternParam} ESCAPE '\\'
       OR l.name ILIKE ${patternParam} ESCAPE '\\'
       OR c.name ILIKE ${patternParam} ESCAPE '\\')`;
  return { sql, params };
}

export function buildActivitySearchCountQuery(query: ActivitySearchQuery): SqlQuery {
  const { sql, params } = buildFromWhere(query);
  return {
    text: `SELECT count(*)::int AS total\n${sql}`,
    params: params.snapshot(),
  };
}

export function buildActivitySearchItemsQuery(
  query: ActivitySearchQuery,
  pagination: { limit: number; offset: number },
): SqlQuery {
  const { sql, params } = buildFromWhere(query);
  const { limit, offset } = pagination;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError('Activity pagination limit must be between 1 and 100.');
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError('Activity pagination offset must be non-negative.');
  }
  const limitParam = params.add(limit);
  const offsetParam = params.add(offset);
  return {
    text: `SELECT a.id::text AS id,
       a.title,
       a.description,
       a.address,
       a.starts,
       a.ends,
       a.online,
       a.status,
       a.created,
       a.created_by_id::text AS created_by_id,
       cb.username::text AS created_by_username,
       ${memberDisplayNameSql('cb')} AS created_by_name,
       l.geoname_id,
       l.name AS location_name,
       l.admin1,
       l.country AS location_country,
       COALESCE(c.name, l.country) AS country_name,
       CASE WHEN l.coordinates IS NOT NULL THEN ST_Y(l.coordinates::geometry) END AS latitude,
       CASE WHEN l.coordinates IS NOT NULL THEN ST_X(l.coordinates::geometry) END AS longitude,
       (SELECT count(*)::int FROM bw.activity_attendees aa WHERE aa.activity_id = a.id) AS attendees_count
${sql}
ORDER BY a.starts ASC, a.id ASC
LIMIT ${limitParam}::int OFFSET ${offsetParam}::int`,
    params: params.snapshot(),
  };
}

export interface ActivityRow extends Record<string, unknown> {
  id: string | number;
  title: string | null;
  description: string | null;
  address: string | null;
  starts: Date | string | null;
  ends: Date | string | null;
  online: number | boolean | null;
  status: number | string | null;
  created: Date | string | null;
  created_by_id: string | number | null;
  created_by_username: string | null;
  created_by_name: string | null;
  geoname_id: number | string | null;
  location_name: string | null;
  admin1: string | null;
  location_country: string | null;
  country_name: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
  attendees_count: number | string | null;
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toNumberOrUndefined(value: number | string | null): number | undefined {
  if (value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function mapActivitySearchRow(row: ActivityRow): ActivityResult {
  let location: MemberLocation | undefined;
  if (row.location_name !== null || row.geoname_id !== null) {
    const name = row.location_name ?? '';
    const admin1 = row.admin1 ?? undefined;
    const country = row.country_name ?? row.location_country ?? undefined;
    const fullname = [name, admin1, country].filter(Boolean).join(', ');
    location = {
      ...(row.geoname_id !== null ? { geoname_id: String(row.geoname_id) } : {}),
      ...(name ? { name } : {}),
      ...(fullname ? { fullname } : {}),
      ...(toNumberOrUndefined(row.latitude) !== undefined
        ? { latitude: toNumberOrUndefined(row.latitude) }
        : {}),
      ...(toNumberOrUndefined(row.longitude) !== undefined
        ? { longitude: toNumberOrUndefined(row.longitude) }
        : {}),
      ...(country ? { country } : {}),
      ...(admin1 ? { admin1 } : {}),
    };
  }
  let createdBy: MemberSummary | undefined;
  if (row.created_by_id !== null && row.created_by_id !== undefined) {
    const username = row.created_by_username ?? 'unknown';
    createdBy = {
      id: String(row.created_by_id),
      username,
      name: row.created_by_name ?? username,
    };
  }
  return {
    id: String(row.id),
    title: row.title ?? '',
    description: row.description ?? '',
    address: row.address ?? '',
    ...(location ? { location } : {}),
    starts: toIsoOrNull(row.starts),
    ends: toIsoOrNull(row.ends),
    online: Boolean(row.online),
    status: row.status === null || row.status === undefined ? '' : String(row.status),
    ...(createdBy ? { created_by: createdBy } : {}),
    attendees_count: Number(row.attendees_count ?? 0),
    created_at: toIsoOrNull(row.created),
  };
}

export class PostgresActivitySearchRepository implements ActivitySearchRepository {
  constructor(private readonly db: Queryable) {}

  async search(query: ActivitySearchQuery): Promise<ActivitySearchResult> {
    const countSql = buildActivitySearchCountQuery(query);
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
    const itemsSql = buildActivitySearchItemsQuery(query, {
      limit: query.perPage,
      offset: (page - 1) * query.perPage,
    });
    const itemsResult = await this.db.query<ActivityRow>(itemsSql.text, itemsSql.params);
    return {
      items: itemsResult.rows.map(mapActivitySearchRow),
      total,
      page,
    };
  }
}

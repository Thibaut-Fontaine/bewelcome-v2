import type { Queryable } from '../db/types.js';
import { SqlParams, type SqlQuery } from '../repositories/sqlUtils.js';

export const GROUP_DISTANCES = [0, 10, 25, 50, 100] as const;
export const GROUP_ORDERS = [
  'nameasc',
  'namedesc',
  'membersasc',
  'membersdesc',
  'actasc',
  'actdesc',
  'createdasc',
  'createddesc',
] as const;
export const GROUP_DEFAULT_PER_PAGE = 30;
export const GROUP_MAX_PER_PAGE = 100;

export type GroupOrder = (typeof GROUP_ORDERS)[number];

export interface GroupSearchQuery {
  name: string;
  nameParts: string[];
  category: number | null;
  /** Geoname id of the picked location. */
  location: number | null;
  locationName: string | null;
  order: GroupOrder;
  page: number;
  perPage: number;
  archived: boolean;
  distance: number;
}

export interface GroupLocationResult {
  geoname_id?: string;
  name?: string;
  fullname?: string;
  latitude?: number;
  longitude?: number;
  country?: string;
  admin1?: string;
}

export interface GroupResult {
  id: string;
  name: string;
  description: string;
  type: string;
  members_only: boolean;
  picture_url: string;
  approved: boolean;
  location?: GroupLocationResult;
  member_count: number;
  visible_posts: boolean;
  created_at: string;
  updated_at: string;
}

export interface GroupCategoryResult {
  id: string;
  name: string;
  name_localized: Record<string, string>;
  icon: string;
  keywords: string[];
}

export interface GroupSearchRepositoryResult {
  items: GroupResult[];
  total: number;
  page: number;
  categories: GroupCategoryResult[];
}

export interface GroupSearchRepository {
  search(query: GroupSearchQuery): Promise<GroupSearchRepositoryResult>;
}

function isFiltered(query: GroupSearchQuery): boolean {
  return (
    query.nameParts.length > 0 ||
    query.category !== null ||
    query.location !== null ||
    query.archived
  );
}

function validateQuery(query: GroupSearchQuery): void {
  if (!(GROUP_ORDERS as readonly string[]).includes(query.order)) {
    throw new RangeError(`Unsupported group order: ${String(query.order)}`);
  }
  if (!(GROUP_DISTANCES as readonly number[]).includes(query.distance)) {
    throw new RangeError(`Unsupported group distance: ${String(query.distance)}`);
  }
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw new RangeError('Group search page must be a positive integer.');
  }
  if (
    !Number.isInteger(query.perPage) ||
    query.perPage < 1 ||
    query.perPage > GROUP_MAX_PER_PAGE
  ) {
    throw new RangeError(`Group search perPage must be between 1 and ${GROUP_MAX_PER_PAGE}.`);
  }
}

const GROUP_MEMBER_COUNT_SQL = `(SELECT count(*)::int
  FROM bw.group_memberships gm
  JOIN bw.members mm ON mm.id = gm.member_id
 WHERE gm.group_id = g.id
   AND gm.status = 'In'
   AND mm.status IN ('ActiveHidden', 'Active', 'ChoiceInactive', 'OutOfRemind', 'Pending'))`;

const GROUP_LAST_ACTIVITY_SQL = `COALESCE((
  SELECT max(fp.created)
    FROM bw.forum_threads ft
    JOIN bw.forum_posts fp ON fp.thread_id = ft.id
   WHERE ft.group_id = g.id
     AND ft.deleted = 'NotDeleted'
     AND fp.deleted = 'NotDeleted'
), g.created)`;

function buildFromWhere(query: GroupSearchQuery): { sql: string; params: SqlParams } {
  validateQuery(query);
  const params = new SqlParams();
  const conditions: string[] = ['g.approved = 1'];

  conditions.push(
    query.archived
      ? "g.name LIKE '[Archived] %'"
      : "g.name NOT LIKE '[Archived] %'",
  );

  if (!isFiltered(query)) {
    conditions.push('g.id <> 0');
  }

  if (query.nameParts.length > 0) {
    const partsParam = params.add(query.nameParts);
    conditions.push(
      `EXISTS (
        SELECT 1
          FROM unnest(${partsParam}::text[]) AS part
         WHERE strpos(lower(g.name), lower(part)) > 0
      )`,
    );
  }

  if (query.category !== null) {
    const categoryParam = params.add(query.category);
    conditions.push(
      `EXISTS (
        SELECT 1
          FROM bw.group_group_categories gg
         WHERE gg.group_id = g.id
           AND gg.group_category_id = ${categoryParam}::int
      )`,
    );
  }

  if (query.location !== null) {
    const locationParam = params.add(query.location);
    let locationCondition = `(
      l.geoname_id = ${locationParam}::int
      OR l.country_id IN (SELECT id FROM bw.locations WHERE geoname_id = ${locationParam}::int)
      OR l.admin1_id IN (SELECT id FROM bw.locations WHERE geoname_id = ${locationParam}::int)
      OR l.admin2_id IN (SELECT id FROM bw.locations WHERE geoname_id = ${locationParam}::int)
      OR l.admin3_id IN (SELECT id FROM bw.locations WHERE geoname_id = ${locationParam}::int)
      OR l.admin4_id IN (SELECT id FROM bw.locations WHERE geoname_id = ${locationParam}::int)`;
    if (query.distance > 0) {
      const distanceParam = params.add(query.distance);
      locationCondition += `
      OR (
        l.coordinates IS NOT NULL
        AND EXISTS (
          SELECT 1
            FROM bw.locations p
           WHERE p.geoname_id = ${locationParam}::int
             AND p.feature_class IS DISTINCT FROM 'A'
             AND p.coordinates IS NOT NULL
             AND ST_DWithin(l.coordinates, p.coordinates, ${distanceParam}::int * 1000)
        )
      )`;
    }
    locationCondition += '\n    )';
    conditions.push(`l.id IS NOT NULL AND ${locationCondition}`);
  }

  const sql = `FROM bw.groups g
LEFT JOIN bw.locations l ON l.id = g.location_id
LEFT JOIN bw.locations cl ON cl.id = l.country_id
LEFT JOIN LATERAL (
  SELECT gt.name, gt.description
    FROM bw.group_translations gt
   WHERE gt.group_id = g.id
   ORDER BY gt.language_id ASC, gt.id ASC
   LIMIT 1
) gt ON true
WHERE ${conditions.join('\n  AND ')}`;
  return { sql, params };
}

export function buildGroupSearchCountQuery(query: GroupSearchQuery): SqlQuery {
  const { sql, params } = buildFromWhere(query);
  return {
    text: `SELECT count(*)::int AS total\n${sql}`,
    params: params.snapshot(),
  };
}

function orderByFor(order: GroupOrder): string {
  switch (order) {
    case 'nameasc':
      return 'g.name ASC';
    case 'namedesc':
      return 'g.name DESC';
    case 'membersasc':
      return 'member_count ASC';
    case 'membersdesc':
      return 'member_count DESC';
    case 'actasc':
      return 'last_activity ASC NULLS LAST';
    case 'actdesc':
      return 'last_activity DESC NULLS LAST';
    case 'createdasc':
      return 'g.created ASC';
    case 'createddesc':
      return 'g.created DESC';
    default:
      throw new RangeError(`Unsupported group order: ${String(order)}`);
  }
}

export function buildGroupSearchItemsQuery(
  query: GroupSearchQuery,
  pagination: { limit: number; offset: number },
): SqlQuery {
  const { sql, params } = buildFromWhere(query);
  const { limit, offset } = pagination;
  if (!Number.isInteger(limit) || limit < 1 || limit > GROUP_MAX_PER_PAGE) {
    throw new RangeError(`Group pagination limit must be between 1 and ${GROUP_MAX_PER_PAGE}.`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError('Group pagination offset must be non-negative.');
  }
  const limitParam = params.add(limit);
  const offsetParam = params.add(offset);
  const orderSql = orderByFor(query.order);
  return {
    text: `SELECT g.id::text AS id,
       COALESCE(gt.name, g.name) AS name,
       COALESCE(gt.description, '') AS description,
       COALESCE(g.type::text, 'Public') AS type,
       COALESCE(g.members_only, false) AS members_only,
       g.picture,
       g.approved::int AS approved,
       g.visible_posts,
       g.created AS created_at,
       g.updated_at,
       ${GROUP_MEMBER_COUNT_SQL} AS member_count,
       ${GROUP_LAST_ACTIVITY_SQL} AS last_activity,
       l.geoname_id,
       l.name AS location_name,
       l.admin1,
       l.country AS location_country,
       COALESCE(cl.name, l.country) AS country_name,
       CASE WHEN l.coordinates IS NOT NULL THEN ST_Y(l.coordinates::geometry) END AS latitude,
       CASE WHEN l.coordinates IS NOT NULL THEN ST_X(l.coordinates::geometry) END AS longitude
${sql}
ORDER BY ${orderSql}, g.name ASC, g.id ASC
LIMIT ${limitParam}::int OFFSET ${offsetParam}::int`,
    params: params.snapshot(),
  };
}

export function buildGroupCategoriesQuery(): SqlQuery {
  return {
    text: `SELECT gc.id::text AS id,
       COALESCE(gct.name, '') AS name,
       gc.icon,
       gc.keywords
  FROM bw.group_categories gc
  LEFT JOIN LATERAL (
    SELECT t.name
      FROM bw.group_category_translations t
     WHERE t.group_category_id = gc.id
     ORDER BY t.language_id ASC, t.id ASC
     LIMIT 1
  ) gct ON true
 ORDER BY COALESCE(gct.name, '') ASC, gc.id ASC`,
    params: [],
  };
}

export interface GroupRow extends Record<string, unknown> {
  id: string | number;
  name: string;
  description: string | null;
  type: string | null;
  members_only: boolean | null;
  picture: string | null;
  approved: number | string;
  visible_posts: boolean;
  created_at: Date | string;
  updated_at: Date | string;
  member_count: number | string;
  geoname_id: number | string | null;
  location_name: string | null;
  admin1: string | null;
  location_country: string | null;
  country_name: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
}

export interface GroupCategoryRow extends Record<string, unknown> {
  id: string | number;
  name: string | null;
  icon: string | null;
  keywords: unknown;
}

function toIso(value: Date | string | null | undefined): string {
  if (value === null || value === undefined) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function toNumberOrUndefined(value: number | string | null): number | undefined {
  if (value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function mapGroupSearchRow(row: GroupRow): GroupResult {
  const id = String(row.id);
  let location: GroupLocationResult | undefined;
  if (row.location_name !== null || row.geoname_id !== null) {
    const name = row.location_name ?? '';
    const admin1 = row.admin1 ?? undefined;
    const country = row.country_name ?? row.location_country ?? undefined;
    const fullname = [name, admin1, country].filter(Boolean).join(', ');
    location = {
      ...(row.geoname_id !== null ? { geoname_id: String(row.geoname_id) } : {}),
      name,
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
  return {
    id,
    name: String(row.name),
    description: row.description ?? '',
    type: row.type ?? 'Public',
    members_only: Boolean(row.members_only),
    picture_url: row.picture ? `/group/thumbimg/${encodeURIComponent(id)}` : '',
    approved: Number(row.approved) === 1,
    ...(location ? { location } : {}),
    member_count: Number(row.member_count ?? 0),
    visible_posts: Boolean(row.visible_posts),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

export function mapGroupCategoryRow(row: GroupCategoryRow): GroupCategoryResult {
  let keywords: string[] = [];
  if (Array.isArray(row.keywords)) {
    keywords = row.keywords.filter((value): value is string => typeof value === 'string');
  } else if (typeof row.keywords === 'string') {
    try {
      const parsed: unknown = JSON.parse(row.keywords);
      if (Array.isArray(parsed)) {
        keywords = parsed.filter((value): value is string => typeof value === 'string');
      }
    } catch {
      keywords = [];
    }
  }
  return {
    id: String(row.id),
    name: row.name ?? '',
    name_localized: {},
    icon: row.icon ?? '',
    keywords,
  };
}

export class PostgresGroupSearchRepository implements GroupSearchRepository {
  constructor(private readonly db: Queryable) {}

  async search(query: GroupSearchQuery): Promise<GroupSearchRepositoryResult> {
    const countSql = buildGroupSearchCountQuery(query);
    const countResult = await this.db.query<{ total: number | string } & Record<string, unknown>>(
      countSql.text,
      countSql.params,
    );
    const total = Number(countResult.rows[0]?.total ?? 0);
    const totalPages = total > 0 ? Math.ceil(total / query.perPage) : 0;
    const page = totalPages === 0 ? 1 : Math.min(query.page, totalPages);

    const categoriesSql = buildGroupCategoriesQuery();
    const categoriesResult = await this.db.query<GroupCategoryRow>(
      categoriesSql.text,
      categoriesSql.params,
    );
    const categories = categoriesResult.rows.map(mapGroupCategoryRow);

    if (total === 0) {
      return { items: [], total: 0, page, categories };
    }

    const itemsSql = buildGroupSearchItemsQuery(query, {
      limit: query.perPage,
      offset: (page - 1) * query.perPage,
    });
    const itemsResult = await this.db.query<GroupRow>(itemsSql.text, itemsSql.params);
    return {
      items: itemsResult.rows.map(mapGroupSearchRow),
      total,
      page,
      categories,
    };
  }
}

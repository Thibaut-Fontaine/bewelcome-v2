import {
  escapeLikePattern,
  memberDisplayNameSql,
  SqlParams,
  type SqlQuery,
} from './sqlUtils.js';
import {
  MEMBER_CAN_HOST_VALUES,
  MEMBER_COMMENT_AUTHOR_STATUSES,
  MEMBER_DIRECTION_VALUES,
  MEMBER_DISTANCE_VALUES,
  MEMBER_GENDER_VALUES,
  MEMBER_ITEM_VALUES,
  MEMBER_LAST_ACTIVE_VALUES,
  MEMBER_ORDER_VALUES,
  type MemberGender,
  type MemberSearchQuery,
  type MemberSearchResult,
} from './memberTypes.js';

const MAX_PAGE_SIZE = 100;
const MAX_INT4 = 2_147_483_647;

// Compile-time constants only (no request values): legacy
// MemberStatusType::MEMBER_COMMENTS_ARRAY.
const COMMENT_AUTHOR_STATUS_PREDICATE = `author.status IN (${MEMBER_COMMENT_AUTHOR_STATUSES.map(
  (status) => `'${status}'`,
).join(', ')})`;

export interface MemberSearchRow {
  id: string;
  username: string;
  display_name: string | null;
  city: string | null;
  country: string | null;
  age: number | null;
  gender: MemberGender | null;
  accommodation: 'yes' | 'no' | null;
  max_guests: number | null;
  hosting_interest: number | null;
  comment_count: number | string;
  positive_count: number | string;
  neutral_count: number | string;
  negative_count: number | string;
  last_active: Date | string | null;
  created: Date | string | null;
  has_photo: boolean;
}

export interface MemberSearchPagination {
  limit: number;
  offset: number;
}

function assertAllowedNumber(
  value: number,
  allowed: readonly number[],
  label: string,
): void {
  if (!Number.isInteger(value) || !allowed.includes(value)) {
    throw new RangeError(`Unsupported ${label} value: ${String(value)}`);
  }
}

function validateQuery(query: MemberSearchQuery): void {
  assertAllowedNumber(query.distance, MEMBER_DISTANCE_VALUES, 'distance');
  assertAllowedNumber(query.canHost, MEMBER_CAN_HOST_VALUES, 'can_host');
  assertAllowedNumber(query.lastActive, MEMBER_LAST_ACTIVE_VALUES, 'last_active');
  assertAllowedNumber(query.order, MEMBER_ORDER_VALUES, 'order');
  assertAllowedNumber(query.direction, MEMBER_DIRECTION_VALUES, 'direction');
  assertAllowedNumber(query.items, MEMBER_ITEM_VALUES, 'items');
  if (!Number.isInteger(query.page) || query.page < 1 || query.page > MAX_INT4) {
    throw new RangeError('page must be a positive 32-bit integer.');
  }
  if (!query.accommodationYes && !query.accommodationNo) {
    throw new RangeError('At least one accommodation flag must be true.');
  }
  if (typeof query.authenticated !== 'boolean') {
    throw new RangeError('authenticated viewer context must be a boolean.');
  }
  for (const gender of query.gender) {
    if (!(MEMBER_GENDER_VALUES as readonly string[]).includes(gender)) {
      throw new RangeError(`Unsupported gender value: ${String(gender)}`);
    }
  }
}

/**
 * Shared CTE (picked location + filtered member ids) used by both the count
 * and page queries. Every user-controlled value is bound via SqlParams.
 *
 * Schema notes:
 * - bw.locations has no latitude/longitude columns: coordinates is geography(Point,4326).
 * - bw.members.status uses develop ACTIVE_SEARCH_ARRAY ('Active','OutOfRemind').
 * - hide_attribute bits: 2 = GENDER_HIDDEN, 4 = AGE_HIDDEN.
 * - The active address is the latest active row per member (LATERAL ... LIMIT 1).
 */
function buildFilteredCtes(query: MemberSearchQuery): {
  sql: string;
  params: SqlParams;
} {
  const params = new SqlParams();

  // $1 is always the picked geoname id (NULL in map-bounds mode; picked yields no rows).
  const geonameParam = params.add(query.locationGeonameId);
  // $2 is always the minimum max_guests (legacy default can_host=1).
  const canHostParam = params.add(query.canHost);

  const conditions: string[] = [
    "m.status IN ('Active', 'OutOfRemind')",
    `m.max_guests >= ${canHostParam}::int`,
  ];

  if (query.lastActive !== 2400) {
    const lastActiveParam = params.add(query.lastActive);
    conditions.push(
      `m.last_active >= now() - make_interval(months => ${lastActiveParam}::int)`,
    );
  }

  if (query.gender.length > 0) {
    const genderParam = params.add(query.gender);
    conditions.push(
      `(m.gender::text = ANY(${genderParam}::text[]) AND (coalesce(m.hide_attribute, 0) & 2) = 0)`,
    );
  }

  if (query.minAge !== null) {
    const minAgeParam = params.add(query.minAge);
    conditions.push(
      `m.birthdate <= (current_date - make_interval(years => ${minAgeParam}::int))::date`,
    );
  }
  if (query.maxAge !== null) {
    const maxAgeParam = params.add(query.maxAge);
    conditions.push(
      `m.birthdate > (current_date - make_interval(years => ${maxAgeParam}::int + 1))::date`,
    );
  }
  if (query.minAge !== null || query.maxAge !== null) {
    conditions.push('(coalesce(m.hide_attribute, 0) & 4) = 0');
  }

  // Legacy selects accommodation in [yes, no] when both checkboxes are on.
  if (query.accommodationYes && query.accommodationNo) {
    conditions.push("m.accommodation IN ('yes', 'no')");
  } else if (query.accommodationYes) {
    conditions.push("m.accommodation = 'yes'");
  } else {
    conditions.push("m.accommodation = 'no'");
  }

  if (query.hasComments) {
    conditions.push(
      'EXISTS (SELECT 1 FROM bw.comments c WHERE c.to_member_id = m.id)',
    );
  }

  if (query.groups.length > 0) {
    const groupsParam = params.add(query.groups);
    conditions.push(
      `EXISTS (
        SELECT 1 FROM bw.group_memberships gm
        WHERE gm.member_id = m.id AND gm.group_id = ANY(${groupsParam}::bigint[])
      )`,
    );
  }

  if (query.languages.length > 0) {
    const languagesParam = params.add(query.languages);
    conditions.push(
      `EXISTS (
        SELECT 1 FROM bw.member_language_levels ml
        JOIN bw.languages lang ON lang.id = ml.language_id
        WHERE ml.member_id = m.id
          AND lower(lang.short_code::text) = ANY(${languagesParam}::text[])
      )`,
    );
  }

  if (query.hasProfilePicture) {
    conditions.push(
      'EXISTS (SELECT 1 FROM bw.member_photos p WHERE p.member_id = m.id)',
    );
  }

  if (query.hasAboutMe) {
    conditions.push(
      "((coalesce(m.about_me, '') <> '') OR EXISTS (SELECT 1 FROM bw.member_profile_translations t WHERE t.member_id = m.id AND coalesce(t.profile_text, '') <> ''))",
    );
  }

  if (query.noSmoking) conditions.push("m.restrictions LIKE '%NoSmoker%'");
  if (query.noAlcohol) conditions.push("m.restrictions LIKE '%NoAlchool%'");
  if (query.noDrugs) conditions.push("m.restrictions LIKE '%NoDrugs%'");
  if (query.offersDinner) conditions.push("m.standard_offers LIKE '%Dinner%'");
  if (query.offersTour) conditions.push("m.standard_offers LIKE '%GuidedTour%'");

  if (query.accessible) {
    conditions.push(
      'EXISTS (SELECT 1 FROM bw.member_addresses aa WHERE aa.member_id = m.id AND aa.active AND aa.is_wheel_chair_accessible)',
    );
  }

  if (query.keywords !== null && query.keywords.trim() !== '') {
    const keyword = query.keywords.trim();
    const patternParam = params.add(`%${escapeLikePattern(keyword)}%`);
    const keywordParam = params.add(keyword);
    conditions.push(
      `(m.search_text ILIKE ${patternParam} ESCAPE '\\'
        OR m.search_vector_full @@ plainto_tsquery('simple', unaccent(${keywordParam}))
        OR EXISTS (
          SELECT 1 FROM bw.member_profile_translations t
          WHERE t.member_id = m.id
            AND (t.profile_text ILIKE ${patternParam} ESCAPE '\\'
                 OR t.search_vector @@ plainto_tsquery('simple', unaccent(${keywordParam})))
        ))`,
    );
  }

  // Location branches (admin unit, map bounds, radius, exact place).
  if (query.locationAdminUnit) {
    conditions.push(
      `EXISTS (
        SELECT 1 FROM picked p
        WHERE (p.feature_class = 'A' AND p.feature_code LIKE 'PCL%'
               AND (l.country_id = p.id OR l.id = p.id))
           OR (p.feature_code = 'ADM1' AND l.country_id = p.country_id AND l.admin1_id = p.id)
      )`,
    );
  } else if (query.showOnMap) {
    const minLonParam = params.add(query.minLongitude);
    const minLatParam = params.add(query.minLatitude);
    const maxLonParam = params.add(query.maxLongitude);
    const maxLatParam = params.add(query.maxLatitude);
    conditions.push(
      `(l.coordinates IS NOT NULL AND ST_Intersects(
        l.coordinates::geometry,
        ST_MakeEnvelope(${minLonParam}::float8, ${minLatParam}::float8, ${maxLonParam}::float8, ${maxLatParam}::float8, 4326)
      ))`,
    );
  } else if (query.distance > 0) {
    const lonParam = params.add(query.locationLongitude);
    const latParam = params.add(query.locationLatitude);
    const distanceParam = params.add(query.distance);
    conditions.push(
      `(l.coordinates IS NOT NULL AND ST_DWithin(
        l.coordinates,
        ST_SetSRID(ST_MakePoint(${lonParam}::float8, ${latParam}::float8), 4326)::geography,
        ${distanceParam}::int * 1000
      ))`,
    );
  } else {
    conditions.push('a.location_id = (SELECT id FROM picked)');
  }

  // Comment count parity with develop legacy SearchAdapter:
  // - SearchAdapter.php:99-116 joins Comment.fromMember to the author member and requires
  //   author.status IN MemberStatusType::MEMBER_COMMENTS_ARRAY (MemberStatusType.php:88-96)
  //   plus show_to_other_members = true for total and positive/neutral/negative counts.
  //   search-postgres.md §6 (line 702) states the same visibility rule.
  // - SearchAdapter.php:131 selects all-zero comment counts for anonymous viewers.
  // - SearchAdapter.php:352-361 orders order=12 by raw comment count when authenticated
  //   (no visibility/author-status predicate) and by lastActive DESC for guests.
  const commentCountsSql = query.authenticated
    ? `(SELECT count(*) FROM bw.comments c
           JOIN bw.members author ON author.id = c.from_member_id
           WHERE c.to_member_id = m.id
             AND c.show_to_other_members = true
             AND ${COMMENT_AUTHOR_STATUS_PREDICATE})::int AS comment_count,
         (SELECT count(*) FROM bw.comments c
           JOIN bw.members author ON author.id = c.from_member_id
           WHERE c.to_member_id = m.id
             AND c.show_to_other_members = true
             AND ${COMMENT_AUTHOR_STATUS_PREDICATE}
             AND c.quality = 'positive')::int AS positive_count,
         (SELECT count(*) FROM bw.comments c
           JOIN bw.members author ON author.id = c.from_member_id
           WHERE c.to_member_id = m.id
             AND c.show_to_other_members = true
             AND ${COMMENT_AUTHOR_STATUS_PREDICATE}
             AND c.quality = 'neutral')::int AS neutral_count,
         (SELECT count(*) FROM bw.comments c
           JOIN bw.members author ON author.id = c.from_member_id
           WHERE c.to_member_id = m.id
             AND c.show_to_other_members = true
             AND ${COMMENT_AUTHOR_STATUS_PREDICATE}
             AND c.quality = 'negative')::int AS negative_count`
    : `0::int AS comment_count,
         0::int AS positive_count,
         0::int AS neutral_count,
         0::int AS negative_count`;

  const sql = `WITH picked AS (
  SELECT l.id, l.country_id, l.admin1_id, l.feature_class, l.feature_code
  FROM bw.locations l
  WHERE l.geoname_id = ${geonameParam}::int
), filtered AS (
  SELECT m.id,
         m.username,
         m.name,
         m.short_name,
         m.accommodation,
         m.max_guests,
         m.hosting_interest,
         m.last_active,
         m.created,
         m.gender,
         m.birthdate,
         m.hide_attribute,
         l.coordinates AS location_coordinates,
         l.id AS location_id,
         l.name AS city,
         COALESCE(cl.name, l.country) AS country,
         EXISTS (SELECT 1 FROM bw.member_photos p WHERE p.member_id = m.id) AS has_photo,
         ((coalesce(m.about_me, '') <> '') OR EXISTS (
           SELECT 1 FROM bw.member_profile_translations t
           WHERE t.member_id = m.id AND coalesce(t.profile_text, '') <> ''
         )) AS has_about_me,
         ${commentCountsSql}
  FROM bw.members m
  LEFT JOIN LATERAL (
    SELECT ma.*
    FROM bw.member_addresses ma
    WHERE ma.member_id = m.id AND ma.active
    ORDER BY ma.id DESC
    LIMIT 1
  ) a ON true
  LEFT JOIN bw.locations l ON l.id = a.location_id
  LEFT JOIN bw.locations cl ON cl.id = l.country_id
  WHERE ${conditions.join('\n    AND ')}
)`;

  return { sql, params };
}

export function buildMemberSearchCountQuery(query: MemberSearchQuery): SqlQuery {
  validateQuery(query);
  const { sql, params } = buildFilteredCtes(query);
  return {
    text: `${sql}\nSELECT count(*)::int AS total FROM filtered`,
    params: params.snapshot(),
  };
}

/**
 * Order/direction are translated through a fixed allowlist. The selected SQL
 * fragments are literal constants; no request value is interpolated.
 */
function buildOrderBy(query: MemberSearchQuery, params: SqlParams): string {
  const direction =
    query.direction === 1 ? 'ASC' : 'DESC';

  switch (query.order) {
    case 2:
      // Keep citext ordering (case-insensitive, legacy CI-like) rather than casting to text.
      return `f.username ${direction}, f.id ASC`;
    case 6:
      return (
        `f.accommodation::text ${direction}, ` +
        `(CASE WHEN f.has_photo THEN 1 ELSE 0 END) + (CASE WHEN f.has_about_me THEN 2 ELSE 0 END) ${direction}, ` +
        `f.hosting_interest ${direction} NULLS LAST, ` +
        `f.last_active ${direction} NULLS LAST, f.id ASC`
      );
    case 8: {
      // Legacy order 8 (login) inverts the requested direction.
      const loginDirection = direction === 'ASC' ? 'DESC' : 'ASC';
      return `f.last_active ${loginDirection} NULLS LAST, f.id ASC`;
    }
    case 10:
      return `f.created ${direction}, f.id ASC`;
    case 12:
      if (!query.authenticated) {
        // Legacy guest order 12 (SearchAdapter.php:352-361): m.lastActive DESC,
        // ignoring the requested direction; id DESC is a deterministic tie-breaker.
        return 'f.last_active DESC NULLS LAST, f.id DESC';
      }
      // Legacy authenticated order 12 (SearchAdapter.php:352-358): raw count of all
      // comments to the member (no visibility/author-status filter), requested direction.
      return `(SELECT count(*) FROM bw.comments c_order WHERE c_order.to_member_id = f.id) ${direction}, f.last_active DESC NULLS LAST, f.id DESC`;
    case 14: {
      if (query.locationLatitude !== null && query.locationLongitude !== null) {
        const lonParam = params.add(query.locationLongitude);
        const latParam = params.add(query.locationLatitude);
        return (
          `ST_Distance(f.location_coordinates, ST_SetSRID(ST_MakePoint(${lonParam}::float8, ${latParam}::float8), 4326)::geography) ${direction} NULLS LAST, ` +
          'f.hosting_interest DESC NULLS LAST, f.last_active DESC NULLS LAST, f.id ASC'
        );
      }
      return 'f.last_active DESC NULLS LAST, f.id ASC';
    }
    default:
      throw new RangeError(`Unsupported order value: ${String(query.order)}`);
  }
}

export function buildMemberSearchItemsQuery(
  query: MemberSearchQuery,
  pagination: MemberSearchPagination,
): SqlQuery {
  validateQuery(query);
  const { limit, offset } = pagination;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new RangeError(`Pagination limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`);
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > Number.MAX_SAFE_INTEGER) {
    throw new RangeError('Pagination offset must be a non-negative integer.');
  }

  const { sql, params } = buildFilteredCtes(query);
  const orderBy = buildOrderBy(query, params);
  const limitParam = params.add(limit);
  const offsetParam = params.add(offset);

  const text = `${sql}
SELECT f.id::text AS id,
       f.username::text AS username,
       ${memberDisplayNameSql('f')} AS display_name,
       f.city,
       f.country,
       CASE WHEN f.birthdate IS NOT NULL AND (coalesce(f.hide_attribute, 0) & 4) = 0
            THEN EXTRACT(YEAR FROM age(current_date, f.birthdate))::int
            ELSE NULL END AS age,
       CASE WHEN (coalesce(f.hide_attribute, 0) & 2) = 0
            THEN f.gender::text
            ELSE NULL END AS gender,
       f.accommodation::text AS accommodation,
       f.max_guests,
       f.hosting_interest,
       f.comment_count,
       f.positive_count,
       f.neutral_count,
       f.negative_count,
       f.last_active,
       f.created,
       f.has_photo
FROM filtered f
ORDER BY ${orderBy}
LIMIT ${limitParam}::int OFFSET ${offsetParam}::int`;

  return { text, params: params.snapshot() };
}

function toIsoString(value: Date | string | null): string | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

function toNumberOrNull(value: number | string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Explicit allowlist mapping from DB row to the public API shape.
 * Private columns (email, birthdate, street address, etc.) are never read.
 */
export function mapMemberSearchRow(row: MemberSearchRow): MemberSearchResult {
  const username = String(row.username);
  const encodedUsername = encodeURIComponent(username);
  const result: MemberSearchResult = {
    member_id: String(row.id),
    username,
    ...(row.display_name !== null && row.display_name !== undefined
      ? { display_name: row.display_name }
      : {}),
    city: row.city,
    country: row.country,
    age: toNumberOrNull(row.age),
    gender: row.gender,
    accommodation: row.accommodation,
    max_guests: toNumberOrNull(row.max_guests),
    hosting_interest: toNumberOrNull(row.hosting_interest),
    comment_count: Number(row.comment_count),
    positive_count: Number(row.positive_count),
    neutral_count: Number(row.neutral_count),
    negative_count: Number(row.negative_count),
    last_active: toIsoString(row.last_active),
    created: toIsoString(row.created),
    avatar_url: row.has_photo ? `/members/avatar/${encodedUsername}/192` : null,
    profile_url: `/members/${encodedUsername}`,
  };
  return result;
}

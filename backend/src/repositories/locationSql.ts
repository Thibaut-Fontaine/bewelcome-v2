import {
  escapeLikePattern,
  type SqlQuery,
} from './sqlUtils.js';
import type { LocationSuggestion } from './locationTypes.js';

export const LOCATION_PLACE_PREFIX_LIMIT = 25;
export const LOCATION_PLACE_EXACT_LIMIT = 100;

/** i18n message keys used as LocationSuggestion.type until the catalog exists. */
export const LOCATION_TYPE_PLACES = 'search.places';
export const LOCATION_TYPE_PLACE_EXACT = 'search.place.exact';

export interface LocationRow {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  country_code: string | null;
}

/** Splits legacy comma hierarchy syntax and drops empty segments. */
export function splitLocationTerm(term: string): string[] {
  return term
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Legacy SuggestLocationModel uses the first comma-separated segment for matching. */
export function primaryLocationTerm(term: string): string {
  return splitLocationTerm(term)[0] ?? '';
}

function assertLimit(limit: number, max: number, label: string): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > max) {
    throw new RangeError(`${label} must be an integer between 1 and ${max}.`);
  }
}

function requirePrimaryTerm(term: string): string {
  const primary = primaryLocationTerm(term);
  if (primary === '') {
    throw new RangeError('Location search term must contain a non-empty segment.');
  }
  return primary;
}

const MEMBER_COUNT_SUBQUERY = `(
  SELECT count(DISTINCT a.member_id)
  FROM bw.member_addresses a
  JOIN bw.members m ON m.id = a.member_id
  WHERE a.location_id = l.id
    AND a.active
    AND m.status IN ('Active', 'OutOfRemind')
)`;

/**
 * Prefix autocomplete over bw.locations (feature_class='P') with localized-name
 * fallback (any translation language until locale negotiation exists).
 * Uses PostGIS ST_Y/ST_X because bw.locations has no latitude/longitude columns.
 */
export function buildLocationPlacesPrefixQuery(
  term: string,
  limit: number = LOCATION_PLACE_PREFIX_LIMIT,
): SqlQuery {
  const primary = requirePrimaryTerm(term);
  assertLimit(limit, LOCATION_PLACE_PREFIX_LIMIT, 'Location prefix limit');
  const prefixPattern = `${escapeLikePattern(primary)}%`;

  const text = `WITH term AS (
  SELECT lower($1::text) AS t, $2::text AS prefix_pattern
), candidates AS (
  SELECT l.id AS location_id,
         l.geoname_id,
         l.name,
         l.admin1,
         COALESCE(c.name, l.country) AS country_name,
         ST_Y(l.coordinates::geometry)::float8 AS latitude,
         ST_X(l.coordinates::geometry)::float8 AS longitude,
         COALESCE(l.country_code, c.country_code) AS country_code,
         l.population,
         ${MEMBER_COUNT_SUBQUERY} AS member_count,
         (lower(l.name) = (SELECT t FROM term)) AS exact_hit,
         (l.name ILIKE $2 ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM bw.location_translations lt
            WHERE lt.location_id = l.id AND lt.name ILIKE $2 ESCAPE '\\'
          )) AS prefix_hit,
         GREATEST(
           similarity(lower(l.name), (SELECT t FROM term)),
           COALESCE((
             SELECT max(similarity(lower(lt.name), (SELECT t FROM term)))
             FROM bw.location_translations lt
             WHERE lt.location_id = l.id
           ), 0)
         ) AS sim
  FROM bw.locations l
  LEFT JOIN bw.locations c ON c.id = l.country_id
  WHERE l.feature_class = 'P'
    AND l.coordinates IS NOT NULL
    AND l.geoname_id IS NOT NULL
    AND l.name IS NOT NULL
    AND (l.name ILIKE $2 ESCAPE '\\'
         OR EXISTS (
           SELECT 1 FROM bw.location_translations lt
           WHERE lt.location_id = l.id AND lt.name ILIKE $2 ESCAPE '\\'
         ))
)
SELECT location_id,
       geoname_id::text AS id,
       concat_ws('#', name, NULLIF(admin1, ''), NULLIF(country_name, '')) AS name,
       latitude,
       longitude,
       country_code,
       (CASE WHEN exact_hit THEN 25 ELSE 0 END
        + CASE WHEN prefix_hit THEN 5 ELSE 0 END
        + sim * 3
        + log((10 + coalesce(population, 0))::float8)
        + log((10 + member_count)::float8)) AS score
FROM candidates
ORDER BY score DESC, geoname_id ASC
LIMIT $3::int`;

  return { text, params: [primary.toLowerCase(), prefixPattern, limit] };
}

/**
 * Exact place autocomplete: lower(name) equality (or translation equality),
 * no prefix wildcards, max 100.
 */
export function buildLocationPlacesExactQuery(
  term: string,
  limit: number = LOCATION_PLACE_EXACT_LIMIT,
): SqlQuery {
  const primary = requirePrimaryTerm(term);
  assertLimit(limit, LOCATION_PLACE_EXACT_LIMIT, 'Location exact limit');
  const normalized = primary.toLowerCase();

  const text = `WITH term AS (
  SELECT lower($1::text) AS t
), candidates AS (
  SELECT l.id AS location_id,
         l.geoname_id,
         l.name,
         l.admin1,
         COALESCE(c.name, l.country) AS country_name,
         ST_Y(l.coordinates::geometry)::float8 AS latitude,
         ST_X(l.coordinates::geometry)::float8 AS longitude,
         COALESCE(l.country_code, c.country_code) AS country_code,
         l.population,
         ${MEMBER_COUNT_SUBQUERY} AS member_count
  FROM bw.locations l
  LEFT JOIN bw.locations c ON c.id = l.country_id
  WHERE l.feature_class = 'P'
    AND l.coordinates IS NOT NULL
    AND l.geoname_id IS NOT NULL
    AND l.name IS NOT NULL
    AND (lower(l.name) = (SELECT t FROM term)
         OR EXISTS (
           SELECT 1 FROM bw.location_translations lt
           WHERE lt.location_id = l.id AND lower(lt.name) = (SELECT t FROM term)
         ))
)
SELECT location_id,
       geoname_id::text AS id,
       concat_ws('#', name, NULLIF(admin1, ''), NULLIF(country_name, '')) AS name,
       latitude,
       longitude,
       country_code
FROM candidates
ORDER BY (log((10 + coalesce(population, 0))::float8)
          + log((10 + member_count)::float8)) DESC,
         geoname_id ASC
LIMIT $2::int`;

  return { text, params: [normalized, limit] };
}

export function mapLocationRow(
  row: LocationRow,
  type: string,
): LocationSuggestion {
  return {
    type,
    isAdminUnit: false,
    id: String(row.id),
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    countryCode: row.country_code,
  };
}

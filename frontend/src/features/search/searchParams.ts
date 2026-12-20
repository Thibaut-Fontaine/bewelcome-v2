import { z } from 'zod';
import type { MemberSearchQuery } from '../../api/types';
import {
  AGE_NUMERIC_VALUES,
  CAN_HOST_NUMERIC_VALUES,
  DEFAULT_CAN_HOST,
  DEFAULT_DIRECTION,
  DEFAULT_DISTANCE,
  DEFAULT_ITEMS,
  DEFAULT_LAST_ACTIVE,
  DEFAULT_ORDER,
  DIRECTION_NUMERIC_VALUES,
  DISTANCE_NUMERIC_VALUES,
  GENDER_NUMERIC_VALUES,
  ITEMS_NUMERIC_VALUES,
  LAST_ACTIVE_NUMERIC_VALUES,
  ORDER_NUMERIC_VALUES,
} from './searchOptions';
import type { SearchGender } from './searchOptions';

/**
 * URL search schema for /search/locations. Keys mirror the canonical flat
 * snake_case query params of `GET /api/v1/search/members` (EP-171) so the URL
 * is shareable and browser back/forward re-runs the submitted search.
 *
 * Values are parsed field-by-field (`parseSearchLocationsSearch`) so one
 * invalid param never drops the other valid params, and scalar values are
 * accepted as strings (custom router parser / canonical URLs) as well as
 * JSON-parsed numbers/booleans (defensive for legacy default-parser callers).
 */
const stringValue = z.union([z.string(), z.number(), z.boolean()]).transform((value) => String(value));
const optionalString = stringValue.optional();

const optionalNumber = z
  .union([z.number(), z.string()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  });

function optionalChoice<T extends number>(allowed: readonly T[]) {
  return optionalNumber.transform((value) =>
    value !== undefined && (allowed as readonly number[]).includes(value) ? (value as T) : undefined,
  );
}

const optionalBoolean = z
  .union([z.boolean(), z.number(), z.string()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : undefined;
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    return undefined;
  });

const optionalPage = optionalNumber.transform((value) =>
  value !== undefined && Number.isInteger(value) && value >= 1 ? value : undefined,
);

function splitList(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const rawValues = Array.isArray(value) ? value : [value];
  const parts: string[] = [];
  for (const raw of rawValues) {
    if (typeof raw === 'string' || typeof raw === 'number') {
      for (const piece of String(raw).split(/[,\s]+/)) {
        const trimmed = piece.trim();
        if (trimmed !== '') parts.push(trimmed);
      }
    }
  }
  return parts;
}

const optionalGender = z
  .union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))])
  .optional()
  .transform((value) => {
    const allowed = GENDER_NUMERIC_VALUES as readonly string[];
    const result = splitList(value)
      .map((item) => item.toLowerCase())
      .filter((item): item is SearchGender => allowed.includes(item));
    return result.length > 0 ? result : undefined;
  });

const optionalGroups = z
  .union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))])
  .optional()
  .transform((value) => {
    const result: number[] = [];
    for (const token of splitList(value)) {
      if (!/^\d+$/.test(token)) continue;
      const parsed = Number(token);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 2_147_483_647) {
        result.push(parsed);
      }
    }
    return result.length > 0 ? result : undefined;
  });

const optionalLanguages = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) => {
    const result: string[] = [];
    for (const token of splitList(value)) {
      if (!/^[A-Za-z0-9_-]{2,16}$/.test(token)) continue;
      const lower = token.toLowerCase();
      if (!result.includes(lower)) result.push(lower);
    }
    return result.length > 0 ? result : undefined;
  });

export const searchLocationsSearchSchema = z.object({
  location: optionalString,
  location_fullname: optionalString,
  location_name: optionalString,
  location_geoname_id: optionalString,
  location_latitude: optionalNumber,
  location_longitude: optionalNumber,
  location_admin_unit: optionalBoolean,
  keywords: optionalString,
  // Legacy DTO distance -1 (map bounds) is deferred/unavailable in this slice,
  // so it is not an accepted search value (falls back to the 20 km default).
  distance: optionalChoice(DISTANCE_NUMERIC_VALUES),
  accommodation_yes: optionalBoolean,
  accommodation_no: optionalBoolean,
  can_host: optionalChoice(CAN_HOST_NUMERIC_VALUES),
  last_active: optionalChoice(LAST_ACTIVE_NUMERIC_VALUES),
  order: optionalChoice(ORDER_NUMERIC_VALUES),
  direction: optionalChoice(DIRECTION_NUMERIC_VALUES),
  items: optionalChoice(ITEMS_NUMERIC_VALUES),
  page: optionalPage,
  min_age: optionalChoice(AGE_NUMERIC_VALUES),
  max_age: optionalChoice(AGE_NUMERIC_VALUES),
  gender: optionalGender,
  groups: optionalGroups,
  languages: optionalLanguages,
  offers_dinner: optionalBoolean,
  offers_tour: optionalBoolean,
  accessible: optionalBoolean,
  has_profile_picture: optionalBoolean,
  has_about_me: optionalBoolean,
  no_smoking: optionalBoolean,
  no_alcohol: optionalBoolean,
  no_drugs: optionalBoolean,
  has_comments: optionalBoolean,
  show_map: optionalBoolean,
  show_options: optionalBoolean,
});

/**
 * Explicit all-optional shape so TanStack Router treats `search` as optional
 * for links/navigations to /search/locations.
 */
export interface SearchLocationsSearch {
  location?: string;
  location_fullname?: string;
  location_name?: string;
  location_geoname_id?: string;
  location_latitude?: number;
  location_longitude?: number;
  location_admin_unit?: boolean;
  keywords?: string;
  distance?: number;
  accommodation_yes?: boolean;
  accommodation_no?: boolean;
  can_host?: number;
  last_active?: number;
  order?: number;
  direction?: number;
  items?: number;
  page?: number;
  min_age?: number;
  max_age?: number;
  gender?: SearchGender[];
  groups?: number[];
  languages?: string[];
  offers_dinner?: boolean;
  offers_tour?: boolean;
  accessible?: boolean;
  has_profile_picture?: boolean;
  has_about_me?: boolean;
  no_smoking?: boolean;
  no_alcohol?: boolean;
  no_drugs?: boolean;
  has_comments?: boolean;
  show_map?: boolean;
  show_options?: boolean;
}

/**
 * Validate/normalize URL search params one field at a time. Valid fields are
 * always preserved; invalid fields are dropped (consumers apply defaults).
 */
export function parseSearchLocationsSearch(raw: Record<string, unknown>): SearchLocationsSearch {
  const fieldSchemas = searchLocationsSearchSchema.shape as unknown as Record<string, z.ZodType>;
  const result: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(fieldSchemas)) {
    if (!(key in raw)) continue;
    const parsed = schema.safeParse(raw[key]);
    if (parsed.success && parsed.data !== undefined) {
      result[key] = parsed.data;
    }
  }
  return result as SearchLocationsSearch;
}

/** A submitted text search needs a picked location (geoname id + coordinates). */
export function hasSearchableQuery(search: SearchLocationsSearch): boolean {
  return Boolean(
    search.location &&
      search.location_geoname_id &&
      typeof search.location_latitude === 'number' &&
      Number.isFinite(search.location_latitude) &&
      typeof search.location_longitude === 'number' &&
      Number.isFinite(search.location_longitude),
  );
}

function choiceOr<T extends number>(allowed: readonly T[], value: number | undefined, fallback: T): T {
  return value !== undefined && (allowed as readonly number[]).includes(value) ? (value as T) : fallback;
}

/**
 * Convert router search params into the canonical EP-171 query object.
 * Defaults follow search-spec §2.2: distance 20, accommodation yes/no true,
 * can_host 1, last_active 24, order 6, direction 2, items 20, page 1.
 * The legacy map-bounds distance -1 is unavailable in this slice and falls
 * back to the default 20 km.
 */
export function buildMemberSearchQuery(search: SearchLocationsSearch): MemberSearchQuery {
  const keywords = search.keywords?.trim();
  return {
    location: search.location,
    location_fullname: search.location_fullname ?? search.location,
    location_name: search.location_name,
    location_geoname_id: search.location_geoname_id,
    location_latitude: search.location_latitude,
    location_longitude: search.location_longitude,
    location_admin_unit: search.location_admin_unit ?? false,
    keywords: keywords ? keywords : undefined,
    distance: choiceOr(DISTANCE_NUMERIC_VALUES, search.distance, DEFAULT_DISTANCE),
    accommodation_yes: search.accommodation_yes ?? true,
    accommodation_no: search.accommodation_no ?? true,
    can_host: choiceOr(CAN_HOST_NUMERIC_VALUES, search.can_host, DEFAULT_CAN_HOST),
    last_active: choiceOr(LAST_ACTIVE_NUMERIC_VALUES, search.last_active, DEFAULT_LAST_ACTIVE),
    order: choiceOr(ORDER_NUMERIC_VALUES, search.order, DEFAULT_ORDER),
    direction: choiceOr(DIRECTION_NUMERIC_VALUES, search.direction, DEFAULT_DIRECTION),
    items: choiceOr(ITEMS_NUMERIC_VALUES, search.items, DEFAULT_ITEMS),
    page: Math.max(1, Math.trunc(search.page ?? 1)),
    min_age: search.min_age,
    max_age: search.max_age,
    gender: search.gender && search.gender.length > 0 ? [...search.gender] : undefined,
    groups:
      search.groups && search.groups.length > 0
        ? search.groups.map((id) => String(id))
        : undefined,
    languages:
      search.languages && search.languages.length > 0 ? [...search.languages] : undefined,
    offers_dinner: search.offers_dinner ?? false,
    offers_tour: search.offers_tour ?? false,
    accessible: search.accessible ?? false,
    has_profile_picture: search.has_profile_picture ?? false,
    has_about_me: search.has_about_me ?? false,
    no_smoking: search.no_smoking ?? false,
    no_alcohol: search.no_alcohol ?? false,
    no_drugs: search.no_drugs ?? false,
    has_comments: search.has_comments ?? false,
    show_map: search.show_map ?? false,
    show_options: search.show_options ?? true,
  };
}

import { z } from 'zod';
import type { SearchLocationsSearch } from './searchParams';
import {
  AGE_NUMERIC_VALUES,
  DEFAULT_CAN_HOST,
  DEFAULT_DIRECTION,
  DEFAULT_DISTANCE,
  DEFAULT_ITEMS,
  DEFAULT_LAST_ACTIVE,
  DEFAULT_ORDER,
  GENDER_NUMERIC_VALUES,
} from './searchOptions';
import type { SearchGender } from './searchOptions';
import { SEARCH_MESSAGES } from './messages';

/**
 * RHF + Zod schema for the Search Locations form (develop FRM-DEVELOP-147,
 * full V1 canonical filters from search-api-delta EP-171).
 */
// Selectable distances (km) only; legacy -1 ("See on map") is deferred until map-bounds mode.
const DISTANCE_STRINGS = ['0', '5', '10', '15', '20', '50', '100', '200'] as const;
const CAN_HOST_STRINGS = ['1', '2', '3', '4', '5', '10', '20'] as const;
const LAST_ACTIVE_STRINGS = ['1', '2', '3', '6', '12', '24', '2400'] as const;
const ORDER_STRINGS = ['2', '6', '8', '10', '12', '14'] as const;
const DIRECTION_STRINGS = ['1', '2'] as const;
const ITEMS_STRINGS = ['5', '10', '20', '50', '100'] as const;
const AGE_STRINGS = ['', ...AGE_NUMERIC_VALUES.map(String)] as const;

const genderValueSchema = z.enum(GENDER_NUMERIC_VALUES);

const ageStringSchema = z.string().refine(
  (value) => (AGE_STRINGS as readonly string[]).includes(value),
  { message: SEARCH_MESSAGES.ageInvalid },
);

function splitFormList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export const searchFormSchema = z
  .object({
    location: z.string().trim().min(1, SEARCH_MESSAGES.locationRequired),
    // Hidden picker fields (legacy search[location_*]).
    location_fullname: z.string().optional(),
    location_name: z.string().optional(),
    location_geoname_id: z.string().optional(),
    location_latitude: z.string().optional(),
    location_longitude: z.string().optional(),
    location_admin_unit: z.string().optional(),
    keywords: z.string().optional(),
    distance: z.enum(DISTANCE_STRINGS),
    accommodation_yes: z.boolean(),
    accommodation_no: z.boolean(),
    can_host: z.enum(CAN_HOST_STRINGS),
    last_active: z.enum(LAST_ACTIVE_STRINGS),
    order: z.enum(ORDER_STRINGS),
    direction: z.enum(DIRECTION_STRINGS),
    items: z.enum(ITEMS_STRINGS),
    min_age: ageStringSchema,
    max_age: ageStringSchema,
    gender: z.array(genderValueSchema),
    groups: z.string().optional(),
    languages: z.string().optional(),
    offers_dinner: z.boolean(),
    offers_tour: z.boolean(),
    accessible: z.boolean(),
    has_profile_picture: z.boolean(),
    has_about_me: z.boolean(),
    no_smoking: z.boolean(),
    no_alcohol: z.boolean(),
    no_drugs: z.boolean(),
    has_comments: z.boolean(),
    show_map: z.boolean(),
    show_options: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const latitude = values.location_latitude ? Number(values.location_latitude) : Number.NaN;
    const longitude = values.location_longitude ? Number(values.location_longitude) : Number.NaN;
    if (!values.location_geoname_id || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      ctx.addIssue({
        code: 'custom',
        path: ['location'],
        message: SEARCH_MESSAGES.locationPickRequired,
      });
    }
    if (!values.accommodation_yes && !values.accommodation_no) {
      ctx.addIssue({
        code: 'custom',
        path: ['accommodation_yes'],
        message: SEARCH_MESSAGES.accommodationInvalid,
      });
    }
    if (values.min_age !== '' && values.max_age !== '' && Number(values.min_age) > Number(values.max_age)) {
      ctx.addIssue({
        code: 'custom',
        path: ['max_age'],
        message: SEARCH_MESSAGES.ageRangeInvalid,
      });
    }
    const groupTokens = splitFormList(values.groups);
    if (
      groupTokens.length > 0 &&
      groupTokens.some((token) => !/^\d+$/.test(token) || Number(token) < 1 || Number(token) > 2_147_483_647)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['groups'],
        message: SEARCH_MESSAGES.groupsInvalid,
      });
    }
    const languageTokens = splitFormList(values.languages);
    if (
      languageTokens.length > 0 &&
      languageTokens.some((token) => !/^[A-Za-z0-9_-]{2,16}$/.test(token))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['languages'],
        message: SEARCH_MESSAGES.languagesInvalid,
      });
    }
  });

export type SearchFormValues = z.infer<typeof searchFormSchema>;

export const DEFAULT_SEARCH_FORM_VALUES: SearchFormValues = {
  location: '',
  location_fullname: '',
  location_name: '',
  location_geoname_id: '',
  location_latitude: '',
  location_longitude: '',
  location_admin_unit: '',
  keywords: '',
  distance: String(DEFAULT_DISTANCE) as SearchFormValues['distance'],
  accommodation_yes: true,
  accommodation_no: true,
  can_host: String(DEFAULT_CAN_HOST) as SearchFormValues['can_host'],
  last_active: String(DEFAULT_LAST_ACTIVE) as SearchFormValues['last_active'],
  order: String(DEFAULT_ORDER) as SearchFormValues['order'],
  direction: String(DEFAULT_DIRECTION) as SearchFormValues['direction'],
  items: String(DEFAULT_ITEMS) as SearchFormValues['items'],
  min_age: '',
  max_age: '',
  gender: [],
  groups: '',
  languages: '',
  offers_dinner: false,
  offers_tour: false,
  accessible: false,
  has_profile_picture: false,
  has_about_me: false,
  no_smoking: false,
  no_alcohol: false,
  no_drugs: false,
  has_comments: false,
  show_map: false,
  show_options: true,
};

function pickString<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  return value !== undefined && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Initialize the form from URL search params (back/forward, shared links). */
export function formValuesFromSearch(search: SearchLocationsSearch): SearchFormValues {
  const defaults = DEFAULT_SEARCH_FORM_VALUES;
  return {
    location: search.location ?? '',
    location_fullname: search.location_fullname ?? '',
    location_name: search.location_name ?? '',
    location_geoname_id: search.location_geoname_id ?? '',
    location_latitude: typeof search.location_latitude === 'number' ? String(search.location_latitude) : '',
    location_longitude: typeof search.location_longitude === 'number' ? String(search.location_longitude) : '',
    location_admin_unit:
      search.location_admin_unit === undefined ? '' : search.location_admin_unit ? '1' : '0',
    keywords: search.keywords ?? '',
    distance: pickString(
      typeof search.distance === 'number' ? String(search.distance) : undefined,
      DISTANCE_STRINGS,
      defaults.distance,
    ),
    accommodation_yes: search.accommodation_yes ?? true,
    accommodation_no: search.accommodation_no ?? true,
    can_host: pickString(
      typeof search.can_host === 'number' ? String(search.can_host) : undefined,
      CAN_HOST_STRINGS,
      defaults.can_host,
    ),
    last_active: pickString(
      typeof search.last_active === 'number' ? String(search.last_active) : undefined,
      LAST_ACTIVE_STRINGS,
      defaults.last_active,
    ),
    order: pickString(
      typeof search.order === 'number' ? String(search.order) : undefined,
      ORDER_STRINGS,
      defaults.order,
    ),
    direction: pickString(
      typeof search.direction === 'number' ? String(search.direction) : undefined,
      DIRECTION_STRINGS,
      defaults.direction,
    ),
    items: pickString(
      typeof search.items === 'number' ? String(search.items) : undefined,
      ITEMS_STRINGS,
      defaults.items,
    ),
    min_age:
      typeof search.min_age === 'number' ? String(search.min_age) : '',
    max_age:
      typeof search.max_age === 'number' ? String(search.max_age) : '',
    gender: search.gender ? [...search.gender] : [],
    groups: search.groups ? search.groups.join(',') : '',
    languages: search.languages ? search.languages.join(',') : '',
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

/** Convert validated form values into URL search params (and then EP-171 query). */
export function searchFromFormValues(values: SearchFormValues, page = 1): SearchLocationsSearch {
  const latitude = values.location_latitude ? Number(values.location_latitude) : Number.NaN;
  const longitude = values.location_longitude ? Number(values.location_longitude) : Number.NaN;
  const trimmedLocation = values.location.trim();
  const keywords = values.keywords?.trim();
  const groups = splitFormList(values.groups)
    .filter((token) => /^\d+$/.test(token))
    .map((token) => Number(token))
    .filter((id) => Number.isInteger(id) && id >= 1);
  const languages = splitFormList(values.languages)
    .filter((token) => /^[A-Za-z0-9_-]{2,16}$/.test(token))
    .map((token) => token.toLowerCase());
  const gender = values.gender.filter((value): value is SearchGender =>
    (GENDER_NUMERIC_VALUES as readonly string[]).includes(value),
  );
  return {
    location: trimmedLocation,
    location_fullname: values.location_fullname || trimmedLocation,
    location_name: values.location_name || undefined,
    location_geoname_id: values.location_geoname_id || undefined,
    location_latitude: Number.isFinite(latitude) ? latitude : undefined,
    location_longitude: Number.isFinite(longitude) ? longitude : undefined,
    location_admin_unit: values.location_admin_unit === '1',
    keywords: keywords ? keywords : undefined,
    distance: Number(values.distance),
    accommodation_yes: values.accommodation_yes,
    accommodation_no: values.accommodation_no,
    can_host: Number(values.can_host),
    last_active: Number(values.last_active),
    order: Number(values.order),
    direction: Number(values.direction),
    items: Number(values.items),
    page,
    min_age: values.min_age === '' ? undefined : Number(values.min_age),
    max_age: values.max_age === '' ? undefined : Number(values.max_age),
    gender: gender.length > 0 ? gender : undefined,
    groups: groups.length > 0 ? groups : undefined,
    languages: languages.length > 0 ? [...new Set(languages)] : undefined,
    offers_dinner: values.offers_dinner,
    offers_tour: values.offers_tour,
    accessible: values.accessible,
    has_profile_picture: values.has_profile_picture,
    has_about_me: values.has_about_me,
    no_smoking: values.no_smoking,
    no_alcohol: values.no_alcohol,
    no_drugs: values.no_drugs,
    has_comments: values.has_comments,
    show_map: values.show_map,
    show_options: values.show_options,
  };
}

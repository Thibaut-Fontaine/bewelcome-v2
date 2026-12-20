import { z } from 'zod';
import type { ErrorItem } from '../http/errors.js';
import { ERROR_CODES } from '../http/errors.js';
import {
  MEMBER_CAN_HOST_VALUES,
  MEMBER_DIRECTION_VALUES,
  MEMBER_DISTANCE_VALUES,
  MEMBER_GENDER_VALUES,
  MEMBER_ITEM_VALUES,
  MEMBER_LAST_ACTIVE_VALUES,
  MEMBER_ORDER_VALUES,
  type MemberGender,
  type MemberSearchDirection,
  type MemberSearchOrder,
  type MemberSearchQuery,
} from '../repositories/memberTypes.js';

const MAX_INT4 = 2_147_483_647;
const DISTANCE_MESSAGE = `Must be one of: ${MEMBER_DISTANCE_VALUES.join(', ')}.`;
const CAN_HOST_MESSAGE = `Must be one of: ${MEMBER_CAN_HOST_VALUES.join(', ')}.`;
const LAST_ACTIVE_MESSAGE = `Must be one of: ${MEMBER_LAST_ACTIVE_VALUES.join(', ')}.`;
const ORDER_MESSAGE = `Must be one of: ${MEMBER_ORDER_VALUES.join(', ')}.`;
const DIRECTION_MESSAGE = `Must be one of: ${MEMBER_DIRECTION_VALUES.join(', ')}.`;
const ITEMS_MESSAGE = `Must be one of: ${MEMBER_ITEM_VALUES.join(', ')}.`;
const GENDER_MESSAGE = `Must be one of: ${MEMBER_GENDER_VALUES.join(', ')}.`;

const AGE_VALUES: readonly number[] = Array.from(
  { length: 52 },
  (_, index) => 18 + index * 2,
);
const AGE_MESSAGE = `Must be one of: ${AGE_VALUES.join(', ')}.`;

function parseIntegerString(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return value;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

function optionalTrimmedString(maxLength: number) {
  return z.preprocess(
    (value) => {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed === '' ? undefined : trimmed;
      }
      return value;
    },
    z
      .string({ message: 'Must be a single string value.' })
      .max(maxLength, {
        message: `Must be at most ${maxLength} characters long.`,
      })
      .optional(),
  );
}

const booleanFromQuery = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
    }
    return value;
  },
  z.boolean({ message: 'Must be a boolean (true, false, 1 or 0).' }),
);

function optionalFloatFromQuery(min: number, max: number) {
  const message = `Must be a number between ${min} and ${max}.`;
  return z.preprocess(
    (value) => {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed === '') return value;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : value;
      }
      return value;
    },
    z.number({ message }).min(min, { message }).max(max, { message }).optional(),
  );
}

function positiveIntIdFromQuery(min: number, max: number, message: string) {
  return z.preprocess(
    parseIntegerString,
    z
      .number({ message })
      .int({ message })
      .min(min, { message })
      .max(max, { message }),
  );
}

function intEnumWithDefault(values: readonly number[], defaultValue: number) {
  const message = `Must be one of: ${values.join(', ')}.`;
  return z.preprocess(
    (value) =>
      value === undefined ? defaultValue : parseIntegerString(value),
    z
      .number({ message })
      .int({ message })
      .refine((n) => values.includes(n), { message }),
  );
}

function optionalIntEnum(values: readonly number[]) {
  const message = `Must be one of: ${values.join(', ')}.`;
  return z.preprocess(
    (value) => (value === undefined ? undefined : parseIntegerString(value)),
    z
      .number({ message })
      .int({ message })
      .refine((n) => values.includes(n), { message })
      .optional(),
  );
}

function csvArray<T extends z.ZodType>(element: T) {
  return z.preprocess(
    (value) => {
      if (value === undefined) return [];
      const rawValues = Array.isArray(value) ? value : [value];
      const parts: unknown[] = [];
      for (const raw of rawValues) {
        if (typeof raw === 'string') {
          for (const piece of raw.split(',')) {
            const trimmed = piece.trim();
            if (trimmed !== '') parts.push(trimmed);
          }
        } else {
          parts.push(raw);
        }
      }
      return parts;
    },
    z.array(element),
  );
}

const genderValueSchema = z.enum(MEMBER_GENDER_VALUES, {
  message: GENDER_MESSAGE,
});

const languageCodeSchema = z
  .string({ message: 'Must be a valid language code.' })
  .regex(
    /^[A-Za-z0-9_-]{2,16}$/,
    'Must be a valid language code (2-16 letters, digits, hyphen or underscore).',
  )
  .transform((code) => code.toLowerCase());

const groupIdSchema = positiveIntIdFromQuery(
  1,
  MAX_INT4,
  'Must be a positive numeric id.',
);

const geonameIdSchema = positiveIntIdFromQuery(
  1,
  MAX_INT4,
  'Must be a positive numeric geoname id.',
).optional();

const pageSchema = z.preprocess(
  (value) => (value === undefined ? 1 : parseIntegerString(value)),
  z
    .number({ message: 'Must be a positive integer.' })
    .int({ message: 'Must be a positive integer.' })
    .min(1, { message: 'Must be greater than or equal to 1.' })
    .max(MAX_INT4, { message: `Must be at most ${MAX_INT4}.` }),
);

const locationQuerySchema = z.strictObject({
  term: optionalTrimmedString(200),
});

const memberSearchBaseSchema = z.strictObject({
  location: optionalTrimmedString(200),
  keywords: optionalTrimmedString(500),
  distance: intEnumWithDefault(MEMBER_DISTANCE_VALUES, 20),
  groups: csvArray(groupIdSchema),
  languages: csvArray(languageCodeSchema),
  min_age: optionalIntEnum(AGE_VALUES),
  max_age: optionalIntEnum(AGE_VALUES),
  gender: csvArray(genderValueSchema),
  can_host: intEnumWithDefault(MEMBER_CAN_HOST_VALUES, 1),
  last_active: intEnumWithDefault(MEMBER_LAST_ACTIVE_VALUES, 24),
  order: intEnumWithDefault(MEMBER_ORDER_VALUES, 6),
  direction: intEnumWithDefault(MEMBER_DIRECTION_VALUES, 2),
  items: optionalIntEnum(MEMBER_ITEM_VALUES),
  per_page: optionalIntEnum(MEMBER_ITEM_VALUES),
  page: pageSchema,
  accommodation_yes: booleanFromQuery.default(true),
  accommodation_no: booleanFromQuery.default(true),
  offers_dinner: booleanFromQuery.default(false),
  offers_tour: booleanFromQuery.default(false),
  accessible: booleanFromQuery.default(false),
  has_profile_picture: booleanFromQuery.default(false),
  has_about_me: booleanFromQuery.default(false),
  no_smoking: booleanFromQuery.default(false),
  no_alcohol: booleanFromQuery.default(false),
  no_drugs: booleanFromQuery.default(false),
  has_comments: booleanFromQuery.default(false),
  show_map: booleanFromQuery.default(false),
  show_options: booleanFromQuery.default(true),
  location_fullname: optionalTrimmedString(500),
  location_name: optionalTrimmedString(200),
  location_geoname_id: geonameIdSchema,
  location_latitude: optionalFloatFromQuery(-90, 90),
  location_longitude: optionalFloatFromQuery(-180, 180),
  location_admin_unit: booleanFromQuery.default(false),
  show_on_map: booleanFromQuery.default(false),
  min_latitude: optionalFloatFromQuery(-90, 90),
  min_longitude: optionalFloatFromQuery(-180, 180),
  max_latitude: optionalFloatFromQuery(-90, 90),
  max_longitude: optionalFloatFromQuery(-180, 180),
});

function zodIssuesToErrorItems(error: z.ZodError): ErrorItem[] {
  const items: ErrorItem[] = [];
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        items.push({
          code: ERROR_CODES.VALIDATION_FAILED,
          message: 'Unknown query parameter.',
          field: key,
        });
      }
      continue;
    }
    const field =
      issue.path.length > 0 ? issue.path.map(String).join('.') : 'query';
    items.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: issue.message,
      field,
    });
  }
  return items;
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ErrorItem[] };

export function parseLocationTermQuery(
  query: unknown,
): ParseResult<{ term: string }> {
  const parsed = locationQuerySchema.safeParse(query);
  if (!parsed.success) {
    return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  }
  return { ok: true, value: { term: parsed.data.term ?? '' } };
}

export function parseMemberSearchQuery(
  query: unknown,
): ParseResult<{ query: MemberSearchQuery }> {
  const parsed = memberSearchBaseSchema.safeParse(query);
  if (!parsed.success) {
    return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  }

  const raw = parsed.data;
  const errors: ErrorItem[] = [];

  if (
    raw.items !== undefined &&
    raw.per_page !== undefined &&
    raw.items !== raw.per_page
  ) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: 'per_page must match items when both are provided.',
      field: 'per_page',
    });
  }

  if (!raw.accommodation_yes && !raw.accommodation_no) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: 'At least one of accommodation_yes or accommodation_no must be true.',
      field: 'accommodation_yes',
      details: { message_key: 'search.accommodation.invalid' },
    });
  }

  if (
    raw.min_age !== undefined &&
    raw.max_age !== undefined &&
    raw.min_age > raw.max_age
  ) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: 'max_age must be greater than or equal to min_age.',
      field: 'max_age',
    });
  }

  if (raw.location_admin_unit && raw.show_on_map) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: 'location_admin_unit cannot be combined with show_on_map.',
      field: 'location_admin_unit',
    });
  }

  if (raw.show_on_map) {
    const boundsFields: Array<
      [string, number | undefined]
    > = [
      ['min_latitude', raw.min_latitude],
      ['min_longitude', raw.min_longitude],
      ['max_latitude', raw.max_latitude],
      ['max_longitude', raw.max_longitude],
    ];
    for (const [field, value] of boundsFields) {
      if (value === undefined) {
        errors.push({
          code: ERROR_CODES.VALIDATION_FAILED,
          message: `${field} is required when show_on_map=true.`,
          field,
        });
      }
    }
    if (
      raw.min_latitude !== undefined &&
      raw.max_latitude !== undefined &&
      raw.min_latitude > raw.max_latitude
    ) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'max_latitude must be greater than or equal to min_latitude.',
        field: 'max_latitude',
      });
    }
    if (
      raw.min_longitude !== undefined &&
      raw.max_longitude !== undefined &&
      raw.min_longitude > raw.max_longitude
    ) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'max_longitude must be greater than or equal to min_longitude.',
        field: 'max_longitude',
      });
    }
  } else {
    if (raw.distance === -1) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'distance=-1 requires show_on_map=true.',
        field: 'distance',
        details: { message_key: 'search.distance.invalid' },
      });
    }
    if (raw.location === undefined) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'A location is required for member search unless show_on_map=true.',
        field: 'location',
        details: { message_key: 'search.location.invalid' },
      });
    }
    if (raw.location_geoname_id === undefined) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'location_geoname_id is required for a picked location.',
        field: 'location_geoname_id',
        details: { message_key: 'search.location.dropdown' },
      });
    }
    if (raw.location_latitude === undefined) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'location_latitude is required for a picked location.',
        field: 'location_latitude',
        details: { message_key: 'search.location.dropdown' },
      });
    }
    if (raw.location_longitude === undefined) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'location_longitude is required for a picked location.',
        field: 'location_longitude',
        details: { message_key: 'search.location.dropdown' },
      });
    }
    if (raw.location_fullname === undefined) {
      errors.push({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'location_fullname is required for a picked location.',
        field: 'location_fullname',
        details: { message_key: 'search.location.dropdown' },
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const items = raw.items ?? raw.per_page ?? 20;

  const normalized: MemberSearchQuery = {
    location: raw.location ?? null,
    keywords: raw.keywords ?? null,
    distance: raw.distance,
    groups: [...raw.groups],
    languages: [...raw.languages],
    minAge: raw.min_age ?? null,
    maxAge: raw.max_age ?? null,
    gender: [...raw.gender] as MemberGender[],
    canHost: raw.can_host,
    lastActive: raw.last_active,
    order: raw.order as MemberSearchOrder,
    direction: raw.direction as MemberSearchDirection,
    page: raw.page,
    items,
    accommodationYes: raw.accommodation_yes,
    accommodationNo: raw.accommodation_no,
    offersDinner: raw.offers_dinner,
    offersTour: raw.offers_tour,
    accessible: raw.accessible,
    hasProfilePicture: raw.has_profile_picture,
    hasAboutMe: raw.has_about_me,
    noSmoking: raw.no_smoking,
    noAlcohol: raw.no_alcohol,
    noDrugs: raw.no_drugs,
    hasComments: raw.has_comments,
    showMap: raw.show_map,
    showOptions: raw.show_options,
    locationFullname: raw.location_fullname ?? null,
    locationName: raw.location_name ?? null,
    locationGeonameId: raw.location_geoname_id ?? null,
    locationLatitude: raw.location_latitude ?? null,
    locationLongitude: raw.location_longitude ?? null,
    locationAdminUnit: raw.location_admin_unit,
    showOnMap: raw.show_on_map,
    minLatitude: raw.min_latitude ?? null,
    minLongitude: raw.min_longitude ?? null,
    maxLatitude: raw.max_latitude ?? null,
    maxLongitude: raw.max_longitude ?? null,
    // Viewer context is never read from query input; the strict query schema
    // rejects `authenticated`. The members route overrides this with
    // `request.auth !== null` after requireAuth resolves the session/bearer.
    authenticated: false,
  };

  return { ok: true, value: { query: normalized } };
}

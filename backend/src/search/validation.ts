import { z } from 'zod';
import type { ErrorItem } from '../http/errors.js';
import { ERROR_CODES } from '../http/errors.js';
import type { MemberSuggestionMode } from './memberSuggestions.js';
import { GROUP_DISTANCES, GROUP_ORDERS, GROUP_DEFAULT_PER_PAGE, type GroupOrder } from './groupsSearch.js';
import { FORUM_SEARCH_PER_PAGE } from './forumsSearch.js';
import { ACTIVITY_SEARCH_PER_PAGE } from './activitiesSearch.js';
import { INBOX_FOLDERS, type InboxFolder, type InboxInitiator } from './inboxSearch.js';

const MAX_INT4 = 2_147_483_647;
const AGE_VALUES: readonly number[] = Array.from({ length: 52 }, (_, index) => 18 + index * 2);

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ErrorItem[] };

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
      issue.path.length > 0 ? issue.path.map(String).join('.') : 'body';
    items.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: issue.message,
      field,
    });
  }
  return items;
}

function trimmedOptionalString(maxLength: number) {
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
      .max(maxLength, { message: `Must be at most ${maxLength} characters long.` })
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

function booleanWithDefault(defaultValue: boolean) {
  return booleanFromQuery.default(defaultValue);
}

function parseIntegerString(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return value;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

function intFromQuery(min: number, max: number) {
  const message = `Must be an integer between ${min} and ${max}.`;
  return z.preprocess(
    (value) => (value === undefined ? undefined : parseIntegerString(value)),
    z
      .number({ message })
      .int({ message })
      .min(min, { message })
      .max(max, { message })
      .optional(),
  );
}

function intWithDefault(min: number, max: number, defaultValue: number) {
  const message = `Must be an integer between ${min} and ${max}.`;
  return z.preprocess(
    (value) => (value === undefined ? defaultValue : parseIntegerString(value)),
    z
      .number({ message })
      .int({ message })
      .min(min, { message })
      .max(max, { message }),
  );
}

function intEnumWithDefault<T extends number>(
  values: readonly T[],
  defaultValue: T,
) {
  const message = `Must be one of: ${values.join(', ')}.`;
  return z.preprocess(
    (value) => (value === undefined ? defaultValue : parseIntegerString(value)),
    z
      .number({ message })
      .int({ message })
      .refine((n) => (values as readonly number[]).includes(n), { message })
      .transform((n) => n as T),
  );
}

// --- Member suggestions / quicksearch -------------------------------------

const memberSuggestionSchema = z.strictObject({
  term: z.preprocess(
    (value) => {
      if (typeof value === 'string') {
        return value.replace(/<[^>]*>/g, '').trim();
      }
      return value;
    },
    z
      .string({ message: 'Must be a single string value.' })
      .max(100, { message: 'Must be at most 100 characters long.' })
      .optional(),
  ),
  mode: z
    .enum(['contains', 'starts_with'], {
      message: 'Must be one of: contains, starts_with.',
    })
    .default('contains'),
  callback: z
    .string({ message: 'Must be a single string value.' })
    .max(128, { message: 'Must be at most 128 characters long.' })
    .optional(),
});

export interface MemberSuggestionQueryValue {
  term: string;
  mode: MemberSuggestionMode;
}

export function parseMemberSuggestionQuery(
  query: unknown,
): ParseResult<MemberSuggestionQueryValue> {
  const parsed = memberSuggestionSchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  const rawTerm = parsed.data.term ?? '';
  // strip_tags again in case preprocessing order leaves nested tags.
  const term = rawTerm.replace(/<[^>]*>/g, '').trim().slice(0, 100);
  return { ok: true, value: { term, mode: parsed.data.mode } };
}

const quicksearchBodySchema = z.strictObject({
  username: trimmedOptionalString(100),
  searchtext: trimmedOptionalString(100),
  vars: trimmedOptionalString(100),
  callback_id: trimmedOptionalString(100),
});

export interface QuicksearchValue {
  term: string;
}

export function parseQuicksearchBody(body: unknown): ParseResult<QuicksearchValue> {
  const parsed = quicksearchBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  const term =
    parsed.data.username ?? parsed.data.searchtext ?? parsed.data.vars ?? '';
  if (term === '') {
    return {
      ok: false,
      errors: [
        {
          code: ERROR_CODES.VALIDATION_FAILED,
          message: 'A username or search term is required.',
          field: 'username',
        },
      ],
    };
  }
  return { ok: true, value: { term } };
}

// --- Member preview --------------------------------------------------------

const previewQuerySchema = z.strictObject({
  embed: booleanWithDefault(false),
  leg: intFromQuery(1, MAX_INT4),
  back: trimmedOptionalString(500),
  from: trimmedOptionalString(200),
  in: z
    .enum(['message', 'request', 'invitation'], {
      message: 'Must be one of: message, request, invitation.',
    })
    .optional(),
});

export interface PreviewQueryValue {
  embed: boolean;
  leg: number | null;
  back: string | null;
  from: string | null;
  in: 'message' | 'request' | 'invitation' | null;
}

function isSafeRelativeUrl(value: string): boolean {
  return (
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\') &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

export function parsePreviewQuery(query: unknown): ParseResult<PreviewQueryValue> {
  const parsed = previewQuerySchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  const raw = parsed.data;
  if (raw.back !== undefined && !isSafeRelativeUrl(raw.back)) {
    return {
      ok: false,
      errors: [
        {
          code: ERROR_CODES.VALIDATION_FAILED,
          message: 'back must be a same-origin relative URL path.',
          field: 'back',
        },
      ],
    };
  }
  return {
    ok: true,
    value: {
      embed: raw.embed,
      leg: raw.leg ?? null,
      back: raw.back ?? null,
      from: raw.from ?? null,
      in: raw.in ?? null,
    },
  };
}

// --- Wiki ------------------------------------------------------------------

const wikiQuerySchema = z.strictObject({
  q: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z
      .string({ message: 'Must be a single string value.' })
      .max(200, { message: 'Must be at most 200 characters long.' })
      .optional(),
  ),
});

export function parseWikiQuery(query: unknown): ParseResult<{ q: string }> {
  const parsed = wikiQuerySchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  return { ok: true, value: { q: parsed.data.q ?? '' } };
}

// --- Groups ----------------------------------------------------------------

const groupSearchSchema = z.strictObject({
  name: trimmedOptionalString(100),
  category: intFromQuery(1, MAX_INT4),
  // Location param is a numeric geoname id (OpenAPI declares string).
  location: intFromQuery(1, MAX_INT4),
  distance: intEnumWithDefault(GROUP_DISTANCES, 0),
  order: z
    .enum(GROUP_ORDERS, {
      message: `Must be one of: ${GROUP_ORDERS.join(', ')}.`,
    })
    .default('nameasc'),
  archived: booleanWithDefault(false),
  page: intWithDefault(1, MAX_INT4, 1),
  per_page: intFromQuery(1, 100),
  locationName: trimmedOptionalString(200),
  location_name: trimmedOptionalString(200),
});

export interface ParsedGroupSearchQuery {
  name: string;
  nameParts: string[];
  category: number | null;
  location: number | null;
  locationName: string | null;
  order: GroupOrder;
  page: number;
  perPage: number;
  archived: boolean;
  distance: number;
}

export function parseGroupSearchQuery(
  query: unknown,
): ParseResult<ParsedGroupSearchQuery> {
  const parsed = groupSearchSchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  const raw = parsed.data;
  if (
    raw.locationName !== undefined &&
    raw.location_name !== undefined &&
    raw.locationName !== raw.location_name
  ) {
    return {
      ok: false,
      errors: [
        {
          code: ERROR_CODES.VALIDATION_FAILED,
          message: 'location_name must match locationName when both are provided.',
          field: 'location_name',
        },
      ],
    };
  }
  const name = raw.name ?? '';
  const nameParts = name.split(/\s+/).filter((part) => part.length > 0);
  return {
    ok: true,
    value: {
      name,
      nameParts,
      category: raw.category ?? null,
      location: raw.location ?? null,
      locationName: raw.locationName ?? raw.location_name ?? null,
      order: raw.order,
      page: raw.page,
      perPage: raw.per_page ?? GROUP_DEFAULT_PER_PAGE,
      archived: raw.archived,
      distance: raw.distance,
    },
  };
}

// --- Forums ----------------------------------------------------------------

const forumSearchSchema = z.strictObject({
  q: trimmedOptionalString(200),
  keyword: trimmedOptionalString(200),
  page: intWithDefault(1, MAX_INT4, 1),
});

export interface ParsedForumSearchQuery {
  q: string;
  page: number;
  perPage: number;
}

export function parseForumSearchQuery(
  query: unknown,
): ParseResult<ParsedForumSearchQuery> {
  const parsed = forumSearchSchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  const raw = parsed.data;
  const q = raw.q ?? raw.keyword ?? '';
  if (q === '') {
    return {
      ok: false,
      errors: [
        {
          code: ERROR_CODES.VALIDATION_FAILED,
          message: 'A non-empty search query is required.',
          field: raw.keyword !== undefined && raw.q === undefined ? 'keyword' : 'q',
        },
      ],
    };
  }
  return { ok: true, value: { q, page: raw.page, perPage: FORUM_SEARCH_PER_PAGE } };
}

// --- Activities ------------------------------------------------------------

const activitySearchSchema = z.strictObject({
  q: trimmedOptionalString(100),
  keyword: trimmedOptionalString(100),
  page: intWithDefault(1, MAX_INT4, 1),
});

export interface ParsedActivitySearchQuery {
  q: string;
  page: number;
  perPage: number;
}

export function parseActivitySearchQuery(
  query: unknown,
): ParseResult<ParsedActivitySearchQuery> {
  const parsed = activitySearchSchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  const raw = parsed.data;
  return {
    ok: true,
    value: { q: raw.q ?? raw.keyword ?? '', page: raw.page, perPage: ACTIVITY_SEARCH_PER_PAGE },
  };
}

// --- Inbox -----------------------------------------------------------------

const inboxSearchSchema = z.strictObject({
  q: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z
      .string({ message: 'Must be a single string value.' })
      .max(100, { message: 'Must be at most 100 characters long.' })
      .optional(),
  ),
  folder: z
    .enum(INBOX_FOLDERS, {
      message: `Must be one of: ${INBOX_FOLDERS.join(', ')}.`,
    })
    .default('conversations'),
  page: intWithDefault(1, MAX_INT4, 1),
  per_page: intFromQuery(1, 100),
  initiator: intEnumWithDefault([1, 2, 3] as const, 2),
  unread_only: booleanWithDefault(false),
});

export interface ParsedInboxSearchQuery {
  q: string;
  folder: InboxFolder;
  page: number;
  perPage: number;
  initiator: InboxInitiator;
  unreadOnly: boolean;
}

export function parseInboxSearchQuery(
  query: unknown,
): ParseResult<ParsedInboxSearchQuery> {
  const parsed = inboxSearchSchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  const raw = parsed.data;
  return {
    ok: true,
    value: {
      q: raw.q ?? '',
      folder: raw.folder,
      page: raw.page,
      perPage: raw.per_page ?? 20,
      initiator: raw.initiator as InboxInitiator,
      unreadOnly: raw.unread_only,
    },
  };
}

export { AGE_VALUES };

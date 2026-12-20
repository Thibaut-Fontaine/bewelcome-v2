import { z } from 'zod';
import type { ErrorItem } from '../http/errors.js';
import { ERROR_CODES } from '../http/errors.js';

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ErrorItem[] };

function zodIssuesToErrorItems(error: z.ZodError): ErrorItem[] {
  const items: ErrorItem[] = [];
  const seen = new Set<string>();
  const push = (field: string, message: string) => {
    const key = `${field}:${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message,
      field,
    });
  };
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        push(key, 'Unknown request field.');
      }
      continue;
    }
    const field = issue.path.length > 0 ? issue.path.map(String).join('.') : 'body';
    push(field, issue.message);
  }
  return items;
}

export function parseWithSchema<T>(schema: z.ZodType<T>, input: unknown): ParseResult<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  }
  return { ok: true, value: parsed.data };
}

export function paramError(field: string, message: string): ParseResult<never> {
  return {
    ok: false,
    errors: [{ code: ERROR_CODES.VALIDATION_FAILED, message, field }],
  };
}

const usernameSchema = z.object({
  username: z
    .string({ message: 'Username must be a string.' })
    .min(1, { message: 'Username is required.' })
    .max(100, { message: 'Username must be at most 100 characters long.' }),
});

export function parseUsernameParams(params: unknown) {
  return parseWithSchema(usernameSchema, params);
}

const positiveIdString = z
  .string({ message: 'Id must be a string.' })
  .regex(/^[1-9]\d{0,9}$/, { message: 'Id must be a positive integer.' })
  .transform(Number);

export function parseIdParam(
  params: unknown,
  field: string,
): ParseResult<number> {
  const shape: Record<string, z.ZodType<number>> = {
    [field]: positiveIdString,
  };
  const result = parseWithSchema(z.object(shape), params);
  if (!result.ok) return result;
  return { ok: true, value: result.value[field] as number };
}

const pageNumberSchema = z
  .string({ message: 'Page must be an integer.' })
  .regex(/^[1-9]\d{0,5}$/, { message: 'Page must be a positive integer.' })
  .transform(Number);

export function parsePathPage(params: unknown): ParseResult<number> {
  return parseIdParam(params, 'page');
}

const paginationQuerySchema = z.object({
  page: z.coerce
    .number({ message: 'page must be an integer.' })
    .int({ message: 'page must be an integer.' })
    .min(1, { message: 'page must be at least 1.' })
    .max(100_000, { message: 'page is too large.' })
    .default(1),
  per_page: z.coerce
    .number({ message: 'per_page must be an integer.' })
    .int({ message: 'per_page must be an integer.' })
    .min(1, { message: 'per_page must be at least 1.' })
    .max(100, { message: 'per_page must be at most 100.' })
    .default(20),
});

export function parsePaginationQuery(
  query: unknown,
  defaultPerPage = 20,
): ParseResult<{ page: number; perPage: number }> {
  const input =
    query !== null && typeof query === 'object'
      ? { ...(query as Record<string, unknown>) }
      : {};
  const raw = z
    .object({
      page: paginationQuerySchema.shape.page,
      per_page: z.coerce
        .number({ message: 'per_page must be an integer.' })
        .int({ message: 'per_page must be an integer.' })
        .min(1, { message: 'per_page must be at least 1.' })
        .max(100, { message: 'per_page must be at most 100.' })
        .default(defaultPerPage),
    })
    .safeParse(input);
  if (!raw.success) return { ok: false, errors: zodIssuesToErrorItems(raw.error) };
  return { ok: true, value: { page: raw.data.page, perPage: raw.data.per_page } };
}

/** Validate YYYY-MM-DD as a real calendar date (rejects 2026-02-31). */
export function isValidBirthdate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function nullableText(max: number, label: string) {
  return z
    .union([
      z.string({ message: `${label} must be a string.` }).max(max, {
        message: `${label} must be at most ${max} characters long.`,
      }),
      z.null(),
    ])
    .optional();
}

const birthdateSchema = z
  .union([
    z.string({ message: 'birthdate must be a string.' }),
    z.null(),
  ])
  .optional()
  .refine((value) => value === undefined || value === null || isValidBirthdate(value), {
    message: 'birthdate must be a valid date in YYYY-MM-DD format.',
  });

const languageCodeSchema = z
  .string({ message: 'Language code must be a string.' })
  .trim()
  .regex(/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/, {
    message: 'Language code must be a valid language tag.',
  })
  .max(16, { message: 'Language code must be at most 16 characters long.' });

const genderSchema = z
  .union([z.enum(['male', 'female', 'other'], { message: 'gender must be male, female or other.' }), z.null()])
  .optional();

const accommodationSchema = z
  .union([z.enum(['yes', 'no'], { message: 'accommodation must be yes or no.' }), z.null()])
  .optional();

function hasAnyKey(value: Record<string, unknown>): boolean {
  return Object.keys(value).length > 0;
}

const memberProfilePatchSchema = z
  .object({
    name: nullableText(100, 'name'),
    short_name: nullableText(100, 'short_name'),
    about_me: nullableText(20_000, 'about_me'),
    occupation: nullableText(200, 'occupation'),
    hobbies: nullableText(5_000, 'hobbies'),
    books: nullableText(5_000, 'books'),
    music: nullableText(5_000, 'music'),
    movies: nullableText(5_000, 'movies'),
    organizations: nullableText(2_000, 'organizations'),
    past: nullableText(5_000, 'past'),
    planned: nullableText(5_000, 'planned'),
    past_trips: nullableText(5_000, 'past_trips'),
    planned_trips: nullableText(5_000, 'planned_trips'),
    please_bring: nullableText(2_000, 'please_bring'),
    where_you_sleep: nullableText(2_000, 'where_you_sleep'),
    offer_guests: nullableText(2_000, 'offer_guests'),
    offer_hosts: nullableText(2_000, 'offer_hosts'),
    getting_there: nullableText(2_000, 'getting_there'),
    house_rules: nullableText(5_000, 'house_rules'),
    max_length_of_stay: nullableText(200, 'max_length_of_stay'),
    max_guests: z
      .union([
        z.number({ message: 'max_guests must be an integer.' }).int({ message: 'max_guests must be an integer.' }).min(0).max(100),
        z.null(),
      ])
      .optional(),
    accommodation: accommodationSchema,
    additional_accommodation_info: nullableText(2_000, 'additional_accommodation_info'),
    i_live_with: nullableText(500, 'i_live_with'),
    standard_offers: nullableText(2_000, 'standard_offers'),
    restrictions: nullableText(2_000, 'restrictions'),
    gender: genderSchema,
    birthdate: birthdateSchema,
    show_name: z.boolean({ message: 'show_name must be a boolean.' }).optional(),
    show_age: z.boolean({ message: 'show_age must be a boolean.' }).optional(),
    show_gender: z.boolean({ message: 'show_gender must be a boolean.' }).optional(),
    firstname: nullableText(100, 'firstname'),
    secondname: nullableText(100, 'secondname'),
    lastname: nullableText(100, 'lastname'),
    birthyear: z
      .union([
        z.number({ message: 'birthyear must be an integer.' }).int({ message: 'birthyear must be an integer.' }).min(1900).max(2100),
        z.null(),
      ])
      .optional(),
    birthmonth: z
      .union([
        z.number({ message: 'birthmonth must be an integer.' }).int({ message: 'birthmonth must be an integer.' }).min(1).max(12),
        z.null(),
      ])
      .optional(),
    birthday: z
      .union([
        z.number({ message: 'birthday must be an integer.' }).int({ message: 'birthday must be an integer.' }).min(1).max(31),
        z.null(),
      ])
      .optional(),
    profile_language: languageCodeSchema.nullable().optional(),
    language: languageCodeSchema.optional(),
  })
  .strict()
  .refine(hasAnyKey, { message: 'At least one profile field is required.' });

export type MemberProfilePatchInput = z.infer<typeof memberProfilePatchSchema>;

export function parseMemberProfilePatch(body: unknown) {
  return parseWithSchema(memberProfilePatchSchema, body);
}

const accountUpdateSchema = z
  .object({
    name: nullableText(100, 'name'),
    short_name: nullableText(100, 'short_name'),
    birthdate: birthdateSchema,
    gender: genderSchema,
    show_name: z.boolean({ message: 'show_name must be a boolean.' }).optional(),
    show_age: z.boolean({ message: 'show_age must be a boolean.' }).optional(),
    show_gender: z.boolean({ message: 'show_gender must be a boolean.' }).optional(),
  })
  .strict()
  .refine(hasAnyKey, { message: 'At least one account field is required.' });

export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>;

export function parseAccountUpdate(body: unknown) {
  return parseWithSchema(accountUpdateSchema, body);
}

const passwordChangeSchema = z
  .object({
    current: z
      .string({ message: 'Current password must be a string.' })
      .min(1, { message: 'Current password is required.' })
      .max(4096, { message: 'Current password is too long.' }),
    password: z
      .string({ message: 'Password must be a string.' })
      .min(8, { message: 'Password must be at least 8 characters long.' })
      .max(4096, { message: 'Password must be at most 4096 characters long.' })
      .refine((value) => value.trim().length > 0, { message: 'Password must not be blank.' }),
  })
  .strict();

export function parsePasswordChange(body: unknown) {
  return parseWithSchema(passwordChangeSchema, body);
}

const preferencesPatchSchema = z
  .object({
    preferences: z
      .record(
        z.string().min(1, { message: 'Preference codename is required.' }).max(100),
        z.union([
          z.string({ message: 'Preference value must be a string or null.' }).max(500),
          z.null(),
        ]),
      )
      .refine((value) => Object.keys(value).length > 0, {
        message: 'At least one preference must be supplied.',
        path: ['preferences'],
      }),
  })
  .strict();

export function parsePreferencesPatch(body: unknown) {
  return parseWithSchema(preferencesPatchSchema, body);
}

const commentQualitySchema = z.enum(['positive', 'neutral', 'negative'], {
  message: 'quality must be positive, neutral or negative.',
});

const commentRelationsSchema = z.enum(
  [
    'was_my_guest',
    'hosted_me',
    'only_once',
    'family',
    'close_friend',
    'travelled_Together',
    'friends',
    'chatted',
  ],
  { message: 'relations is not a recognized comment relation.' },
);

const commentShape = {
  quality: commentQualitySchema.optional(),
  relations: commentRelationsSchema.optional(),
  textfree: z.string({ message: 'textfree must be a string.' }).max(5000).optional(),
  comment: z.string({ message: 'comment must be a string.' }).max(5000).optional(),
  guidelines: z.string({ message: 'guidelines must be a string.' }).max(1000).optional(),
  new_experience: z.boolean({ message: 'new_experience must be a boolean.' }).optional(),
  checked_experience: z.boolean({ message: 'checked_experience must be a boolean.' }).optional(),
  action: z.string({ message: 'action must be a string.' }).max(50).optional(),
  show_to_other_members: z.boolean({ message: 'show_to_other_members must be a boolean.' }).optional(),
};

const commentCreateSchema = z
  .object(commentShape)
  .strict()
  .refine((value) => (value.comment ?? value.textfree ?? '').trim().length > 0, {
    message: 'Comment text is required.',
    path: ['comment'],
  });

export type CommentCreateInput = z.infer<typeof commentCreateSchema>;

export function parseCommentCreate(body: unknown) {
  return parseWithSchema(commentCreateSchema, body);
}

const commentUpdateSchema = z
  .object({
    quality: commentQualitySchema.optional(),
    relations: commentRelationsSchema.optional(),
    textfree: z.string({ message: 'textfree must be a string.' }).max(5000).optional(),
    comment: z.string({ message: 'comment must be a string.' }).max(5000).optional(),
    show_to_other_members: z.boolean({ message: 'show_to_other_members must be a boolean.' }).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.quality !== undefined ||
      value.relations !== undefined ||
      value.textfree !== undefined ||
      value.comment !== undefined ||
      value.show_to_other_members !== undefined,
    { message: 'At least one comment field is required.' },
  )
  .refine(
    (value) =>
      (value.comment === undefined || value.comment.trim().length > 0) &&
      (value.textfree === undefined || value.textfree.trim().length > 0),
    { message: 'Comment text must not be empty.', path: ['comment'] },
  );

export type CommentUpdateInput = z.infer<typeof commentUpdateSchema>;

export function parseCommentUpdate(body: unknown) {
  return parseWithSchema(commentUpdateSchema, body);
}

const noteCreateSchema = z
  .object({
    category: z
      .union([z.string({ message: 'category must be a string.' }).max(100), z.null()])
      .optional(),
    categories: z
      .union([z.string({ message: 'categories must be a string.' }).max(200), z.null()])
      .optional(),
    comment: z
      .string({ message: 'comment must be a string.' })
      .trim()
      .min(1, { message: 'comment is required.' })
      .max(5000, { message: 'comment must be at most 5000 characters long.' }),
  })
  .strict();

export type NoteCreateInput = z.infer<typeof noteCreateSchema>;

export function parseNoteCreate(body: unknown) {
  return parseWithSchema(noteCreateSchema, body);
}

const noteUpdateSchema = z
  .object({
    category: z
      .union([z.string({ message: 'category must be a string.' }).max(100), z.null()])
      .optional(),
    categories: z
      .union([z.string({ message: 'categories must be a string.' }).max(200), z.null()])
      .optional(),
    comment: z
      .string({ message: 'comment must be a string.' })
      .trim()
      .min(1, { message: 'comment must not be empty.' })
      .max(5000, { message: 'comment must be at most 5000 characters long.' })
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.category !== undefined ||
      value.categories !== undefined ||
      value.comment !== undefined,
    { message: 'At least one note field is required.' },
  );

export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>;

export function parseNoteUpdate(body: unknown) {
  return parseWithSchema(noteUpdateSchema, body);
}

const notesQuerySchema = z.object({
  q: z.string().max(100, { message: 'q must be at most 100 characters long.' }).optional(),
  category: z.string().max(100, { message: 'category must be at most 100 characters long.' }).optional(),
  order: z.enum(['newest', 'oldest'], { message: 'order must be newest or oldest.' }).default('newest'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
});

export function parseNotesQuery(query: unknown) {
  const result = parseWithSchema(notesQuerySchema, query ?? {});
  if (!result.ok) return result;
  return {
    ok: true as const,
    value: {
      q: result.value.q?.trim() ? result.value.q.trim() : null,
      category: result.value.category?.trim() ? result.value.category.trim() : null,
      order: result.value.order,
      page: result.value.page,
      perPage: result.value.per_page,
    },
  };
}

const friendshipCreateSchema = z
  .object({
    comment: z.string({ message: 'comment must be a string.' }).max(1000).optional(),
    action: z.string({ message: 'action must be a string.' }).max(50).optional(),
  })
  .strict();

export function parseFriendshipCreate(body: unknown) {
  return parseWithSchema(friendshipCreateSchema, body ?? {});
}

const friendshipUpdateSchema = z
  .object({
    action: z.enum(['accept', 'confirm', 'decline', 'withdraw', 'cancel', 'remove'], {
      message: 'action must be accept, decline, withdraw or cancel.',
    }),
    comment: z.string({ message: 'comment must be a string.' }).max(1000).optional(),
  })
  .strict();

export type FriendshipUpdateInput = z.infer<typeof friendshipUpdateSchema>;

export function parseFriendshipUpdate(body: unknown) {
  return parseWithSchema(friendshipUpdateSchema, body);
}

const communityNewsCommentSchema = z
  .object({
    title: z
      .union([z.string({ message: 'title must be a string.' }).max(200), z.null()])
      .optional(),
    text: z
      .string({ message: 'text must be a string.' })
      .trim()
      .min(1, { message: 'text is required.' })
      .max(5000, { message: 'text must be at most 5000 characters long.' }),
    parent_id: z
      .union([
        z.string({ message: 'parent_id must be a string or number.' }).regex(/^[1-9]\d{0,9}$/, {
          message: 'parent_id must be a positive integer.',
        }),
        z.number({ message: 'parent_id must be a string or number.' }).int().positive(),
        z.null(),
      ])
      .optional(),
  })
  .strict();

export type CommunityNewsCommentInput = z.infer<typeof communityNewsCommentSchema>;

export function parseCommunityNewsComment(body: unknown) {
  return parseWithSchema(communityNewsCommentSchema, body);
}

export function parseLocaleParam(params: unknown, field = 'locale') {
  const schema = z.object({
    [field]: z
      .string({ message: 'locale must be a string.' })
      .regex(/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/, {
        message: 'locale must be a valid language tag.',
      })
      .max(16),
  });
  return parseWithSchema(schema, params);
}

export function parseFaqCategoryParam(params: unknown) {
  const schema = z.object({
    category: z
      .string({ message: 'category must be a string.' })
      .min(1, { message: 'category is required.' })
      .max(100, { message: 'category must be at most 100 characters long.' })
      .regex(/^[A-Za-z0-9._-]+$/, {
        message: 'category contains invalid characters.',
      }),
  });
  return parseWithSchema(schema, params);
}

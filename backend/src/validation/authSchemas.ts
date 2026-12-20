import { z } from 'zod';
import type { ErrorItem } from '../http/errors.js';
import { ERROR_CODES } from '../http/errors.js';

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ErrorItem[] };

/** Same legacy username pattern as BeWelcome `username.pattern` (4-20 chars). */
export const USERNAME_PATTERN = /^[a-z](?!.*[-_.][-_.])[a-z0-9-._]{2,18}[a-z0-9]$/i;

function passwordFieldSchema() {
  return z
    .string({ message: 'Password must be a string.' })
    .min(8, { message: 'Password must be at least 8 characters long.' })
    .max(4096, { message: 'Password must be at most 4096 characters long.' })
    .refine((value) => value.trim().length > 0, {
      message: 'Password must not be blank.',
    });
}

const loginBodySchema = z
  .object({
    username: z
      .string({ message: 'Username must be a string.' })
      .trim()
      .min(1, { message: 'Username is required.' })
      .max(320, { message: 'Username must be at most 320 characters long.' }),
    password: z
      .string({ message: 'Password must be a string.' })
      .min(1, { message: 'Password is required.' })
      .max(4096, { message: 'Password must be at most 4096 characters long.' }),
    remember_me: z
      .boolean({ message: 'remember_me must be a boolean.' })
      .optional(),
  })
  .strict();

const forgotBodySchema = z
  .object({
    username: z
      .string({ message: 'Username must be a string.' })
      .trim()
      .min(1, { message: 'Username is required.' })
      .max(320, { message: 'Username must be at most 320 characters long.' }),
    action: z
      .string({ message: 'action must be a string.' })
      .trim()
      .max(64, { message: 'action must be at most 64 characters long.' })
      .optional(),
  })
  .strict();

const resetPasswordBodySchema = z
  .object({
    password: passwordFieldSchema(),
  })
  .strict();

const signupBodySchema = z
  .object({
    locale: z
      .string({ message: 'locale must be a string.' })
      .trim()
      .min(2, { message: 'locale must be 2 to 16 characters long.' })
      .max(16, { message: 'locale must be 2 to 16 characters long.' })
      .regex(/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/, {
        message: 'locale must be a valid language tag.',
      })
      .optional(),
    username: z
      .string({ message: 'Username must be a string.' })
      .trim()
      .max(20, { message: 'Username must be at most 20 characters long.' })
      .regex(USERNAME_PATTERN, {
        message:
          'Username must start with a letter, contain only letters, digits, dots, dashes or underscores without consecutive punctuation, and end with a letter or digit (4-20 characters).',
      })
      .refine((value) => !/^retired_/i.test(value), {
        message: 'Username is reserved.',
      }),
    email: z
      .string({ message: 'Email must be a string.' })
      .trim()
      .min(1, { message: 'Email is required.' })
      .max(254, { message: 'Email must be at most 254 characters long.' })
      .email({ message: 'Email must be a valid email address.' }),
    password: passwordFieldSchema(),
    terms_privacy: z.literal(true, {
      message: 'Terms and privacy must be accepted.',
    }),
    accommodation: z
      .enum(['yes', 'no'], {
        message: 'Accommodation must be yes or no.',
      })
      .optional(),
    hosting_interest: z
      .string({ message: 'hosting_interest must be a string.' })
      .trim()
      .regex(/^\d{1,2}$/, {
        message: 'hosting_interest must be an integer between 0 and 10.',
      })
      .refine((value) => Number(value) >= 0 && Number(value) <= 10, {
        message: 'hosting_interest must be an integer between 0 and 10.',
      })
      .transform((value) => Number(value))
      .optional(),
  })
  .strict();

const confirmSignupBodySchema = z
  .object({
    registration_key: z
      .string({ message: 'registration_key must be a string.' })
      .min(1, { message: 'registration_key is required.' })
      .max(256, {
        message: 'registration_key must be at most 256 characters long.',
      }),
  })
  .strict();

const usernameParamSchema = z
  .string({ message: 'username must be a string.' })
  .min(1, { message: 'username is required.' })
  .max(100, { message: 'username must be at most 100 characters long.' });

const tokenParamSchema = z
  .string({ message: 'token must be a string.' })
  .min(1, { message: 'token is required.' })
  .max(256, { message: 'token must be at most 256 characters long.' });

function zodIssuesToErrorItems(error: z.ZodError): ErrorItem[] {
  const items: ErrorItem[] = [];
  const seenFields = new Set<string>();
  const push = (field: string, message: string) => {
    if (seenFields.has(field)) return;
    seenFields.add(field);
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
    const field =
      issue.path.length > 0 ? issue.path.map(String).join('.') : 'body';
    push(field, issue.message);
  }
  return items;
}

function parseWithSchema<T>(schema: z.ZodType<T>, input: unknown): ParseResult<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: zodIssuesToErrorItems(parsed.error) };
  }
  return { ok: true, value: parsed.data };
}

export function parseLoginBody(body: unknown) {
  return parseWithSchema(loginBodySchema, body);
}

export function parseForgotBody(body: unknown) {
  return parseWithSchema(forgotBodySchema, body);
}

export function parseResetPasswordBody(body: unknown) {
  return parseWithSchema(resetPasswordBodySchema, body);
}

export function parseSignupBody(body: unknown) {
  return parseWithSchema(signupBodySchema, body);
}

export function parseConfirmSignupBody(body: unknown) {
  return parseWithSchema(confirmSignupBodySchema, body);
}

export function parseResetParams(params: unknown): ParseResult<{
  username: string;
  token: string;
}> {
  if (typeof params !== 'object' || params === null) {
    return {
      ok: false,
      errors: [
        {
          code: ERROR_CODES.VALIDATION_FAILED,
          message: 'Invalid path parameters.',
          field: 'params',
        },
      ],
    };
  }
  const record = params as Record<string, unknown>;
  const errors: ErrorItem[] = [];
  const username = usernameParamSchema.safeParse(record.username);
  if (!username.success) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: username.error.issues[0]?.message ?? 'username is invalid.',
      field: 'username',
    });
  }
  const token = tokenParamSchema.safeParse(record.token);
  if (!token.success) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: token.error.issues[0]?.message ?? 'token is invalid.',
      field: 'token',
    });
  }
  if (errors.length > 0 || !username.success || !token.success) {
    return { ok: false, errors };
  }
  return { ok: true, value: { username: username.data, token: token.data } };
}

export function parseConfirmSignupParams(params: unknown): ParseResult<{
  username: string;
  registration_key: string;
}> {
  if (typeof params !== 'object' || params === null) {
    return {
      ok: false,
      errors: [
        {
          code: ERROR_CODES.VALIDATION_FAILED,
          message: 'Invalid path parameters.',
          field: 'params',
        },
      ],
    };
  }
  const record = params as Record<string, unknown>;
  const errors: ErrorItem[] = [];
  const username = usernameParamSchema.safeParse(record.username);
  if (!username.success) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: 'username is invalid.',
      field: 'username',
    });
  }
  const key = tokenParamSchema.safeParse(record.registration_key);
  if (!key.success) {
    errors.push({
      code: ERROR_CODES.VALIDATION_FAILED,
      message: 'registration_key is invalid.',
      field: 'registration_key',
    });
  }
  if (errors.length > 0 || !username.success || !key.success) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: { username: username.data, registration_key: key.data },
  };
}

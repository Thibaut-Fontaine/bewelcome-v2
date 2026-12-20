import { isApiError } from '../../api/client';
import type { ApiFieldError } from '../../api/types';

export interface ParsedAuthApiError {
  fieldErrors: ApiFieldError[];
  formMessage?: string;
}

/**
 * Split an ApiError into form-field errors (only for known form fields) and a
 * form-level message (unmapped errors, 401/403/500 or network fallback).
 */
export function parseAuthApiError(
  error: unknown,
  fields: readonly string[],
  fallback: string,
): ParsedAuthApiError {
  if (!isApiError(error)) {
    return { fieldErrors: [], formMessage: fallback };
  }
  const fieldErrors = error.errors.filter(
    (item) => typeof item.field === 'string' && fields.includes(item.field),
  );
  const unmapped = error.errors.filter(
    (item) => !(typeof item.field === 'string' && fields.includes(item.field)),
  );
  const messages = unmapped
    .map((item) => item.message)
    .filter((message) => typeof message === 'string' && message.trim().length > 0);
  const formMessage =
    messages.length > 0
      ? messages.join(' ')
      : fieldErrors.length === 0
        ? error.message || fallback
        : undefined;
  return { fieldErrors, formMessage };
}

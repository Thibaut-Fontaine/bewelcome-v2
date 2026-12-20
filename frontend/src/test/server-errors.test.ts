import { describe, expect, it } from 'vitest';
import { KNOWN_FIELD_ERROR_MESSAGES, apiErrorMessage } from '../features/search/serverErrors';

describe('search API field error messages', () => {
  it('uses backend details.message_key fallback copy when no descriptive message is available', () => {
    expect(
      apiErrorMessage({
        code: 'VALIDATION_FAILED',
        message: 'search.location.dropdown',
        field: 'location',
        details: { message_key: 'search.location.dropdown' },
      }),
    ).toBe(KNOWN_FIELD_ERROR_MESSAGES['search.location.dropdown']);

    expect(
      apiErrorMessage({
        code: 'VALIDATION_FAILED',
        message: '',
        field: 'location',
        details: { message_key: 'search.location.invalid' },
      }),
    ).toBe(KNOWN_FIELD_ERROR_MESSAGES['search.location.invalid']);

    expect(
      apiErrorMessage({
        code: 'VALIDATION_FAILED',
        message: 'VALIDATION_FAILED',
        field: 'accommodation_yes',
        details: { message_key: 'search.accommodation.invalid' },
      }),
    ).toBe(KNOWN_FIELD_ERROR_MESSAGES['search.accommodation.invalid']);
  });

  it('tolerates a top-level message_key and prefers descriptive server messages', () => {
    expect(
      apiErrorMessage({
        code: 'VALIDATION_FAILED',
        message: 'search.location.invalid',
        message_key: 'search.location.invalid',
      }),
    ).toBe(KNOWN_FIELD_ERROR_MESSAGES['search.location.invalid']);

    expect(
      apiErrorMessage({
        code: 'VALIDATION_FAILED',
        message: 'At least one option is required.',
        field: 'accommodation_yes',
        details: { message_key: 'search.accommodation.invalid' },
      }),
    ).toBe('At least one option is required.');
  });
});

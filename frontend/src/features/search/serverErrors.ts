import type { ApiFieldError } from '../../api/types';

/** Fallback copy for known legacy message keys when the API sends only `message_key`. */
export const KNOWN_FIELD_ERROR_MESSAGES: Record<string, string> = {
  'search.location.invalid': 'Please enter a valid location.',
  'search.location.dropdown': 'Please select a location from the list.',
  'search.accommodation.invalid': 'Please choose at least one accommodation option.',
};

export const SEARCH_FORM_FIELDS = [
  'location',
  'keywords',
  'distance',
  'accommodation_yes',
  'accommodation_no',
  'can_host',
  'last_active',
  'order',
  'direction',
  'items',
  'min_age',
  'max_age',
  'gender',
  'groups',
  'languages',
  'offers_dinner',
  'offers_tour',
  'accessible',
  'has_profile_picture',
  'has_about_me',
  'no_smoking',
  'no_alcohol',
  'no_drugs',
  'has_comments',
  'show_map',
  'show_options',
] as const;

export type SearchFormField = (typeof SEARCH_FORM_FIELDS)[number];

/**
 * Map an API 422 `field` onto a visible RHF field:
 * - `location*` (location_fullname, location_geoname_id, ...) -> location
 * - `accommodation*` (accommodation_yes/no) -> accommodation_yes group
 */
export function mapApiFieldToFormField(field: string | undefined): SearchFormField | undefined {
  if (!field) return undefined;
  if (field.startsWith('location')) return 'location';
  if (field.startsWith('accommodation')) return 'accommodation_yes';
  return SEARCH_FORM_FIELDS.find((candidate) => candidate === field);
}

function isLegacyMessageKey(value: string): boolean {
  return value.startsWith('search.') || value.startsWith('label.');
}

/**
 * Resolve the user-facing message for an API field error. Descriptive server
 * messages win; legacy keys are read from the backend `details.message_key`
 * location (top-level `message_key` tolerated) and mapped to fallback copy
 * when the message is missing, key-like, or just the error code.
 */
export function apiErrorMessage(error: ApiFieldError): string {
  const rawMessage = typeof error.message === 'string' ? error.message.trim() : '';
  const details = error.details;
  const detailsKey =
    details && typeof details.message_key === 'string' ? details.message_key.trim() : '';
  const topLevelKey =
    typeof error.message_key === 'string' ? error.message_key.trim() : '';
  const messageIsKey = isLegacyMessageKey(rawMessage);
  const messageIsPlaceholder = rawMessage === '' || rawMessage === error.code;
  const key = detailsKey || topLevelKey || (messageIsKey ? rawMessage : '');

  if (rawMessage && !messageIsKey && !messageIsPlaceholder) return rawMessage;
  if (key && KNOWN_FIELD_ERROR_MESSAGES[key]) return KNOWN_FIELD_ERROR_MESSAGES[key];
  return rawMessage || key || error.code;
}

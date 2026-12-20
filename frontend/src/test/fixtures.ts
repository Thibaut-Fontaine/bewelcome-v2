import type {
  AuthSession,
  LocationSuggestion,
  MemberSearchResult,
  MemberSummary,
  SearchResultsPage,
} from '../api/types';

/** Deterministic synthetic fixtures (no real PII / secrets). */

export const TEST_CSRF_TOKEN = 'test-csrf-token';

export const SIGNED_IN_MEMBER: MemberSummary = {
  id: '7',
  username: 'camille',
  name: 'Camille Dupont',
  age: 31,
  gender: 'female',
  city: 'Paris',
  country: 'France',
};

export const ANONYMOUS_SESSION: AuthSession = {
  authenticated: false,
  member: null,
  roles: [],
};

/** GET /api/v1/auth/me shape: backend does not re-expose csrf_token. */
export const AUTHENTICATED_SESSION: AuthSession = {
  authenticated: true,
  member: SIGNED_IN_MEMBER,
  roles: ['ROLE_USER'],
  locale: 'en',
  translation_mode: false,
};

/** POST /api/v1/auth/login (and MemberSession.session) include fresh csrf_token. */
export const AUTHENTICATED_LOGIN_SESSION: AuthSession = {
  ...AUTHENTICATED_SESSION,
  csrf_token: TEST_CSRF_TOKEN,
};

export const PARIS: LocationSuggestion = {
  type: 'city',
  isAdminUnit: false,
  id: '2988507',
  name: 'Paris#Île-de-France#France',
  latitude: 48.8566,
  longitude: 2.3522,
  countryCode: 'FR',
};

export const LYON: LocationSuggestion = {
  type: 'city',
  isAdminUnit: false,
  id: '2996944',
  name: 'Lyon#Auvergne-Rhône-Alpes#France',
  latitude: 45.764,
  longitude: 4.8357,
  countryCode: 'FR',
};

export const LOCATION_SUGGESTIONS: LocationSuggestion[] = [PARIS, LYON];

export const ALICE: MemberSearchResult = {
  member_id: '42',
  username: 'alice',
  display_name: 'Alice Martin',
  city: 'Paris',
  country: 'France',
  age: 34,
  gender: 'female',
  accommodation: 'yes',
  max_guests: 2,
  hosting_interest: 3,
  comment_count: 5,
  positive_count: 4,
  neutral_count: 1,
  negative_count: 0,
  last_active: '2026-12-15T10:00:00Z',
  created: '2024-01-01T00:00:00Z',
  profile_url: '/members/alice',
};

export const BOB: MemberSearchResult = {
  member_id: '43',
  username: 'bob',
  display_name: 'Bob Durand',
  city: 'Lyon',
  country: 'France',
  age: 41,
  gender: 'male',
  accommodation: 'no',
  max_guests: 0,
  hosting_interest: 1,
  comment_count: 2,
  positive_count: 2,
  neutral_count: 0,
  negative_count: 0,
  last_active: '2026-12-10T08:30:00Z',
  created: '2023-05-20T00:00:00Z',
  profile_url: '/members/bob',
};

export interface ResultsPageOptions {
  items?: MemberSearchResult[];
  page?: number;
  perPage?: number;
  total?: number;
  totalPages?: number;
}

export function resultsPage(options: ResultsPageOptions = {}): SearchResultsPage {
  const items = options.items ?? [ALICE];
  const page = options.page ?? 1;
  const perPage = options.perPage ?? 20;
  const total = options.total ?? items.length;
  const totalPages = options.totalPages ?? Math.max(1, Math.ceil(total / perPage));
  return {
    items,
    pagination: { page, per_page: perPage, total, total_pages: totalPages },
    query: {},
    filters: {},
  };
}

export function emptyResultsPage(): SearchResultsPage {
  return {
    items: [],
    pagination: { page: 1, per_page: 20, total: 0, total_pages: 0 },
    query: {},
    filters: {},
  };
}

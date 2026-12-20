import type {
  AccountUpdatePayload,
  ApiEnvelope,
  ApiFieldError,
  AuthSession,
  CommentCreatePayload,
  CommunityNews,
  CommunityNewsComment,
  CommunityNewsCommentPayload,
  CommunityNewsDetail,
  CommunityNewsList,
  ErrorEnvelope,
  FaqPageResponse,
  Friendship,
  FriendshipsPage,
  HealthResponse,
  LocationSuggestion,
  LocationSuggestionList,
  LoginRequest,
  MemberAccount,
  MemberComment,
  MemberCommentsPage,
  MemberPreview,
  MemberPreviewContext,
  MemberProfile,
  MemberProfilePageData,
  MemberProfileUpdate,
  MemberSearchQuery,
  MemberSession,
  MemberSuggestion,
  MemberSuggestionList,
  PaginationMeta,
  PasswordChangePayload,
  PasswordForgotRequest,
  PasswordResetRequest,
  PreferencesResponse,
  ProfileNote,
  ProfileNotesPage,
  QueryParams,
  SearchResultsPage,
  SignupRequest,
  StaticPageResponse,
  VisitorsPage,
  WikiSearchPage,
  WikiSearchSuggest,
} from './types';

/**
 * Base URL for the JSON API. Same-origin `/api/v1` by default (the Vite dev
 * server proxies `/api` to http://127.0.0.1:3000). Override with the non-secret
 * public build-time variable `VITE_API_BASE_URL` if needed.
 */
export const API_BASE_URL: string = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/+$/, '');

/**
 * Typed error for non-2xx API responses. `errors` keeps the full 422 / error
 * envelope (`{ errors: [{ code, message, field?, details? }] }`).
 */
export class ApiError extends Error {
  readonly status: number;
  readonly errors: ApiFieldError[];
  readonly code: string;

  constructor(status: number, errors: ApiFieldError[], fallbackMessage = 'The request could not be completed.') {
    super(errors[0]?.message || fallbackMessage);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.code = errors[0]?.code ?? 'HTTP_ERROR';
  }

  /** Errors carrying a form/query field name. */
  get fieldErrors(): ApiFieldError[] {
    return this.errors.filter((error) => typeof error.field === 'string' && error.field.length > 0);
  }

  fieldError(field: string): ApiFieldError | undefined {
    return this.errors.find((error) => error.field === field);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** Serialize query params, dropping undefined/null/empty-string values. */
export function buildQueryString(query?: QueryParams): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, raw] of Object.entries(query)) {
    if (Array.isArray(raw)) {
      // Canonical flat list style: comma-separated values (backend accepts
      // repeated or comma-separated arrays).
      const values = raw
        .filter((value) => value !== undefined && value !== null && value !== '')
        .map((value) => String(value));
      if (values.length > 0) params.set(key, values.join(','));
      continue;
    }
    if (raw === undefined || raw === null || raw === '') continue;
    params.set(key, String(raw));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export function appendQueryParams(path: string, query?: QueryParams): string {
  const queryString = buildQueryString(query);
  if (!queryString) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${queryString.slice(1)}`;
}

/** Normalize a `{ errors: [...] }` envelope into `ApiFieldError[]`. */
export function normalizeErrorEnvelope(payload: unknown, status: number): ApiFieldError[] {
  if (payload !== null && typeof payload === 'object') {
    const candidate = payload as Partial<ErrorEnvelope>;
    if (Array.isArray(candidate.errors)) {
      const errors = candidate.errors.filter(
        (item): item is ApiFieldError =>
          item !== null && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string',
      );
      if (errors.length > 0) return errors;
    }
  }
  return [{ code: 'HTTP_ERROR', message: `Request failed with status ${status}` }];
}

/** Unwrap the standard `{ data, meta }` success envelope when present; tolerate raw payloads. */
export function unwrapData<T>(payload: T | ApiEnvelope<T>): T {
  if (payload !== null && typeof payload === 'object' && 'data' in payload) {
    return (payload as unknown as ApiEnvelope<T>).data;
  }
  return payload as T;
}

export interface ApiRequestOptions {
  query?: QueryParams;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

function resolveRequestUrl(path: string, query?: QueryParams): URL {
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : 'http://localhost';
  const relative = `${API_BASE_URL}${path}${buildQueryString(query)}`;
  // Resolve explicitly: Node/undici fetch (used under jsdom) rejects relative URLs.
  return new URL(relative, origin);
}

/**
 * Minimal fetch wrapper for `/api/v1`.
 *
 * - resolves relative API URLs against `window.location.origin` (jsdom/Node fetch safe);
 * - sends session credentials (`credentials: 'include'`) and JSON headers;
 * - forwards `AbortSignal` (stale autocomplete requests are aborted by TanStack Query);
 * - parses JSON defensively, maps non-2xx error envelopes to `ApiError`, and
 *   unwraps `{ data, meta }` success envelopes while keeping raw payloads unchanged.
 * No secrets, tokens or response bodies are logged.
 */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const url = resolveRequestUrl(path, options.query);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.headers ?? {}),
  };
  const hasBody = options.body !== undefined;
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body: hasBody ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiError(0, [
      { code: 'NETWORK_ERROR', message: 'Could not reach the BeWelcome API. Check your connection and try again.' },
    ]);
  }

  const text = await response.text();
  let payload: unknown;
  if (text.length > 0) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = undefined;
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, normalizeErrorEnvelope(payload, response.status));
  }

  // Keep the parsed payload (including `meta`) intact; endpoint helpers unwrap
  // `{ data, meta }` envelopes and use `meta` for pagination fallback.
  return payload as T;
}

function locationsFromPayload(payload: LocationSuggestionList | ApiEnvelope<LocationSuggestionList>): LocationSuggestion[] {
  const data = unwrapData<LocationSuggestionList>(payload);
  return Array.isArray(data?.locations) ? data.locations : [];
}

/** GET /api/v1/health */
export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const payload = await apiRequest<HealthResponse | ApiEnvelope<HealthResponse>>('/health', { signal });
  return unwrapData<HealthResponse>(payload);
}

/** GET /api/v1/search/locations/places?term= (max 25 prefix suggestions). */
export async function searchLocationsPlaces(term: string, signal?: AbortSignal): Promise<LocationSuggestion[]> {
  const payload = await apiRequest<LocationSuggestionList | ApiEnvelope<LocationSuggestionList>>(
    '/search/locations/places',
    { query: { term }, signal },
  );
  return locationsFromPayload(payload);
}

/** GET /api/v1/search/locations/places/exact?term= (max 100 exact suggestions). */
export async function searchLocationsPlacesExact(
  term: string,
  signal?: AbortSignal,
): Promise<LocationSuggestion[]> {
  const payload = await apiRequest<LocationSuggestionList | ApiEnvelope<LocationSuggestionList>>(
    '/search/locations/places/exact',
    { query: { term }, signal },
  );
  return locationsFromPayload(payload);
}

/**
 * Normalize a member search response: raw `SearchResultsPage` or `{ data, meta }`.
 * Pagination falls back to envelope `meta` (`page`, `per_page`, `total`,
 * `total_pages`) when the payload omits `pagination`.
 */
export function normalizeSearchResultsPage(
  payload: SearchResultsPage | ApiEnvelope<SearchResultsPage>,
): SearchResultsPage {
  const envelopeMeta =
    payload !== null && typeof payload === 'object' && 'data' in payload
      ? (payload as ApiEnvelope<SearchResultsPage>).meta
      : undefined;
  const rawData = unwrapData<SearchResultsPage>(payload);
  const data: Partial<SearchResultsPage> = rawData !== null && typeof rawData === 'object' ? rawData : {};
  const items = Array.isArray(data.items) ? data.items : [];
  const rawPagination = data.pagination;
  const page = Number(rawPagination?.page ?? envelopeMeta?.page ?? 1);
  const perPage = Number(rawPagination?.per_page ?? envelopeMeta?.per_page ?? (items.length > 0 ? items.length : 20));
  const total = Number(rawPagination?.total ?? envelopeMeta?.total ?? items.length);
  const totalPages = Number(
    rawPagination?.total_pages ?? envelopeMeta?.total_pages ?? Math.max(1, Math.ceil(total / Math.max(1, perPage))),
  );
  const pagination: PaginationMeta = {
    page: Number.isFinite(page) && page >= 1 ? page : 1,
    per_page: Number.isFinite(perPage) && perPage >= 1 ? perPage : 20,
    total: Number.isFinite(total) && total >= 0 ? total : items.length,
    total_pages: Number.isFinite(totalPages) && totalPages >= 0 ? totalPages : 1,
  };
  return { ...data, items, pagination };
}

/** GET /api/v1/search/members (EP-171) with canonical flat snake_case filters. */
export async function searchMembers(
  query: MemberSearchQuery = {},
  signal?: AbortSignal,
): Promise<SearchResultsPage> {
  const payload = await apiRequest<SearchResultsPage | ApiEnvelope<SearchResultsPage>>('/search/members', {
    query,
    signal,
  });
  return normalizeSearchResultsPage(payload);
}

function suggestionsFromPayload(
  payload: MemberSuggestionList | ApiEnvelope<MemberSuggestionList>,
): MemberSuggestion[] {
  const data = unwrapData<MemberSuggestionList>(payload);
  return Array.isArray(data?.items) ? data.items : [];
}

/** GET /api/v1/search/suggestions/members (EP-182; session_or_bearer). */
export async function suggestMembers(
  term: string,
  mode: 'contains' | 'starts_with' = 'contains',
  signal?: AbortSignal,
): Promise<MemberSuggestion[]> {
  const payload = await apiRequest<MemberSuggestionList | ApiEnvelope<MemberSuggestionList>>(
    '/search/suggestions/members',
    { query: { term, mode }, signal },
  );
  return suggestionsFromPayload(payload);
}

/** POST /api/v1/search/quicksearch (EP-178 compatibility, public). */
export async function quicksearchMembers(
  term: string,
  signal?: AbortSignal,
): Promise<MemberSuggestion[]> {
  const payload = await apiRequest<MemberSuggestionList | ApiEnvelope<MemberSuggestionList>>(
    '/search/quicksearch',
    { method: 'POST', body: { username: term }, signal },
  );
  return suggestionsFromPayload(payload);
}

/** GET /api/v1/search/members/{username}/preview (EP-177; session_or_bearer). */
export async function getMemberPreview(
  username: string,
  options: MemberPreviewContext = {},
  signal?: AbortSignal,
): Promise<MemberPreview> {
  const query: QueryParams = {};
  if (options.embed !== undefined) query.embed = options.embed;
  if (options.leg !== undefined) query.leg = options.leg;
  if (options.back !== undefined) query.back = options.back;
  if (options.from !== undefined) query.from = options.from;
  if (options.in !== undefined) query.in = options.in;
  const payload = await apiRequest<MemberPreview | ApiEnvelope<MemberPreview>>(
    `/search/members/${encodeURIComponent(username)}/preview`,
    { query, signal },
  );
  return unwrapData<MemberPreview>(payload);
}

/** GET /api/v1/search/wiki (EP-183; session_or_bearer). */
export async function searchWiki(q: string, signal?: AbortSignal): Promise<WikiSearchPage> {
  const payload = await apiRequest<WikiSearchPage | ApiEnvelope<WikiSearchPage>>('/search/wiki', {
    query: { q },
    signal,
  });
  const data = unwrapData<WikiSearchPage | undefined>(payload);
  return {
    query: typeof data?.query === 'string' ? data.query : q,
    items: Array.isArray(data?.items) ? data.items : [],
    exact: Boolean(data?.exact),
    create_url: typeof data?.create_url === 'string' ? data.create_url : null,
  };
}

/** GET /api/v1/search/wiki/suggest (ADD-WIKI-SUGGEST; session_or_bearer). */
export async function suggestWiki(q: string, signal?: AbortSignal): Promise<WikiSearchSuggest> {
  const payload = await apiRequest<WikiSearchSuggest | ApiEnvelope<WikiSearchSuggest>>(
    '/search/wiki/suggest',
    { query: { q }, signal },
  );
  const data = unwrapData<WikiSearchSuggest | undefined>(payload);
  return {
    results: Array.isArray(data?.results) ? data.results : [],
    create: typeof data?.create === 'string' ? data.create : null,
  };
}

/*
 * Authentication endpoints (M8 foundation; aligned with backend/src/routes/auth.ts).
 *
 * Contract:
 * - GET  /api/v1/auth/me                 -> { data: AuthSession } or 401 (EP-059)
 * - GET  /api/v1/auth/csrf               -> { data: CsrfResponse }; requires auth (EP-056)
 * - POST /api/v1/auth/login              LoginRequest -> AuthSession with fresh csrf_token (EP-057)
 * - POST /api/v1/auth/logout             session/bearer + X-CSRF-Token for cookie auth (EP-058)
 * - POST /api/v1/auth/signup             SignupRequest -> MemberSession; auto-login (EP-065)
 * - POST /api/v1/auth/password/forgot    PasswordForgotRequest -> generic EmptyObject (EP-061)
 * - POST /api/v1/auth/password/reset/{username}/{token}
 *                                        PasswordResetRequest -> EmptyObject (EP-062)
 *
 * Public auth mutations (login/signup/forgot/reset) are CSRF-exempt and must
 * not fetch /auth/csrf anonymously (that endpoint requires a session). All
 * requests use apiRequest with credentials: 'include'; non-2xx envelopes map
 * to ApiError (401/403/422/network).
 */

let cachedCsrfToken: string | null = null;

/** Clear the in-memory CSRF token (logout, 401/session expiry, password reset). */
export function clearCsrfToken(): void {
  cachedCsrfToken = null;
}

function storeCsrfToken(token: unknown): void {
  cachedCsrfToken = typeof token === 'string' && token.length > 0 ? token : null;
}

function normalizeAuthSession(raw: unknown): AuthSession {
  if (raw === null || typeof raw !== 'object') {
    return { authenticated: false, member: null, roles: [] };
  }
  const session = raw as AuthSession;
  const member = session.member && typeof session.member === 'object' ? session.member : null;
  const authenticated =
    typeof session.authenticated === 'boolean' ? session.authenticated : member !== null;
  return {
    ...session,
    authenticated,
    member: authenticated ? member : null,
    roles: Array.isArray(session.roles) ? session.roles : [],
  };
}

function csrfHeader(token: string): Record<string, string> {
  return { 'X-CSRF-Token': token };
}

/**
 * GET /api/v1/auth/csrf: rotate and return a session-bound CSRF token, cached
 * in memory only (never localStorage).
 */
export async function getCsrfToken(signal?: AbortSignal): Promise<string> {
  const payload = await apiRequest<{ csrf_token?: string } | ApiEnvelope<{ csrf_token?: string }>>(
    '/auth/csrf',
    { signal },
  );
  const data = unwrapData<{ csrf_token?: string } | undefined>(payload);
  const token = data?.csrf_token;
  if (typeof token !== 'string' || token.length === 0) {
    throw new ApiError(0, [
      { code: 'CSRF_TOKEN_MISSING', message: 'Could not obtain a security token. Please try again.' },
    ]);
  }
  cachedCsrfToken = token;
  return token;
}

async function ensureCsrfToken(signal?: AbortSignal): Promise<string> {
  if (cachedCsrfToken) return cachedCsrfToken;
  return getCsrfToken(signal);
}

/** GET /api/v1/auth/me: current session; 401/empty normalize to anonymous. */
export async function getCurrentSession(signal?: AbortSignal): Promise<AuthSession> {
  try {
    const payload = await apiRequest<AuthSession | ApiEnvelope<AuthSession>>('/auth/me', { signal });
    const data = unwrapData<AuthSession | undefined>(payload);
    const session = normalizeAuthSession(data);
    if (typeof session.csrf_token === 'string') storeCsrfToken(session.csrf_token);
    return session;
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      cachedCsrfToken = null;
      return { authenticated: false, member: null, roles: [] };
    }
    throw error;
  }
}

/** POST /api/v1/auth/login (public, CSRF-exempt); stores the returned CSRF token. */
export async function loginAccount(payload: LoginRequest, signal?: AbortSignal): Promise<AuthSession> {
  const response = await apiRequest<AuthSession | ApiEnvelope<AuthSession>>('/auth/login', {
    method: 'POST',
    body: {
      username: payload.username,
      password: payload.password,
      remember_me: payload.remember_me ?? false,
    },
    signal,
  });
  const data = unwrapData<AuthSession | undefined>(response);
  const session = normalizeAuthSession(data);
  if (typeof session.csrf_token === 'string') storeCsrfToken(session.csrf_token);
  return session;
}

/**
 * POST /api/v1/auth/logout: sends X-CSRF-Token for cookie auth; refreshes the
 * token once and retries on 403 CSRF_TOKEN_INVALID. Clears the CSRF cache.
 */
export async function logoutAccount(signal?: AbortSignal): Promise<void> {
  let token = await ensureCsrfToken(signal);
  try {
    try {
      await apiRequest<unknown>('/auth/logout', {
        method: 'POST',
        headers: csrfHeader(token),
        signal,
      });
    } catch (error) {
      if (isApiError(error) && error.status === 403 && error.code === 'CSRF_TOKEN_INVALID') {
        token = await getCsrfToken(signal);
        await apiRequest<unknown>('/auth/logout', {
          method: 'POST',
          headers: csrfHeader(token),
          signal,
        });
      } else {
        throw error;
      }
    }
    cachedCsrfToken = null;
  } catch (error) {
    if (isApiError(error) && (error.status === 401 || error.status === 403)) {
      cachedCsrfToken = null;
    }
    throw error;
  }
}

/** POST /api/v1/auth/signup (public, CSRF-exempt, auto-login); returns MemberSession. */
export async function signupAccount(payload: SignupRequest, signal?: AbortSignal): Promise<MemberSession> {
  const response = await apiRequest<MemberSession | ApiEnvelope<MemberSession>>('/auth/signup', {
    method: 'POST',
    body: payload,
    signal,
  });
  const data = unwrapData<MemberSession | undefined>(response);
  const result: MemberSession = data && typeof data === 'object' ? { ...data } : {};
  if (result.session !== undefined) {
    result.session = normalizeAuthSession(result.session);
    if (typeof result.session.csrf_token === 'string') storeCsrfToken(result.session.csrf_token);
  }
  return result;
}

/** POST /api/v1/auth/password/forgot (public, CSRF-exempt, generic success). */
export async function requestPasswordForgot(
  payload: PasswordForgotRequest,
  signal?: AbortSignal,
): Promise<void> {
  await apiRequest<unknown>('/auth/password/forgot', {
    method: 'POST',
    body: payload,
    signal,
  });
}

/** POST /api/v1/auth/password/reset/{username}/{token} (public, CSRF-exempt). */
export async function resetPassword(
  username: string,
  token: string,
  payload: PasswordResetRequest,
  signal?: AbortSignal,
): Promise<void> {
  await apiRequest<unknown>(
    `/auth/password/reset/${encodeURIComponent(username)}/${encodeURIComponent(token)}`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  );
  // Password reset revokes all sessions server-side; drop any stale CSRF cache.
  cachedCsrfToken = null;
}

/*
 * M10 member profile / account / preferences / social and public content
 * endpoints. Authenticated mutations send X-CSRF-Token for cookie auth and
 * retry once after refreshing the token on 403 CSRF_TOKEN_INVALID.
 */

async function csrfApiRequest<T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let token = await ensureCsrfToken(signal);
  try {
    try {
      return await apiRequest<T>(path, {
        method,
        body,
        headers: csrfHeader(token),
        signal,
      });
    } catch (error) {
      if (isApiError(error) && error.status === 403 && error.code === 'CSRF_TOKEN_INVALID') {
        token = await getCsrfToken(signal);
        return await apiRequest<T>(path, {
          method,
          body,
          headers: csrfHeader(token),
          signal,
        });
      }
      throw error;
    }
  } catch (error) {
    if (isApiError(error) && error.status === 401) cachedCsrfToken = null;
    throw error;
  }
}

function paginationFrom(
  dataPagination: Partial<PaginationMeta> | undefined,
  envelopeMeta: { page?: number; per_page?: number; total?: number; total_pages?: number } | undefined,
  fallbackTotal: number,
): PaginationMeta {
  const perPage = Number(dataPagination?.per_page ?? envelopeMeta?.per_page ?? 20);
  const page = Number(dataPagination?.page ?? envelopeMeta?.page ?? 1);
  const total = Number(dataPagination?.total ?? envelopeMeta?.total ?? fallbackTotal);
  const totalPages = Number(
    dataPagination?.total_pages ??
      envelopeMeta?.total_pages ??
      Math.max(1, Math.ceil(total / Math.max(1, perPage))),
  );
  return {
    page: Number.isFinite(page) && page >= 1 ? page : 1,
    per_page: Number.isFinite(perPage) && perPage >= 1 ? perPage : 20,
    total: Number.isFinite(total) && total >= 0 ? total : fallbackTotal,
    total_pages: Number.isFinite(totalPages) && totalPages >= 0 ? totalPages : 0,
  };
}

/** GET /api/v1/members/{username} */
export async function getMemberProfile(
  username: string,
  signal?: AbortSignal,
): Promise<MemberProfilePageData> {
  const payload = await apiRequest<MemberProfilePageData | ApiEnvelope<MemberProfilePageData>>(
    `/members/${encodeURIComponent(username)}`,
    { signal },
  );
  const data = unwrapData<MemberProfilePageData | undefined>(payload);
  if (!data || !data.member) {
    throw new ApiError(500, [{ code: 'INVALID_RESPONSE', message: 'The member profile could not be loaded.' }]);
  }
  return {
    member: data.member,
    page: data.page,
    permissions: Array.isArray(data.permissions) ? data.permissions : [],
  };
}

/** PATCH /api/v1/members/{username} */
export async function updateMemberProfile(
  username: string,
  payload: MemberProfileUpdate,
  signal?: AbortSignal,
): Promise<MemberProfile> {
  const response = await csrfApiRequest<MemberProfile | ApiEnvelope<MemberProfile>>(
    `/members/${encodeURIComponent(username)}`,
    'PATCH',
    payload,
    signal,
  );
  return unwrapData<MemberProfile>(response);
}

/** GET /api/v1/members/{username}/account (own account only) */
export async function getMemberAccount(
  username: string,
  signal?: AbortSignal,
): Promise<MemberAccount> {
  const response = await apiRequest<MemberAccount | ApiEnvelope<MemberAccount>>(
    `/members/${encodeURIComponent(username)}/account`,
    { signal },
  );
  return unwrapData<MemberAccount>(response);
}

/** PATCH /api/v1/members/{username}/account */
export async function updateMemberAccount(
  username: string,
  payload: AccountUpdatePayload,
  signal?: AbortSignal,
): Promise<MemberAccount> {
  const response = await csrfApiRequest<MemberAccount | ApiEnvelope<MemberAccount>>(
    `/members/${encodeURIComponent(username)}/account`,
    'PATCH',
    payload,
    signal,
  );
  return unwrapData<MemberAccount>(response);
}

/** PATCH /api/v1/members/{username}/password (current password required) */
export async function changeMemberPassword(
  username: string,
  payload: PasswordChangePayload,
  signal?: AbortSignal,
): Promise<void> {
  await csrfApiRequest<unknown>(
    `/members/${encodeURIComponent(username)}/password`,
    'PATCH',
    payload,
    signal,
  );
}

/** GET /api/v1/members/{username}/preferences */
export async function getMemberPreferences(
  username: string,
  signal?: AbortSignal,
): Promise<PreferencesResponse> {
  const response = await apiRequest<PreferencesResponse | ApiEnvelope<PreferencesResponse>>(
    `/members/${encodeURIComponent(username)}/preferences`,
    { signal },
  );
  const data = unwrapData<PreferencesResponse | undefined>(response);
  return {
    preferences: data?.preferences && typeof data.preferences === 'object' ? data.preferences : {},
    catalog: Array.isArray(data?.catalog) ? data.catalog : [],
  };
}

/** PATCH /api/v1/members/{username}/preferences */
export async function updateMemberPreferences(
  username: string,
  preferences: Record<string, string | null>,
  signal?: AbortSignal,
): Promise<PreferencesResponse> {
  const response = await csrfApiRequest<PreferencesResponse | ApiEnvelope<PreferencesResponse>>(
    `/members/${encodeURIComponent(username)}/preferences`,
    'PATCH',
    { preferences },
    signal,
  );
  const data = unwrapData<PreferencesResponse | undefined>(response);
  return {
    preferences: data?.preferences && typeof data.preferences === 'object' ? data.preferences : {},
    catalog: Array.isArray(data?.catalog) ? data.catalog : [],
  };
}

/** GET /api/v1/members/{username}/comments */
export async function listMemberComments(
  username: string,
  page = 1,
  perPage = 20,
  signal?: AbortSignal,
): Promise<MemberCommentsPage> {
  const response = await apiRequest<
    { items?: MemberComment[]; pagination?: Partial<PaginationMeta> } | ApiEnvelope<{ items?: MemberComment[]; pagination?: Partial<PaginationMeta> }>
  >(`/members/${encodeURIComponent(username)}/comments`, {
    query: { page, per_page: perPage },
    signal,
  });
  const data = unwrapData(response);
  const items = Array.isArray(data?.items) ? data.items : [];
  const envelopeMeta =
    response !== null && typeof response === 'object' && 'data' in response
      ? (response as ApiEnvelope<unknown>).meta
      : undefined;
  return {
    items,
    pagination: paginationFrom(data?.pagination, envelopeMeta, items.length),
  };
}

/** POST /api/v1/members/{username}/comments */
export async function createMemberComment(
  username: string,
  payload: CommentCreatePayload,
  signal?: AbortSignal,
): Promise<MemberComment> {
  const body: Record<string, unknown> = {
    quality: payload.quality ?? 'neutral',
    comment: payload.comment,
  };
  if (payload.relations) body.relations = payload.relations;
  if (payload.show_to_other_members !== undefined) {
    body.show_to_other_members = payload.show_to_other_members;
  }
  const response = await csrfApiRequest<MemberComment | ApiEnvelope<MemberComment>>(
    `/members/${encodeURIComponent(username)}/comments`,
    'POST',
    body,
    signal,
  );
  return unwrapData<MemberComment>(response);
}

/** PATCH /api/v1/members/{username}/comments/{commentId} */
export async function updateMemberComment(
  username: string,
  commentId: string,
  payload: Partial<CommentCreatePayload>,
  signal?: AbortSignal,
): Promise<MemberComment> {
  const response = await csrfApiRequest<MemberComment | ApiEnvelope<MemberComment>>(
    `/members/${encodeURIComponent(username)}/comments/${encodeURIComponent(commentId)}`,
    'PATCH',
    payload,
    signal,
  );
  return unwrapData<MemberComment>(response);
}

/** DELETE /api/v1/members/{username}/comments/{commentId} */
export async function deleteMemberComment(
  username: string,
  commentId: string,
  signal?: AbortSignal,
): Promise<void> {
  await csrfApiRequest<unknown>(
    `/members/${encodeURIComponent(username)}/comments/${encodeURIComponent(commentId)}`,
    'DELETE',
    undefined,
    signal,
  );
}

/** GET /api/v1/members/{username}/notes (private notes owned by the viewer) */
export async function listProfileNotes(
  username: string,
  options: {
    q?: string;
    category?: string;
    order?: 'newest' | 'oldest';
    page?: number;
    perPage?: number;
  } = {},
  signal?: AbortSignal,
): Promise<ProfileNotesPage> {
  const response = await apiRequest<
    { items?: ProfileNote[]; categories?: string[]; pagination?: Partial<PaginationMeta> } | ApiEnvelope<{ items?: ProfileNote[]; categories?: string[]; pagination?: Partial<PaginationMeta> }>
  >(`/members/${encodeURIComponent(username)}/notes`, {
    query: {
      q: options.q,
      category: options.category,
      order: options.order,
      page: options.page,
      per_page: options.perPage,
    },
    signal,
  });
  const data = unwrapData(response);
  const items = Array.isArray(data?.items) ? data.items : [];
  const envelopeMeta =
    response !== null && typeof response === 'object' && 'data' in response
      ? (response as ApiEnvelope<unknown>).meta
      : undefined;
  return {
    items,
    categories: Array.isArray(data?.categories) ? data.categories : [],
    pagination: paginationFrom(data?.pagination, envelopeMeta, items.length),
  };
}

/** POST /api/v1/members/{username}/notes */
export async function createProfileNote(
  username: string,
  payload: { category?: string | null; comment: string },
  signal?: AbortSignal,
): Promise<ProfileNote> {
  const response = await csrfApiRequest<ProfileNote | ApiEnvelope<ProfileNote>>(
    `/members/${encodeURIComponent(username)}/notes`,
    'POST',
    payload,
    signal,
  );
  return unwrapData<ProfileNote>(response);
}

/** PATCH /api/v1/members/{username}/notes/{noteId} */
export async function updateProfileNote(
  username: string,
  noteId: string,
  payload: { category?: string | null; comment?: string },
  signal?: AbortSignal,
): Promise<ProfileNote> {
  const response = await csrfApiRequest<ProfileNote | ApiEnvelope<ProfileNote>>(
    `/members/${encodeURIComponent(username)}/notes/${encodeURIComponent(noteId)}`,
    'PATCH',
    payload,
    signal,
  );
  return unwrapData<ProfileNote>(response);
}

/** DELETE /api/v1/members/{username}/notes/{noteId} */
export async function deleteProfileNote(
  username: string,
  noteId: string,
  signal?: AbortSignal,
): Promise<void> {
  await csrfApiRequest<unknown>(
    `/members/${encodeURIComponent(username)}/notes/${encodeURIComponent(noteId)}`,
    'DELETE',
    undefined,
    signal,
  );
}

/** GET /api/v1/members/{username}/friendships */
export async function listFriendships(
  username: string,
  page = 1,
  perPage = 20,
  signal?: AbortSignal,
): Promise<FriendshipsPage> {
  const response = await apiRequest<
    { items?: Friendship[]; pagination?: Partial<PaginationMeta> } | ApiEnvelope<{ items?: Friendship[]; pagination?: Partial<PaginationMeta> }>
  >(`/members/${encodeURIComponent(username)}/friendships`, {
    query: { page, per_page: perPage },
    signal,
  });
  const data = unwrapData(response);
  const items = Array.isArray(data?.items) ? data.items : [];
  const envelopeMeta =
    response !== null && typeof response === 'object' && 'data' in response
      ? (response as ApiEnvelope<unknown>).meta
      : undefined;
  return { items, pagination: paginationFrom(data?.pagination, envelopeMeta, items.length) };
}

/** POST /api/v1/members/{username}/friendships */
export async function createFriendship(
  username: string,
  signal?: AbortSignal,
): Promise<Friendship> {
  const response = await csrfApiRequest<Friendship | ApiEnvelope<Friendship>>(
    `/members/${encodeURIComponent(username)}/friendships`,
    'POST',
    {},
    signal,
  );
  return unwrapData<Friendship>(response);
}

/** PATCH /api/v1/members/{username}/friendships/{friendId} */
export async function updateFriendship(
  username: string,
  friendshipId: string,
  action: 'accept' | 'decline' | 'withdraw' | 'cancel',
  signal?: AbortSignal,
): Promise<void> {
  await csrfApiRequest<unknown>(
    `/members/${encodeURIComponent(username)}/friendships/${encodeURIComponent(friendshipId)}`,
    'PATCH',
    { action },
    signal,
  );
}

/** DELETE /api/v1/members/{username}/friendships/{friendId} */
export async function deleteFriendship(
  username: string,
  friendshipId: string,
  signal?: AbortSignal,
): Promise<void> {
  await csrfApiRequest<unknown>(
    `/members/${encodeURIComponent(username)}/friendships/${encodeURIComponent(friendshipId)}`,
    'DELETE',
    undefined,
    signal,
  );
}

/** GET /api/v1/members/{username}/visitors/{page} (self only) */
export async function listVisitors(
  username: string,
  page = 1,
  perPage = 20,
  signal?: AbortSignal,
): Promise<VisitorsPage> {
  const response = await apiRequest<
    { items?: VisitorsPage['items']; pagination?: Partial<PaginationMeta> } | ApiEnvelope<{ items?: VisitorsPage['items']; pagination?: Partial<PaginationMeta> }>
  >(`/members/${encodeURIComponent(username)}/visitors/${page}`, {
    query: { per_page: perPage },
    signal,
  });
  const data = unwrapData(response);
  const items = Array.isArray(data?.items) ? data.items : [];
  const envelopeMeta =
    response !== null && typeof response === 'object' && 'data' in response
      ? (response as ApiEnvelope<unknown>).meta
      : undefined;
  return { items, pagination: paginationFrom(data?.pagination, envelopeMeta, items.length) };
}

/** GET public static/legal page (e.g. /about, /privacy/en, /safety/tips). */
export async function getStaticPage(
  apiPath: string,
  signal?: AbortSignal,
): Promise<StaticPageResponse> {
  const response = await apiRequest<StaticPageResponse | ApiEnvelope<StaticPageResponse>>(apiPath, {
    signal,
  });
  const data = unwrapData<StaticPageResponse | undefined>(response);
  if (!data || !data.page) {
    throw new ApiError(500, [{ code: 'INVALID_RESPONSE', message: 'The page content could not be loaded.' }]);
  }
  return data;
}

/** GET /api/v1/faq/{category} */
export async function getFaqCategory(
  category: string,
  signal?: AbortSignal,
): Promise<FaqPageResponse> {
  const response = await apiRequest<FaqPageResponse | ApiEnvelope<FaqPageResponse>>(
    `/faq/${encodeURIComponent(category)}`,
    { signal },
  );
  return unwrapData<FaqPageResponse>(response);
}

/** GET /api/v1/community-news */
export async function listCommunityNews(
  page = 1,
  perPage = 20,
  signal?: AbortSignal,
): Promise<CommunityNewsList> {
  const response = await apiRequest<
    { items?: CommunityNews[]; pagination?: Partial<PaginationMeta> } | ApiEnvelope<{ items?: CommunityNews[]; pagination?: Partial<PaginationMeta> }>
  >('/community-news', { query: { page, per_page: perPage }, signal });
  const data = unwrapData(response);
  const items = Array.isArray(data?.items) ? data.items : [];
  const envelopeMeta =
    response !== null && typeof response === 'object' && 'data' in response
      ? (response as ApiEnvelope<unknown>).meta
      : undefined;
  return { items, pagination: paginationFrom(data?.pagination, envelopeMeta, items.length) };
}

/** GET /api/v1/community-news/{id} */
export async function getCommunityNews(
  id: string,
  signal?: AbortSignal,
): Promise<CommunityNewsDetail> {
  const response = await apiRequest<
    | {
        content?: { news?: CommunityNews };
        items?: CommunityNewsComment[];
      }
    | ApiEnvelope<{ content?: { news?: CommunityNews }; items?: CommunityNewsComment[] }>
  >(`/community-news/${encodeURIComponent(id)}`, { signal });
  const data = unwrapData(response);
  if (!data?.content?.news) {
    throw new ApiError(404, [{ code: 'NOT_FOUND', message: 'Community news article not found.' }]);
  }
  return {
    news: data.content.news,
    comments: Array.isArray(data.items) ? data.items : [],
  };
}

/** POST /api/v1/community-news/{id}/comments */
export async function postCommunityNewsComment(
  id: string,
  payload: CommunityNewsCommentPayload,
  signal?: AbortSignal,
): Promise<CommunityNewsComment> {
  const body: Record<string, unknown> = { text: payload.text };
  if (payload.title !== undefined && payload.title !== '') body.title = payload.title;
  if (payload.parent_id !== undefined && payload.parent_id !== null) {
    body.parent_id = payload.parent_id;
  }
  const response = await csrfApiRequest<CommunityNewsComment | ApiEnvelope<CommunityNewsComment>>(
    `/community-news/${encodeURIComponent(id)}/comments`,
    'POST',
    body,
    signal,
  );
  return unwrapData<CommunityNewsComment>(response);
}

import { http, HttpResponse } from 'msw';
import {
  ALICE,
  AUTHENTICATED_SESSION,
  BOB,
  LOCATION_SUGGESTIONS,
  TEST_CSRF_TOKEN,
  emptyResultsPage,
  resultsPage,
} from './fixtures';

/**
 * Per-test session overrides. The default `/auth/me` mirrors the real backend
 * for anonymous callers (401 UNAUTHORIZED); protected-screen tests opt into an
 * authenticated session with `authenticatedSessionHandler()`.
 */
export function authenticatedSessionHandler() {
  return http.get('*/api/v1/auth/me', () =>
    HttpResponse.json({ data: AUTHENTICATED_SESSION, meta: { request_id: 'test-auth-me' } }),
  );
}

export function unauthenticatedSessionHandler() {
  return http.get('*/api/v1/auth/me', () =>
    HttpResponse.json(
      { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
      { status: 401 },
    ),
  );
}

/** Authenticated CSRF endpoint response (GET /api/v1/auth/csrf requires a session). */
export function csrfTokenHandler() {
  return http.get('*/api/v1/auth/csrf', () =>
    HttpResponse.json({ data: { csrf_token: TEST_CSRF_TOKEN }, meta: { request_id: 'test-auth-csrf' } }),
  );
}

/**
 * Default MSW handlers. Paths use a leading wildcard so the same handlers work
 * in jsdom (relative `/api/v1/...` fetch) and any origin.
 *
 * These default handlers intentionally return RAW slice fixture shapes
 * (`{ locations }`, `SearchResultsPage`) to keep raw-shape tolerance covered.
 * The real backend returns `{ data, meta }` envelopes; envelope handling is
 * covered by the API-client unit tests and the page-level
 * "{ data, meta } envelope responses" integration test in
 * search-locations.test.tsx (per-test `server.use` overrides).
 *
 * Auth defaults mirror the OpenAPI contract: `/auth/me` returns the current
 * (anonymous) session and `/auth/csrf` returns a CSRF token, both enveloped.
 */
export const handlers = [
  http.get('*/api/v1/health', () => {
    return HttpResponse.json({ status: 'ok', version: '0.1.0' });
  }),

  http.get('*/api/v1/auth/me', () => {
    return HttpResponse.json(
      { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
      { status: 401 },
    );
  }),

  http.get('*/api/v1/auth/csrf', () => {
    return HttpResponse.json(
      { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
      { status: 401 },
    );
  }),

  http.get('*/api/v1/search/locations/places', ({ request }) => {
    const url = new URL(request.url);
    const term = (url.searchParams.get('term') ?? '').trim().toLowerCase();
    const locations = term
      ? LOCATION_SUGGESTIONS.filter(
          (location) =>
            location.name.toLowerCase().includes(term) ||
            (location.countryCode ?? '').toLowerCase() === term,
        ).slice(0, 25)
      : [];
    return HttpResponse.json({ locations });
  }),

  http.get('*/api/v1/search/locations/places/exact', ({ request }) => {
    const url = new URL(request.url);
    const term = (url.searchParams.get('term') ?? '').trim().toLowerCase();
    const locations = term
      ? LOCATION_SUGGESTIONS.filter((location) => location.name.toLowerCase().includes(term)).slice(0, 100)
      : [];
    return HttpResponse.json({ locations });
  }),

  http.get('*/api/v1/search/members', ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? '1');
    const perPage = Number(url.searchParams.get('items') ?? url.searchParams.get('per_page') ?? '20');
    const keywords = (url.searchParams.get('keywords') ?? '').trim().toLowerCase();

    if (keywords === 'nobody') {
      return HttpResponse.json(emptyResultsPage());
    }

    return HttpResponse.json(
      resultsPage({
        items: page >= 2 ? [BOB] : [ALICE],
        page,
        perPage,
        total: 45,
      }),
    );
  }),
];

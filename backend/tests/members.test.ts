import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  CANONICAL_LOCATION_QUERY,
  FIXED_NOW,
  FakeMemberSearchRepository,
  createClock,
  makeTestApp,
  sampleMember,
} from './helpers.js';

const SEARCH_URL = '/api/v1/search/members';

function withQuery(query: string): string {
  return query === '' ? SEARCH_URL : `${SEARCH_URL}?${query}`;
}

describe('GET /api/v1/search/members', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('returns SearchResultsPage in the standard envelope with flat pagination', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const member = sampleMember();
    memberSearchRepository.result = {
      items: [member],
      total: 41,
      page: 1,
    };
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toEqual({
      data: {
        query: expect.objectContaining({
          location: 'Berlin',
          location_geoname_id: '2950159',
          keywords: null,
          distance: 20,
          page: 1,
          items: 20,
          order: 6,
          direction: 2,
          accommodation_yes: true,
          accommodation_no: true,
          can_host: 1,
          last_active: 24,
        }),
        filters: expect.objectContaining({
          location: 'Berlin',
          keywords: null,
          distance: 20,
          accommodation_yes: true,
          accommodation_no: true,
          can_host: 1,
          last_active: 24,
        }),
        items: [member],
        pagination: { page: 1, per_page: 20, total: 41, total_pages: 3 },
      },
      meta: {
        request_id: expect.any(String),
        timestamp: '2026-12-20T12:00:00.000Z',
        page: 1,
        per_page: 20,
        total: 41,
        total_pages: 3,
      },
    });
    expect(JSON.stringify(body)).not.toContain('email');
    expect(JSON.stringify(body)).not.toContain('birthdate');
    expect(body.data.query).not.toHaveProperty('authenticated');
    expect(body.data.filters).not.toHaveProperty('authenticated');

    expect(memberSearchRepository.calls).toHaveLength(1);
    expect(memberSearchRepository.calls[0]).toMatchObject({
      authenticated: true,
      location: 'Berlin',
      locationFullname: 'Berlin, Germany',
      locationName: 'Berlin',
      locationGeonameId: 2950159,
      locationLatitude: 52.52437,
      locationLongitude: 13.41053,
      keywords: null,
      distance: 20,
      canHost: 1,
      lastActive: 24,
      order: 6,
      direction: 2,
      items: 20,
      page: 1,
      accommodationYes: true,
      accommodationNo: true,
      offersDinner: false,
      offersTour: false,
      accessible: false,
      hasProfilePicture: false,
      hasAboutMe: false,
      noSmoking: false,
      noAlcohol: false,
      noDrugs: false,
      hasComments: false,
      showMap: false,
      showOptions: true,
      locationAdminUnit: false,
      showOnMap: false,
      groups: [],
      languages: [],
      gender: [],
      minAge: null,
      maxAge: null,
    });
  });

  it('passes keyword, array, numeric, boolean and accommodation filters to the repository', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    memberSearchRepository.result = { items: [sampleMember()], total: 1, page: 2 };
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const query = [
      CANONICAL_LOCATION_QUERY,
      'keywords=%20%20yoga%20teacher%20%20',
      'distance=50',
      'groups=1&groups=2',
      'languages=en&languages=fr',
      'min_age=24',
      'max_age=40',
      'gender=male&gender=female',
      'can_host=5',
      'last_active=6',
      'order=8',
      'direction=1',
      'items=50',
      'page=2',
      'accommodation_yes=1',
      'accommodation_no=0',
      'offers_dinner=true',
      'offers_tour=1',
      'accessible=true',
      'has_profile_picture=true',
      'has_about_me=1',
      'no_smoking=true',
      'no_alcohol=true',
      'no_drugs=true',
      'has_comments=true',
      'location_admin_unit=false',
      'show_map=true',
      'show_options=false',
    ].join('&');

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(query),
    });

    expect(response.statusCode).toBe(200);
    expect(memberSearchRepository.calls).toHaveLength(1);
    expect(memberSearchRepository.calls[0]).toMatchObject({
      location: 'Berlin',
      keywords: 'yoga teacher',
      distance: 50,
      groups: [1, 2],
      languages: ['en', 'fr'],
      minAge: 24,
      maxAge: 40,
      gender: ['male', 'female'],
      canHost: 5,
      lastActive: 6,
      order: 8,
      direction: 1,
      items: 50,
      page: 2,
      accommodationYes: true,
      accommodationNo: false,
      offersDinner: true,
      offersTour: true,
      accessible: true,
      hasProfilePicture: true,
      hasAboutMe: true,
      noSmoking: true,
      noAlcohol: true,
      noDrugs: true,
      hasComments: true,
      showMap: true,
      showOptions: false,
    });
    expect(response.json().data.pagination).toEqual({
      page: 2,
      per_page: 50,
      total: 1,
      total_pages: 1,
    });
  });

  it('accepts comma-separated array values and lowercases language codes', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(
        `${CANONICAL_LOCATION_QUERY}&gender=male,female&groups=3,4&languages=EN,pt-BR`,
      ),
    });

    expect(response.statusCode).toBe(200);
    expect(memberSearchRepository.calls[0]).toMatchObject({
      gender: ['male', 'female'],
      groups: [3, 4],
      languages: ['en', 'pt-br'],
    });
  });

  it('accepts per_page as an alias of items, with items taking precedence when equal', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const aliasOnly = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&per_page=10`),
    });
    expect(aliasOnly.statusCode).toBe(200);
    expect(memberSearchRepository.calls[0]?.items).toBe(10);
    expect(aliasOnly.json().data.pagination.per_page).toBe(10);
    expect(aliasOnly.json().meta.per_page).toBe(10);

    const bothEqual = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&items=20&per_page=20`),
    });
    expect(bothEqual.statusCode).toBe(200);
    expect(memberSearchRepository.calls[1]?.items).toBe(20);
  });

  it('rejects conflicting items and per_page values', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&items=10&per_page=20`),
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().errors).toEqual([
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        field: 'per_page',
      }),
    ]);
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it.each([
    ['items', '7'],
    ['per_page', '15'],
    ['order', '99'],
    ['direction', '3'],
    ['can_host', '7'],
    ['last_active', '5'],
    ['distance', '30'],
    ['distance', '500'],
    ['page', '0'],
    ['page', '-1'],
    ['page', 'abc'],
    ['items', 'abc'],
    ['gender', 'unknown'],
    ['min_age', '19'],
    ['max_age', '121'],
    ['accommodation_yes', 'maybe'],
    ['location_latitude', '91'],
    ['location_longitude', '-181'],
    ['location_geoname_id', 'abc'],
    ['groups', '1,abc'],
    ['languages', 'x'],
  ])('rejects invalid %s=%s with a 422 field error', async (param, value) => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&${param}=${encodeURIComponent(value)}`),
    });

    expect(response.statusCode).toBe(422);
    const body = response.json();
    expect(body.errors.length).toBeGreaterThan(0);
    expect(body.errors[0]).toEqual(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        message: expect.any(String),
        field: expect.stringContaining(param),
      }),
    );
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it('rejects unknown and deferred legacy parameters with 422', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    for (const [key, value] of [
      ['foo', 'bar'],
      ['showOnMap', '1'],
      ['last_login', '6'],
      ['accommodation_anytime', '1'],
      ['offerdinner', '1'],
      ['profile_picture', '1'],
      ['about_me', '1'],
      ['ne_latitude', '60'],
      ['search[location]', 'Berlin'],
      ['authenticated', 'true'],
    ] as const) {
      const response = await app.inject({
        method: 'GET',
        headers: { cookie: ctx.sessionCookie },
        url: withQuery(`${CANONICAL_LOCATION_QUERY}&${encodeURIComponent(key)}=${value}`),
      });

      expect(response.statusCode, `param ${key}`).toBe(422);
      expect(response.json().errors).toEqual([
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          field: key,
          message: expect.any(String),
        }),
      ]);
    }
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it('requires at least one of accommodation_yes / accommodation_no', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(
        `${CANONICAL_LOCATION_QUERY}&accommodation_yes=false&accommodation_no=false`,
      ),
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().errors).toEqual([
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        field: 'accommodation_yes',
        details: expect.objectContaining({
          message_key: 'search.accommodation.invalid',
        }),
      }),
    ]);
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it('returns the full 422 envelope when the location picker is missing', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery('keywords=yoga'),
    });

    expect(response.statusCode).toBe(422);
    const body = response.json();
    const fields = body.errors.map((error: { field?: string }) => error.field).sort();
    expect(fields).toEqual([
      'location',
      'location_fullname',
      'location_geoname_id',
      'location_latitude',
      'location_longitude',
    ]);
    for (const error of body.errors) {
      expect(error).toEqual(
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          message: expect.any(String),
        }),
      );
      expect(error.details?.message_key).toMatch(/^search\.location\./);
    }
    expect(
      body.errors.find((error: { field?: string }) => error.field === 'location')
        .details.message_key,
    ).toBe('search.location.invalid');
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it('rejects a location without the full picker result', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery('location=Berlin'),
    });

    expect(response.statusCode).toBe(422);
    const fields = response
      .json()
      .errors.map((error: { field?: string }) => error.field)
      .sort();
    expect(fields).toEqual([
      'location_fullname',
      'location_geoname_id',
      'location_latitude',
      'location_longitude',
    ]);
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it('accepts show_on_map=1 with complete bounds and no location picker', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    memberSearchRepository.result = { items: [sampleMember()], total: 1, page: 1 };
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(
        'show_on_map=1&distance=-1&min_latitude=52.3&min_longitude=13.0&max_latitude=52.7&max_longitude=13.8&order=14&items=20',
      ),
    });

    expect(response.statusCode).toBe(200);
    expect(memberSearchRepository.calls[0]).toMatchObject({
      showOnMap: true,
      distance: -1,
      location: null,
      locationGeonameId: null,
      minLatitude: 52.3,
      minLongitude: 13.0,
      maxLatitude: 52.7,
      maxLongitude: 13.8,
      order: 14,
      page: 1,
    });
  });

  it('rejects show_on_map=1 without complete bounds', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery('show_on_map=true&min_latitude=52.3'),
    });

    expect(response.statusCode).toBe(422);
    const fields = response
      .json()
      .errors.map((error: { field?: string }) => error.field)
      .sort();
    expect(fields).toEqual(['max_latitude', 'max_longitude', 'min_longitude']);
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it('rejects inverted map bounds with 422', async () => {
    const ctx = makeTestApp();
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(
        'show_on_map=1&min_latitude=53&min_longitude=14&max_latitude=52&max_longitude=13',
      ),
    });

    expect(response.statusCode).toBe(422);
    const fields = response
      .json()
      .errors.map((error: { field?: string }) => error.field)
      .sort();
    expect(fields).toEqual(['max_latitude', 'max_longitude']);
  });

  it('rejects distance=-1 without show_on_map', async () => {
    const ctx = makeTestApp();
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&distance=-1`),
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().errors).toEqual([
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        field: 'distance',
        message: expect.any(String),
      }),
    ]);
  });

  it('rejects min_age greater than max_age', async () => {
    const ctx = makeTestApp();
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&min_age=40&max_age=30`),
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().errors).toEqual([
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        field: 'max_age',
      }),
    ]);
  });

  it('returns empty results with 200 and zero total_pages', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    memberSearchRepository.result = { items: [], total: 0, page: 1 };
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: {
        query: expect.any(Object),
        filters: expect.any(Object),
        items: [],
        pagination: { page: 1, per_page: 20, total: 0, total_pages: 0 },
      },
      meta: {
        request_id: expect.any(String),
        timestamp: '2026-12-20T12:00:00.000Z',
        page: 1,
        per_page: 20,
        total: 0,
        total_pages: 0,
      },
    });
  });

  it('uses the normalized page returned by the repository', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    memberSearchRepository.result = {
      items: [sampleMember({ member_id: '7', username: 'last' })],
      total: 45,
      page: 3,
    };
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&items=20&page=99`),
    });

    expect(response.statusCode).toBe(200);
    expect(memberSearchRepository.calls[0]?.page).toBe(99);
    expect(response.json().data.pagination).toEqual({
      page: 3,
      per_page: 20,
      total: 45,
      total_pages: 3,
    });
    expect(response.json().meta).toMatchObject({
      page: 3,
      per_page: 20,
      total: 45,
      total_pages: 3,
    });
  });

  it('returns a safe 500 envelope when the repository fails', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    memberSearchRepository.failWith = new Error(
      'ERROR: relation "bw.secret_table" does not exist; SELECT * FROM bw.members WHERE email = $1',
    );
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('SELECT');
    expect(response.body).not.toContain('secret_table');
    expect(response.body).not.toContain('email');
    expect(response.json()).toEqual({
      errors: [{ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' }],
    });
  });

  it('rejects unauthenticated requests with 401 UNAUTHORIZED and does not call the repository', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }],
    });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it.each([
    ['invalid session cookie', { cookie: 'bw_session=not-a-valid-session' }],
    ['invalid bearer token', { authorization: 'Bearer not-a-valid-token' }],
    ['malformed authorization header', { authorization: 'Basic abc' }],
    ['blank bearer token', { authorization: 'Bearer   ' }],
  ])('rejects %s with 401 and guest semantics are not used', async (_label, headers) => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers,
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().errors[0]).toMatchObject({ code: 'UNAUTHORIZED' });
    expect(memberSearchRepository.calls).toEqual([]);
  });

  it('accepts an opaque session token as Authorization: Bearer and passes authenticated=true', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    memberSearchRepository.result = { items: [sampleMember()], total: 1, page: 1 };
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const response = await app.inject({
      method: 'GET',
      headers: { authorization: `Bearer ${ctx.sessionToken}` },
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });

    expect(response.statusCode).toBe(200);
    expect(memberSearchRepository.calls).toHaveLength(1);
    expect(memberSearchRepository.calls[0]?.authenticated).toBe(true);
    expect(response.json().data.query).not.toHaveProperty('authenticated');
    expect(response.json().data.filters).not.toHaveProperty('authenticated');
  });

  it('passes authenticated=true for a cookie session and still rejects an authenticated query parameter', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const ctx = makeTestApp({ memberSearchRepository });
    app = ctx.app;

    const ok = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });
    expect(ok.statusCode).toBe(200);
    expect(memberSearchRepository.calls[0]?.authenticated).toBe(true);

    const rejected = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(`${CANONICAL_LOCATION_QUERY}&authenticated=false`),
    });
    expect(rejected.statusCode).toBe(422);
    expect(rejected.json().errors).toEqual([
      expect.objectContaining({ code: 'VALIDATION_FAILED', field: 'authenticated' }),
    ]);
    expect(memberSearchRepository.calls).toHaveLength(1);
  });

  it('rejects expired sessions with 401', async () => {
    const memberSearchRepository = new FakeMemberSearchRepository();
    const clock = createClock(FIXED_NOW);
    const ctx = makeTestApp({
      memberSearchRepository,
      now: clock.now,
    });
    app = ctx.app;
    clock.advance(604_801);

    const response = await app.inject({
      method: 'GET',
      headers: { cookie: ctx.sessionCookie },
      url: withQuery(CANONICAL_LOCATION_QUERY),
    });

    expect(response.statusCode).toBe(401);
    expect(memberSearchRepository.calls).toEqual([]);
  });
});

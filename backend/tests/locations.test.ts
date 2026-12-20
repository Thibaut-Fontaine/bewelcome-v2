import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeTestApp, sampleLocation, FakeLocationRepository } from './helpers.js';
import type { LocationSuggestion } from '../src/repositories/locationTypes.js';

describe('location suggestion endpoints', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  describe('GET /api/v1/search/locations/places', () => {
    it('returns LocationSuggestionList in the success envelope with limit 25', async () => {
      const locationRepository = new FakeLocationRepository();
      locationRepository.placesResult = [
        sampleLocation(),
        sampleLocation({
          id: '123',
          name: 'Berlin#Pennsylvania#United States',
          latitude: 39.918,
          longitude: -78.11,
          countryCode: null,
        }),
      ];
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places?term=Ber',
      });

      expect(response.statusCode).toBe(200);
      expect(locationRepository.placesCalls).toEqual([{ term: 'Ber', limit: 25 }]);
      expect(response.json()).toEqual({
        data: {
          locations: [
            {
              type: expect.any(String),
              isAdminUnit: false,
              id: '2950159',
              name: 'Berlin#Land Berlin#Germany',
              latitude: 52.52437,
              longitude: 13.41053,
              countryCode: 'DE',
            },
            {
              type: expect.any(String),
              isAdminUnit: false,
              id: '123',
              name: 'Berlin#Pennsylvania#United States',
              latitude: 39.918,
              longitude: -78.11,
              countryCode: null,
            },
          ],
        },
        meta: {
          request_id: expect.any(String),
          timestamp: '2026-12-20T12:00:00.000Z',
        },
      });
      expect(locationRepository.exactCalls).toEqual([]);
    });

    it('ignores trailing comma-separated segments after the first', async () => {
      const locationRepository = new FakeLocationRepository();
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places?term=Berlin,,',
      });

      expect(response.statusCode).toBe(200);
      expect(locationRepository.placesCalls).toEqual([{ term: 'Berlin', limit: 25 }]);
    });

    it('passes only the first comma-separated segment as the search term', async () => {
      const locationRepository = new FakeLocationRepository();
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/search/locations/places?term=${encodeURIComponent('Berlin, Land Berlin, Germany')}`,
      });

      expect(response.statusCode).toBe(200);
      expect(locationRepository.placesCalls).toEqual([{ term: 'Berlin', limit: 25 }]);
    });

    it.each(['', '?term=', '?term=%20%20', '?term=,,,', '?term=, ,'])(
      'returns an empty list for blank term (%s)',
      async (querySuffix) => {
        const locationRepository = new FakeLocationRepository();
        locationRepository.placesResult = [sampleLocation()];
        const ctx = makeTestApp({ locationRepository });
        app = ctx.app;
        const url =
          querySuffix === ''
            ? '/api/v1/search/locations/places'
            : `/api/v1/search/locations/places${querySuffix}`;

        const response = await app.inject({ method: 'GET', url });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({
          data: { locations: [] },
          meta: {
            request_id: expect.any(String),
            timestamp: '2026-12-20T12:00:00.000Z',
          },
        });
        expect(locationRepository.placesCalls).toEqual([]);
      },
    );

    it('rejects a term longer than 200 characters with 422', async () => {
      const locationRepository = new FakeLocationRepository();
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/search/locations/places?term=${'a'.repeat(201)}`,
      });

      expect(response.statusCode).toBe(422);
      const body = response.json();
      expect(body.errors).toEqual([
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          field: 'term',
          message: expect.any(String),
        }),
      ]);
      expect(locationRepository.placesCalls).toEqual([]);
    });

    it('rejects repeated term parameters with 422', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places?term=Ber&term=Lin',
      });

      expect(response.statusCode).toBe(422);
      expect(response.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'term',
      });
    });

    it('rejects unknown query parameters (removed legacy name=) with 422', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places?term=Ber&name=Ber',
      });

      expect(response.statusCode).toBe(422);
      expect(response.json().errors).toEqual([
        expect.objectContaining({
          code: 'VALIDATION_FAILED',
          field: 'name',
          message: expect.any(String),
        }),
      ]);
    });

    it('returns a safe 500 envelope when the repository fails', async () => {
      const locationRepository = new FakeLocationRepository();
      const locationRepositoryError = new Error(
        'SELECT secret_column FROM bw.locations -- password=hunter2',
      );
      locationRepository.failWith = locationRepositoryError;
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places?term=Ber',
      });

      expect(response.statusCode).toBe(500);
      const raw = response.body;
      expect(raw).not.toContain('SELECT');
      expect(raw).not.toContain('secret_column');
      expect(raw).not.toContain('hunter2');
      expect(response.json()).toEqual({
        errors: [{ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' }],
      });
    });
  });

  describe('GET /api/v1/search/locations/places/exact', () => {
    it('returns exact place suggestions with limit 100', async () => {
      const locationRepository = new FakeLocationRepository();
      const exact: LocationSuggestion = sampleLocation({ type: 'search.place.exact' });
      locationRepository.exactResult = [exact];
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places/exact?term=Berlin',
      });

      expect(response.statusCode).toBe(200);
      expect(locationRepository.exactCalls).toEqual([{ term: 'Berlin', limit: 100 }]);
      expect(locationRepository.placesCalls).toEqual([]);
      expect(response.json()).toEqual({
        data: { locations: [exact] },
        meta: {
          request_id: expect.any(String),
          timestamp: '2026-12-20T12:00:00.000Z',
        },
      });
    });

    it('returns an empty list without querying for a blank term', async () => {
      const locationRepository = new FakeLocationRepository();
      locationRepository.exactResult = [sampleLocation()];
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places/exact?term=',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data).toEqual({ locations: [] });
      expect(locationRepository.exactCalls).toEqual([]);
    });

    it('rejects unknown query parameters with 422', async () => {
      const ctx = makeTestApp();
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places/exact?term=Berlin&q=Berlin',
      });

      expect(response.statusCode).toBe(422);
      expect(response.json().errors[0]).toMatchObject({
        code: 'VALIDATION_FAILED',
        field: 'q',
      });
    });

    it('returns a safe 500 envelope when the repository fails', async () => {
      const locationRepository = new FakeLocationRepository();
      locationRepository.failWith = new Error('connection string postgres://user:secret@db');
      const ctx = makeTestApp({ locationRepository });
      app = ctx.app;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/search/locations/places/exact?term=Berlin',
      });

      expect(response.statusCode).toBe(500);
      expect(response.body).not.toContain('secret');
      expect(response.json()).toEqual({
        errors: [{ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' }],
      });
    });
  });
});

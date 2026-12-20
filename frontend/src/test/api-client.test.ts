import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import {
  ApiError,
  getHealth,
  isApiError,
  searchLocationsPlaces,
  searchLocationsPlacesExact,
  searchMembers,
} from '../api/client';
import { ALICE, PARIS } from './fixtures';

describe('API client', () => {
  it('fetches place suggestions with the term query parameter and unwraps the locations list', async () => {
    const requested: URL[] = [];
    server.use(
      http.get('*/api/v1/search/locations/places', ({ request }) => {
        const url = new URL(request.url);
        requested.push(url);
        return HttpResponse.json({ locations: [PARIS] });
      }),
    );

    const locations = await searchLocationsPlaces('Par');

    expect(locations).toEqual([PARIS]);
    expect(requested).toHaveLength(1);
    expect(requested[0]?.searchParams.get('term')).toBe('Par');
  });

  it('unwraps { data, meta } success envelopes for place suggestions', async () => {
    server.use(
      http.get('*/api/v1/search/locations/places/exact', () =>
        HttpResponse.json({ data: { locations: [PARIS] }, meta: { request_id: 'test' } }),
      ),
    );

    await expect(searchLocationsPlacesExact('Paris')).resolves.toEqual([PARIS]);
  });

  it('calls GET /health and unwraps the health payload', async () => {
    server.use(
      http.get('*/api/v1/health', () =>
        HttpResponse.json({ data: { status: 'ok', version: '0.1.0' }, meta: {} }),
      ),
    );

    await expect(getHealth()).resolves.toEqual({ status: 'ok', version: '0.1.0' });
  });

  it('serializes member search query params and returns the canonical SearchResultsPage', async () => {
    const requested: URL[] = [];
    server.use(
      http.get('*/api/v1/search/members', ({ request }) => {
        const url = new URL(request.url);
        requested.push(url);
        return HttpResponse.json({
          items: [ALICE],
          pagination: { page: 1, per_page: 10, total: 1, total_pages: 1 },
        });
      }),
    );

    const result = await searchMembers({
      location: 'Paris, Île-de-France, France',
      location_geoname_id: '2988507',
      location_latitude: 48.8566,
      location_longitude: 2.3522,
      keywords: 'vegan',
      distance: 20,
      accommodation_yes: true,
      accommodation_no: false,
      page: 2,
      items: 10,
    });

    expect(result.items).toEqual([ALICE]);
    expect(result.pagination).toEqual({ page: 1, per_page: 10, total: 1, total_pages: 1 });

    const params = requested[0]?.searchParams;
    expect(params?.get('location')).toBe('Paris, Île-de-France, France');
    expect(params?.get('keywords')).toBe('vegan');
    expect(params?.get('distance')).toBe('20');
    expect(params?.get('accommodation_yes')).toBe('true');
    expect(params?.get('accommodation_no')).toBe('false');
    expect(params?.get('page')).toBe('2');
    expect(params?.get('items')).toBe('10');
  });

  it('normalizes an enveloped search response and falls back to meta pagination', async () => {
    server.use(
      http.get('*/api/v1/search/members', () =>
        HttpResponse.json({
          data: { items: [ALICE] },
          meta: { page: 2, per_page: 5, total: 6, total_pages: 2 },
        }),
      ),
    );

    const result = await searchMembers({
      location: 'Paris',
      location_geoname_id: '2988507',
      location_latitude: 48.8566,
      location_longitude: 2.3522,
      page: 2,
      items: 5,
    });

    expect(result.items).toHaveLength(1);
    expect(result.pagination).toEqual({ page: 2, per_page: 5, total: 6, total_pages: 2 });
  });

  it('throws ApiError with field errors for a 422 envelope', async () => {
    server.use(
      http.get('*/api/v1/search/members', () =>
        HttpResponse.json(
          {
            errors: [
              { code: 'VALIDATION_ERROR', message: 'Invalid location.', field: 'location' },
              { code: 'VALIDATION_ERROR', message: 'At least one accommodation option is required.', field: 'accommodation_yes' },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    let caught: unknown;
    try {
      await searchMembers({ location: 'Nowhere' });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(isApiError(caught)).toBe(true);
    if (isApiError(caught)) {
      expect(caught.status).toBe(422);
      expect(caught.code).toBe('VALIDATION_ERROR');
      expect(caught.message).toBe('Invalid location.');
      expect(caught.fieldErrors).toHaveLength(2);
      expect(caught.fieldErrors[0]?.field).toBe('location');
      expect(caught.fieldError('accommodation_yes')?.message).toMatch(/accommodation/i);
    }
  });

  it('throws ApiError for 500 responses', async () => {
    server.use(
      http.get('*/api/v1/search/members', () =>
        HttpResponse.json(
          { errors: [{ code: 'INTERNAL_ERROR', message: 'Database unavailable.' }] },
          { status: 500 },
        ),
      ),
    );

    await expect(searchMembers({ location: 'Paris' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      code: 'INTERNAL_ERROR',
    });
  });
});

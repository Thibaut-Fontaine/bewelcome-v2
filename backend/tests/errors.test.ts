import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeTestApp } from './helpers.js';

describe('error handling', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('returns the M5 error envelope for malformed JSON bodies with status 400', async () => {
    const ctx = makeTestApp();
    app = ctx.app;
    app.post('/__test/echo', async () => ({ ok: true }));

    const response = await app.inject({
      method: 'POST',
      url: '/__test/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{"broken": ',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      errors: [
        {
          code: 'MALFORMED_JSON',
          message: 'Malformed JSON request body.',
        },
      ],
    });
    expect(response.body).not.toContain('FST_ERR');
    expect(response.body).not.toContain('stack');
  });

  it('does not expose internals in 404 responses', async () => {
    const ctx = makeTestApp();
    app = ctx.app;

    const response = await app.inject({ method: 'GET', url: '/api/v1/unknown' });

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('Cannot GET');
    expect(response.json()).toEqual({
      errors: [{ code: 'NOT_FOUND', message: 'Route not found.' }],
    });
  });

  it('handles non-GET requests on known search paths consistently', async () => {
    const ctx = makeTestApp();
    app = ctx.app;

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/search/members',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json().errors[0]).toMatchObject({ code: 'NOT_FOUND' });
  });
});

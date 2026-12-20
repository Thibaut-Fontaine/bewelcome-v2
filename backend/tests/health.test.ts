import { afterEach, describe, expect, it } from 'vitest';
import { makeTestApp } from './helpers.js';
import type { FastifyInstance } from 'fastify';

describe('GET /api/v1/health', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('returns the public liveness envelope without touching repositories', async () => {
    const ctx = makeTestApp();
    app = ctx.app;

    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.json()).toEqual({
      data: { status: 'ok' },
      meta: {
        request_id: expect.any(String),
        timestamp: '2026-12-20T12:00:00.000Z',
      },
    });
  });

  it('returns a safe 404 error envelope for unknown routes', async () => {
    const ctx = makeTestApp();
    app = ctx.app;

    const response = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      errors: [{ code: 'NOT_FOUND', message: expect.any(String) }],
    });
  });
});

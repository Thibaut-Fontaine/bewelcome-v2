import type { FastifyInstance } from 'fastify';
import { buildMeta } from '../http/envelope.js';

export interface HealthRouteDeps {
  now?: () => Date;
}

export function registerHealthRoutes(
  app: FastifyInstance,
  deps: HealthRouteDeps,
): void {
  app.get('/api/v1/health', async (request, reply) => {
    const now = deps.now ? deps.now() : new Date();
    return reply.code(200).send({
      data: { status: 'ok' },
      meta: buildMeta(request.id, now),
    });
  });
}

import type { FastifyInstance } from 'fastify';
import { buildMeta } from '../http/envelope.js';
import { errorEnvelope } from '../http/errors.js';
import {
  LOCATION_PLACE_EXACT_LIMIT,
  LOCATION_PLACE_PREFIX_LIMIT,
  primaryLocationTerm,
} from '../repositories/locationSql.js';
import type { LocationRepository } from '../repositories/locationTypes.js';
import { parseLocationTermQuery } from '../validation/searchQuery.js';

export interface LocationRouteDeps {
  locationRepository: LocationRepository;
  now?: () => Date;
}

export function registerLocationRoutes(
  app: FastifyInstance,
  deps: LocationRouteDeps,
): void {
  const currentTime = (): Date => (deps.now ? deps.now() : new Date());

  app.get('/api/v1/search/locations/places', async (request, reply) => {
    const parsed = parseLocationTermQuery(request.query);
    if (!parsed.ok) {
      return reply.code(422).send(errorEnvelope(...parsed.errors));
    }

    // Legacy behavior: an empty term returns an empty list, without a DB query.
    const primary = primaryLocationTerm(parsed.value.term);
    const locations =
      primary === ''
        ? []
        : await deps.locationRepository.searchPlaces(
            primary,
            LOCATION_PLACE_PREFIX_LIMIT,
          );

    return reply.code(200).send({
      data: { locations },
      meta: buildMeta(request.id, currentTime()),
    });
  });

  app.get('/api/v1/search/locations/places/exact', async (request, reply) => {
    const parsed = parseLocationTermQuery(request.query);
    if (!parsed.ok) {
      return reply.code(422).send(errorEnvelope(...parsed.errors));
    }

    const primary = primaryLocationTerm(parsed.value.term);
    const locations =
      primary === ''
        ? []
        : await deps.locationRepository.searchPlacesExact(
            primary,
            LOCATION_PLACE_EXACT_LIMIT,
          );

    return reply.code(200).send({
      data: { locations },
      meta: buildMeta(request.id, currentTime()),
    });
  });
}

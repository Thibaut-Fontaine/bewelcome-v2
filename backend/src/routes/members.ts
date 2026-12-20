import type { FastifyInstance } from 'fastify';
import type { AuthConfig } from '../auth/authConfig.js';
import { requireAuth } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { buildListMeta, buildMeta } from '../http/envelope.js';
import { errorEnvelope } from '../http/errors.js';
import type {
  MemberSearchQuery,
  MemberSearchRepository,
} from '../repositories/memberTypes.js';
import { parseMemberSearchQuery } from '../validation/searchQuery.js';

export interface MemberRouteDeps {
  memberSearchRepository: MemberSearchRepository;
  authService: AuthService;
  authConfig: AuthConfig;
  now?: () => Date;
}

function serializeQuery(query: MemberSearchQuery, page: number) {
  return {
    location: query.location,
    keywords: query.keywords,
    distance: query.distance,
    groups: query.groups.map((id) => String(id)),
    languages: [...query.languages],
    min_age: query.minAge,
    max_age: query.maxAge,
    gender: [...query.gender],
    can_host: query.canHost,
    last_active: query.lastActive,
    order: query.order,
    direction: query.direction,
    items: query.items,
    page,
    accommodation_yes: query.accommodationYes,
    accommodation_no: query.accommodationNo,
    offers_dinner: query.offersDinner,
    offers_tour: query.offersTour,
    accessible: query.accessible,
    has_profile_picture: query.hasProfilePicture,
    has_about_me: query.hasAboutMe,
    no_smoking: query.noSmoking,
    no_alcohol: query.noAlcohol,
    no_drugs: query.noDrugs,
    has_comments: query.hasComments,
    show_map: query.showMap,
    show_options: query.showOptions,
    location_fullname: query.locationFullname,
    location_name: query.locationName,
    location_geoname_id:
      query.locationGeonameId === null ? null : String(query.locationGeonameId),
    location_latitude: query.locationLatitude,
    location_longitude: query.locationLongitude,
    location_admin_unit: query.locationAdminUnit,
    show_on_map: query.showOnMap,
    min_latitude: query.minLatitude,
    min_longitude: query.minLongitude,
    max_latitude: query.maxLatitude,
    max_longitude: query.maxLongitude,
  };
}

function serializeFilters(query: MemberSearchQuery) {
  return {
    location: query.location,
    keywords: query.keywords,
    distance: query.distance,
    groups: query.groups.map((id) => String(id)),
    languages: [...query.languages],
    min_age: query.minAge,
    max_age: query.maxAge,
    gender: [...query.gender],
    can_host: query.canHost,
    last_active: query.lastActive,
    accommodation_yes: query.accommodationYes,
    accommodation_no: query.accommodationNo,
    offers_dinner: query.offersDinner,
    offers_tour: query.offersTour,
    accessible: query.accessible,
    has_profile_picture: query.hasProfilePicture,
    has_about_me: query.hasAboutMe,
    no_smoking: query.noSmoking,
    no_alcohol: query.noAlcohol,
    no_drugs: query.noDrugs,
    has_comments: query.hasComments,
    location_fullname: query.locationFullname,
    location_name: query.locationName,
    location_geoname_id:
      query.locationGeonameId === null ? null : String(query.locationGeonameId),
    location_latitude: query.locationLatitude,
    location_longitude: query.locationLongitude,
    location_admin_unit: query.locationAdminUnit,
    show_on_map: query.showOnMap,
    min_latitude: query.minLatitude,
    min_longitude: query.minLongitude,
    max_latitude: query.maxLatitude,
    max_longitude: query.maxLongitude,
  };
}

export function registerMemberRoutes(
  app: FastifyInstance,
  deps: MemberRouteDeps,
): void {
  const currentTime = (): Date => (deps.now ? deps.now() : new Date());

  // Auth policy (search-api.md §2; SG-004 recommended/legacy web fallback):
  // GET /api/v1/search/members is session_or_bearer. requireAuth accepts the
  // web session cookie OR an opaque Authorization: Bearer token; guest/anonymous
  // requests are rejected with 401 UNAUTHORIZED. The viewer context
  // (`authenticated`) is set server-side from the resolved session and is never
  // accepted as a query parameter (strict validation rejects `authenticated`).
  const auth = requireAuth({
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  });

  app.get('/api/v1/search/members', { preHandler: auth }, async (request, reply) => {
    const parsed = parseMemberSearchQuery(request.query);
    if (!parsed.ok) {
      return reply.code(422).send(errorEnvelope(...parsed.errors));
    }

    const query = {
      ...parsed.value.query,
      authenticated: request.auth !== null,
    };
    const result = await deps.memberSearchRepository.search(query);
    const pagination = buildListMeta(result.page, query.items, result.total);

    return reply.code(200).send({
      data: {
        query: serializeQuery(query, result.page),
        filters: serializeFilters(query),
        items: result.items,
        pagination,
      },
      meta: buildMeta(request.id, currentTime(), pagination),
    });
  });
}

import type { FastifyInstance } from 'fastify';
import type { AuthConfig } from '../auth/authConfig.js';
import { requireAuth } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { buildListMeta, buildMeta } from '../http/envelope.js';
import { ERROR_CODES, errorEnvelope } from '../http/errors.js';
import type {
  MemberSuggestionRepository,
} from '../search/memberSuggestions.js';
import {
  buildMemberPreview,
  canViewMemberPreview,
  type MemberPreviewRepository,
} from '../search/memberPreview.js';
import {
  buildWikiHits,
  wikiCreateUrl,
  WIKI_FRONT_PAGE_TITLE,
  WIKI_SEARCH_LIMIT,
  WIKI_SUGGEST_LIMIT,
  type WikiSearchRepository,
} from '../search/wikiSearch.js';
import type { GroupSearchRepository } from '../search/groupsSearch.js';
import { isForumModerator, type ForumSearchRepository } from '../search/forumsSearch.js';
import type { ActivitySearchRepository } from '../search/activitiesSearch.js';
import type { InboxSearchRepository } from '../search/inboxSearch.js';
import {
  parseActivitySearchQuery,
  parseForumSearchQuery,
  parseGroupSearchQuery,
  parseInboxSearchQuery,
  parseMemberSuggestionQuery,
  parsePreviewQuery,
  parseQuicksearchBody,
  parseWikiQuery,
} from '../search/validation.js';

export interface SearchRouteDeps {
  authService: AuthService;
  authConfig: AuthConfig;
  now?: () => Date;
  memberSuggestionRepository: MemberSuggestionRepository;
  memberPreviewRepository: MemberPreviewRepository;
  wikiSearchRepository: WikiSearchRepository;
  groupSearchRepository: GroupSearchRepository;
  forumSearchRepository: ForumSearchRepository;
  activitySearchRepository: ActivitySearchRepository;
  inboxSearchRepository: InboxSearchRepository;
}

export function registerSearchRoutes(
  app: FastifyInstance,
  deps: SearchRouteDeps,
): void {
  const currentTime = (): Date => (deps.now ? deps.now() : new Date());
  const auth = requireAuth({
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  });

  // EP-182 canonical member autocomplete (session_or_bearer per search delta).
  app.get(
    '/api/v1/search/suggestions/members',
    { preHandler: auth },
    async (request, reply) => {
      const parsed = parseMemberSuggestionQuery(request.query);
      if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
      const { term, mode } = parsed.value;
      const limit = mode === 'contains' ? 10 : 20;
      const items =
        term === ''
          ? []
          : await deps.memberSuggestionRepository.suggest({ term, mode, limit });
      return reply.code(200).send({
        data: { items },
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // EP-178 compatibility quick member lookup. The search delta retires EP-178
  // in favour of EP-182 + location suggestions; this public compatibility
  // endpoint keeps the baseline public contract and returns the canonical
  // MemberSuggestionList shape (no invented fields).
  app.post('/api/v1/search/quicksearch', async (request, reply) => {
    const parsed = parseQuicksearchBody(request.body);
    if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
    const items = await deps.memberSuggestionRepository.suggest({
      term: parsed.value.term,
      mode: 'contains',
      limit: 10,
    });
    return reply.code(200).send({
      data: { items },
      meta: buildMeta(request.id, currentTime()),
    });
  });

  // EP-177 member preview (session_or_bearer + MemberVoter::MEMBER_VIEW).
  app.get(
    '/api/v1/search/members/:username/preview',
    { preHandler: auth },
    async (request, reply) => {
      const parsed = parsePreviewQuery(request.query);
      if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
      const params = request.params as { username?: unknown };
      const username = typeof params.username === 'string' ? params.username : '';
      if (username === '') {
        return reply.code(422).send(
          errorEnvelope({
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'Username is required.',
            field: 'username',
          }),
        );
      }
      const context = request.auth!;
      const preview = await deps.memberPreviewRepository.getPreview(
        username,
        context.member.id,
      );
      if (!preview) {
        return reply.code(404).send(
          errorEnvelope({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Member not found.',
          }),
        );
      }
      if (
        !canViewMemberPreview(
          { username: context.member.username, roles: context.roles },
          preview.member.username,
          preview.status,
        )
      ) {
        return reply.code(403).send(
          errorEnvelope({
            code: ERROR_CODES.FORBIDDEN,
            message: 'Insufficient permissions.',
          }),
        );
      }

      const options = parsed.value;
      let validatedLeg = null;
      if (options.embed && options.leg !== null) {
        validatedLeg = await deps.memberPreviewRepository.validateLeg(
          preview.member.username,
          options.leg,
        );
      }
      const data = buildMemberPreview(
        {
          username,
          viewerUsername: context.member.username,
          embed: options.embed,
          leg: options.leg,
          back: options.back,
          from: options.from,
          in: options.in,
        },
        preview,
        validatedLeg,
      );
      return reply.code(200).send({
        data,
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // EP-183 wiki search.
  app.get('/api/v1/search/wiki', { preHandler: auth }, async (request, reply) => {
    const parsed = parseWikiQuery(request.query);
    if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
    const q = parsed.value.q;
    const rows =
      q === '' ? [] : await deps.wikiSearchRepository.search(q, WIKI_SEARCH_LIMIT);
    const { items, exact } = buildWikiHits(rows, q);
    return reply.code(200).send({
      data: {
        query: q,
        items,
        exact,
        create_url: wikiCreateUrl(q, exact),
      },
      meta: buildMeta(request.id, currentTime()),
    });
  });

  // ADD-WIKI-SUGGEST wiki suggestions.
  app.get(
    '/api/v1/search/wiki/suggest',
    { preHandler: auth },
    async (request, reply) => {
      const parsed = parseWikiQuery(request.query);
      if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
      const q = parsed.value.q;
      const rows =
        q === '' ? [] : await deps.wikiSearchRepository.search(q, WIKI_SUGGEST_LIMIT);
      const { items, exact } = buildWikiHits(rows, q);
      const results = items.map((item) => ({
        ...item,
        title: item.title === '' ? WIKI_FRONT_PAGE_TITLE : item.title,
      }));
      return reply.code(200).send({
        data: { results, create: wikiCreateUrl(q, exact) },
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // EP-166 groups search.
  app.get('/api/v1/search/groups', { preHandler: auth }, async (request, reply) => {
    const parsed = parseGroupSearchQuery(request.query);
    if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
    const query = parsed.value;
    const result = await deps.groupSearchRepository.search(query);
    const pagination = buildListMeta(result.page, query.perPage, result.total);
    return reply.code(200).send({
      data: {
        filters: {
          name: query.name,
          category: query.category,
          location: query.location,
          locationName: query.locationName,
          order: query.order,
          page: result.page,
          archived: query.archived,
          distance: query.distance,
          per_page: query.perPage,
        },
        items: result.items,
        categories: result.categories,
        pagination,
      },
      meta: buildMeta(request.id, currentTime(), pagination),
    });
  });

  // EP-165 forums search.
  app.get('/api/v1/search/forums', { preHandler: auth }, async (request, reply) => {
    const parsed = parseForumSearchQuery(request.query);
    if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
    const context = request.auth!;
    const query = parsed.value;
    const result = await deps.forumSearchRepository.search({
      q: query.q,
      page: query.page,
      perPage: query.perPage,
      viewerId: context.member.id,
      isModerator: isForumModerator(context.roles),
    });
    const pagination = buildListMeta(result.page, query.perPage, result.total);
    return reply.code(200).send({
      data: {
        query: query.q,
        items: result.items,
        pagination,
      },
      meta: buildMeta(request.id, currentTime(), pagination),
    });
  });

  // EP-164 activities search.
  app.get('/api/v1/search/activities', { preHandler: auth }, async (request, reply) => {
    const parsed = parseActivitySearchQuery(request.query);
    if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
    const query = parsed.value;
    if (query.q === '') {
      const pagination = buildListMeta(1, query.perPage, 0);
      return reply.code(200).send({
        data: { query: '', items: [], pagination },
        meta: buildMeta(request.id, currentTime(), pagination),
      });
    }
    const result = await deps.activitySearchRepository.search({
      q: query.q,
      page: query.page,
      perPage: query.perPage,
    });
    const pagination = buildListMeta(result.page, query.perPage, result.total);
    return reply.code(200).send({
      data: { query: query.q, items: result.items, pagination },
      meta: buildMeta(request.id, currentTime(), pagination),
    });
  });

  // EP-167 inbox / member-specific search.
  app.get('/api/v1/search/inbox', { preHandler: auth }, async (request, reply) => {
    const parsed = parseInboxSearchQuery(request.query);
    if (!parsed.ok) return reply.code(422).send(errorEnvelope(...parsed.errors));
    const context = request.auth!;
    const query = parsed.value;
    const result = await deps.inboxSearchRepository.search({
      viewerId: context.member.id,
      q: query.q,
      folder: query.folder,
      page: query.page,
      perPage: query.perPage,
      initiator: query.initiator,
      unreadOnly: query.unreadOnly,
    });
    const pagination = buildListMeta(result.page, query.perPage, result.total);
    return reply.code(200).send({
      data: { query: query.q, items: result.items, pagination },
      meta: buildMeta(request.id, currentTime(), pagination),
    });
  });
}

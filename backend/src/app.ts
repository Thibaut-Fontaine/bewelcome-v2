import Fastify, {
  LogController,
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import type { AuthConfig } from './auth/authConfig.js';
import './auth/types.js';
import type { AuthService } from './auth/service.js';
import { ERROR_CODES, errorEnvelope } from './http/errors.js';
import {
  DEFAULT_SECURITY_CONFIG,
  registerSecurityHeaders,
  type SecurityConfig,
} from './http/security.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerLocationRoutes } from './routes/locations.js';
import { registerMemberRoutes } from './routes/members.js';
import { registerMemberProfileRoutes } from './routes/memberProfile.js';
import { registerMemberSocialRoutes } from './routes/memberSocial.js';
import { registerPublicContentRoutes } from './routes/publicContent.js';
import { registerSearchRoutes } from './routes/search.js';
import type { LocationRepository } from './repositories/locationTypes.js';
import type { MemberProfileRepository } from './repositories/memberProfileRepository.js';
import type { MemberSocialRepository } from './repositories/memberSocialRepository.js';
import type { PublicContentRepository } from './repositories/publicContentRepository.js';
import type { MemberSearchRepository } from './repositories/memberTypes.js';
import type { MemberSuggestionRepository } from './search/memberSuggestions.js';
import type { MemberPreviewRepository } from './search/memberPreview.js';
import type { WikiSearchRepository } from './search/wikiSearch.js';
import type { GroupSearchRepository } from './search/groupsSearch.js';
import type { ForumSearchRepository } from './search/forumsSearch.js';
import type { ActivitySearchRepository } from './search/activitiesSearch.js';
import type { InboxSearchRepository } from './search/inboxSearch.js';

export interface AppDependencies {
  locationRepository: LocationRepository;
  memberSearchRepository: MemberSearchRepository;
  memberSuggestionRepository?: MemberSuggestionRepository;
  memberPreviewRepository?: MemberPreviewRepository;
  wikiSearchRepository?: WikiSearchRepository;
  groupSearchRepository?: GroupSearchRepository;
  forumSearchRepository?: ForumSearchRepository;
  activitySearchRepository?: ActivitySearchRepository;
  inboxSearchRepository?: InboxSearchRepository;
  memberProfileRepository?: MemberProfileRepository;
  memberSocialRepository?: MemberSocialRepository;
  publicContentRepository?: PublicContentRepository;
  authService: AuthService;
  authConfig: AuthConfig;
  securityConfig?: Partial<SecurityConfig>;
  now?: () => Date;
  logger?: FastifyServerOptions['logger'];
  disableRequestLogging?: boolean;
}

function unconfiguredRepository<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get: () => async () => {
      throw new Error(`${name} is not configured.`);
    },
  });
}

export function buildApp(deps: AppDependencies): FastifyInstance {
  const securityConfig: SecurityConfig = {
    ...DEFAULT_SECURITY_CONFIG,
    ...deps.securityConfig,
  };
  const app = Fastify({
    logger: deps.logger ?? false,
    // Avoid logging raw query strings (search terms / location parameters may be PII).
    logController: new LogController({
      disableRequestLogging: deps.disableRequestLogging ?? true,
    }),
    // Explicit request body limit (default 1 MiB; configurable via BODY_LIMIT_BYTES).
    bodyLimit: securityConfig.bodyLimitBytes,
    // Do not trust X-Forwarded-* headers unless explicitly deployed behind a proxy.
    trustProxy: securityConfig.trustProxy,
  });

  app.decorateRequest('member', null);
  app.decorateRequest('auth', null);

  registerSecurityHeaders(app, securityConfig);

  app.setNotFoundHandler((_request, reply) => {
    return reply
      .code(404)
      .send(
        errorEnvelope({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Route not found.',
        }),
      );
  });

  app.setErrorHandler((error, request, reply) => {
    const errorInfo = error as { statusCode?: unknown; code?: unknown };
    const statusCode =
      typeof errorInfo.statusCode === 'number' && errorInfo.statusCode >= 400
        ? errorInfo.statusCode
        : 500;
    const code = errorInfo.code;

    if (statusCode === 400) {
      if (
        code === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
        code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
      ) {
        return reply.code(400).send(
          errorEnvelope({
            code: ERROR_CODES.MALFORMED_JSON,
            message: 'Malformed JSON request body.',
          }),
        );
      }
      return reply.code(400).send(
        errorEnvelope({
          code: ERROR_CODES.BAD_REQUEST,
          message: 'Bad request.',
        }),
      );
    }

    if (statusCode === 404) {
      return reply.code(404).send(
        errorEnvelope({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Route not found.',
        }),
      );
    }

    if (statusCode === 413) {
      return reply.code(413).send(
        errorEnvelope({
          code: ERROR_CODES.PAYLOAD_TOO_LARGE,
          message: 'Request payload is too large.',
        }),
      );
    }

    if (statusCode === 415) {
      return reply.code(415).send(
        errorEnvelope({
          code: ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
          message: 'Unsupported media type.',
        }),
      );
    }

    if (statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send(
        errorEnvelope({
          code: ERROR_CODES.BAD_REQUEST,
          message: 'Request could not be processed.',
        }),
      );
    }

    // Repository/database failures: log server-side, never expose SQL/stack/secrets.
    request.log.error({ err: error }, 'Unhandled request error');
    return reply.code(500).send(
      errorEnvelope({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'An unexpected error occurred.',
      }),
    );
  });

  registerHealthRoutes(app, deps);
  registerLocationRoutes(app, deps);
  registerAuthRoutes(app, deps);
  registerMemberRoutes(app, deps);
  registerMemberProfileRoutes(app, {
    memberProfileRepository:
      deps.memberProfileRepository ??
      unconfiguredRepository<MemberProfileRepository>('memberProfileRepository'),
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  });
  registerMemberSocialRoutes(app, {
    memberProfileRepository:
      deps.memberProfileRepository ??
      unconfiguredRepository<MemberProfileRepository>('memberProfileRepository'),
    memberSocialRepository:
      deps.memberSocialRepository ??
      unconfiguredRepository<MemberSocialRepository>('memberSocialRepository'),
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  });
  registerPublicContentRoutes(app, {
    publicContentRepository:
      deps.publicContentRepository ??
      unconfiguredRepository<PublicContentRepository>('publicContentRepository'),
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  });
  registerSearchRoutes(app, {
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
    memberSuggestionRepository:
      deps.memberSuggestionRepository ??
      unconfiguredRepository<MemberSuggestionRepository>('memberSuggestionRepository'),
    memberPreviewRepository:
      deps.memberPreviewRepository ??
      unconfiguredRepository<MemberPreviewRepository>('memberPreviewRepository'),
    wikiSearchRepository:
      deps.wikiSearchRepository ??
      unconfiguredRepository<WikiSearchRepository>('wikiSearchRepository'),
    groupSearchRepository:
      deps.groupSearchRepository ??
      unconfiguredRepository<GroupSearchRepository>('groupSearchRepository'),
    forumSearchRepository:
      deps.forumSearchRepository ??
      unconfiguredRepository<ForumSearchRepository>('forumSearchRepository'),
    activitySearchRepository:
      deps.activitySearchRepository ??
      unconfiguredRepository<ActivitySearchRepository>('activitySearchRepository'),
    inboxSearchRepository:
      deps.inboxSearchRepository ??
      unconfiguredRepository<InboxSearchRepository>('inboxSearchRepository'),
  });

  return app;
}

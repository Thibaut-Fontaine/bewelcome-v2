import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '../auth/authConfig.js';
import {
  appendSetCookie,
  clearRememberCookieHeader,
  clearSessionCookieHeader,
  parseCookieHeader,
  rememberCookieHeader,
  sessionCookieHeader,
} from '../auth/cookies.js';
import { requireAuth, requireCsrf } from '../auth/middleware.js';
import {
  toMemberSummary,
  type AuthService,
} from '../auth/service.js';
import type { AuthMember } from '../auth/types.js';
import { buildMeta } from '../http/envelope.js';
import { ERROR_CODES, errorEnvelope, type ErrorItem } from '../http/errors.js';
import {
  parseConfirmSignupBody,
  parseConfirmSignupParams,
  parseForgotBody,
  parseLoginBody,
  parseResetParams,
  parseResetPasswordBody,
  parseSignupBody,
} from '../validation/authSchemas.js';

export interface AuthRouteDeps {
  authService: AuthService;
  authConfig: AuthConfig;
  now?: () => Date;
}

function currentTime(deps: { now?: () => Date }): Date {
  return deps.now ? deps.now() : new Date();
}

function userAgentOf(request: FastifyRequest): string | null {
  const raw = request.headers['user-agent'];
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  return raw.slice(0, 512);
}

/**
 * AuthSession payload (shared by login, signup and GET /auth/me).
 * csrf_token is included only when it is freshly issued (login/signup); call
 * GET /api/v1/auth/csrf to rotate/obtain one for an existing session.
 */
function authSessionData(
  member: AuthMember,
  roles: readonly string[],
  csrfToken?: string,
) {
  const summary = toMemberSummary(member);
  return {
    authenticated: true,
    member: summary,
    roles: [...roles],
    ...(csrfToken !== undefined ? { csrf_token: csrfToken } : {}),
    ...(member.locale ? { locale: member.locale } : {}),
    translation_mode: false,
  };
}

function sendValidation(reply: FastifyReply, errors: ErrorItem[]) {
  return reply.code(422).send(errorEnvelope(...errors));
}

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: AuthRouteDeps,
): void {
  const guardDeps = {
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  };
  const auth = requireAuth(guardDeps);
  const csrf = requireCsrf(guardDeps);
  // Logout auth must never rotate/create a remember token or session as a
  // side effect: a remember-only cookie is validated without rotation and
  // revoked on success. Remember-only logout has no session CSRF token.
  const logoutAuth = requireAuth(guardDeps, { rememberMe: 'validate_only' });
  const logoutCsrf = requireCsrf(guardDeps, { allowRememberOnly: true });

  app.get('/api/v1/auth/me', { preHandler: auth }, async (request, reply) => {
    const context = request.auth!;
    reply.header('cache-control', 'no-store');
    return reply.code(200).send({
      data: authSessionData(context.member, context.roles),
      meta: buildMeta(request.id, currentTime(deps)),
    });
  });

  app.get('/api/v1/auth/csrf', { preHandler: auth }, async (request, reply) => {
    const context = request.auth!;
    if (context.sessionId === null) {
      return reply.code(401).send(
        errorEnvelope({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Authentication required.',
        }),
      );
    }
    const csrfToken = await deps.authService.issueCsrfToken(context.sessionId);
    reply.header('cache-control', 'no-store');
    return reply.code(200).send({
      data: { csrf_token: csrfToken },
      meta: buildMeta(request.id, currentTime(deps)),
    });
  });

  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = parseLoginBody(request.body);
    if (!parsed.ok) {
      return sendValidation(reply, parsed.errors);
    }

    const outcome = await deps.authService.login({
      identifier: parsed.value.username,
      password: parsed.value.password,
      rememberMe: parsed.value.remember_me ?? false,
      ipHash: null,
      userAgent: userAgentOf(request),
    });

    if (!outcome.ok) {
      if (outcome.reason === 'disabled') {
        return reply.code(403).send(
          errorEnvelope({
            code: ERROR_CODES.ACCOUNT_DISABLED,
            message: 'This account cannot sign in.',
          }),
        );
      }
      return reply.code(401).send(
        errorEnvelope({
          code: ERROR_CODES.AUTH_INVALID_CREDENTIALS,
          message: 'Invalid username or password.',
        }),
      );
    }

    const { issued } = outcome;
    appendSetCookie(
      reply,
      sessionCookieHeader(deps.authConfig, issued.sessionToken),
    );
    if (issued.rememberCookieValue) {
      appendSetCookie(
        reply,
        rememberCookieHeader(deps.authConfig, issued.rememberCookieValue),
      );
    }
    reply.header('cache-control', 'no-store');
    return reply.code(200).send({
      data: authSessionData(
        issued.auth.member,
        issued.auth.roles,
        issued.csrfToken,
      ),
      meta: buildMeta(request.id, currentTime(deps)),
    });
  });

  app.post(
    '/api/v1/auth/logout',
    { preHandler: [logoutAuth, logoutCsrf] },
    async (request, reply) => {
      const context = request.auth!;
      const cookies = parseCookieHeader(request.headers.cookie);
      const rememberValue = cookies.get(deps.authConfig.rememberCookieName) ?? null;
      await deps.authService.logout(context.sessionId, rememberValue);
      appendSetCookie(reply, clearSessionCookieHeader(deps.authConfig));
      appendSetCookie(reply, clearRememberCookieHeader(deps.authConfig));
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: {},
        meta: buildMeta(request.id, currentTime(deps)),
      });
    },
  );

  app.post('/api/v1/auth/password/forgot', async (request, reply) => {
    const parsed = parseForgotBody(request.body);
    if (!parsed.ok) {
      return sendValidation(reply, parsed.errors);
    }
    // Always the same response for known and unknown identifiers.
    await deps.authService.forgotPassword(parsed.value.username);
    reply.header('cache-control', 'no-store');
    return reply.code(200).send({
      data: {},
      meta: buildMeta(request.id, currentTime(deps)),
    });
  });

  app.post(
    '/api/v1/auth/password/reset/:username/:token',
    async (request, reply) => {
      const params = parseResetParams(request.params);
      if (!params.ok) {
        return sendValidation(reply, params.errors);
      }
      const body = parseResetPasswordBody(request.body);
      if (!body.ok) {
        return sendValidation(reply, body.errors);
      }

      const ok = await deps.authService.resetPassword(
        params.value.username,
        params.value.token,
        body.value.password,
      );
      if (!ok) {
        return sendValidation(reply, [
          {
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'Password reset token is invalid or expired.',
            field: 'token',
          },
        ]);
      }

      // Password reset revokes all sessions; clear stale browser cookies.
      appendSetCookie(reply, clearSessionCookieHeader(deps.authConfig));
      appendSetCookie(reply, clearRememberCookieHeader(deps.authConfig));
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: {},
        meta: buildMeta(request.id, currentTime(deps)),
      });
    },
  );

  app.post('/api/v1/auth/signup', async (request, reply) => {
    const parsed = parseSignupBody(request.body);
    if (!parsed.ok) {
      return sendValidation(reply, parsed.errors);
    }
    const value = parsed.value;
    const outcome = await deps.authService.signup({
      username: value.username,
      email: value.email,
      password: value.password,
      locale: value.locale ?? null,
      accommodation: value.accommodation ?? null,
      hostingInterest: value.hosting_interest ?? null,
    });

    if (!outcome.ok) {
      return sendValidation(reply, [
        {
          code: ERROR_CODES.VALIDATION_FAILED,
          message:
            outcome.conflictField === 'username'
              ? 'Username is already taken.'
              : 'Email address is already registered.',
          field: outcome.conflictField,
        },
      ]);
    }

    const summary = toMemberSummary(outcome.member);
    appendSetCookie(
      reply,
      sessionCookieHeader(deps.authConfig, outcome.issued.sessionToken),
    );
    reply.header('cache-control', 'no-store');
    return reply.code(200).send({
      data: {
        member: summary,
        session: authSessionData(
          outcome.member,
          outcome.issued.auth.roles,
          outcome.issued.csrfToken,
        ),
      },
      meta: buildMeta(request.id, currentTime(deps)),
    });
  });

  app.post(
    '/api/v1/auth/signup/confirm/:username/:registration_key',
    async (request, reply) => {
      const params = parseConfirmSignupParams(request.params);
      if (!params.ok) {
        return sendValidation(reply, params.errors);
      }
      const body = parseConfirmSignupBody(request.body);
      if (!body.ok) {
        return sendValidation(reply, body.errors);
      }
      if (body.value.registration_key !== params.value.registration_key) {
        return sendValidation(reply, [
          {
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'Registration key does not match the path parameter.',
            field: 'registration_key',
          },
        ]);
      }

      const member = await deps.authService.confirmSignup(
        params.value.username,
        params.value.registration_key,
      );
      if (!member) {
        return sendValidation(reply, [
          {
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'The registration key is invalid or has already been used.',
            field: 'registration_key',
          },
        ]);
      }

      const summary = toMemberSummary(member);
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: {
          member: summary,
          session: {
            authenticated: false,
            member: summary,
            roles: [],
          },
        },
        meta: buildMeta(request.id, currentTime(deps)),
      });
    },
  );
}

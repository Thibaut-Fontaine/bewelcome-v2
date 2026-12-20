import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '../auth/authConfig.js';
import { requireAuth, requireCsrf } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { buildListMeta, buildMeta } from '../http/envelope.js';
import { ERROR_CODES, errorEnvelope, type ErrorItem } from '../http/errors.js';
import type {
  MemberCommentRecord,
  MemberNoteRecord,
  MemberSocialRepository,
  FriendshipRecord,
  VisitorRecord,
} from '../repositories/memberSocialRepository.js';
import type { MemberProfileRepository } from '../repositories/memberProfileRepository.js';
import {
  parseCommentCreate,
  parseCommentUpdate,
  parseFriendshipCreate,
  parseFriendshipUpdate,
  parseIdParam,
  parseNoteCreate,
  parseNoteUpdate,
  parseNotesQuery,
  parsePaginationQuery,
  parsePathPage,
  parseUsernameParams,
} from '../validation/memberSchemas.js';

export interface MemberSocialRouteDeps {
  memberProfileRepository: MemberProfileRepository;
  memberSocialRepository: MemberSocialRepository;
  authService: AuthService;
  authConfig: AuthConfig;
  now?: () => Date;
}

function sendValidation(reply: FastifyReply, errors: ErrorItem[]) {
  return reply.code(422).send(errorEnvelope(...errors));
}

function notFound(reply: FastifyReply, message: string) {
  return reply.code(404).send(errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message }));
}

function forbidden(reply: FastifyReply) {
  return reply.code(403).send(
    errorEnvelope({ code: ERROR_CODES.FORBIDDEN, message: 'Insufficient permissions.' }),
  );
}

function serializeComment(comment: MemberCommentRecord) {
  return {
    id: String(comment.id),
    from_username: comment.fromUsername,
    from_display_name: comment.fromDisplayName,
    to_username: comment.toUsername,
    quality: comment.quality ?? 'neutral',
    relations: comment.relations,
    textfree: comment.comment ?? '',
    comment: comment.comment ?? '',
    show_to_other_members: comment.showToOtherMembers,
    editing_allowed: comment.editingAllowed,
    created_at: comment.createdAt.toISOString(),
    updated_at: comment.updatedAt.toISOString(),
  };
}

function serializeNote(note: MemberNoteRecord) {
  return {
    id: String(note.id),
    member_username: note.memberUsername,
    owner_username: note.ownerUsername,
    category: note.category,
    comment: note.comment ?? '',
    created_at: note.createdAt.toISOString(),
    updated_at: note.updatedAt.toISOString(),
  };
}

function serializeFriendship(friendship: FriendshipRecord) {
  const requesterIsLeft = friendship.requesterId === friendship.leftId;
  return {
    id: String(friendship.id),
    requester_username: requesterIsLeft
      ? friendship.leftUsername
      : friendship.rightUsername,
    target_username: requesterIsLeft
      ? friendship.rightUsername
      : friendship.leftUsername,
    status: friendship.confirmed ? 'confirmed' : 'pending',
    confirmed: friendship.confirmed !== null,
    confirmed_at: friendship.confirmed ? friendship.confirmed.toISOString() : null,
    created_at: friendship.createdAt.toISOString(),
    updated_at: friendship.updatedAt.toISOString(),
  };
}

function serializeVisitor(visitor: VisitorRecord) {
  return {
    id: String(visitor.id),
    visitor_username: visitor.visitorUsername,
    visitor_display_name: visitor.visitorDisplayName,
    visited_at: visitor.visitedAt.toISOString(),
  };
}

function normalizeCategoryValue(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function registerMemberSocialRoutes(
  app: FastifyInstance,
  deps: MemberSocialRouteDeps,
): void {
  const currentTime = (): Date => (deps.now ? deps.now() : new Date());
  const guardDeps = {
    authService: deps.authService,
    authConfig: deps.authConfig,
    now: deps.now,
  };
  const auth = requireAuth(guardDeps);
  const csrf = requireCsrf(guardDeps);
  const authUnsafe = [auth, csrf];

  async function findTarget(request: FastifyRequest, reply: FastifyReply) {
    const params = parseUsernameParams(request.params);
    if (!params.ok) {
      sendValidation(reply, params.errors);
      return null;
    }
    const target = await deps.memberProfileRepository.findProfileByUsername(
      params.value.username,
    );
    if (!target) {
      notFound(reply, 'Member not found.');
      return null;
    }
    return target;
  }

  // -------------------------------------------------------------------------
  // Profile comments (public read; authenticated mutations)
  // -------------------------------------------------------------------------
  app.get('/api/v1/members/:username/comments', async (request, reply) => {
    const target = await findTarget(request, reply);
    if (!target) return;
    const pagination = parsePaginationQuery(request.query);
    if (!pagination.ok) return sendValidation(reply, pagination.errors);
    const { page, perPage } = pagination.value;
    const result = await deps.memberSocialRepository.listComments({
      toMemberId: target.id,
      page,
      perPage,
    });
    const meta = buildListMeta(page, perPage, result.total);
    return reply.code(200).send({
      data: {
        items: result.items.map(serializeComment),
        pagination: meta,
      },
      meta: buildMeta(request.id, currentTime(), meta),
    });
  });

  app.post(
    '/api/v1/members/:username/comments',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const viewer = request.auth!.member;
      if (target.id === viewer.id) {
        return sendValidation(reply, [
          {
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'You cannot comment on your own profile.',
            field: 'username',
          },
        ]);
      }
      const parsed = parseCommentCreate(request.body);
      if (!parsed.ok) {
        const errors = [...parsed.errors];
        const raw = request.body as Record<string, unknown> | undefined;
        if (raw !== null && typeof raw === 'object') {
          const text =
            (typeof raw.comment === 'string' ? raw.comment : '') ||
            (typeof raw.textfree === 'string' ? raw.textfree : '');
          if (
            text.trim() === '' &&
            !errors.some((error) => error.field === 'comment')
          ) {
            errors.push({
              code: ERROR_CODES.VALIDATION_FAILED,
              message: 'Comment text is required.',
              field: 'comment',
            });
          }
        }
        return sendValidation(reply, errors);
      }
      const value = parsed.value;
      const text = (value.comment ?? value.textfree ?? '').trim();
      const created = await deps.memberSocialRepository.createComment({
        toMemberId: target.id,
        fromMemberId: viewer.id,
        quality: value.quality ?? 'neutral',
        relations: value.relations ?? null,
        comment: text,
        showToOtherMembers: value.show_to_other_members ?? true,
        editingAllowed: true,
        now: currentTime(),
      });
      return reply.code(200).send({
        data: serializeComment(created),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  app.patch(
    '/api/v1/members/:username/comments/:comment_id',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const idParsed = parseIdParam(request.params, 'comment_id');
      if (!idParsed.ok) return sendValidation(reply, idParsed.errors);
      const existing = await deps.memberSocialRepository.findCommentById(idParsed.value);
      if (!existing || existing.toMemberId !== target.id) {
        return notFound(reply, 'Comment not found.');
      }
      const viewer = request.auth!.member;
      if (existing.fromMemberId !== viewer.id) return forbidden(reply);
      const parsed = parseCommentUpdate(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const value = parsed.value;
      const patch: Parameters<MemberSocialRepository['updateComment']>[1] = {};
      if (value.quality !== undefined) patch.quality = value.quality;
      if (value.relations !== undefined) patch.relations = value.relations;
      if (value.show_to_other_members !== undefined) {
        patch.showToOtherMembers = value.show_to_other_members;
      }
      if (value.comment !== undefined) patch.comment = value.comment.trim();
      else if (value.textfree !== undefined) patch.comment = value.textfree.trim();
      const updated = await deps.memberSocialRepository.updateComment(
        existing.id,
        patch,
        currentTime(),
      );
      if (!updated) return notFound(reply, 'Comment not found.');
      return reply.code(200).send({
        data: serializeComment(updated),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  app.delete(
    '/api/v1/members/:username/comments/:comment_id',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const idParsed = parseIdParam(request.params, 'comment_id');
      if (!idParsed.ok) return sendValidation(reply, idParsed.errors);
      const existing = await deps.memberSocialRepository.findCommentById(idParsed.value);
      if (!existing || existing.toMemberId !== target.id) {
        return notFound(reply, 'Comment not found.');
      }
      const viewer = request.auth!.member;
      if (existing.fromMemberId !== viewer.id && target.id !== viewer.id) {
        return forbidden(reply);
      }
      await deps.memberSocialRepository.deleteComment(existing.id);
      return reply.code(200).send({
        data: {},
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // -------------------------------------------------------------------------
  // Private profile notes (owner-only; path username is the note subject)
  // -------------------------------------------------------------------------
  app.get(
    '/api/v1/members/:username/notes',
    { preHandler: [auth] },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const query = parseNotesQuery(request.query);
      if (!query.ok) return sendValidation(reply, query.errors);
      const viewer = request.auth!.member;
      const result = await deps.memberSocialRepository.listNotes({
        ownerMemberId: viewer.id,
        memberId: target.id,
        q: query.value.q,
        category: query.value.category,
        order: query.value.order,
        page: query.value.page,
        perPage: query.value.perPage,
      });
      const categories = await deps.memberSocialRepository.listNoteCategories();
      const meta = buildListMeta(query.value.page, query.value.perPage, result.total);
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: {
          items: result.items.map(serializeNote),
          categories: categories.map((category) => category.name),
          pagination: meta,
        },
        meta: buildMeta(request.id, currentTime(), meta),
      });
    },
  );

  app.post(
    '/api/v1/members/:username/notes',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const parsed = parseNoteCreate(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const viewer = request.auth!.member;
      const category = normalizeCategoryValue(
        parsed.value.category !== undefined ? parsed.value.category : parsed.value.categories,
      );
      const created = await deps.memberSocialRepository.createNote({
        ownerMemberId: viewer.id,
        memberId: target.id,
        category,
        comment: parsed.value.comment,
        now: currentTime(),
      });
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: serializeNote(created),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  app.patch(
    '/api/v1/members/:username/notes/:note_id',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const idParsed = parseIdParam(request.params, 'note_id');
      if (!idParsed.ok) return sendValidation(reply, idParsed.errors);
      const existing = await deps.memberSocialRepository.findNoteById(idParsed.value);
      if (!existing) return notFound(reply, 'Note not found.');
      const viewer = request.auth!.member;
      if (existing.ownerMemberId !== viewer.id) return forbidden(reply);
      if (existing.memberId !== target.id) return notFound(reply, 'Note not found.');
      const parsed = parseNoteUpdate(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const patch: { category?: string | null; comment?: string } = {};
      if (parsed.value.category !== undefined) {
        patch.category = normalizeCategoryValue(parsed.value.category);
      } else if (parsed.value.categories !== undefined) {
        patch.category = normalizeCategoryValue(parsed.value.categories);
      }
      if (parsed.value.comment !== undefined) patch.comment = parsed.value.comment;
      const updated = await deps.memberSocialRepository.updateNote(
        existing.id,
        patch,
        currentTime(),
      );
      if (!updated) return notFound(reply, 'Note not found.');
      reply.header('cache-control', 'no-store');
      return reply.code(200).send({
        data: serializeNote(updated),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  app.delete(
    '/api/v1/members/:username/notes/:note_id',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const idParsed = parseIdParam(request.params, 'note_id');
      if (!idParsed.ok) return sendValidation(reply, idParsed.errors);
      const existing = await deps.memberSocialRepository.findNoteById(idParsed.value);
      if (!existing) return notFound(reply, 'Note not found.');
      const viewer = request.auth!.member;
      if (existing.ownerMemberId !== viewer.id) return forbidden(reply);
      if (existing.memberId !== target.id) return notFound(reply, 'Note not found.');
      await deps.memberSocialRepository.deleteNote(existing.id);
      return reply.code(200).send({
        data: {},
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // -------------------------------------------------------------------------
  // Friendships
  // -------------------------------------------------------------------------
  app.get(
    '/api/v1/members/:username/friendships',
    { preHandler: [auth] },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const pagination = parsePaginationQuery(request.query);
      if (!pagination.ok) return sendValidation(reply, pagination.errors);
      const viewer = request.auth!.member;
      const { page, perPage } = pagination.value;
      const result = await deps.memberSocialRepository.listFriendships({
        memberId: target.id,
        viewerId: viewer.id,
        page,
        perPage,
      });
      const meta = buildListMeta(page, perPage, result.total);
      return reply.code(200).send({
        data: { items: result.items.map(serializeFriendship), pagination: meta },
        meta: buildMeta(request.id, currentTime(), meta),
      });
    },
  );

  app.get(
    '/api/v1/members/:username/friends/:page',
    { preHandler: [auth] },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const pageParsed = parsePathPage(request.params);
      if (!pageParsed.ok) return sendValidation(reply, pageParsed.errors);
      const pagination = parsePaginationQuery(request.query);
      if (!pagination.ok) return sendValidation(reply, pagination.errors);
      const viewer = request.auth!.member;
      const page = pageParsed.value;
      const perPage = pagination.value.perPage;
      const result = await deps.memberSocialRepository.listFriendships({
        memberId: target.id,
        viewerId: viewer.id,
        page,
        perPage,
      });
      const meta = buildListMeta(page, perPage, result.total);
      return reply.code(200).send({
        data: { items: result.items.map(serializeFriendship), pagination: meta },
        meta: buildMeta(request.id, currentTime(), meta),
      });
    },
  );

  app.post(
    '/api/v1/members/:username/friendships',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const parsed = parseFriendshipCreate(request.body);
      if (!parsed.ok) return sendValidation(reply, parsed.errors);
      const viewer = request.auth!.member;
      if (target.id === viewer.id) {
        return sendValidation(reply, [
          {
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'You cannot add yourself as a friend.',
            field: 'username',
          },
        ]);
      }
      const existing = await deps.memberSocialRepository.findFriendshipBetween(
        viewer.id,
        target.id,
      );
      if (existing) {
        return sendValidation(reply, [
          {
            code: ERROR_CODES.VALIDATION_FAILED,
            message: 'A friendship or pending request already exists.',
            field: 'username',
          },
        ]);
      }
      const created = await deps.memberSocialRepository.createFriendship({
        requesterId: viewer.id,
        targetId: target.id,
        now: currentTime(),
      });
      return reply.code(200).send({
        data: serializeFriendship(created),
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  async function handleFriendshipPatch(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const target = await findTarget(request, reply);
    if (!target) return;
    const idParsed = parseIdParam(request.params, 'friend_id');
    if (!idParsed.ok) {
      await sendValidation(reply, idParsed.errors);
      return;
    }
    const existing = await deps.memberSocialRepository.findFriendshipById(idParsed.value);
    if (!existing) {
      await notFound(reply, 'Friendship not found.');
      return;
    }
    const viewer = request.auth!.member;
    const isParticipant = existing.leftId === viewer.id || existing.rightId === viewer.id;
    if (!isParticipant) {
      await forbidden(reply);
      return;
    }
    const otherId = existing.leftId === viewer.id ? existing.rightId : existing.leftId;
    if (target.id !== viewer.id && target.id !== otherId) {
      await forbidden(reply);
      return;
    }
    const parsed = parseFriendshipUpdate(request.body);
    if (!parsed.ok) {
      await sendValidation(reply, parsed.errors);
      return;
    }
    const action = parsed.value.action;
    if (action === 'accept' || action === 'confirm') {
      if (viewer.id === existing.requesterId) {
        await forbidden(reply);
        return;
      }
      const confirmed =
        existing.confirmed !== null
          ? existing
          : await deps.memberSocialRepository.confirmFriendship(existing.id, currentTime());
      if (!confirmed) {
        await notFound(reply, 'Friendship not found.');
        return;
      }
      await reply.code(200).send({
        data: serializeFriendship(confirmed),
        meta: buildMeta(request.id, currentTime()),
      });
      return;
    }
    await deps.memberSocialRepository.deleteFriendship(existing.id);
    await reply.code(200).send({
      data: {},
      meta: buildMeta(request.id, currentTime()),
    });
  }

  app.patch(
    '/api/v1/members/:username/friendships/:friend_id',
    { preHandler: authUnsafe },
    async (request, reply) => {
      await handleFriendshipPatch(request, reply);
    },
  );

  app.delete(
    '/api/v1/members/:username/friendships/:friend_id',
    { preHandler: authUnsafe },
    async (request, reply) => {
      const target = await findTarget(request, reply);
      if (!target) return;
      const idParsed = parseIdParam(request.params, 'friend_id');
      if (!idParsed.ok) return sendValidation(reply, idParsed.errors);
      const existing = await deps.memberSocialRepository.findFriendshipById(idParsed.value);
      if (!existing) return notFound(reply, 'Friendship not found.');
      const viewer = request.auth!.member;
      const isParticipant = existing.leftId === viewer.id || existing.rightId === viewer.id;
      if (!isParticipant) return forbidden(reply);
      const otherId = existing.leftId === viewer.id ? existing.rightId : existing.leftId;
      if (target.id !== viewer.id && target.id !== otherId) return forbidden(reply);
      await deps.memberSocialRepository.deleteFriendship(existing.id);
      return reply.code(200).send({
        data: {},
        meta: buildMeta(request.id, currentTime()),
      });
    },
  );

  // -------------------------------------------------------------------------
  // Visitors (read-only, self-only)
  // -------------------------------------------------------------------------
  async function handleVisitors(request: FastifyRequest, reply: FastifyReply) {
    const target = await findTarget(request, reply);
    if (!target) return;
    const viewer = request.auth!.member;
    if (
      target.username.toLowerCase() !== viewer.username.toLowerCase() ||
      target.id !== viewer.id
    ) {
      return forbidden(reply);
    }
    let page: number;
    const params = request.params as Record<string, unknown>;
    if (typeof params.page === 'string') {
      const pageParsed = parsePathPage(params);
      if (!pageParsed.ok) return sendValidation(reply, pageParsed.errors);
      page = pageParsed.value;
    } else {
      const pagination = parsePaginationQuery(request.query);
      if (!pagination.ok) return sendValidation(reply, pagination.errors);
      page = pagination.value.page;
    }
    const pagination = parsePaginationQuery(request.query);
    if (!pagination.ok) return sendValidation(reply, pagination.errors);
    const perPage = pagination.value.perPage;
    const result = await deps.memberSocialRepository.listVisitors({
      memberId: viewer.id,
      page,
      perPage,
    });
    const meta = buildListMeta(page, perPage, result.total);
    return reply.code(200).send({
      data: { items: result.items.map(serializeVisitor), pagination: meta },
      meta: buildMeta(request.id, currentTime(), meta),
    });
  }

  app.get(
    '/api/v1/members/:username/visitors',
    { preHandler: [auth] },
    async (request, reply) => {
      await handleVisitors(request, reply);
    },
  );

  app.get(
    '/api/v1/members/:username/visitors/:page',
    { preHandler: [auth] },
    async (request, reply) => {
      await handleVisitors(request, reply);
    },
  );
}

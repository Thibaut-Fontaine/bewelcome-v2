import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { FIXED_NOW, makeTestApp } from './helpers.js';
import { FakeMemberProfileRepository, FakeMemberSocialRepository } from './member-fakes.js';

type TestCtx = ReturnType<typeof makeTestApp>;

function setup() {
  const profileRepo = new FakeMemberProfileRepository();
  profileRepo.seed({
    id: 42,
    username: 'alice',
    email: 'alice@example.com',
    name: 'Alice Martin',
    shortName: 'Ali',
    status: 'Active',
  });
  profileRepo.seed({
    id: 43,
    username: 'bob',
    email: 'bob@example.com',
    name: 'Bob Durand',
    shortName: '',
    hideAttribute: 1,
    status: 'Active',
  });
  profileRepo.seed({
    id: 44,
    username: 'carol',
    email: 'carol@example.com',
    name: 'Carol',
    shortName: 'Caz',
    status: 'Active',
  });
  const socialRepo = new FakeMemberSocialRepository(profileRepo.profiles);
  const ctx = makeTestApp({
    memberProfileRepository: profileRepo as never,
    memberSocialRepository: socialRepo as never,
  });
  return { ctx, profileRepo, socialRepo };
}

async function withAuth(
  ctx: TestCtx,
  options: { method: string; url: string; payload?: unknown; csrf?: boolean },
) {
  const headers: Record<string, string> = { cookie: ctx.sessionCookie };
  if (options.csrf) headers['x-csrf-token'] = ctx.csrfToken;
  return ctx.app.inject({
    method: options.method as 'GET',
    url: options.url,
    headers,
    ...(options.payload !== undefined ? { payload: options.payload as object } : {}),
  });
}

describe('member comments, notes, friendships and visitors', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  describe('profile comments', () => {
    it('GET lists visible comments paginated with display names and hides non-visible/disallowed-author comments', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;
      socialRepo.seedComment({ toMemberId: 42, fromMemberId: 43, comment: 'Visible Bob', quality: 'positive' });
      socialRepo.seedComment({
        toMemberId: 42,
        fromMemberId: 44,
        comment: 'Hidden Carol',
        showToOtherMembers: false,
      });
      socialRepo.seedComment({
        toMemberId: 42,
        fromMemberId: 44,
        comment: 'Banned author',
        fromStatus: 'Banned',
      });
      socialRepo.seedComment({
        toMemberId: 42,
        fromMemberId: 44,
        comment: 'Visible Carol',
        quality: 'neutral',
        relations: 'chatted',
        createdAt: new Date('2026-12-10T10:00:00.000Z'),
      });

      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/members/alice/comments?page=1&per_page=10',
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.data.items).toHaveLength(2);
      expect(body.data.items.map((c: { textfree: string }) => c.textfree)).toEqual([
        'Visible Carol',
        'Visible Bob',
      ]);
      expect(body.data.items[0]).toMatchObject({
        id: expect.any(String),
        from_username: 'carol',
        from_display_name: 'Caz',
        to_username: 'alice',
        quality: 'neutral',
        relations: 'chatted',
        textfree: 'Visible Carol',
      });
      // Bob has NAME_HIDDEN -> display fallback to username.
      expect(body.data.items[1].from_display_name).toBe('bob');
      expect(body.data.pagination).toEqual({ page: 1, per_page: 10, total: 2, total_pages: 1 });
      expect(res.json().meta).toMatchObject({ page: 1, per_page: 10, total: 2, total_pages: 1 });
      expect(JSON.stringify(body)).not.toContain('Hidden Carol');
      expect(JSON.stringify(body)).not.toContain('Banned author');

      const badPage = await app.inject({ method: 'GET', url: '/api/v1/members/alice/comments?page=0' });
      expect(badPage.statusCode).toBe(422);

      const missing = await app.inject({ method: 'GET', url: '/api/v1/members/nobody/comments' });
      expect(missing.statusCode).toBe(404);
    });

    it('POST creates a comment for an authenticated member with CSRF, validates body and rejects self comments', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;

      const anon = await app.inject({
        method: 'POST',
        url: '/api/v1/members/bob/comments',
        payload: { comment: 'Nice to meet you' },
      });
      expect(anon.statusCode).toBe(401);

      const noCsrf = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/bob/comments',
        payload: { comment: 'Nice to meet you' },
      });
      expect(noCsrf.statusCode).toBe(403);

      const self = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/alice/comments',
        csrf: true,
        payload: { comment: 'Me' },
      });
      expect(self.statusCode).toBe(422);

      const invalid = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/bob/comments',
        csrf: true,
        payload: { quality: 'amazing', comment: '' },
      });
      expect(invalid.statusCode).toBe(422);
      const fields = invalid.json().errors.map((e: { field?: string }) => e.field);
      expect(fields).toEqual(expect.arrayContaining(['quality', 'comment']));

      const extra = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/bob/comments',
        csrf: true,
        payload: { comment: 'hi', admin_action: 'Checked' },
      });
      expect(extra.statusCode).toBe(422);

      const missingTarget = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/nobody/comments',
        csrf: true,
        payload: { comment: 'hi' },
      });
      expect(missingTarget.statusCode).toBe(404);

      const ok = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/bob/comments',
        csrf: true,
        payload: {
          quality: 'positive',
          relations: 'hosted_me',
          textfree: 'Wonderful host',
          show_to_other_members: true,
        },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().data).toMatchObject({
        from_username: 'alice',
        from_display_name: 'Ali',
        to_username: 'bob',
        quality: 'positive',
        relations: 'hosted_me',
        textfree: 'Wonderful host',
      });
      expect(socialRepo.comments.size).toBe(1);
      expect([...socialRepo.comments.values()][0]).toMatchObject({
        fromMemberId: 42,
        toMemberId: 43,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
    });

    it('PATCH/DELETE comments allow the author (edit/delete) and profile owner (delete) only', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;
      const bobOnAlice = socialRepo.seedComment({
        id: 5,
        toMemberId: 42,
        fromMemberId: 43,
        comment: 'Original',
      });
      const aliceOnBob = socialRepo.seedComment({
        id: 6,
        toMemberId: 43,
        fromMemberId: 42,
        comment: 'Mine',
      });
      socialRepo.seedComment({
        id: 7,
        toMemberId: 43,
        fromMemberId: 44,
        comment: 'Carol on Bob',
      });

      const notAuthor = await withAuth(ctx, {
        method: 'PATCH',
        url: '/api/v1/members/alice/comments/5',
        csrf: true,
        payload: { comment: 'Hacked' },
      });
      expect(notAuthor.statusCode).toBe(403);
      expect(bobOnAlice.comment).toBe('Original');

      const wrongTarget = await withAuth(ctx, {
        method: 'PATCH',
        url: '/api/v1/members/bob/comments/5',
        csrf: true,
        payload: { comment: 'Wrong place' },
      });
      expect(wrongTarget.statusCode).toBe(404);

      const edited = await withAuth(ctx, {
        method: 'PATCH',
        url: '/api/v1/members/bob/comments/6',
        csrf: true,
        payload: { comment: 'Updated text', quality: 'neutral', show_to_other_members: false },
      });
      expect(edited.statusCode).toBe(200);
      expect(edited.json().data).toMatchObject({
        id: '6',
        textfree: 'Updated text',
        quality: 'neutral',
      });
      expect(socialRepo.comments.get(6)).toMatchObject({
        comment: 'Updated text',
        quality: 'neutral',
        showToOtherMembers: false,
        updatedAt: FIXED_NOW,
      });

      const deleteByOther = await withAuth(ctx, {
        method: 'DELETE',
        url: '/api/v1/members/bob/comments/7',
        csrf: true,
      });
      expect(deleteByOther.statusCode).toBe(403);

      // alice owns her profile and may delete comments on it
      const deleteByTarget = await withAuth(ctx, {
        method: 'DELETE',
        url: '/api/v1/members/alice/comments/5',
        csrf: true,
      });
      expect(deleteByTarget.statusCode).toBe(200);
      expect(socialRepo.comments.has(5)).toBe(false);

      const deleteByAuthor = await withAuth(ctx, {
        method: 'DELETE',
        url: '/api/v1/members/bob/comments/6',
        csrf: true,
      });
      expect(deleteByAuthor.statusCode).toBe(200);
      expect(socialRepo.comments.has(6)).toBe(false);

      const again = await withAuth(ctx, {
        method: 'DELETE',
        url: '/api/v1/members/bob/comments/6',
        csrf: true,
      });
      expect(again.statusCode).toBe(404);
    });
  });

  describe('private profile notes', () => {
    it('requires auth, lists only notes owned by viewer about the target, includes categories and supports filters', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;
      socialRepo.notes.set(1, {
        id: 1,
        ownerMemberId: 42,
        memberId: 43,
        ownerUsername: 'alice',
        memberUsername: 'bob',
        category: 'Home',
        comment: 'Likes tea',
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      });
      socialRepo.notes.set(2, {
        id: 2,
        ownerMemberId: 44,
        memberId: 43,
        ownerUsername: 'carol',
        memberUsername: 'bob',
        category: 'Home',
        comment: 'Carol private note',
        createdAt: new Date('2026-12-02T10:00:00.000Z'),
        updatedAt: new Date('2026-12-02T10:00:00.000Z'),
      });
      socialRepo.notes.set(3, {
        id: 3,
        ownerMemberId: 42,
        memberId: 43,
        ownerUsername: 'alice',
        memberUsername: 'bob',
        category: 'General',
        comment: 'General note',
        createdAt: new Date('2026-12-03T10:00:00.000Z'),
        updatedAt: new Date('2026-12-03T10:00:00.000Z'),
      });

      const anon = await app.inject({ method: 'GET', url: '/api/v1/members/bob/notes' });
      expect(anon.statusCode).toBe(401);

      const list = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/bob/notes' });
      expect(list.statusCode).toBe(200);
      const data = list.json().data;
      expect(data.items.map((n: { id: string }) => n.id)).toEqual(['3', '1']);
      expect(data.categories).toEqual(['General', 'Home']);
      expect(JSON.stringify(data)).not.toContain('Carol private note');
      expect(data.items[0]).toMatchObject({
        owner_username: 'alice',
        member_username: 'bob',
        category: 'General',
        comment: 'General note',
      });
      expect(data.pagination).toEqual({ page: 1, per_page: 20, total: 2, total_pages: 1 });

      const filtered = await withAuth(ctx, {
        method: 'GET',
        url: '/api/v1/members/bob/notes?category=Home&q=tea&order=oldest',
      });
      expect(filtered.statusCode).toBe(200);
      expect(filtered.json().data.items).toHaveLength(1);
      expect(filtered.json().data.items[0].comment).toBe('Likes tea');

      const badOrder = await withAuth(ctx, {
        method: 'GET',
        url: '/api/v1/members/bob/notes?order=sideways',
      });
      expect(badOrder.statusCode).toBe(422);
    });

    it('create/update/delete are owner-only and validated', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;

      const missingComment = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/bob/notes',
        csrf: true,
        payload: { category: 'Home' },
      });
      expect(missingComment.statusCode).toBe(422);

      const unknownTarget = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/nobody/notes',
        csrf: true,
        payload: { comment: 'hi' },
      });
      expect(unknownTarget.statusCode).toBe(404);

      const created = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/bob/notes',
        csrf: true,
        payload: { category: 'Home', comment: 'Vegetarian' },
      });
      expect(created.statusCode).toBe(200);
      expect(created.json().data).toMatchObject({
        owner_username: 'alice',
        member_username: 'bob',
        category: 'Home',
        comment: 'Vegetarian',
      });
      const noteId = created.json().data.id;

      const edited = await withAuth(ctx, {
        method: 'PATCH',
        url: `/api/v1/members/bob/notes/${noteId}`,
        csrf: true,
        payload: { comment: 'Vegan', category: 'General' },
      });
      expect(edited.statusCode).toBe(200);
      expect(edited.json().data).toMatchObject({ comment: 'Vegan', category: 'General' });

      // A note is scoped to its owner AND target profile; another target yields 404.
      const otherUpdate = await withAuth(ctx, {
        method: 'PATCH',
        url: `/api/v1/members/carol/notes/${noteId}`,
        csrf: true,
        payload: { comment: 'Not mine' },
      });
      expect(otherUpdate.statusCode).toBe(404);

      const deleted = await withAuth(ctx, {
        method: 'DELETE',
        url: `/api/v1/members/bob/notes/${noteId}`,
        csrf: true,
      });
      expect(deleted.statusCode).toBe(200);
      expect(socialRepo.notes.has(Number(noteId))).toBe(false);
    });

    it('cannot update or delete a note owned by another member even for same target', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;
      socialRepo.notes.set(9, {
        id: 9,
        ownerMemberId: 44,
        memberId: 43,
        ownerUsername: 'carol',
        memberUsername: 'bob',
        category: null,
        comment: 'Carol note',
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      });
      const res = await withAuth(ctx, {
        method: 'PATCH',
        url: '/api/v1/members/bob/notes/9',
        csrf: true,
        payload: { comment: 'Hijack' },
      });
      expect(res.statusCode).toBe(403);
      const del = await withAuth(ctx, {
        method: 'DELETE',
        url: '/api/v1/members/bob/notes/9',
        csrf: true,
      });
      expect(del.statusCode).toBe(403);
      expect(socialRepo.notes.get(9)?.comment).toBe('Carol note');
    });
  });

  describe('friendships', () => {
    it('lists friendships for a member (confirmed for others, all for self) and supports request lifecycle', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;
      socialRepo.seedFriendship({
        id: 1,
        leftId: 42,
        rightId: 44,
        confirmed: new Date('2026-12-01T10:00:00.000Z'),
      });
      socialRepo.seedFriendship({ id: 2, leftId: 44, rightId: 43, confirmed: null });
      socialRepo.seedFriendship({ id: 3, leftId: 44, rightId: 42, confirmed: null, requesterId: 44 });

      const anon = await app.inject({ method: 'GET', url: '/api/v1/members/alice/friendships' });
      expect(anon.statusCode).toBe(401);

      const selfList = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/alice/friendships' });
      expect(selfList.statusCode).toBe(200);
      expect(selfList.json().data.items.map((f: { id: string }) => f.id)).toEqual(['3', '1']);
      expect(selfList.json().data.items[0]).toMatchObject({
        requester_username: 'carol',
        target_username: 'alice',
        status: 'pending',
        confirmed: false,
      });
      expect(selfList.json().data.items[1]).toMatchObject({
        requester_username: 'alice',
        target_username: 'carol',
        status: 'confirmed',
        confirmed: true,
      });

      // Alice viewing Carol's profile sees Carol's confirmed friendships plus
      // Alice's own pending relationship with Carol, but not Carol's other pending rows.
      const carolList = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/carol/friendships' });
      expect(carolList.statusCode).toBe(200);
      expect(carolList.json().data.items.map((f: { id: string }) => f.id)).toEqual(['3', '1']);

      const missing = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/nobody/friendships',
        csrf: true,
        payload: {},
      });
      expect(missing.statusCode).toBe(404);

      const selfRequest = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/alice/friendships',
        csrf: true,
        payload: {},
      });
      expect(selfRequest.statusCode).toBe(422);

      const duplicate = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/carol/friendships',
        csrf: true,
        payload: {},
      });
      expect(duplicate.statusCode).toBe(422);

      const created = await withAuth(ctx, {
        method: 'POST',
        url: '/api/v1/members/bob/friendships',
        csrf: true,
        payload: {},
      });
      expect(created.statusCode).toBe(200);
      expect(created.json().data).toMatchObject({
        requester_username: 'alice',
        target_username: 'bob',
        status: 'pending',
        confirmed: false,
      });
      const friendshipId = created.json().data.id;

      // Requester cannot accept their own request.
      const wrongAccept = await withAuth(ctx, {
        method: 'PATCH',
        url: `/api/v1/members/bob/friendships/${friendshipId}`,
        csrf: true,
        payload: { action: 'accept' },
      });
      expect(wrongAccept.statusCode).toBe(403);

      const badAction = await withAuth(ctx, {
        method: 'PATCH',
        url: `/api/v1/members/bob/friendships/${friendshipId}`,
        csrf: true,
        payload: { action: 'explode' },
      });
      expect(badAction.statusCode).toBe(422);

      // Bob (the recipient) is authenticated for this action.
      ctx.authRepository.seedMember({ id: 43, username: 'bob', email: 'bob@example.com', name: 'Bob' });
      const bobToken = 'test-session-token-bob';
      ctx.authRepository.seedSession({
        memberId: 43,
        rawToken: bobToken,
        csrfToken: 'test-csrf-token-bob',
        createdAt: FIXED_NOW,
        expiresAt: new Date(FIXED_NOW.getTime() + 3600_000),
      });
      const bobAccept = await app.inject({
        method: 'PATCH',
        url: `/api/v1/members/alice/friendships/${friendshipId}`,
        headers: { cookie: `bw_session=${bobToken}`, 'x-csrf-token': 'test-csrf-token-bob' },
        payload: { action: 'accept' },
      });
      expect(bobAccept.statusCode).toBe(200);
      expect(bobAccept.json().data).toMatchObject({
        status: 'confirmed',
        confirmed: true,
        confirmed_at: FIXED_NOW.toISOString(),
      });

      const participantDelete = await withAuth(ctx, {
        method: 'DELETE',
        url: `/api/v1/members/alice/friendships/${friendshipId}`,
        csrf: true,
      });
      // alice is a participant; delete allowed
      expect(participantDelete.statusCode).toBe(200);
      expect(socialRepo.friendships.has(Number(friendshipId))).toBe(false);

      // decline/withdraw flow
      const pending = socialRepo.seedFriendship({ id: 11, leftId: 43, rightId: 42, confirmed: null, requesterId: 43 });
      const decline = await app.inject({
        method: 'PATCH',
        url: `/api/v1/members/bob/friendships/${pending.id}`,
        headers: { cookie: `bw_session=${bobToken}`, 'x-csrf-token': 'test-csrf-token-bob' },
        payload: { action: 'decline' },
      });
      expect(decline.statusCode).toBe(200);
      expect(socialRepo.friendships.has(11)).toBe(false);
    });

    it('includes the viewer pending relationship on another member list and rejects non-participant mutations', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;
      socialRepo.seedFriendship({
        id: 21,
        leftId: 43,
        rightId: 44,
        confirmed: new Date('2026-12-01T10:00:00.000Z'),
      });
      socialRepo.seedFriendship({
        id: 22,
        leftId: 44,
        rightId: 42,
        confirmed: null,
        requesterId: 44,
      });
      socialRepo.seedFriendship({ id: 23, leftId: 44, rightId: 43, confirmed: null });

      const carolList = await withAuth(ctx, {
        method: 'GET',
        url: '/api/v1/members/carol/friendships',
      });
      expect(carolList.statusCode).toBe(200);
      const items = carolList.json().data.items;
      expect(items.map((f: { id: string }) => f.id)).toEqual(['22', '21']);
      expect(items[0]).toMatchObject({
        requester_username: 'carol',
        target_username: 'alice',
        status: 'pending',
        confirmed: false,
      });
      expect(items[1]).toMatchObject({
        requester_username: 'bob',
        target_username: 'carol',
        status: 'confirmed',
        confirmed: true,
      });

      const patch = await withAuth(ctx, {
        method: 'PATCH',
        url: '/api/v1/members/bob/friendships/21',
        csrf: true,
        payload: { action: 'decline' },
      });
      expect(patch.statusCode).toBe(403);
      const del = await withAuth(ctx, {
        method: 'DELETE',
        url: '/api/v1/members/bob/friendships/21',
        csrf: true,
      });
      expect(del.statusCode).toBe(403);
      expect(socialRepo.friendships.has(21)).toBe(true);
    });

    it('gets friends alias by page and visitors for self only', async () => {
      const { ctx, socialRepo } = setup();
      app = ctx.app;
      socialRepo.seedFriendship({
        id: 1,
        leftId: 42,
        rightId: 44,
        confirmed: new Date('2026-12-01T10:00:00.000Z'),
      });
      socialRepo.seedVisit(42, 43, new Date('2026-12-09T10:00:00.000Z'));
      socialRepo.seedVisit(42, 44, new Date('2026-12-10T10:00:00.000Z'));
      socialRepo.seedVisit(43, 42, new Date('2026-12-11T10:00:00.000Z'));

      const friends = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/alice/friends/1' });
      expect(friends.statusCode).toBe(200);
      expect(friends.json().data.items).toHaveLength(1);
      expect(friends.json().data.items[0].target_username).toBe('carol');

      const anon = await app.inject({ method: 'GET', url: '/api/v1/members/alice/visitors/1' });
      expect(anon.statusCode).toBe(401);

      const other = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/bob/visitors/1' });
      expect(other.statusCode).toBe(403);

      const visitors = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/alice/visitors/1' });
      expect(visitors.statusCode).toBe(200);
      const items = visitors.json().data.items;
      expect(items.map((v: { visitor_username: string }) => v.visitor_username)).toEqual(['carol', 'bob']);
      expect(items[0]).toMatchObject({
        visitor_display_name: 'Caz',
        visited_at: '2026-12-10T10:00:00.000Z',
      });
      expect(visitors.json().data.pagination).toEqual({
        page: 1,
        per_page: 20,
        total: 2,
        total_pages: 1,
      });

      const badPage = await withAuth(ctx, { method: 'GET', url: '/api/v1/members/alice/visitors/0' });
      expect(badPage.statusCode).toBe(422);
    });
  });
});

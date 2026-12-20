import { describe, expect, it } from 'vitest';
import { makeTestApp } from './helpers.js';

const FORUM_HIT = {
  post_id: '5',
  thread_id: '2',
  thread_title: 'Hello',
  group_name: null,
  author: { id: '42', username: 'alice', name: 'Alice' },
  created: '2026-12-01T10:00:00.000Z',
  excerpt: 'Hello world',
  url: '/forums/s2#post5',
  visibility: null,
  deleted: false,
};

const ACTIVITY = {
  id: '7',
  title: 'Hike',
  description: 'A walk',
  address: 'Berlin',
  starts: '2026-12-21T10:00:00.000Z',
  ends: '2026-12-21T12:00:00.000Z',
  online: false,
  status: '0',
  created_by: { id: '42', username: 'alice', name: 'Alice' },
  attendees_count: 2,
  created_at: '2026-12-01T10:00:00.000Z',
};

describe('GET /api/v1/search/forums (EP-165)', () => {
  it('requires auth, rejects empty q and per_page, returns ForumSearchPage with 30/page', async () => {
    const ctx = makeTestApp();
    const anon = await ctx.app.inject({ method: 'GET', url: '/api/v1/search/forums?q=hello' });
    expect(anon.statusCode).toBe(401);

    const empty = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/forums?q=%20',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(empty.statusCode).toBe(422);

    const perPage = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/forums?q=hello&per_page=10',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(perPage.statusCode).toBe(422);

    ctx.forumSearchRepository.result = { items: [FORUM_HIT], total: 1, page: 1 };
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/forums?keyword=hello+world&page=1',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.forumSearchRepository.calls[0]).toEqual({
      q: 'hello world',
      page: 1,
      perPage: 30,
      viewerId: 42,
      isModerator: false,
    });
    const data = response.json().data;
    expect(data.query).toBe('hello world');
    expect(data.items).toEqual([FORUM_HIT]);
    expect(data.pagination).toEqual({ page: 1, per_page: 30, total: 1, total_pages: 1 });
  });

  it('derives moderator context only from forummoderator/admin rights, not unrelated volunteer rights', async () => {
    const ctx = makeTestApp();

    ctx.authRepository.setRights(42, ['forummoderator']);
    const moderator = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/forums?q=hello',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(moderator.statusCode).toBe(200);
    expect(ctx.forumSearchRepository.calls[0].isModerator).toBe(true);

    // Any volunteer right grants ROLE_ADMIN in deriveRoles, but only
    // ROLE_ADMIN_FORUMMODERATOR / ROLE_ADMIN_ADMIN may bypass forum filters.
    ctx.authRepository.setRights(42, ['words']);
    const nonModerator = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/forums?q=hello',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(nonModerator.statusCode).toBe(200);
    expect(ctx.forumSearchRepository.calls[1].isModerator).toBe(false);

    ctx.authRepository.setRights(42, ['admin']);
    const admin = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/forums?q=hello',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(admin.statusCode).toBe(200);
    expect(ctx.forumSearchRepository.calls[2].isModerator).toBe(true);
  });
});

describe('GET /api/v1/search/activities (EP-164)', () => {
  it('requires auth and rejects removed location/radius/per_page params', async () => {
    const ctx = makeTestApp();
    const anon = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/activities?q=hike',
    });
    expect(anon.statusCode).toBe(401);
    for (const query of ['q=hike&location=Berlin', 'q=hike&radius=10', 'q=hike&per_page=10']) {
      const bad = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/search/activities?${query}`,
        headers: { cookie: ctx.sessionCookie },
      });
      expect(bad.statusCode).toBe(422);
    }
  });

  it('returns empty list for empty keyword without querying and ActivitySearchPage for q/keyword alias', async () => {
    const ctx = makeTestApp();
    const empty = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/activities',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().data).toMatchObject({
      query: '',
      items: [],
      pagination: { page: 1, per_page: 20, total: 0, total_pages: 0 },
    });
    expect(ctx.activitySearchRepository.calls).toHaveLength(0);

    ctx.activitySearchRepository.result = { items: [ACTIVITY], total: 1, page: 1 };
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/activities?keyword=Hike&page=1',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.activitySearchRepository.calls[0]).toEqual({
      q: 'Hike',
      page: 1,
      perPage: 20,
    });
    const data = response.json().data;
    expect(data.query).toBe('Hike');
    expect(data.items).toEqual([ACTIVITY]);
    expect(data.pagination).toEqual({ page: 1, per_page: 20, total: 1, total_pages: 1 });
  });

  it('rejects q longer than 100 chars with 422', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/search/activities?q=${'a'.repeat(101)}`,
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(422);
  });
});

describe('GET /api/v1/search/inbox (EP-167)', () => {
  const ITEM = {
    id: 'conv-1',
    type: 'conversation',
    subject: 'Hello',
    status: 'Sent',
    folder: 'Normal',
    unread_count: 1,
    participants: [{ id: '43', username: 'bob', name: 'Bob' }],
    last_message: {
      id: '9',
      conversation_id: 'conv-1',
      subject: 'Hello',
      message: 'Hi there',
      folder: 'Normal',
      read: false,
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-01T10:00:00.000Z',
    },
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    search_snippet: { text: 'Hi there', count: 1 },
    matched_count: 1,
    match_key: 's1',
  };

  it('requires auth and is member-scoped with defaults (conversations/initiator 2/unread false/per_page 20)', async () => {
    const ctx = makeTestApp();
    const anon = await ctx.app.inject({ method: 'GET', url: '/api/v1/search/inbox?q=hi' });
    expect(anon.statusCode).toBe(401);

    ctx.inboxSearchRepository.result = { items: [ITEM], total: 1, page: 1 };
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/inbox?q=%20hi%20',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.inboxSearchRepository.calls[0]).toEqual({
      viewerId: 42,
      q: 'hi',
      folder: 'conversations',
      page: 1,
      perPage: 20,
      initiator: 2,
      unreadOnly: false,
    });
    const data = response.json().data;
    expect(data.query).toBe('hi');
    expect(data.items).toEqual([ITEM]);
    expect(data.pagination).toEqual({ page: 1, per_page: 20, total: 1, total_pages: 1 });
  });

  it('accepts all folder/initiator/unread_only/per_page filters and rejects invalid ones with 422', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url:
        '/api/v1/search/inbox?folder=requests&initiator=3&unread_only=1' +
        '&per_page=50&page=2&q=hello',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.inboxSearchRepository.calls[0]).toMatchObject({
      folder: 'requests',
      initiator: 3,
      unreadOnly: true,
      perPage: 50,
      page: 2,
    });

    for (const query of [
      'folder=all',
      'initiator=4',
      'unread_only=maybe',
      'per_page=101',
      'per_page=0',
      `q=${'a'.repeat(101)}`,
      'unknown=1',
    ]) {
      const bad = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/search/inbox?${query}`,
        headers: { cookie: ctx.sessionCookie },
      });
      expect(bad.statusCode).toBe(422);
    }
  });
});

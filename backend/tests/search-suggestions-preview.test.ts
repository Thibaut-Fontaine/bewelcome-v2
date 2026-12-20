import { describe, expect, it } from 'vitest';
import { makeTestApp } from './helpers.js';
import { SAMPLE_PREVIEW } from './search-fakes.js';

describe('GET /api/v1/search/suggestions/members (EP-182)', () => {
  it('requires session_or_bearer auth', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/suggestions/members?term=ali',
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().errors[0].code).toBe('UNAUTHORIZED');
    expect(ctx.memberSuggestionRepository.calls).toHaveLength(0);
  });

  it('returns member suggestions with contains max 10 and strips tags/trims', async () => {
    const ctx = makeTestApp();
    ctx.memberSuggestionRepository.result = [
      { id: '42', label: 'alice', value: 'alice' },
    ];
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/search/suggestions/members?term=${encodeURIComponent('  <b>ali</b> ')}`,
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({
      items: [{ id: '42', label: 'alice', value: 'alice' }],
    });
    expect(ctx.memberSuggestionRepository.calls).toEqual([
      { term: 'ali', mode: 'contains', limit: 10 },
    ]);
  });

  it('uses starts_with mode with max 20 and accepts callback without JSONP on canonical path', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/suggestions/members?term=al&mode=starts_with&callback=cb',
      headers: { authorization: `Bearer ${ctx.sessionToken}` },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.memberSuggestionRepository.calls).toEqual([
      { term: 'al', mode: 'starts_with', limit: 20 },
    ]);
    expect(response.json().data).toEqual({ items: [] });
  });

  it('returns an empty list for a blank term without querying the repository', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/suggestions/members?term=%20%20',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({ items: [] });
    expect(ctx.memberSuggestionRepository.calls).toHaveLength(0);
  });

  it('rejects unknown, removed start and invalid mode params with 422', async () => {
    const ctx = makeTestApp();
    for (const query of [
      'term=al&start=1',
      'term=al&mode=prefix',
      'term=al&unknown=1',
    ]) {
      const response = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/search/suggestions/members?${query}`,
        headers: { cookie: ctx.sessionCookie },
      });
      expect(response.statusCode).toBe(422);
      expect(response.json().errors[0].code).toBe('VALIDATION_FAILED');
    }
  });
});

describe('POST /api/v1/search/quicksearch (EP-178 compatibility, public)', () => {
  it('is public and returns the canonical MemberSuggestionList for a username/searchtext lookup', async () => {
    const ctx = makeTestApp();
    ctx.memberSuggestionRepository.result = [
      { id: '42', label: 'alice', value: 'alice' },
    ];
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/search/quicksearch',
      payload: { searchtext: '  ali ' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({
      items: [{ id: '42', label: 'alice', value: 'alice' }],
    });
    expect(ctx.memberSuggestionRepository.calls).toEqual([
      { term: 'ali', mode: 'contains', limit: 10 },
    ]);
  });

  it('accepts the legacy vars field and rejects blank/unknown bodies with 422', async () => {
    const ctx = makeTestApp();
    const viaVars = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/search/quicksearch',
      payload: { vars: 'bob' },
    });
    expect(viaVars.statusCode).toBe(200);
    expect(ctx.memberSuggestionRepository.calls[0]).toEqual({
      term: 'bob',
      mode: 'contains',
      limit: 10,
    });

    const blank = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/search/quicksearch',
      payload: { username: '   ' },
    });
    expect(blank.statusCode).toBe(422);

    const unknown = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/search/quicksearch',
      payload: { username: 'bob', extra: true },
    });
    expect(unknown.statusCode).toBe(422);
  });
});

describe('GET /api/v1/search/members/{username}/preview (EP-177)', () => {
  it('requires session_or_bearer auth', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/alice/preview',
    });
    expect(response.statusCode).toBe(401);
  });

  it('returns the typed preview without private fields and computes actions/context', async () => {
    const ctx = makeTestApp();
    ctx.memberPreviewRepository.result = {
      ...SAMPLE_PREVIEW,
      member: { ...SAMPLE_PREVIEW.member, member_id: '43', username: 'bob', profile_url: '/members/bob' },
    };
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/bob/preview?embed=1&back=%2Fsearch%2Flocations&from=search',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    const data = response.json().data;
    expect(data.member).toMatchObject({
      member_id: '43',
      username: 'bob',
      profile_url: '/members/bob',
    });
    expect(data.occupation).toBe('Engineer');
    expect(data.about_me).toBe('I like hosting travellers.');
    expect(data.languages).toEqual(['en', 'fr']);
    expect(data.hosting).toBe('yes');
    expect(data.reply_rate).toBe(75);
    expect(data.comments_count).toEqual({ total: 4, positive: 3, neutral: 1, negative: 0 });
    expect(data.pictures[0]).toMatchObject({
      id: '12',
      url: '/gallery/images/12/large',
      thumb: '/gallery/images/12/medium',
    });
    expect(data.profile_url).toBe('/members/bob');
    expect(data.actions).toMatchObject({
      can_request: true,
      can_message: true,
      request_url: '/new/request/bob',
      message_url: '/new/message/bob',
    });
    expect(data.existing_conversation).toMatchObject({
      id: 'conv-1',
      url: '/conversation/conv-1',
    });
    expect(data.context).toEqual({
      embed: true,
      leg: null,
      back: '/search/locations',
      from: 'search',
      in: null,
    });
    const raw = JSON.stringify(response.json());
    expect(raw).not.toMatch(/email|birthdate|street|house_number/i);
  });

  it('returns 404 for unknown member and 403 for a non-visible member (unless self/volunteer)', async () => {
    const ctx = makeTestApp();
    ctx.memberPreviewRepository.result = null;
    const missing = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/nobody/preview',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(missing.statusCode).toBe(404);

    ctx.memberPreviewRepository.result = {
      ...SAMPLE_PREVIEW,
      status: 'Banned',
      member: { ...SAMPLE_PREVIEW.member, member_id: '43', username: 'bob', profile_url: '/members/bob' },
    };
    const hidden = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/bob/preview',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(hidden.statusCode).toBe(403);

    // Self can always view own preview.
    ctx.memberPreviewRepository.result = {
      ...SAMPLE_PREVIEW,
      status: 'Banned',
    };
    const self = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/alice/preview',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(self.statusCode).toBe(200);

    // Volunteers (e.g. profile admin) can view non-browsable members.
    ctx.memberPreviewRepository.result = {
      ...SAMPLE_PREVIEW,
      status: 'Banned',
      member: {
        ...SAMPLE_PREVIEW.member,
        member_id: '43',
        username: 'bob',
        profile_url: '/members/bob',
      },
    };
    ctx.authRepository.setRights(42, ['profile']);
    const volunteer = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/bob/preview',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(volunteer.statusCode).toBe(200);
    expect(ctx.memberPreviewRepository.previewCalls.length).toBeGreaterThan(0);
  });

  it('suppresses duplicate actions for ?in and supports leg invite/message actions', async () => {
    const ctx = makeTestApp();
    ctx.memberPreviewRepository.result = {
      ...SAMPLE_PREVIEW,
      member: { ...SAMPLE_PREVIEW.member, member_id: '43', username: 'bob', profile_url: '/members/bob' },
    };
    const inMessage = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/bob/preview?in=message',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(inMessage.json().data.actions).toMatchObject({
      can_request: true,
      can_message: false,
      message_url: null,
    });

    const inRequest = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/bob/preview?in=request',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(inRequest.json().data.actions.can_request).toBe(false);

    ctx.memberPreviewRepository.legResult = { id: '9', lookingForHosts: true };
    const leg = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/members/bob/preview?embed=1&leg=9',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(leg.statusCode).toBe(200);
    expect(ctx.memberPreviewRepository.legCalls).toEqual([{ username: 'bob', legId: 9 }]);
    expect(leg.json().data.context.leg).toBe('9');
    expect(leg.json().data.actions).toMatchObject({
      can_invite: true,
      can_message_leg: true,
      invite_url: '/new/invitation/9',
    });
  });

  it('validates query params: unknown, invalid in/leg/back/embed -> 422', async () => {
    const ctx = makeTestApp();
    for (const query of [
      'unknown=1',
      'in=spam',
      'leg=0',
      'leg=abc',
      'back=https%3A%2F%2Fevil.example%2F',
      'embed=maybe',
    ]) {
      const response = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/search/members/alice/preview?${query}`,
        headers: { cookie: ctx.sessionCookie },
      });
      expect(response.statusCode).toBe(422);
    }
  });
});

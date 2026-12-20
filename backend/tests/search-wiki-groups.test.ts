import { describe, expect, it } from 'vitest';
import { makeTestApp } from './helpers.js';
import { SAMPLE_CATEGORY, SAMPLE_GROUP } from './search-fakes.js';

describe('GET /api/v1/search/wiki (EP-183) and /wiki/suggest', () => {
  it('requires session_or_bearer auth', async () => {
    const ctx = makeTestApp();
    const page = await ctx.app.inject({ method: 'GET', url: '/api/v1/search/wiki?q=hosting' });
    const suggest = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/wiki/suggest?q=hosting',
    });
    expect(page.statusCode).toBe(401);
    expect(suggest.statusCode).toBe(401);
  });

  it('returns empty wiki page for blank q without querying the repository', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/wiki?q=%20%20',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      query: '',
      items: [],
      exact: false,
      create_url: null,
    });
    expect(ctx.wikiSearchRepository.calls).toHaveLength(0);
  });

  it('maps wiki rows to items/exact/create_url with limit 50', async () => {
    const ctx = makeTestApp();
    ctx.wikiSearchRepository.rows = [
      {
        pagename: 'Hosting_tips',
        content: 'Some hosting tips for travellers.',
        titleMatch: true,
      },
      {
        pagename: 'WikiFrontPage',
        content: 'Welcome to the wiki.',
        titleMatch: false,
      },
    ];
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/wiki?q=Hosting_tips',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.wikiSearchRepository.calls).toEqual([{ text: 'Hosting_tips', limit: 50 }]);
    const data = response.json().data;
    expect(data.query).toBe('Hosting_tips');
    expect(data.exact).toBe(true);
    expect(data.create_url).toBeNull();
    expect(data.items).toHaveLength(2);
    expect(data.items[0]).toMatchObject({
      title: 'Hosting tips',
      url: '/wiki/Hosting_tips',
      snippet: expect.any(String),
    });
    expect(data.items[1].title).toBe('');
  });

  it('builds create_url when q is not exact/empty/slash', async () => {
    const ctx = makeTestApp();
    ctx.wikiSearchRepository.rows = [];
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/wiki?q=New%20page',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.create_url).toBe('/wiki/New_page/create');
    expect(response.json().data.exact).toBe(false);
  });

  it('suggest endpoint returns {results, create} with limit 6 and front-page title', async () => {
    const ctx = makeTestApp();
    ctx.wikiSearchRepository.rows = [
      { pagename: 'WikiFrontPage', content: 'Welcome', titleMatch: true },
      { pagename: 'Hosting', content: 'Hosting text', titleMatch: false },
    ];
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/wiki/suggest?q=Host',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.wikiSearchRepository.calls).toEqual([{ text: 'Host', limit: 6 }]);
    const data = response.json().data;
    expect(data.results).toHaveLength(2);
    expect(data.results[0].title).toBe('Wiki start page');
    expect(data.results[1].title).toBe('Hosting');
    expect(data.create).toBe('/wiki/Host/create');
  });

  it('rejects removed page/per_page and unknown params with 422', async () => {
    const ctx = makeTestApp();
    for (const query of ['q=x&page=2', 'q=x&per_page=10', 'q=x&foo=1']) {
      const response = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/search/wiki?${query}`,
        headers: { cookie: ctx.sessionCookie },
      });
      expect(response.statusCode).toBe(422);
    }
  });
});

describe('GET /api/v1/search/groups (EP-166)', () => {
  it('requires auth and returns GroupSearchPage with defaults', async () => {
    const ctx = makeTestApp();
    const anon = await ctx.app.inject({ method: 'GET', url: '/api/v1/search/groups' });
    expect(anon.statusCode).toBe(401);

    ctx.groupSearchRepository.result = {
      items: [SAMPLE_GROUP],
      total: 1,
      page: 1,
      categories: [SAMPLE_CATEGORY],
    };
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/search/groups',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.groupSearchRepository.calls[0]).toMatchObject({
      name: '',
      nameParts: [],
      category: null,
      location: null,
      locationName: null,
      order: 'nameasc',
      page: 1,
      archived: false,
      distance: 0,
      perPage: 30,
    });
    const data = response.json().data;
    expect(data.items).toEqual([SAMPLE_GROUP]);
    expect(data.categories).toEqual([SAMPLE_CATEGORY]);
    expect(data.filters).toMatchObject({
      name: '',
      category: null,
      location: null,
      order: 'nameasc',
      page: 1,
      archived: false,
      distance: 0,
    });
    expect(data.pagination).toEqual({ page: 1, per_page: 30, total: 1, total_pages: 1 });
  });

  it('normalizes filters, alias location_name and rejects invalid enums/unknown q/featured', async () => {
    const ctx = makeTestApp();
    const response = await ctx.app.inject({
      method: 'GET',
      url:
        '/api/v1/search/groups?name=Hiking+Berlin&category=3&location=2950159' +
        '&location_name=Berlin&order=membersdesc&archived=true&distance=25&page=2&per_page=10',
      headers: { cookie: ctx.sessionCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(ctx.groupSearchRepository.calls[0]).toMatchObject({
      name: 'Hiking Berlin',
      nameParts: ['Hiking', 'Berlin'],
      category: 3,
      location: 2950159,
      locationName: 'Berlin',
      order: 'membersdesc',
      archived: true,
      distance: 25,
      page: 2,
      perPage: 10,
    });

    for (const query of [
      'q=foo',
      'featured=1',
      'order=bad',
      'distance=12',
      'page=0',
      'category=abc',
      'archived=maybe',
    ]) {
      const bad = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/search/groups?${query}`,
        headers: { cookie: ctx.sessionCookie },
      });
      expect(bad.statusCode).toBe(422);
    }
  });
});

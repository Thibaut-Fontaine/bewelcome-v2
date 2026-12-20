import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { FIXED_NOW, makeTestApp } from './helpers.js';
import { FakeMemberProfileRepository, FakePublicContentRepository } from './member-fakes.js';

function setup() {
  const profileRepo = new FakeMemberProfileRepository();
  profileRepo.seed({
    id: 42,
    username: 'alice',
    email: 'alice@example.com',
    name: 'Alice Martin',
    shortName: 'Ali',
  });
  const contentRepo = new FakePublicContentRepository(profileRepo.profiles);
  contentRepo.faqCategories.push(
    { id: '1', word_code: 'faq.general', description: 'General questions', sort_order: 1 },
    { id: '2', word_code: 'faq.account', description: 'Account questions', sort_order: 2 },
  );
  contentRepo.faqs.push(
    {
      id: '10',
      category_id: '1',
      word_code: 'faq.what',
      question: 'What is BeWelcome?',
      answer: 'A hospitality network.',
      active: true,
      sort_order: 2,
    },
    {
      id: '11',
      category_id: '1',
      word_code: 'faq.how',
      question: 'How do I join?',
      answer: 'Sign up.',
      active: true,
      sort_order: 1,
    },
    {
      id: '12',
      category_id: '1',
      word_code: 'faq.old',
      question: 'Old question',
      answer: 'Hidden',
      active: false,
      sort_order: 0,
    },
  );
  contentRepo.news.push(
    {
      id: '5',
      title: 'Public news',
      text: 'Hello community',
      public: true,
      created_at: new Date('2026-12-10T10:00:00.000Z'),
      updated_at: new Date('2026-12-10T10:00:00.000Z'),
      created_by: 'Ali',
      comments_count: 1,
    },
    {
      id: '6',
      title: 'Private draft',
      text: 'Secret draft text',
      public: false,
      created_at: new Date('2026-12-11T10:00:00.000Z'),
      updated_at: new Date('2026-12-11T10:00:00.000Z'),
      created_by: 'Ali',
      comments_count: 0,
    },
  );
  contentRepo.newsComments.push({
    id: '1',
    community_news_id: '5',
    parent_id: null,
    author_id: '42',
    author_username: 'alice',
    author_name: 'Ali',
    title: 'Nice',
    text: 'Great news',
    created_at: new Date('2026-12-10T11:00:00.000Z'),
    deleted: false,
  });
  const ctx = makeTestApp({
    memberProfileRepository: profileRepo as never,
    publicContentRepository: contentRepo as never,
  });
  return { ctx, contentRepo };
}

describe('public content endpoints', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('serves static public pages without authentication using safe plain-text content', async () => {
    const { ctx } = setup();
    app = ctx.app;

    for (const [url, key] of [
      ['/api/v1/about', 'about'],
      ['/api/v1/about/commentguidelines', 'commentguidelines'],
      ['/api/v1/about/credits', 'credits'],
      ['/api/v1/about/getactive', 'getactive'],
      ['/api/v1/about/statistics', 'statistics'],
      ['/api/v1/about/thepeople', 'thepeople'],
      ['/api/v1/about/feedback', 'feedback'],
      ['/api/v1/impressum', 'impressum'],
      ['/api/v1/press-information', 'press'],
      ['/api/v1/safety', 'safety'],
      ['/api/v1/safety/basics', 'safety-basics'],
      ['/api/v1/safety/faq', 'safety-faq'],
      ['/api/v1/safety/team', 'safety-team'],
      ['/api/v1/safety/tips', 'safety-tips'],
      ['/api/v1/safety/whattodo', 'safety-whattodo'],
    ] as const) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      const data = res.json().data;
      expect(data.page.slug, url).toBe(key);
      expect(typeof data.page.title).toBe('string');
      expect(Array.isArray(data.content.sections)).toBe(true);
      expect(data.content.sections.length).toBeGreaterThan(0);
      expect(JSON.stringify(data)).not.toContain('<script');
    }

    const about = await app.inject({ method: 'GET', url: '/api/v1/about' });
    expect(about.json().data.content.sections[0]).toMatchObject({
      heading: expect.any(String),
      body: expect.any(String),
    });
  });

  it('serves locale-aware privacy/terms/datarights pages and validates locale', async () => {
    const { ctx } = setup();
    app = ctx.app;

    const privacy = await app.inject({ method: 'GET', url: '/api/v1/privacy/en' });
    expect(privacy.statusCode).toBe(200);
    expect(privacy.json().data.page).toMatchObject({ slug: 'privacy', locale: 'en' });

    const terms = await app.inject({ method: 'GET', url: '/api/v1/terms/de' });
    expect(terms.statusCode).toBe(200);
    expect(terms.json().data.page).toMatchObject({ slug: 'terms', locale: 'de' });

    const termsNew = await app.inject({ method: 'GET', url: '/api/v1/terms/new/fr' });
    expect(termsNew.statusCode).toBe(200);
    expect(termsNew.json().data.page).toMatchObject({ slug: 'terms-new', locale: 'fr' });

    const dataRights = await app.inject({ method: 'GET', url: '/api/v1/datarights/en' });
    expect(dataRights.statusCode).toBe(200);
    expect(dataRights.json().data.page.slug).toBe('datarights');

    const invalidLocale = await app.inject({ method: 'GET', url: '/api/v1/privacy/not%20a%20locale' });
    expect(invalidLocale.statusCode).toBe(422);
    const traversal = await app.inject({ method: 'GET', url: '/api/v1/terms/..%2Fadmin' });
    expect(traversal.statusCode).toBe(422);
  });

  it('GET /api/v1/faq/:category returns active FAQs ordered, category list and 404 for unknown', async () => {
    const { ctx } = setup();
    app = ctx.app;

    const res = await app.inject({ method: 'GET', url: '/api/v1/faq/faq.general' });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.page).toMatchObject({ slug: 'faq', category: 'faq.general' });
    expect(data.content.category).toMatchObject({
      id: '1',
      word_code: 'faq.general',
      description: 'General questions',
    });
    expect(data.items.map((f: { id: string }) => f.id)).toEqual(['11', '10']);
    expect(data.items[0]).toMatchObject({
      id: '11',
      category_id: '1',
      question: 'How do I join?',
      answer: 'Sign up.',
      active: true,
    });
    expect(JSON.stringify(data)).not.toContain('Old question');
    expect(data.content.categories).toHaveLength(2);

    const byId = await app.inject({ method: 'GET', url: '/api/v1/faq/1' });
    expect(byId.statusCode).toBe(200);
    expect(byId.json().data.content.category.id).toBe('1');

    const bySlug = await app.inject({ method: 'GET', url: '/api/v1/faq/general' });
    expect(bySlug.statusCode).toBe(200);
    expect(bySlug.json().data.content.category).toMatchObject({
      id: '1',
      word_code: 'faq.general',
      description: 'General questions',
    });
    expect(bySlug.json().data.items.map((f: { id: string }) => f.id)).toEqual(['11', '10']);

    const missing = await app.inject({ method: 'GET', url: '/api/v1/faq/unknown' });
    expect(missing.statusCode).toBe(404);
  });

  it('GET /api/v1/community-news lists only public news paginated and detail returns comments', async () => {
    const { ctx } = setup();
    app = ctx.app;

    const list = await app.inject({ method: 'GET', url: '/api/v1/community-news?page=1&per_page=10' });
    expect(list.statusCode).toBe(200);
    const body = list.json();
    expect(body.data.page.slug).toBe('communitynews');
    expect(body.data.items).toHaveLength(1);
    expect(body.data.items[0]).toMatchObject({
      id: '5',
      title: 'Public news',
      text: 'Hello community',
      public: true,
      created_by: 'Ali',
      comments_count: 1,
    });
    expect(body.data.pagination).toEqual({ page: 1, per_page: 10, total: 1, total_pages: 1 });
    expect(JSON.stringify(body)).not.toContain('Secret draft text');
    expect(body.meta).toMatchObject({ page: 1, per_page: 10, total: 1, total_pages: 1 });

    const detail = await app.inject({ method: 'GET', url: '/api/v1/community-news/5' });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data.content.news).toMatchObject({ id: '5', title: 'Public news' });
    expect(detail.json().data.items).toHaveLength(1);
    expect(detail.json().data.items[0]).toMatchObject({
      id: '1',
      community_news_id: '5',
      title: 'Nice',
      text: 'Great news',
      deleted: false,
      author: { id: '42', username: 'alice', name: 'Ali' },
    });

    const hidden = await app.inject({ method: 'GET', url: '/api/v1/community-news/6' });
    expect(hidden.statusCode).toBe(404);
    const badId = await app.inject({ method: 'GET', url: '/api/v1/community-news/abc' });
    expect(badId.statusCode).toBe(422);
  });

  it('POST /api/v1/community-news/:id/comments requires auth + CSRF, validates and creates a comment', async () => {
    const { ctx, contentRepo } = setup();
    app = ctx.app;

    const anon = await app.inject({
      method: 'POST',
      url: '/api/v1/community-news/5/comments',
      payload: { text: 'Hello' },
    });
    expect(anon.statusCode).toBe(401);

    const noCsrf = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/community-news/5/comments',
      headers: { cookie: ctx.sessionCookie },
      payload: { text: 'Hello' },
    });
    expect(noCsrf.statusCode).toBe(403);

    const invalid = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/community-news/5/comments',
      headers: { cookie: ctx.sessionCookie, 'x-csrf-token': ctx.csrfToken },
      payload: { title: 'No text' },
    });
    expect(invalid.statusCode).toBe(422);

    const nonPublic = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/community-news/6/comments',
      headers: { cookie: ctx.sessionCookie, 'x-csrf-token': ctx.csrfToken },
      payload: { text: 'Cannot comment' },
    });
    expect(nonPublic.statusCode).toBe(404);

    const ok = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/community-news/5/comments',
      headers: { cookie: ctx.sessionCookie, 'x-csrf-token': ctx.csrfToken },
      payload: { title: 'Thanks', text: 'Wonderful!', parent_id: '1' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data).toMatchObject({
      community_news_id: '5',
      parent_id: '1',
      title: 'Thanks',
      text: 'Wonderful!',
      deleted: false,
      created_at: FIXED_NOW.toISOString(),
      author: { id: '42', username: 'alice', name: 'Ali' },
    });
    expect(contentRepo.newsComments).toHaveLength(2);
  });

  it('POST /api/v1/community-news/:id/comments rejects missing or cross-article parent_id', async () => {
    const { ctx, contentRepo } = setup();
    app = ctx.app;
    contentRepo.news.push({
      id: '7',
      title: 'Other public news',
      text: 'Another article',
      public: true,
      created_at: new Date('2026-12-12T10:00:00.000Z'),
      updated_at: new Date('2026-12-12T10:00:00.000Z'),
      created_by: 'Ali',
      comments_count: 1,
    });
    contentRepo.newsComments.push({
      id: '2',
      community_news_id: '7',
      parent_id: null,
      author_id: '42',
      author_username: 'alice',
      author_name: 'Ali',
      title: 'Other',
      text: 'Comment on another article',
      created_at: new Date('2026-12-12T11:00:00.000Z'),
      deleted: false,
    });
    const headers = { cookie: ctx.sessionCookie, 'x-csrf-token': ctx.csrfToken };

    const missingParent = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/community-news/5/comments',
      headers,
      payload: { text: 'Reply to nothing', parent_id: '999' },
    });
    expect(missingParent.statusCode).toBe(422);
    expect(missingParent.json().errors).toEqual([
      expect.objectContaining({ field: 'parent_id' }),
    ]);

    const crossArticle = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/community-news/5/comments',
      headers,
      payload: { text: 'Reply across articles', parent_id: '2' },
    });
    expect(crossArticle.statusCode).toBe(422);
    expect(crossArticle.json().errors).toEqual([
      expect.objectContaining({ field: 'parent_id' }),
    ]);
    expect(contentRepo.newsComments).toHaveLength(2);
  });
});

import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler, csrfTokenHandler } from './handlers';
import { renderApp } from './renderApp';
import { TEST_CSRF_TOKEN } from './fixtures';
import { ABOUT_PAGE, FAQ_PAYLOAD, NEWS_COMMENTS, NEWS_DETAIL, NEWS_LIST } from './member-fixtures';

function staticPage(slug: string, title: string, body: string) {
  return {
    page: { slug, title },
    content: { sections: [{ heading: title, body }] },
    navigation: { links: [{ href: '/about', label: 'About' }] },
  };
}

describe('Public content pages', () => {
  it('renders social pages via the public API without injecting HTML and exposes footer links', async () => {
    server.use(
      http.get('*/api/v1/about', () => HttpResponse.json({ data: ABOUT_PAGE })),
    );
    renderApp('/about');

    expect(await screen.findByRole('heading', { level: 1, name: 'About BeWelcome' })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).getByText('BeWelcome is a non-profit community.')).toBeInTheDocument();
    expect(main.innerHTML).not.toContain('<script');
    expect(within(main).getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/faq/general');

    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: /^about$/i })).toHaveAttribute('href', '/about');
    expect(within(footer).getByRole('link', { name: /^faq$/i })).toHaveAttribute('href', '/faq/general');
    expect(within(footer).getByRole('link', { name: /^safety$/i })).toHaveAttribute('href', '/safety');
    expect(within(footer).getByRole('link', { name: /^privacy$/i })).toHaveAttribute('href', '/privacy/en');
    expect(within(footer).getByRole('link', { name: /^terms$/i })).toHaveAttribute('href', '/terms/en');
    expect(within(footer).getByRole('link', { name: /community news/i })).toHaveAttribute(
      'href',
      '/communitynews',
    );
  });

  it('renders safety sub-pages and localized legal pages', async () => {
    server.use(
      http.get('*/api/v1/safety/tips', () =>
        HttpResponse.json({ data: staticPage('safety-tips', 'Safety tips', 'Meet in a public place first.') }),
      ),
      http.get('*/api/v1/privacy/en', () =>
        HttpResponse.json({
          data: {
            page: { slug: 'privacy', title: 'Privacy policy', locale: 'en' },
            content: {
              sections: [
                { heading: 'Privacy policy', body: 'Email addresses are never shown on public profiles.' },
              ],
            },
            navigation: { links: [] },
          },
        }),
      ),
    );

    const first = renderApp('/safety/tips');
    expect(await screen.findByRole('heading', { level: 1, name: 'Safety tips' })).toBeInTheDocument();
    expect(screen.getByText('Meet in a public place first.')).toBeInTheDocument();
    first.unmount();

    renderApp('/privacy/en');
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument();
    expect(screen.getByText(/Email addresses are never shown/)).toBeInTheDocument();
  });

  it('renders the default /faq category and links categories by real id', async () => {
    server.use(http.get('*/api/v1/faq/general', () => HttpResponse.json({ data: FAQ_PAYLOAD })));
    renderApp('/faq');

    expect(await screen.findByRole('heading', { level: 1, name: /frequently asked questions/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'General questions' })).toHaveAttribute('href', '/faq/1');
    expect(screen.getByRole('link', { name: 'Account questions' })).toHaveAttribute('href', '/faq/2');
    expect(screen.getByText('How do I join?')).toBeInTheDocument();
    expect(screen.getByText('Sign up.')).toBeInTheDocument();
  });

  it('renders community news list and detail with comments', async () => {
    server.use(
      http.get('*/api/v1/community-news', () =>
        HttpResponse.json({
          data: {
            page: { slug: 'communitynews' },
            content: {},
            items: NEWS_LIST,
            navigation: { links: [] },
            pagination: { page: 1, per_page: 20, total: 1, total_pages: 1 },
          },
          meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
        }),
      ),
      http.get('*/api/v1/community-news/5', () =>
        HttpResponse.json({
          data: {
            page: { slug: 'communitynews', id: '5' },
            content: { news: NEWS_DETAIL },
            items: NEWS_COMMENTS,
            navigation: { links: [] },
          },
        }),
      ),
    );

    const list = renderApp('/communitynews');
    expect(await screen.findByRole('heading', { level: 1, name: /community news/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Public news' })).toHaveAttribute('href', '/communitynews/5');
    expect(screen.getByText(/Ali/)).toBeInTheDocument();
    list.unmount();

    renderApp('/communitynews/5');
    expect(await screen.findByRole('heading', { level: 1, name: 'Public news' })).toBeInTheDocument();
    expect(screen.getByText('Hello community')).toBeInTheDocument();
    expect(screen.getByText('Great news')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /log in to comment/i }).getAttribute('href')).toContain(
      '/login',
    );
  });

  it('lets an authenticated member post a community news comment with CSRF', async () => {
    const user = userEvent.setup();
    let comments = [...NEWS_COMMENTS];
    let postBody: Record<string, unknown> | undefined;
    let csrfHeader: string | null = null;
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/community-news/5', () =>
        HttpResponse.json({
          data: {
            page: { slug: 'communitynews', id: '5' },
            content: { news: NEWS_DETAIL },
            items: comments,
            navigation: { links: [] },
          },
        }),
      ),
      http.post('*/api/v1/community-news/:id/comments', async ({ request }) => {
        csrfHeader = request.headers.get('x-csrf-token');
        postBody = (await request.json()) as Record<string, unknown>;
        const created = {
          id: '2',
          community_news_id: '5',
          parent_id: null,
          author: { id: '7', username: 'camille', name: 'Camille Dupont' },
          title: typeof postBody.title === 'string' ? postBody.title : null,
          text: String(postBody.text),
          created_at: '2026-12-20T12:00:00.000Z',
          deleted: false,
        };
        comments = [...comments, created];
        return HttpResponse.json({ data: created });
      }),
    );

    renderApp('/communitynews/5');
    await screen.findByRole('heading', { level: 1, name: 'Public news' });
    await user.type(screen.getByLabelText(/^title$/i), 'Welcome');
    await user.type(screen.getByLabelText(/^comment$/i), 'Glad to be here.');
    await user.click(screen.getByRole('button', { name: /post comment/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Comment posted.');
    expect(await screen.findByText('Glad to be here.')).toBeInTheDocument();
    expect(csrfHeader).toBe(TEST_CSRF_TOKEN);
    expect(postBody).toMatchObject({ title: 'Welcome', text: 'Glad to be here.' });
  });

  it('shows a not-found error state for unknown public pages', async () => {
    server.use(
      http.get('*/api/v1/faq/missing', () =>
        HttpResponse.json({ errors: [{ code: 'NOT_FOUND', message: 'FAQ category not found.' }] }, { status: 404 }),
      ),
    );
    renderApp('/faq/missing');
    expect(await screen.findByRole('alert')).toHaveTextContent('FAQ category not found.');
  });
});

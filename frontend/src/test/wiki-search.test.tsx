import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';

describe('Wiki search page', () => {
  it('shows wiki results from EP-183 with create link', async () => {
    server.use(
      authenticatedSessionHandler(),
      http.get('*/api/v1/search/wiki', ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get('q')).toBe('Hosting');
        return HttpResponse.json({
          data: {
            query: 'Hosting',
            items: [
              {
                title: 'Hosting tips',
                url: '/wiki/Hosting_tips',
                snippet: 'How to host travellers.',
              },
            ],
            exact: false,
            create_url: '/wiki/Hosting/create',
          },
          meta: {},
        });
      }),
    );

    renderApp('/wiki/search?q=Hosting');
    expect(await screen.findByRole('heading', { level: 1, name: /wiki search/i })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /hosting tips/i })).toHaveAttribute(
      'href',
      '/wiki/Hosting_tips',
    );
    expect(screen.getByText(/how to host travellers/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /create.*hosting/i })).toHaveAttribute(
      'href',
      '/wiki/Hosting/create',
    );
  });

  it('uses the suggest endpoint while typing and navigates on submit', async () => {
    const user = userEvent.setup();
    const suggestTerms: string[] = [];
    const searchTerms: string[] = [];
    server.use(
      authenticatedSessionHandler(),
      http.get('*/api/v1/search/wiki/suggest', ({ request }) => {
        const url = new URL(request.url);
        suggestTerms.push(url.searchParams.get('q') ?? '');
        return HttpResponse.json({
          data: {
            results: [
              {
                title: 'Hosting tips',
                url: '/wiki/Hosting_tips',
                snippet: 'How to host travellers.',
              },
            ],
            create: '/wiki/Hos/create',
          },
          meta: {},
        });
      }),
      http.get('*/api/v1/search/wiki', ({ request }) => {
        const url = new URL(request.url);
        searchTerms.push(url.searchParams.get('q') ?? '');
        return HttpResponse.json({
          data: { query: 'Hos', items: [], exact: false, create_url: '/wiki/Hos/create' },
          meta: {},
        });
      }),
    );

    const { router } = renderApp('/wiki/search');
    const input = await screen.findByRole('combobox', { name: /search the wiki/i });
    await user.type(input, 'Hos');
    const option = await screen.findByRole('option', { name: /hosting tips/i });
    expect(option).toBeInTheDocument();
    expect(suggestTerms.some((term) => term === 'Hos')).toBe(true);

    await user.click(screen.getByRole('button', { name: /^search$/i }));
    expect(await screen.findByText(/wiki search/i)).toBeInTheDocument();
    expect(searchTerms).toContain('Hos');
    expect(router.state.location.searchStr).toContain('q=Hos');
    expect(await screen.findByText(/no wiki pages found/i)).toBeInTheDocument();
  });
});

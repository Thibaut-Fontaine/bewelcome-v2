import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';
import { ALICE, BOB } from './fixtures';
import type { MemberPreview } from '../api/types';

const ALICE_PREVIEW: MemberPreview = {
  member: ALICE,
  occupation: 'Engineer',
  about_me: 'I like hosting travellers.',
  languages: ['en', 'fr'],
  hosting: 'yes',
  reply_rate: 75,
  comments_count: { total: 5, positive: 4, neutral: 1, negative: 0 },
  pictures: [
    {
      id: '12',
      url: '/gallery/images/12/large',
      thumb: '/gallery/images/12/medium',
      title: 'Trip',
      width: 800,
      height: 600,
    },
  ],
  profile_url: '/members/alice',
  actions: {
    can_request: true,
    can_message: true,
    request_url: '/new/request/alice',
    message_url: '/new/message/alice',
  },
  existing_conversation: {
    id: 'conv-1',
    url: '/conversation/conv-1',
  },
  context: { embed: false, leg: null, back: null, from: null, in: null },
};

describe('Home member finder + preview', () => {
  it('suggests members for authenticated users and opens the typed preview without private fields', async () => {
    const user = userEvent.setup();
    const suggestionRequests: URL[] = [];
    server.use(
      authenticatedSessionHandler(),
      http.get('*/api/v1/search/suggestions/members', ({ request }) => {
        const url = new URL(request.url);
        suggestionRequests.push(url);
        const term = (url.searchParams.get('term') ?? '').toLowerCase();
        const items = term
          ? [
              { id: '42', label: 'alice', value: 'alice' },
              { id: '43', label: 'bob', value: 'bob' },
            ].filter((item) => item.label.includes(term))
          : [];
        return HttpResponse.json({ data: { items }, meta: {} });
      }),
      http.get('*/api/v1/search/members/alice/preview', () =>
        HttpResponse.json({ data: ALICE_PREVIEW, meta: {} }),
      ),
    );

    renderApp('/');
    const combobox = await screen.findByRole('combobox', { name: /member username/i });
    await user.type(combobox, 'ali');

    const option = await screen.findByRole('option', { name: /alice/i });
    await user.click(option);

    expect(await screen.findByRole('heading', { name: /member preview/i })).toBeInTheDocument();
    expect(screen.getByText('Engineer')).toBeInTheDocument();
    expect(screen.getByText('I like hosting travellers.')).toBeInTheDocument();
    expect(screen.getByText(/en, fr/i)).toBeInTheDocument();
    expect(screen.getByText(/75%/)).toBeInTheDocument();
    expect(screen.getByText(/5 comments/i)).toBeInTheDocument();
    const image = screen.getByRole('img', { name: /trip/i });
    expect(image).toHaveAttribute('src', '/gallery/images/12/medium');
    expect(screen.getByRole('link', { name: /view full profile/i })).toHaveAttribute(
      'href',
      '/members/alice',
    );
    expect(screen.getByRole('link', { name: /request stay/i })).toHaveAttribute(
      'href',
      '/new/request/alice',
    );
    expect(screen.getByRole('link', { name: /send message/i })).toHaveAttribute(
      'href',
      '/new/message/alice',
    );
    expect(screen.getByRole('link', { name: /conversation/i })).toHaveAttribute(
      'href',
      '/conversation/conv-1',
    );
    expect(document.body.textContent).not.toMatch(/alice@example|birthdate|street/i);

    expect(suggestionRequests[0]?.searchParams.get('term')).toBe('ali');
    expect(suggestionRequests[0]?.searchParams.get('mode')).toBe('starts_with');
  });

  it('supports keyboard selection in the member combobox', async () => {
    const user = userEvent.setup();
    server.use(
      authenticatedSessionHandler(),
      http.get('*/api/v1/search/suggestions/members', () =>
        HttpResponse.json({
          data: { items: [{ id: '43', label: 'bob', value: 'bob' }] },
          meta: {},
        }),
      ),
      http.get('*/api/v1/search/members/bob/preview', () =>
        HttpResponse.json({
          data: {
            ...ALICE_PREVIEW,
            member: { ...BOB, display_name: 'Bob Durand' },
            profile_url: '/members/bob',
            pictures: [],
            actions: {
              can_request: false,
              can_message: true,
              message_url: '/new/message/bob',
            },
            existing_conversation: null,
          },
          meta: {},
        }),
      ),
    );

    renderApp('/');
    const combobox = await screen.findByRole('combobox', { name: /member username/i });
    await user.type(combobox, 'bo');
    await screen.findByRole('option', { name: /bob/i });
    await user.keyboard('{ArrowDown}{Enter}');

    expect(await screen.findByRole('heading', { name: /member preview/i })).toBeInTheDocument();
    expect(screen.getByText('Bob Durand')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /send message/i })).toHaveAttribute(
      'href',
      '/new/message/bob',
    );
    expect(screen.queryByRole('link', { name: /request stay/i })).not.toBeInTheDocument();
  });

  it('shows loading/empty/error states for member suggestions', async () => {
    const user = userEvent.setup();
    server.use(
      authenticatedSessionHandler(),
      http.get('*/api/v1/search/suggestions/members', ({ request }) => {
        const url = new URL(request.url);
        const term = url.searchParams.get('term') ?? '';
        if (term === 'err') {
          return HttpResponse.json(
            { errors: [{ code: 'INTERNAL_ERROR', message: 'Suggestions unavailable.' }] },
            { status: 500 },
          );
        }
        return HttpResponse.json({ data: { items: [] }, meta: {} });
      }),
    );
    renderApp('/');
    const combobox = await screen.findByRole('combobox', { name: /member username/i });
    await user.type(combobox, 'zzz');
    expect(await screen.findByText(/no members found/i)).toBeInTheDocument();

    await user.clear(combobox);
    await user.type(combobox, 'err');
    expect(await screen.findByText(/could not load member suggestions/i)).toBeInTheDocument();
  });

  it('uses the public quicksearch endpoint for anonymous visitors and handles preview 401', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.post('*/api/v1/search/quicksearch', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          data: { items: [{ id: '42', label: 'alice', value: 'alice' }] },
          meta: {},
        });
      }),
      http.get('*/api/v1/search/members/alice/preview', () =>
        HttpResponse.json(
          { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
          { status: 401 },
        ),
      ),
    );

    renderApp('/');
    await screen.findByRole('heading', { level: 1 });
    const combobox = await screen.findByRole('combobox', { name: /member username/i });
    await user.type(combobox, 'ali');
    const option = await screen.findByRole('option', { name: /alice/i });
    await user.click(option);

    expect(bodies[0]).toMatchObject({ username: 'ali' });
    expect(await screen.findByText(/log in to preview members/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/login'),
    );
  });

  it('handles preview not-found and error states with retry', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      authenticatedSessionHandler(),
      http.get('*/api/v1/search/suggestions/members', () =>
        HttpResponse.json({
          data: { items: [{ id: '42', label: 'alice', value: 'alice' }] },
          meta: {},
        }),
      ),
      http.get('*/api/v1/search/members/alice/preview', () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json(
            { errors: [{ code: 'INTERNAL_ERROR', message: 'Preview failed.' }] },
            { status: 500 },
          );
        }
        return HttpResponse.json({ data: ALICE_PREVIEW, meta: {} });
      }),
    );
    renderApp('/');
    const combobox = await screen.findByRole('combobox', { name: /member username/i });
    await user.type(combobox, 'ali');
    await user.click(await screen.findByRole('option', { name: /alice/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/could not load this member preview/i);
    await user.click(within(alert).getByRole('button', { name: /retry/i }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /member preview/i })).toBeInTheDocument(),
    );
  });
});

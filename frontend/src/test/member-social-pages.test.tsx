import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler, csrfTokenHandler, unauthenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';
import { TEST_CSRF_TOKEN } from './fixtures';
import { CAMILLE_NOTE, PENDING_FRIENDSHIP, VISITORS } from './member-fixtures';

describe('Private notes page', () => {
  it('redirects anonymous visitors to login', async () => {
    server.use(unauthenticatedSessionHandler());
    const { router } = renderApp('/members/alice/notes');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.searchStr).get('returnTo')).toBe(
      '/members/alice/notes',
    );
  });

  it('lists notes, creates a note and deletes a note with CSRF', async () => {
    const user = userEvent.setup();
    let notes = [CAMILLE_NOTE];
    let postBody: Record<string, unknown> | undefined;
    let postCsrf: string | null = null;
    let deleteCsrf: string | null = null;
    const categories = ['General', 'Home'];

    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/notes', () =>
        HttpResponse.json({
          data: {
            items: notes,
            categories,
            pagination: { page: 1, per_page: 20, total: notes.length, total_pages: 1 },
          },
          meta: { page: 1, per_page: 20, total: notes.length, total_pages: 1 },
        }),
      ),
      http.post('*/api/v1/members/:username/notes', async ({ request }) => {
        postCsrf = request.headers.get('x-csrf-token');
        postBody = (await request.json()) as Record<string, unknown>;
        const created = {
          ...CAMILLE_NOTE,
          id: '10',
          category: String(postBody.category ?? ''),
          comment: String(postBody.comment),
        };
        notes = [created, ...notes];
        return HttpResponse.json({ data: created });
      }),
      http.delete('*/api/v1/members/:username/notes/:noteId', ({ request, params }) => {
        deleteCsrf = request.headers.get('x-csrf-token');
        notes = notes.filter((note) => note.id !== String(params.noteId));
        return HttpResponse.json({ data: {} });
      }),
    );

    renderApp('/members/alice/notes');
    expect(await screen.findByRole('heading', { level: 1, name: /notes about alice/i })).toBeInTheDocument();
    expect(await screen.findByText('Vegetarian, loves tea.')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Home' })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/^category$/i), 'General');
    await user.type(screen.getByLabelText(/^note$/i), 'Prefers morning arrival.');
    await user.click(screen.getByRole('button', { name: /add note/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Note added.');
    expect(await screen.findByText('Prefers morning arrival.')).toBeInTheDocument();
    expect(postCsrf).toBe(TEST_CSRF_TOKEN);
    expect(postBody).toMatchObject({ category: 'General', comment: 'Prefers morning arrival.' });

    const deleteButtons = screen.getAllByRole('button', { name: /^delete$/i });
    await user.click(deleteButtons[0]!);
    await waitFor(() => expect(screen.queryByText('Prefers morning arrival.')).not.toBeInTheDocument());
    expect(deleteCsrf).toBe(TEST_CSRF_TOKEN);
  });

  it('validates note comment client-side', async () => {
    const user = userEvent.setup();
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/notes', () =>
        HttpResponse.json({
          data: {
            items: [],
            categories: ['General'],
            pagination: { page: 1, per_page: 20, total: 0, total_pages: 0 },
          },
        }),
      ),
    );
    renderApp('/members/alice/notes');
    await screen.findByRole('heading', { level: 1, name: /notes about alice/i });
    await user.click(screen.getByRole('button', { name: /add note/i }));
    expect(await screen.findByText('Note is required.')).toBeInTheDocument();
  });
});

describe('Friendships page', () => {
  it('shows pending requests and accepts a request with CSRF', async () => {
    const user = userEvent.setup();
    let friendship = PENDING_FRIENDSHIP;
    let patchBody: Record<string, unknown> | undefined;
    let patchCsrf: string | null = null;

    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/friendships', () =>
        HttpResponse.json({
          data: {
            items: [friendship],
            pagination: { page: 1, per_page: 20, total: 1, total_pages: 1 },
          },
          meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
        }),
      ),
      http.patch('*/api/v1/members/:username/friendships/:friendId', async ({ request }) => {
        patchCsrf = request.headers.get('x-csrf-token');
        patchBody = (await request.json()) as Record<string, unknown>;
        friendship = {
          ...friendship,
          status: 'confirmed',
          confirmed: true,
          confirmed_at: '2026-12-20T12:00:00.000Z',
        };
        return HttpResponse.json({ data: friendship });
      }),
    );

    renderApp('/members/camille/friendships');
    expect(await screen.findByRole('heading', { level: 1, name: /^friendships$/i })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(await within(main).findByText(/alice/i)).toBeInTheDocument();
    expect(within(main).getByText(/status: pending/i)).toBeInTheDocument();
    await user.click(within(main).getByRole('button', { name: /^accept$/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Friendship updated.');
    expect(await within(main).findByText(/status: confirmed/i)).toBeInTheDocument();
    expect(patchCsrf).toBe(TEST_CSRF_TOKEN);
    expect(patchBody).toEqual({ action: 'accept' });
  });

  it('hides mutation actions on non-participant confirmed rows and shows the viewer pending request', async () => {
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/friendships', () =>
        HttpResponse.json({
          data: {
            items: [
              {
                id: '31',
                requester_username: 'bob',
                target_username: 'alice',
                status: 'confirmed',
                confirmed: true,
                confirmed_at: '2026-12-01T10:00:00.000Z',
                created_at: '2026-12-01T10:00:00.000Z',
                updated_at: '2026-12-01T10:00:00.000Z',
              },
              {
                id: '32',
                requester_username: 'alice',
                target_username: 'camille',
                status: 'pending',
                confirmed: false,
                confirmed_at: null,
                created_at: '2026-12-02T10:00:00.000Z',
                updated_at: '2026-12-02T10:00:00.000Z',
              },
            ],
            pagination: { page: 1, per_page: 50, total: 2, total_pages: 1 },
          },
          meta: { page: 1, per_page: 50, total: 2, total_pages: 1 },
        }),
      ),
    );

    renderApp('/members/alice/friendships');
    await screen.findByRole('heading', { level: 1, name: /^friendships$/i });
    const main = screen.getByRole('main');
    expect(await within(main).findByText(/bob.*alice/i)).toBeInTheDocument();
    expect(within(main).queryByRole('button', { name: /^remove$/i })).not.toBeInTheDocument();
    expect(within(main).getByRole('button', { name: /^accept$/i })).toBeInTheDocument();
    expect(within(main).getByRole('button', { name: /^decline$/i })).toBeInTheDocument();
    expect(within(main).queryByRole('button', { name: /add friend/i })).not.toBeInTheDocument();
  });

  it('shows Withdraw instead of Add friend for a pending request the viewer sent', async () => {
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/friendships', () =>
        HttpResponse.json({
          data: {
            items: [
              {
                id: '33',
                requester_username: 'camille',
                target_username: 'alice',
                status: 'pending',
                confirmed: false,
                confirmed_at: null,
                created_at: '2026-12-02T10:00:00.000Z',
                updated_at: '2026-12-02T10:00:00.000Z',
              },
            ],
            pagination: { page: 1, per_page: 50, total: 1, total_pages: 1 },
          },
          meta: { page: 1, per_page: 50, total: 1, total_pages: 1 },
        }),
      ),
    );

    renderApp('/members/alice/friendships');
    await screen.findByRole('heading', { level: 1, name: /^friendships$/i });
    const main = screen.getByRole('main');
    expect(await within(main).findByText(/camille.*alice/i)).toBeInTheDocument();
    expect(within(main).getByRole('button', { name: /^withdraw$/i })).toBeInTheDocument();
    expect(within(main).queryByRole('button', { name: /^remove$/i })).not.toBeInTheDocument();
    expect(within(main).queryByRole('button', { name: /add friend/i })).not.toBeInTheDocument();
  });

  it('sends a friend request from another member profile list', async () => {
    const user = userEvent.setup();
    let postBody: Record<string, unknown> | undefined;
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/friendships', () =>
        HttpResponse.json({
          data: { items: [], pagination: { page: 1, per_page: 20, total: 0, total_pages: 0 } },
        }),
      ),
      http.post('*/api/v1/members/:username/friendships', async ({ request }) => {
        postBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          data: {
            id: '20',
            requester_username: 'camille',
            target_username: 'alice',
            status: 'pending',
            confirmed: false,
            created_at: '2026-12-20T12:00:00.000Z',
            updated_at: '2026-12-20T12:00:00.000Z',
          },
        });
      }),
      http.delete('*/api/v1/members/:username/friendships/:friendId', () => HttpResponse.json({ data: {} })),
    );

    renderApp('/members/alice/friendships');
    await screen.findByRole('heading', { level: 1, name: /^friendships$/i });
    await user.click(screen.getByRole('button', { name: /add friend/i }));
    expect(await screen.findByRole('status')).toHaveTextContent('Friend request sent.');
    expect(postBody).toEqual({});
  });
});

describe('Visitors page', () => {
  it('lists visitors for the signed-in member only', async () => {
    server.use(
      authenticatedSessionHandler(),
      http.get('*/api/v1/members/:username/visitors/:page', () =>
        HttpResponse.json({
          data: {
            items: VISITORS,
            pagination: { page: 1, per_page: 20, total: 1, total_pages: 1 },
          },
          meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
        }),
      ),
    );
    renderApp('/members/camille/visitors');
    expect(await screen.findByRole('heading', { level: 1, name: /^visitors$/i })).toBeInTheDocument();
    expect(await screen.findByText('Ali')).toBeInTheDocument();
    expect(screen.getByText(/@alice/)).toBeInTheDocument();
  });

  it('blocks viewing another member visitors page', async () => {
    server.use(authenticatedSessionHandler());
    renderApp('/members/alice/visitors');
    expect(await screen.findByRole('alert')).toHaveTextContent(/only view your own visitors/i);
  });

  it('redirects anonymous visitors to login', async () => {
    server.use(unauthenticatedSessionHandler());
    const { router } = renderApp('/members/camille/visitors');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });
});

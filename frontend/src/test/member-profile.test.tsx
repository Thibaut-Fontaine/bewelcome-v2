import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler, csrfTokenHandler, unauthenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';
import { TEST_CSRF_TOKEN } from './fixtures';
import { ALICE_PROFILE, BOB_COMMENT, CAMILLE_PROFILE } from './member-fixtures';

function profileHandlers(profile = CAMILLE_PROFILE, comments = [BOB_COMMENT]) {
  return [
    http.get('*/api/v1/members/:username', () =>
      HttpResponse.json({ data: { member: profile, page: { username: profile.username }, permissions: [] } }),
    ),
    http.get('*/api/v1/members/:username/comments', () =>
      HttpResponse.json({
        data: {
          items: comments,
          pagination: { page: 1, per_page: 20, total: comments.length, total_pages: comments.length ? 1 : 0 },
        },
        meta: { request_id: 'test', page: 1, per_page: 20, total: comments.length, total_pages: comments.length ? 1 : 0 },
      }),
    ),
  ];
}

describe('Member profile page', () => {
  it('renders public profile and visible comments without private fields or comment form for guests', async () => {
    server.use(unauthenticatedSessionHandler(), ...profileHandlers());
    renderApp('/members/camille');

    expect(await screen.findByRole('heading', { level: 1, name: 'Camille Dupont' })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).getByText('I love hiking and sharing meals.')).toBeInTheDocument();
    expect(within(main).getByText('Teacher')).toBeInTheDocument();
    expect(within(main).getByText('Guest room')).toBeInTheDocument();
    expect(await within(main).findByText('Wonderful host, highly recommended.')).toBeInTheDocument();
    expect(within(main).getByText(/Bob Durand/)).toBeInTheDocument();

    const text = main.textContent ?? '';
    expect(text).not.toContain('camille@example.test');
    expect(text).not.toContain('1995-04-12');
    expect(within(main).queryByRole('button', { name: /post comment/i })).not.toBeInTheDocument();
    expect(within(main).getByRole('link', { name: /log in to comment/i })).toBeInTheDocument();
  });

  it('shows own-account navigation links on the signed-in member profile', async () => {
    server.use(authenticatedSessionHandler(), ...profileHandlers());
    renderApp('/members/camille');

    expect(await screen.findByRole('heading', { level: 1, name: 'Camille Dupont' })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: /edit profile/i })).toHaveAttribute(
      'href',
      '/members/camille/edit',
    );
    expect(within(main).getByRole('link', { name: /preferences/i })).toHaveAttribute(
      'href',
      '/members/camille/preferences',
    );
    expect(within(main).getByRole('link', { name: /account/i })).toHaveAttribute(
      'href',
      '/members/camille/account',
    );
    expect(within(main).getByRole('link', { name: /change password/i })).toHaveAttribute(
      'href',
      '/members/camille/password/change',
    );
    expect(within(main).getByRole('link', { name: /my notes/i })).toHaveAttribute(
      'href',
      '/members/camille/notes',
    );
    expect(within(main).getByRole('link', { name: /visitors/i })).toHaveAttribute(
      'href',
      '/members/camille/visitors',
    );
  });

  it('shows a 404 error state for an unknown member', async () => {
    server.use(
      unauthenticatedSessionHandler(),
      http.get('*/api/v1/members/:username', () =>
        HttpResponse.json({ errors: [{ code: 'NOT_FOUND', message: 'Member not found.' }] }, { status: 404 }),
      ),
    );
    renderApp('/members/nobody');
    expect(await screen.findByRole('alert')).toHaveTextContent('Member not found.');
  });

  it('validates and posts a comment as an authenticated member with CSRF', async () => {
    const user = userEvent.setup();
    let comments = [BOB_COMMENT];
    let postedBody: Record<string, unknown> | undefined;
    let csrfHeader: string | null = null;
    let calls = 0;

    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username', () =>
        HttpResponse.json({
          data: { member: ALICE_PROFILE, page: { username: 'alice' }, permissions: [] },
        }),
      ),
      http.get('*/api/v1/members/:username/comments', () =>
        HttpResponse.json({
          data: {
            items: comments,
            pagination: { page: 1, per_page: 20, total: comments.length, total_pages: 1 },
          },
        }),
      ),
      http.post('*/api/v1/members/:username/comments', async ({ request, params }) => {
        calls += 1;
        csrfHeader = request.headers.get('x-csrf-token');
        postedBody = (await request.json()) as Record<string, unknown>;
        const created = {
          id: '77',
          from_username: 'camille',
          from_display_name: 'Camille Dupont',
          to_username: String(params.username),
          quality: String(postedBody.quality ?? 'neutral'),
          relations: (postedBody.relations as string | null) ?? null,
          textfree: String(postedBody.comment),
          comment: String(postedBody.comment),
          created_at: '2026-12-20T12:00:00.000Z',
          updated_at: '2026-12-20T12:00:00.000Z',
        };
        comments = [created, ...comments];
        return HttpResponse.json({ data: created });
      }),
    );

    renderApp('/members/alice');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ali' })).toBeInTheDocument();

    // Empty comment is rejected client-side.
    await user.click(screen.getByRole('button', { name: /post comment/i }));
    expect(await screen.findByText('Comment is required.')).toBeInTheDocument();
    expect(calls).toBe(0);

    await user.selectOptions(screen.getByLabelText(/quality/i), 'positive');
    await user.selectOptions(screen.getByLabelText(/relation/i), 'hosted_me');
    await user.type(screen.getByLabelText(/^comment$/i), 'Lovely stay, thank you!');
    await user.click(screen.getByRole('button', { name: /post comment/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Comment posted.');
    expect(await screen.findByText('Lovely stay, thank you!')).toBeInTheDocument();
    expect(calls).toBe(1);
    expect(csrfHeader).toBe(TEST_CSRF_TOKEN);
    expect(postedBody).toMatchObject({
      quality: 'positive',
      relations: 'hosted_me',
      comment: 'Lovely stay, thank you!',
    });
    await waitFor(() => expect(screen.getByLabelText(/^comment$/i)).toHaveValue(''));
  });

  it('maps server 422 errors on comment creation to the field', async () => {
    const user = userEvent.setup();
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username', () =>
        HttpResponse.json({ data: { member: ALICE_PROFILE, page: {}, permissions: [] } }),
      ),
      http.get('*/api/v1/members/:username/comments', () =>
        HttpResponse.json({ data: { items: [], pagination: { page: 1, per_page: 20, total: 0, total_pages: 0 } } }),
      ),
      http.post('*/api/v1/members/:username/comments', () =>
        HttpResponse.json(
          { errors: [{ code: 'VALIDATION_FAILED', message: 'Comment is inappropriate.', field: 'comment' }] },
          { status: 422 },
        ),
      ),
    );
    renderApp('/members/alice');
    await screen.findByRole('heading', { level: 1, name: 'Ali' });
    await user.type(screen.getByLabelText(/^comment$/i), 'bad');
    await user.click(screen.getByRole('button', { name: /post comment/i }));
    expect(await screen.findByText('Comment is inappropriate.')).toBeInTheDocument();
  });
});

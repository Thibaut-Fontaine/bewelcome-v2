import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { csrfTokenHandler } from './handlers';
import { renderApp } from './renderApp';
import { AUTHENTICATED_SESSION, TEST_CSRF_TOKEN } from './fixtures';

describe('Header auth controls', () => {
  it('shows Login and Sign up links for anonymous visitors while keeping Search', async () => {
    renderApp('/');

    const banner = await screen.findByRole('banner');
    const login = await within(banner).findByRole('link', { name: /^login$/i });
    expect(login).toHaveAttribute('href', '/login');
    expect(within(banner).getByRole('link', { name: /^sign up$/i })).toHaveAttribute('href', '/signup');
    expect(within(banner).getByRole('link', { name: /^search$/i })).toHaveAttribute(
      'href',
      '/search/locations',
    );
  });

  it('shows the member name and Logout when authenticated, then clears them on logout with CSRF', async () => {
    const user = userEvent.setup();
    let signedIn = true;
    const logoutHeaders: Array<string | null> = [];

    server.use(
      csrfTokenHandler(),
      http.get('*/api/v1/auth/me', () =>
        signedIn
          ? HttpResponse.json({ data: AUTHENTICATED_SESSION })
          : HttpResponse.json(
              { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
              { status: 401 },
            ),
      ),
      http.post('*/api/v1/auth/logout', ({ request }) => {
        logoutHeaders.push(request.headers.get('x-csrf-token'));
        signedIn = false;
        return HttpResponse.json({ data: {} });
      }),
    );

    renderApp('/');
    const banner = await screen.findByRole('banner');
    expect(await within(banner).findByText('Camille Dupont')).toBeInTheDocument();
    expect(within(banner).queryByRole('link', { name: /^login$/i })).not.toBeInTheDocument();

    const logout = within(banner).getByRole('button', { name: /^logout$/i });
    await user.click(logout);

    expect(await within(banner).findByRole('link', { name: /^login$/i })).toHaveAttribute('href', '/login');
    await waitFor(() => expect(within(banner).queryByText('Camille Dupont')).not.toBeInTheDocument());
    expect(within(banner).getByRole('link', { name: /^sign up$/i })).toHaveAttribute('href', '/signup');
    expect(logoutHeaders[0]).toBe(TEST_CSRF_TOKEN);
  });
});

import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler, unauthenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';
import { AUTHENTICATED_SESSION } from './fixtures';

describe('Auth guard and session handling', () => {
  it('redirects unauthenticated visitors from /search/locations to /login with returnTo', async () => {
    const { router } = renderApp('/search/locations?keywords=vegan');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    const returnTo = new URLSearchParams(router.state.location.searchStr).get('returnTo');
    expect(returnTo).toBe('/search/locations?keywords=vegan');

    expect(await screen.findByLabelText(/username or email/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /search locations/i })).not.toBeInTheDocument();
  });

  it('treats a 401 session response as anonymous and redirects protected routes', async () => {
    server.use(unauthenticatedSessionHandler());
    const { router } = renderApp('/search/locations');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.searchStr).get('returnTo')).toBe(
      '/search/locations',
    );
  });

  it('allows an authenticated member to open /search/locations', async () => {
    server.use(authenticatedSessionHandler());
    renderApp('/search/locations');

    expect(await screen.findByRole('heading', { level: 1, name: /search locations/i })).toBeInTheDocument();
    const banner = screen.getAllByRole('banner')[0]!;
    expect(await within(banner).findByText('Camille Dupont')).toBeInTheDocument();
  });

  it('redirects to login and clears the header session when member search returns 401', async () => {
    let sessionValid = true;
    server.use(
      http.get('*/api/v1/auth/me', () =>
        sessionValid
          ? HttpResponse.json({ data: AUTHENTICATED_SESSION })
          : HttpResponse.json(
              { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
              { status: 401 },
            ),
      ),
      http.get('*/api/v1/search/members', () => {
        sessionValid = false;
        return HttpResponse.json(
          { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
          { status: 401 },
        );
      }),
    );

    const { router } = renderApp(
      '/search/locations?location=Berlin&location_fullname=Berlin&location_name=Berlin&location_geoname_id=2950159&location_latitude=52.52&location_longitude=13.405&location_admin_unit=false&keywords=123&distance=20&accommodation_yes=true&accommodation_no=false&can_host=2&last_active=12&order=2&direction=1&items=10&page=1',
    );

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.searchStr).get('returnTo')).toContain(
      '/search/locations',
    );

    const banner = (await screen.findAllByRole('banner'))[0]!;
    expect(await within(banner).findByRole('link', { name: /^login$/i })).toBeInTheDocument();
    expect(await screen.findByLabelText(/username or email/i)).toBeInTheDocument();
  });
});

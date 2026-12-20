import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';
import { AUTHENTICATED_LOGIN_SESSION, AUTHENTICATED_SESSION } from './fixtures';

async function submitLogin(
  user: ReturnType<typeof userEvent.setup>,
  username = 'camille',
  password = 'secret123',
) {
  await user.type(await screen.findByLabelText(/username or email/i), username);
  await user.type(screen.getByLabelText(/^password$/i), password);
  await user.click(screen.getByRole('button', { name: /^log in$/i }));
}

function sessionHandler(signedIn: () => boolean) {
  return http.get('*/api/v1/auth/me', () =>
    signedIn()
      ? HttpResponse.json({ data: AUTHENTICATED_SESSION })
      : HttpResponse.json(
          { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
          { status: 401 },
        ),
  );
}

describe('Login page', () => {
  it('renders labeled fields, links to signup/forgot, and validates required fields', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    expect(await screen.findByRole('heading', { level: 1, name: /log in/i })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: /sign up/i })).toHaveAttribute('href', '/signup');
    expect(within(main).getByRole('link', { name: /forgot password/i })).toHaveAttribute(
      'href',
      '/forgot-password',
    );

    await user.click(screen.getByRole('button', { name: /^log in$/i }));

    expect(await screen.findByText('Please enter your username or email.')).toBeInTheDocument();
    expect(screen.getByText('Please enter your password.')).toBeInTheDocument();
    expect(screen.getByLabelText(/username or email/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/^password$/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('logs in with remember me and redirects to /search/locations by default', async () => {
    const user = userEvent.setup();
    let signedIn = false;
    const loginHeaders: Array<string | null> = [];
    const loginBodies: Array<Record<string, unknown>> = [];

    server.use(
      sessionHandler(() => signedIn),
      http.post('*/api/v1/auth/login', async ({ request }) => {
        loginHeaders.push(request.headers.get('x-csrf-token'));
        loginBodies.push((await request.json()) as Record<string, unknown>);
        signedIn = true;
        return HttpResponse.json({ data: AUTHENTICATED_LOGIN_SESSION });
      }),
    );

    const { router } = renderApp('/login');
    await screen.findByLabelText(/username or email/i);
    await user.type(screen.getByLabelText(/username or email/i), 'camille');
    await user.type(screen.getByLabelText(/^password$/i), 'secret123');
    await user.click(screen.getByLabelText(/remember me/i));
    await user.click(screen.getByRole('button', { name: /^log in$/i }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/search/locations'));
    expect(await screen.findByRole('heading', { level: 1, name: /search locations/i })).toBeInTheDocument();

    const banner = screen.getAllByRole('banner')[0]!;
    expect(await within(banner).findByText('Camille Dupont')).toBeInTheDocument();
    // Public login is CSRF-exempt (no X-CSRF-Token header / anonymous csrf fetch).
    expect(loginHeaders[0]).toBeNull();
    expect(loginBodies[0]).toMatchObject({
      username: 'camille',
      password: 'secret123',
      remember_me: true,
    });
  });

  it('honors a safe same-origin returnTo path after login', async () => {
    const user = userEvent.setup();
    let signedIn = false;

    server.use(
      sessionHandler(() => signedIn),
      http.post('*/api/v1/auth/login', () => {
        signedIn = true;
        return HttpResponse.json({ data: AUTHENTICATED_LOGIN_SESSION });
      }),
    );

    const { router } = renderApp('/login?returnTo=%2F');
    await submitLogin(user);

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('rejects an external returnTo URL and falls back to /search/locations', async () => {
    const user = userEvent.setup();
    let signedIn = false;

    server.use(
      sessionHandler(() => signedIn),
      http.post('*/api/v1/auth/login', () => {
        signedIn = true;
        return HttpResponse.json({ data: AUTHENTICATED_LOGIN_SESSION });
      }),
    );

    const { router } = renderApp('/login?returnTo=https%3A%2F%2Fevil.example%2Fphish');
    await submitLogin(user);

    await waitFor(() => expect(router.state.location.pathname).toBe('/search/locations'));
  });

  it('shows a generic error on invalid credentials 401 and stays on login', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(
          { errors: [{ code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid username or password.' }] },
          { status: 401 },
        ),
      ),
    );

    const { router } = renderApp('/login');
    await submitLogin(user, 'camille', 'wrong-password');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/invalid username or password/i);
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
  });

  it('maps 422 field errors to the matching login field', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(
          {
            errors: [
              {
                code: 'VALIDATION_FAILED',
                message: 'Please enter a valid username.',
                field: 'username',
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    renderApp('/login');
    await submitLogin(user);

    expect(await screen.findByText('Please enter a valid username.')).toBeInTheDocument();
    const username = screen.getByLabelText(/username or email/i);
    expect(username).toHaveAttribute('aria-invalid', 'true');
    const describedBy = username.getAttribute('aria-describedby') ?? '';
    const errorText = describedBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    expect(errorText).toContain('Please enter a valid username.');
  });

  it('redirects an already-authenticated visitor away from /login', async () => {
    server.use(authenticatedSessionHandler());
    const { router } = renderApp('/login');

    await waitFor(() => expect(router.state.location.pathname).toBe('/search/locations'));
    expect(await screen.findByRole('heading', { level: 1, name: /search locations/i })).toBeInTheDocument();
  });
});

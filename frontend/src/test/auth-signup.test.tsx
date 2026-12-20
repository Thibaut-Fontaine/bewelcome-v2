import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { renderApp } from './renderApp';
import { AUTHENTICATED_LOGIN_SESSION, SIGNED_IN_MEMBER } from './fixtures';

async function fillSignup(
  user: ReturnType<typeof userEvent.setup>,
  values: {
    username?: string;
    email?: string;
    password?: string;
    acceptTerms?: boolean;
  } = {},
) {
  const {
    username = 'camille',
    email = 'camille@example.test',
    password = 'secret123',
    acceptTerms = true,
  } = values;
  const usernameInput = await screen.findByLabelText(/^username$/i);
  const emailInput = screen.getByLabelText(/^email$/i);
  const passwordInput = screen.getByLabelText(/^password$/i);
  if (username) await user.type(usernameInput, username);
  if (email) await user.type(emailInput, email);
  if (password) await user.type(passwordInput, password);
  if (acceptTerms) await user.click(screen.getByLabelText(/terms of use/i));
}

describe('Signup page', () => {
  it('renders labeled account fields, links to login, and validates required fields', async () => {
    const user = userEvent.setup();
    renderApp('/signup');

    expect(await screen.findByRole('heading', { level: 1, name: /sign up/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute('href', '/login');

    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText('Please enter a username.')).toBeInTheDocument();
    expect(screen.getByText('Please enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Please enter your password.')).toBeInTheDocument();
    expect(screen.getByText('Please accept the terms of use and privacy policy.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^username$/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('validates email format and password length', async () => {
    const user = userEvent.setup();
    renderApp('/signup');

    await fillSignup(user, { email: 'not-an-email', password: '123' });
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText('Please enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 8 characters.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^email$/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('submits the signup payload (CSRF-exempt), auto-logs in, and shows a pending confirmation state', async () => {
    const user = userEvent.setup();
    let headers: Headers | undefined;
    let body: Record<string, unknown> | undefined;

    server.use(
      http.post('*/api/v1/auth/signup', async ({ request }) => {
        headers = request.headers;
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          data: {
            member: SIGNED_IN_MEMBER,
            session: AUTHENTICATED_LOGIN_SESSION,
          },
        });
      }),
    );

    renderApp('/signup');
    await fillSignup(user);
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('heading', { name: /check your email/i })).toBeInTheDocument();
    expect(screen.getByText(/confirmation link to your email address/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute('href', '/login');
    // Backend signup auto-logs in and returns MemberSession; header reflects it.
    const banner = screen.getByRole('banner');
    expect(await within(banner).findByText('Camille Dupont')).toBeInTheDocument();

    // Public signup is CSRF-exempt.
    expect(headers?.get('x-csrf-token')).toBeNull();
    expect(body).toMatchObject({
      username: 'camille',
      email: 'camille@example.test',
      password: 'secret123',
      terms_privacy: true,
    });
  });

  it('maps 422 email errors onto the email field', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/signup', () =>
        HttpResponse.json(
          {
            errors: [
              {
                code: 'VALIDATION_FAILED',
                message: 'Email address is already registered.',
                field: 'email',
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    renderApp('/signup');
    await fillSignup(user);
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText('Email address is already registered.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^email$/i)).toHaveAttribute('aria-invalid', 'true');
  });
});

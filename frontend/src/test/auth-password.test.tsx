import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { renderApp } from './renderApp';

async function fillResetPasswords(
  user: ReturnType<typeof userEvent.setup>,
  password: string,
  confirmation: string,
) {
  const newPassword = await screen.findByLabelText(/^new password$/i);
  const confirmPassword = screen.getByLabelText(/^confirm password$/i);
  await user.type(newPassword, password);
  await user.type(confirmPassword, confirmation);
}

describe('Forgot password page', () => {
  it('validates the username or email field', async () => {
    const user = userEvent.setup();
    renderApp('/forgot-password');

    expect(await screen.findByRole('heading', { level: 1, name: /forgot password/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /send reset/i }));

    expect(await screen.findByText('Please enter your username or email.')).toBeInTheDocument();
    expect(screen.getByLabelText(/username or email/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('sends the public CSRF-exempt request and shows a generic anti-enumeration success message', async () => {
    const user = userEvent.setup();
    let headers: Headers | undefined;
    let body: Record<string, unknown> | undefined;

    server.use(
      http.post('*/api/v1/auth/password/forgot', async ({ request }) => {
        headers = request.headers;
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ data: {} });
      }),
    );

    renderApp('/forgot-password');
    await user.type(await screen.findByLabelText(/username or email/i), 'unknown@example.test');
    await user.click(screen.getByRole('button', { name: /send reset/i }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(
      'If an account matches that username or email, we have sent password reset instructions.',
    );
    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute('href', '/login');
    expect(headers?.get('x-csrf-token')).toBeNull();
    expect(body).toMatchObject({ username: 'unknown@example.test' });
  });
});

describe('Reset password page', () => {
  it('validates required fields, minimum length, and confirmation match without sending a request', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.post('*/api/v1/auth/password/reset/:username/:token', () => {
        calls += 1;
        return HttpResponse.json({ data: {} });
      }),
    );

    renderApp('/reset-password/camille/reset-token-123');
    expect(await screen.findByRole('heading', { level: 1, name: /reset password/i })).toBeInTheDocument();

    const submit = screen.getByRole('button', { name: /^reset password$/i });
    await user.click(submit);

    expect(await screen.findByText('Please enter a new password.')).toBeInTheDocument();
    expect(screen.getByText('Please confirm your password.')).toBeInTheDocument();

    const newPassword = screen.getByLabelText(/^new password$/i);
    const confirmPassword = screen.getByLabelText(/^confirm password$/i);

    await user.type(newPassword, '123');
    await user.type(confirmPassword, '123');
    await user.click(submit);
    expect(await screen.findByText('Password must be at least 8 characters.')).toBeInTheDocument();

    await user.clear(newPassword);
    await user.type(newPassword, 'secret123');
    await user.clear(confirmPassword);
    await user.type(confirmPassword, 'secret124');
    await user.click(submit);
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(confirmPassword).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toBe(0);
  });

  it('resets the password at the route username/token (CSRF-exempt) and shows the success state', async () => {
    const user = userEvent.setup();
    let headers: Headers | undefined;
    let body: Record<string, unknown> | undefined;
    let capturedPathname = '';
    let capturedUsername = '';
    let capturedToken = '';

    server.use(
      http.post('*/api/v1/auth/password/reset/:username/:token', async ({ request, params }) => {
        headers = request.headers;
        body = (await request.json()) as Record<string, unknown>;
        capturedPathname = new URL(request.url).pathname;
        capturedUsername = String(params.username);
        capturedToken = String(params.token);
        return HttpResponse.json({ data: {} });
      }),
    );

    renderApp('/reset-password/camille/reset-token-123');
    await fillResetPasswords(user, 'newsecret1', 'newsecret1');
    await user.click(screen.getByRole('button', { name: /^reset password$/i }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Your password has been reset. You can now log in.');
    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute('href', '/login');

    expect(capturedPathname).toBe('/api/v1/auth/password/reset/camille/reset-token-123');
    expect(capturedUsername).toBe('camille');
    expect(capturedToken).toBe('reset-token-123');
    expect(headers?.get('x-csrf-token')).toBeNull();
    expect(body).toMatchObject({ password: 'newsecret1' });
  });

  it('shows an invalid/expired token 422 error with a link to request a new reset', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/password/reset/:username/:token', () =>
        HttpResponse.json(
          {
            errors: [
              {
                code: 'VALIDATION_FAILED',
                message: 'Password reset token is invalid or expired.',
                field: 'token',
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    renderApp('/reset-password/camille/expired-token');
    await fillResetPasswords(user, 'newsecret1', 'newsecret1');
    await user.click(screen.getByRole('button', { name: /^reset password$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/invalid or expired/i);
    expect(screen.getByRole('link', { name: /request a new reset link/i })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });
});

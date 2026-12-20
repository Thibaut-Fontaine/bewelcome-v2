import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import {
  ApiError,
  getCsrfToken,
  getCurrentSession,
  loginAccount,
  logoutAccount,
  requestPasswordForgot,
  resetPassword,
  signupAccount,
} from '../api/client';
import {
  AUTHENTICATED_LOGIN_SESSION,
  AUTHENTICATED_SESSION,
  SIGNED_IN_MEMBER,
  TEST_CSRF_TOKEN,
} from './fixtures';
import { csrfTokenHandler } from './handlers';

describe('Auth API client', () => {
  it('unwraps the current session from GET /auth/me', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json({ data: AUTHENTICATED_SESSION, meta: { request_id: 'test-auth' } }),
      ),
    );

    await expect(getCurrentSession()).resolves.toMatchObject({
      authenticated: true,
      member: { username: 'camille' },
      roles: ['ROLE_USER'],
    });
  });

  it('tolerates 401 from GET /auth/me as an anonymous session', async () => {
    server.use(
      http.get('*/api/v1/auth/me', () =>
        HttpResponse.json(
          { errors: [{ code: 'UNAUTHORIZED', message: 'Authentication required.' }] },
          { status: 401 },
        ),
      ),
    );

    await expect(getCurrentSession()).resolves.toMatchObject({
      authenticated: false,
      member: null,
    });
  });

  it('tolerates an empty 200 from GET /auth/me as an anonymous session', async () => {
    server.use(http.get('*/api/v1/auth/me', () => new HttpResponse(null, { status: 200 })));

    await expect(getCurrentSession()).resolves.toMatchObject({
      authenticated: false,
      member: null,
    });
  });

  it('fetches and unwraps the CSRF token from GET /auth/csrf when authenticated', async () => {
    server.use(csrfTokenHandler());

    await expect(getCsrfToken()).resolves.toBe(TEST_CSRF_TOKEN);
  });

  it('logs in with remember me as a public CSRF-exempt mutation and returns the session', async () => {
    const requests: Array<{ headers: Headers; body: Record<string, unknown> }> = [];
    server.use(
      http.post('*/api/v1/auth/login', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        requests.push({ headers: request.headers, body });
        return HttpResponse.json({ data: AUTHENTICATED_LOGIN_SESSION });
      }),
    );

    const session = await loginAccount({
      username: 'camille',
      password: 'secret123',
      remember_me: true,
    });

    expect(session).toMatchObject({
      authenticated: true,
      member: { username: 'camille' },
      csrf_token: TEST_CSRF_TOKEN,
    });
    expect(requests).toHaveLength(1);
    // Public auth endpoints are CSRF-exempt; /auth/csrf requires a session.
    expect(requests[0]?.headers.get('x-csrf-token')).toBeNull();
    expect(requests[0]?.body).toMatchObject({
      username: 'camille',
      password: 'secret123',
      remember_me: true,
    });
  });

  it('maps invalid credentials 401 to ApiError', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(
          { errors: [{ code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid username or password.' }] },
          { status: 401 },
        ),
      ),
    );

    let caught: unknown;
    try {
      await loginAccount({ username: 'camille', password: 'wrong' });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'AUTH_INVALID_CREDENTIALS',
      message: 'Invalid username or password.',
    });
  });

  it('maps 422 field errors to ApiError.fieldErrors', async () => {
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

    let caught: unknown;
    try {
      await loginAccount({ username: '', password: 'secret123' });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    if (caught instanceof ApiError) {
      expect(caught.status).toBe(422);
      expect(caught.fieldError('username')?.message).toBe('Please enter a valid username.');
    }
  });

  it('maps account-disabled 403 and network failures to ApiError', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(
          { errors: [{ code: 'ACCOUNT_DISABLED', message: 'This account cannot sign in.' }] },
          { status: 403 },
        ),
      ),
    );

    await expect(loginAccount({ username: 'camille', password: 'secret123' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      code: 'ACCOUNT_DISABLED',
    });

    server.use(http.post('*/api/v1/auth/login', () => HttpResponse.error()));

    await expect(loginAccount({ username: 'camille', password: 'secret123' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('logs out with X-CSRF-Token', async () => {
    const headers: Array<string | null> = [];
    server.use(
      csrfTokenHandler(),
      http.post('*/api/v1/auth/logout', ({ request }) => {
        headers.push(request.headers.get('x-csrf-token'));
        return HttpResponse.json({ data: {} });
      }),
    );

    await expect(logoutAccount()).resolves.toBeUndefined();
    expect(headers[0]).toBe(TEST_CSRF_TOKEN);
  });

  it('refreshes the CSRF token once and retries logout on CSRF_TOKEN_INVALID', async () => {
    const headers: Array<string | null> = [];
    let csrfCalls = 0;
    let logoutCalls = 0;

    server.use(
      http.get('*/api/v1/auth/csrf', () => {
        csrfCalls += 1;
        return HttpResponse.json({ data: { csrf_token: `csrf-${csrfCalls}` } });
      }),
      http.post('*/api/v1/auth/logout', ({ request }) => {
        logoutCalls += 1;
        headers.push(request.headers.get('x-csrf-token'));
        if (logoutCalls === 1) {
          return HttpResponse.json(
            { errors: [{ code: 'CSRF_TOKEN_INVALID', message: 'Missing or invalid CSRF token.' }] },
            { status: 403 },
          );
        }
        return HttpResponse.json({ data: {} });
      }),
    );

    await expect(logoutAccount()).resolves.toBeUndefined();
    expect(logoutCalls).toBe(2);
    expect(csrfCalls).toBeGreaterThanOrEqual(1);
    expect(headers[1]).toMatch(/^csrf-\d+$/);
  });

  it('signs up as a public CSRF-exempt mutation and returns the MemberSession payload', async () => {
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

    const result = await signupAccount({
      username: 'camille',
      email: 'camille@example.test',
      password: 'secret123',
      terms_privacy: true,
      locale: 'en',
    });

    expect(result.member?.username).toBe('camille');
    expect(result.session).toMatchObject({
      authenticated: true,
      csrf_token: TEST_CSRF_TOKEN,
    });
    // Public signup is CSRF-exempt (CSRF header must not be required/sent).
    expect(headers?.get('x-csrf-token')).toBeNull();
    expect(body).toMatchObject({
      username: 'camille',
      email: 'camille@example.test',
      password: 'secret123',
      terms_privacy: true,
      locale: 'en',
    });
  });

  it('requests a password reset as a public CSRF-exempt mutation', async () => {
    let headers: Headers | undefined;
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('*/api/v1/auth/password/forgot', async ({ request }) => {
        headers = request.headers;
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ data: {} });
      }),
    );

    await expect(requestPasswordForgot({ username: 'unknown@example.test' })).resolves.toBeUndefined();
    expect(headers?.get('x-csrf-token')).toBeNull();
    expect(body).toMatchObject({ username: 'unknown@example.test' });
  });

  it('resets the password at the username/token path as a public CSRF-exempt mutation', async () => {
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

    await expect(
      resetPassword('camille', 'reset-token-123', { password: 'newsecret1' }),
    ).resolves.toBeUndefined();

    expect(capturedPathname).toBe('/api/v1/auth/password/reset/camille/reset-token-123');
    expect(capturedUsername).toBe('camille');
    expect(capturedToken).toBe('reset-token-123');
    expect(headers?.get('x-csrf-token')).toBeNull();
    expect(body).toMatchObject({ password: 'newsecret1' });
  });
});

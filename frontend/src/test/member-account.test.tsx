import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler, csrfTokenHandler, unauthenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';
import { TEST_CSRF_TOKEN } from './fixtures';
import { CAMILLE_ACCOUNT, CAMILLE_PROFILE, PREFERENCES_DATA } from './member-fixtures';

function editHandlers() {
  return [
    http.get('*/api/v1/members/:username', () =>
      HttpResponse.json({ data: { member: CAMILLE_PROFILE, page: {}, permissions: [] } }),
    ),
    http.get('*/api/v1/members/:username/account', () => HttpResponse.json({ data: CAMILLE_ACCOUNT })),
  ];
}

describe('Profile edit page', () => {
  it('redirects anonymous visitors to login with returnTo', async () => {
    server.use(unauthenticatedSessionHandler());
    const { router } = renderApp('/members/camille/edit');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.searchStr).get('returnTo')).toBe(
      '/members/camille/edit',
    );
  });

  it('blocks editing another member profile', async () => {
    server.use(authenticatedSessionHandler());
    renderApp('/members/alice/edit');
    expect(await screen.findByRole('alert')).toHaveTextContent(/only edit your own profile/i);
  });

  it('prefills the profile form, validates client-side and saves via PATCH with CSRF', async () => {
    const user = userEvent.setup();
    let patchBody: Record<string, unknown> | undefined;
    let csrfHeader: string | null = null;
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      ...editHandlers(),
      http.patch('*/api/v1/members/:username', async ({ request }) => {
        csrfHeader = request.headers.get('x-csrf-token');
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ data: { ...CAMILLE_PROFILE, about_me: 'Updated bio', max_guests: 3 } });
      }),
    );

    renderApp('/members/camille/edit');
    expect(await screen.findByRole('heading', { level: 1, name: /edit profile/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Camille Dupont');
    expect(screen.getByLabelText('About me')).toHaveValue('I love hiking and sharing meals.');
    expect(screen.getByLabelText('Show my age')).toBeChecked();

    const maxGuests = screen.getByLabelText(/maximum guests/i);
    await user.clear(maxGuests);
    await user.type(maxGuests, '500');
    await user.click(screen.getByRole('button', { name: /save profile/i }));
    expect(await screen.findByText(/between 0 and 100/i)).toBeInTheDocument();
    expect(patchBody).toBeUndefined();

    await user.clear(maxGuests);
    await user.type(maxGuests, '3');
    await user.clear(screen.getByLabelText('About me'));
    await user.type(screen.getByLabelText('About me'), 'Updated bio');
    await user.click(screen.getByRole('button', { name: /save profile/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Profile saved.');
    expect(csrfHeader).toBe(TEST_CSRF_TOKEN);
    expect(patchBody).toMatchObject({
      name: 'Camille Dupont',
      short_name: 'Cam',
      about_me: 'Updated bio',
      max_guests: 3,
      accommodation: 'yes',
      gender: 'female',
      birthdate: '1995-04-12',
      show_name: true,
      show_age: true,
      show_gender: true,
    });
  });

  it('shows server 422 field errors inline', async () => {
    const user = userEvent.setup();
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      ...editHandlers(),
      http.patch('*/api/v1/members/:username', () =>
        HttpResponse.json(
          { errors: [{ code: 'VALIDATION_FAILED', message: 'Short name is not allowed.', field: 'short_name' }] },
          { status: 422 },
        ),
      ),
    );
    renderApp('/members/camille/edit');
    await screen.findByRole('heading', { level: 1, name: /edit profile/i });
    await user.click(screen.getByRole('button', { name: /save profile/i }));
    expect(await screen.findByText('Short name is not allowed.')).toBeInTheDocument();
    expect(screen.getByLabelText('Short name')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('Preferences page', () => {
  it('redirects anonymous visitors and blocks other accounts', async () => {
    server.use(unauthenticatedSessionHandler());
    const { router, unmount } = renderApp('/members/camille/preferences');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    unmount();

    server.use(authenticatedSessionHandler());
    renderApp('/members/alice/preferences');
    expect(await screen.findByRole('alert')).toHaveTextContent(/only view or change your own preferences/i);
  });

  it('renders catalog preferences, saves changes with CSRF and shows success', async () => {
    const user = userEvent.setup();
    let patchBody: Record<string, unknown> | undefined;
    let csrfHeader: string | null = null;
    let current = PREFERENCES_DATA;
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/preferences', () => HttpResponse.json({ data: current })),
      http.patch('*/api/v1/members/:username/preferences', async ({ request }) => {
        csrfHeader = request.headers.get('x-csrf-token');
        patchBody = (await request.json()) as Record<string, unknown>;
        const updated = (patchBody.preferences as Record<string, string | null>) ?? {};
        current = {
          ...PREFERENCES_DATA,
          preferences: { ...PREFERENCES_DATA.preferences, ...updated },
        };
        return HttpResponse.json({ data: current });
      }),
    );

    renderApp('/members/camille/preferences');
    expect(await screen.findByRole('heading', { level: 1, name: /^preferences$/i })).toBeInTheDocument();
    const showMap = await screen.findByLabelText('Show map');
    expect(showMap).toHaveValue('Yes');
    await user.selectOptions(showMap, 'No');
    await user.selectOptions(screen.getByLabelText('Items per page'), '50');
    await user.click(screen.getByRole('button', { name: /save preferences/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Preferences saved.');
    expect(csrfHeader).toBe(TEST_CSRF_TOKEN);
    expect(patchBody).toEqual({
      preferences: {
        PreferenceShowMap: 'No',
        ItemsPerPage: '50',
        PreferenceLocalTime: '0',
      },
    });
  });

  it('shows server preference validation errors', async () => {
    const user = userEvent.setup();
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/preferences', () => HttpResponse.json({ data: PREFERENCES_DATA })),
      http.patch('*/api/v1/members/:username/preferences', () =>
        HttpResponse.json(
          {
            errors: [
              {
                code: 'VALIDATION_FAILED',
                message: 'Preference value must be one of: Yes, No.',
                field: 'preferences.PreferenceShowMap',
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );
    renderApp('/members/camille/preferences');
    await screen.findByLabelText('Show map');
    await user.click(screen.getByRole('button', { name: /save preferences/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Preference value must be one of: Yes, No.');
  });
});

describe('Account and password pages', () => {
  it('saves account display fields via PATCH account', async () => {
    const user = userEvent.setup();
    let patchBody: Record<string, unknown> | undefined;
    let csrfHeader: string | null = null;
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.get('*/api/v1/members/:username/account', () => HttpResponse.json({ data: CAMILLE_ACCOUNT })),
      http.patch('*/api/v1/members/:username/account', async ({ request }) => {
        csrfHeader = request.headers.get('x-csrf-token');
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ data: { ...CAMILLE_ACCOUNT, ...patchBody } });
      }),
    );

    renderApp('/members/camille/account');
    expect(await screen.findByRole('heading', { level: 1, name: /account settings/i })).toBeInTheDocument();
    expect(screen.getByText('camille@example.test')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Camille D.');
    await user.click(screen.getByLabelText('Show my age'));
    await user.click(screen.getByRole('button', { name: /save account/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Account saved.');
    expect(csrfHeader).toBe(TEST_CSRF_TOKEN);
    expect(patchBody).toMatchObject({
      name: 'Camille D.',
      short_name: 'Cam',
      birthdate: '1995-04-12',
      gender: 'female',
      show_name: true,
      show_age: false,
      show_gender: true,
    });
    expect(screen.getByRole('link', { name: /change password/i })).toHaveAttribute(
      'href',
      '/members/camille/password/change',
    );
  });

  it('blocks other accounts on the account page', async () => {
    server.use(authenticatedSessionHandler());
    renderApp('/members/alice/account');
    expect(await screen.findByRole('alert')).toHaveTextContent(/only view or change your own account/i);
  });

  it('validates and changes password with step-up current password and CSRF', async () => {
    const user = userEvent.setup();
    let patchBody: Record<string, unknown> | undefined;
    let csrfHeader: string | null = null;
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.patch('*/api/v1/members/:username/password', async ({ request }) => {
        csrfHeader = request.headers.get('x-csrf-token');
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ data: {} });
      }),
    );

    renderApp('/members/camille/password/change');
    expect(await screen.findByRole('heading', { level: 1, name: /change password/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^change password$/i }));
    expect(await screen.findByText('Please enter your current password.')).toBeInTheDocument();
    expect(screen.getByText('Please enter a new password.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Current password'), 'old-secret');
    await user.type(screen.getByLabelText(/^new password$/i), 'new-secret-1');
    await user.type(screen.getByLabelText(/^confirm new password$/i), 'new-secret-2');
    await user.click(screen.getByRole('button', { name: /^change password$/i }));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(patchBody).toBeUndefined();

    await user.clear(screen.getByLabelText(/^confirm new password$/i));
    await user.type(screen.getByLabelText(/^confirm new password$/i), 'new-secret-1');
    await user.click(screen.getByRole('button', { name: /^change password$/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Password changed.');
    expect(csrfHeader).toBe(TEST_CSRF_TOKEN);
    expect(patchBody).toEqual({ current: 'old-secret', password: 'new-secret-1' });
  });

  it('maps wrong current password 422 to the current password field', async () => {
    const user = userEvent.setup();
    server.use(
      authenticatedSessionHandler(),
      csrfTokenHandler(),
      http.patch('*/api/v1/members/:username/password', () =>
        HttpResponse.json(
          { errors: [{ code: 'VALIDATION_FAILED', message: 'Current password is incorrect.', field: 'current' }] },
          { status: 422 },
        ),
      ),
    );
    renderApp('/members/camille/password/change');
    await screen.findByRole('heading', { level: 1, name: /change password/i });
    await user.type(screen.getByLabelText('Current password'), 'wrong-secret');
    await user.type(screen.getByLabelText(/^new password$/i), 'new-secret-1');
    await user.type(screen.getByLabelText(/^confirm new password$/i), 'new-secret-1');
    await user.click(screen.getByRole('button', { name: /^change password$/i }));
    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true');
  });
});

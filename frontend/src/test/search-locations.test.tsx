import { beforeEach, describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from './server';
import { authenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';
import { ALICE, BOB, PARIS, resultsPage } from './fixtures';

// /search/locations is auth-guarded (session_or_bearer; SG-004 parity).
beforeEach(() => {
  server.use(authenticatedSessionHandler());
});

async function openSearchPage(path = '/search/locations') {
  const view = renderApp(path);
  await screen.findByRole('heading', { level: 1, name: /search locations/i });
  return view;
}

async function pickParis(user: ReturnType<typeof userEvent.setup>) {
  const location = await screen.findByRole('combobox', { name: /where are you going/i });
  await user.type(location, 'Par');
  const option = await screen.findByRole('option', { name: /paris, île-de-france, france/i });
  await user.click(option);
  return location;
}

describe('Search Locations page', () => {
  it('renders labeled search controls with legacy defaults and validates the location field', async () => {
    const user = userEvent.setup();
    await openSearchPage();

    const location = screen.getByRole('combobox', { name: /where are you going/i });
    expect(location).toBeInTheDocument();
    expect(screen.getByLabelText(/text to find/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^radius$/i)).toHaveValue('20');
    expect(screen.getByLabelText(/^can host$/i)).toBeChecked();
    expect(screen.getByLabelText(/^cannot host$/i)).toBeChecked();
    expect(screen.getByLabelText(/can host at least/i)).toHaveValue('1');
    expect(screen.getByLabelText(/last active/i)).toHaveValue('24');
    expect(screen.getByLabelText(/order by/i)).toHaveValue('6');
    expect(screen.getByLabelText(/direction/i)).toHaveValue('2');
    expect(screen.getByLabelText(/items per page/i)).toHaveValue('20');

    // Legacy distance -1 ("See on map", search.see_map) requires map bounds, which is deferred:
    // the option is hidden from the select, selectable 0..200 km options remain, and a helper note explains it.
    const radius = screen.getByLabelText(/^radius$/i);
    expect(within(radius).getByRole('option', { name: 'Exact location' })).toHaveValue('0');
    expect(within(radius).getByRole('option', { name: '200 km' })).toHaveValue('200');
    expect(within(radius).queryByRole('option', { name: /see on map/i })).not.toBeInTheDocument();
    expect(screen.getByText(/map view search.*not available yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /find members/i }));

    expect(await screen.findByText('Please enter a place to search.')).toBeInTheDocument();
    expect(location).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('link', { name: /alice martin/i })).not.toBeInTheDocument();
  });

  it('requires at least one accommodation option', async () => {
    const user = userEvent.setup();
    await openSearchPage();
    await pickParis(user);

    await user.click(screen.getByLabelText(/^can host$/i));
    await user.click(screen.getByLabelText(/^cannot host$/i));
    await user.click(screen.getByRole('button', { name: /find members/i }));

    expect(await screen.findByText('Please choose at least one accommodation option.')).toBeInTheDocument();
  });

  it('shows location suggestions from the API and fills the location + hidden fields on selection', async () => {
    const user = userEvent.setup();
    const { container } = await openSearchPage();

    const location = screen.getByRole('combobox', { name: /where are you going/i });
    expect(location).toHaveAttribute('aria-expanded', 'false');

    await user.type(location, 'Par');

    const listbox = await screen.findByRole('listbox', { name: /location suggestions/i });
    expect(within(listbox).getByRole('option', { name: /paris, île-de-france, france/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /lyon/i })).not.toBeInTheDocument();
    expect(location).toHaveAttribute('aria-expanded', 'true');

    await user.click(within(listbox).getByRole('option', { name: /paris, île-de-france, france/i }));

    expect(location).toHaveValue('Paris, Île-de-France, France');
    expect(location).toHaveAttribute('aria-expanded', 'false');
    expect(container.querySelector<HTMLInputElement>('input[name="location_fullname"]')?.value).toBe(
      'Paris, Île-de-France, France',
    );
    expect(container.querySelector<HTMLInputElement>('input[name="location_name"]')?.value).toBe('Paris');
    expect(container.querySelector<HTMLInputElement>('input[name="location_geoname_id"]')?.value).toBe('2988507');
    expect(container.querySelector<HTMLInputElement>('input[name="location_latitude"]')?.value).toBe('48.8566');
    expect(container.querySelector<HTMLInputElement>('input[name="location_longitude"]')?.value).toBe('2.3522');
    expect(container.querySelector<HTMLInputElement>('input[name="location_admin_unit"]')?.value).toBe('0');
  });

  it('supports keyboard selection from the location suggestion list', async () => {
    const user = userEvent.setup();
    await openSearchPage();

    const location = screen.getByRole('combobox', { name: /where are you going/i });
    await user.type(location, 'Par');
    await screen.findByRole('option', { name: /paris, île-de-france, france/i });

    await user.keyboard('{ArrowDown}{Enter}');

    await waitFor(() => expect(location).toHaveValue('Paris, Île-de-France, France'));
    expect(location).toHaveAttribute('aria-expanded', 'false');
  });

  it('submits canonical search params and renders member result cards', async () => {
    const user = userEvent.setup();
    const requests: URL[] = [];
    server.use(
      http.get('*/api/v1/search/members', ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return HttpResponse.json(resultsPage({ items: [ALICE], page: 1, perPage: 20, total: 45 }));
      }),
    );

    const { router } = await openSearchPage();
    await pickParis(user);

    await user.type(screen.getByLabelText(/text to find/i), 'vegan');
    await user.click(screen.getByLabelText(/^can host$/i));
    await user.selectOptions(screen.getByLabelText(/order by/i), '2');
    await user.click(screen.getByRole('button', { name: /find members/i }));

    const aliceLink = await screen.findByRole('link', { name: /alice martin/i });
    expect(aliceLink).toHaveAttribute('href', '/members/alice');

    const card = aliceLink.closest('li, article');
    expect(card).not.toBeNull();
    expect(card).toHaveTextContent('Paris, France');
    expect(card).toHaveTextContent('alice');
    expect(screen.queryByRole('link', { name: /bob durand/i })).not.toBeInTheDocument();
    expect(screen.getByText(/page 1 of 3/i)).toBeInTheDocument();

    expect(requests).toHaveLength(1);
    const params = requests[0]!.searchParams;
    expect(params.get('location')).toBe('Paris, Île-de-France, France');
    expect(params.get('location_fullname')).toBe('Paris, Île-de-France, France');
    expect(params.get('location_name')).toBe('Paris');
    expect(params.get('location_geoname_id')).toBe('2988507');
    expect(params.get('location_latitude')).toBe('48.8566');
    expect(params.get('location_longitude')).toBe('2.3522');
    expect(params.get('location_admin_unit')).toBe('false');
    expect(params.get('keywords')).toBe('vegan');
    expect(params.get('distance')).toBe('20');
    expect(params.get('accommodation_yes')).toBe('false');
    expect(params.get('accommodation_no')).toBe('true');
    expect(params.get('can_host')).toBe('1');
    expect(params.get('last_active')).toBe('24');
    expect(params.get('order')).toBe('2');
    expect(params.get('direction')).toBe('2');
    expect(params.get('items')).toBe('20');
    expect(params.get('page')).toBe('1');

    // App-generated URLs are canonical/unquoted (no JSON-quoted values like %222988507%22).
    expect(router.state.location.searchStr).toContain('location_geoname_id=2988507');
    expect(router.state.location.searchStr).toContain('keywords=vegan');
    expect(router.state.location.searchStr).not.toContain('%22');
  });

  it('renders the full V1 filter controls and submits canonical extended params', async () => {
    const user = userEvent.setup();
    const requests: URL[] = [];
    server.use(
      http.get('*/api/v1/search/members', ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(resultsPage({ items: [ALICE] }));
      }),
    );

    const { router } = await openSearchPage();
    await pickParis(user);

    expect(screen.getByLabelText(/minimum age/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/maximum age/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^male$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^female$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^other$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/groups/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/languages/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/minimum age/i), '24');
    await user.selectOptions(screen.getByLabelText(/maximum age/i), '40');
    await user.click(screen.getByLabelText(/^female$/i));
    await user.type(screen.getByLabelText(/groups/i), '1, 2');
    await user.type(screen.getByLabelText(/languages/i), 'en, FR');
    await user.click(screen.getByLabelText(/offers dinner/i));
    await user.click(screen.getByLabelText(/accessible/i));
    await user.click(screen.getByLabelText(/has profile picture/i));
    await user.click(screen.getByLabelText(/has about me/i));
    await user.click(screen.getByLabelText(/no smoking/i));
    await user.click(screen.getByLabelText(/no alcohol/i));
    await user.click(screen.getByLabelText(/no drugs/i));
    await user.click(screen.getByLabelText(/has comments/i));
    await user.click(screen.getByLabelText(/show map/i));
    await user.click(screen.getByLabelText(/show options/i));

    await user.click(screen.getByRole('button', { name: /find members/i }));
    expect(await screen.findByRole('link', { name: /alice martin/i })).toBeInTheDocument();

    const params = requests[0]!.searchParams;
    expect(params.get('min_age')).toBe('24');
    expect(params.get('max_age')).toBe('40');
    expect(params.getAll('gender')).toEqual(['female']);
    expect(params.get('groups')).toBe('1,2');
    expect(params.get('languages')).toBe('en,fr');
    expect(params.get('offers_dinner')).toBe('true');
    expect(params.get('accessible')).toBe('true');
    expect(params.get('has_profile_picture')).toBe('true');
    expect(params.get('has_about_me')).toBe('true');
    expect(params.get('no_smoking')).toBe('true');
    expect(params.get('no_alcohol')).toBe('true');
    expect(params.get('no_drugs')).toBe('true');
    expect(params.get('has_comments')).toBe('true');
    expect(params.get('show_map')).toBe('true');
    expect(params.get('show_options')).toBe('false');

    const url = new URL(router.state.location.href, 'http://localhost');
    expect(url.searchParams.get('min_age')).toBe('24');
    expect(url.searchParams.get('gender')).toBe('female');
    expect(url.searchParams.get('groups')).toBe('1,2');
    expect(url.searchParams.get('languages')).toBe('en,fr');
    expect(url.searchParams.get('show_map')).toBe('true');
    expect(url.searchParams.get('show_options')).toBe('false');
  });

  it('restores extended filters from a deep link and validates min/max age order', async () => {
    const requests: URL[] = [];
    server.use(
      http.get('*/api/v1/search/members', ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(resultsPage({ items: [ALICE] }));
      }),
    );

    renderApp(
      '/search/locations?location=Berlin&location_fullname=Berlin%2C+Germany&location_name=Berlin&location_geoname_id=2950159&location_latitude=52.52&location_longitude=13.405&min_age=22&max_age=36&gender=male%2Cfemale&groups=1%2C2&languages=en%2Cfr&offers_tour=true&accessible=true&has_comments=true&show_map=true&show_options=false',
    );
    await screen.findByRole('heading', { level: 1, name: /search locations/i });

    expect(screen.getByLabelText(/minimum age/i)).toHaveValue('22');
    expect(screen.getByLabelText(/maximum age/i)).toHaveValue('36');
    expect(screen.getByLabelText(/^male$/i)).toBeChecked();
    expect(screen.getByLabelText(/^female$/i)).toBeChecked();
    expect(screen.getByLabelText(/groups/i)).toHaveValue('1,2');
    expect(screen.getByLabelText(/languages/i)).toHaveValue('en,fr');
    expect(screen.getByLabelText(/offers a tour/i)).toBeChecked();
    expect(screen.getByLabelText(/accessible/i)).toBeChecked();
    expect(screen.getByLabelText(/has comments/i)).toBeChecked();
    expect(screen.getByLabelText(/show map/i)).toBeChecked();
    expect(screen.getByLabelText(/show options/i)).not.toBeChecked();

    await waitFor(() => expect(requests).toHaveLength(1));
    const params = requests[0]!.searchParams;
    expect(params.get('min_age')).toBe('22');
    expect(params.get('max_age')).toBe('36');
    expect(params.get('gender')).toBe('male,female');
    expect(params.get('groups')).toBe('1,2');
    expect(params.get('languages')).toBe('en,fr');
    expect(params.get('offers_tour')).toBe('true');

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/minimum age/i), '50');
    await user.selectOptions(screen.getByLabelText(/maximum age/i), '30');
    await user.click(screen.getByRole('button', { name: /find members/i }));
    expect(await screen.findByText(/maximum age must be greater than or equal to minimum age/i)).toBeInTheDocument();
  });

  it('shows an empty state when the API returns no members', async () => {
    const user = userEvent.setup();
    await openSearchPage();
    await pickParis(user);
    await user.type(screen.getByLabelText(/text to find/i), 'nobody');
    await user.click(screen.getByRole('button', { name: /find members/i }));

    expect(await screen.findByText(/no members found/i)).toBeInTheDocument();
    expect(screen.getByText(/try widening your search radius or changing your filters/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /alice martin/i })).not.toBeInTheDocument();
  });

  it('shows an error state with a retry action when the members API fails with 500', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get('*/api/v1/search/members', () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json(
            { errors: [{ code: 'INTERNAL_ERROR', message: 'Search is temporarily unavailable.' }] },
            { status: 500 },
          );
        }
        return HttpResponse.json(resultsPage({ items: [ALICE] }));
      }),
    );

    await openSearchPage();
    await pickParis(user);
    await user.click(screen.getByRole('button', { name: /find members/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/search is temporarily unavailable/i);

    const retry = within(alert).getByRole('button', { name: /retry/i });
    await user.click(retry);

    expect(await screen.findByRole('link', { name: /alice martin/i })).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('maps 422 API field errors to the matching form field', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/v1/search/members', () =>
        HttpResponse.json(
          {
            errors: [
              {
                code: 'VALIDATION_ERROR',
                message: 'Please select a valid location from the list.',
                field: 'location',
                details: { message_key: 'search.location.dropdown' },
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    await openSearchPage();
    await pickParis(user);
    await user.click(screen.getByRole('button', { name: /find members/i }));

    expect(await screen.findByText('Please select a valid location from the list.')).toBeInTheDocument();
    const location = screen.getByRole('combobox', { name: /where are you going/i });
    expect(location).toHaveAttribute('aria-invalid', 'true');

    const describedBy = location.getAttribute('aria-describedby') ?? '';
    expect(describedBy.length).toBeGreaterThan(0);
    const errorText = describedBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    expect(errorText).toContain('Please select a valid location from the list.');
  });

  it('requests the next page and updates results when using pagination controls', async () => {
    const user = userEvent.setup();
    const requests: URL[] = [];
    server.use(
      http.get('*/api/v1/search/members', ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        const page = Number(url.searchParams.get('page') ?? '1');
        return HttpResponse.json(
          resultsPage({ items: page === 2 ? [BOB] : [ALICE], page, perPage: 20, total: 45 }),
        );
      }),
    );

    await openSearchPage();
    await pickParis(user);
    await user.click(screen.getByRole('button', { name: /find members/i }));

    expect(await screen.findByRole('link', { name: /alice martin/i })).toBeInTheDocument();
    expect(screen.getByText(/page 1 of 3/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /previous page/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /next page/i }));

    expect(await screen.findByRole('link', { name: /bob durand/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /alice martin/i })).not.toBeInTheDocument();
    expect(screen.getByText(/page 2 of 3/i)).toBeInTheDocument();

    const lastRequest = requests[requests.length - 1];
    expect(lastRequest?.searchParams.get('page')).toBe('2');
    expect(lastRequest?.searchParams.get('location_geoname_id')).toBe('2988507');
    expect(lastRequest?.searchParams.get('items')).toBe('20');
  });

  it('restores a canonical unquoted deep link with numeric-looking values and runs the member search', async () => {
    const requests: URL[] = [];
    server.use(
      http.get('*/api/v1/search/members', ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return HttpResponse.json(resultsPage({ items: [ALICE], page: 1, perPage: 10, total: 1 }));
      }),
    );

    const { router } = renderApp(
      '/search/locations?location=Berlin&location_fullname=Berlin%2C+Berlin%2C+Germany&location_name=Berlin&location_geoname_id=2950159&location_latitude=52.52&location_longitude=13.405&location_admin_unit=false&keywords=123&distance=20&accommodation_yes=true&accommodation_no=false&can_host=2&last_active=12&order=2&direction=1&items=10&page=1',
    );
    await screen.findByRole('heading', { level: 1, name: /search locations/i });

    const location = screen.getByRole('combobox', { name: /where are you going/i });
    expect(location).toHaveValue('Berlin');
    expect(screen.getByLabelText(/text to find/i)).toHaveValue('123');
    expect(screen.getByLabelText(/^radius$/i)).toHaveValue('20');
    expect(screen.getByLabelText(/^can host$/i)).toBeChecked();
    expect(screen.getByLabelText(/^cannot host$/i)).not.toBeChecked();
    expect(screen.getByLabelText(/can host at least/i)).toHaveValue('2');
    expect(screen.getByLabelText(/last active/i)).toHaveValue('12');
    expect(screen.getByLabelText(/order by/i)).toHaveValue('2');
    expect(screen.getByLabelText(/direction/i)).toHaveValue('1');
    expect(screen.getByLabelText(/items per page/i)).toHaveValue('10');
    expect(document.querySelector<HTMLInputElement>('input[name="location_geoname_id"]')?.value).toBe('2950159');
    expect(document.querySelector<HTMLInputElement>('input[name="location_latitude"]')?.value).toBe('52.52');

    expect(await screen.findByRole('link', { name: /alice martin/i })).toHaveAttribute('href', '/members/alice');
    expect(requests).toHaveLength(1);
    const params = requests[0]!.searchParams;
    expect(params.get('location')).toBe('Berlin');
    expect(params.get('location_geoname_id')).toBe('2950159');
    expect(params.get('location_latitude')).toBe('52.52');
    expect(params.get('keywords')).toBe('123');
    expect(params.get('can_host')).toBe('2');
    expect(params.get('direction')).toBe('1');
    expect(params.get('items')).toBe('10');
    expect(params.get('page')).toBe('1');

    expect(router.state.location.searchStr).toContain('location_geoname_id=2950159');
    expect(router.state.location.searchStr).toContain('keywords=123');
    expect(router.state.location.searchStr).not.toContain('%22');
  });

  it('parses the canonical URL without dropping numeric-looking params', async () => {
    const requests: URL[] = [];
    server.use(
      http.get('*/api/v1/search/members', ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(resultsPage({ items: [ALICE] }));
      }),
    );

    renderApp('/search/locations?location=Berlin&location_geoname_id=2988507&keywords=123&distance=20&page=1&items=20');
    await screen.findByRole('heading', { level: 1, name: /search locations/i });

    expect(screen.getByRole('combobox', { name: /where are you going/i })).toHaveValue('Berlin');
    expect(screen.getByLabelText(/text to find/i)).toHaveValue('123');
    expect(screen.getByLabelText(/^radius$/i)).toHaveValue('20');
    expect(screen.getByLabelText(/items per page/i)).toHaveValue('20');
    expect(document.querySelector<HTMLInputElement>('input[name="location_geoname_id"]')?.value).toBe('2988507');
    // This shorthand omits the required picker coordinates/fullname, so no member query is issued;
    // the complete canonical deep link above runs the search. Params are preserved, not dropped.
    expect(requests).toHaveLength(0);
    expect(screen.getByText(/find hosts and travellers/i)).toBeInTheDocument();
  });

  it('re-syncs form controls when URL history changes (back and forward)', async () => {
    const user = userEvent.setup();
    const { router } = await openSearchPage();

    await pickParis(user);
    await user.type(screen.getByLabelText(/text to find/i), 'vegan');
    await user.selectOptions(screen.getByLabelText(/^radius$/i), '50');
    await user.click(screen.getByRole('button', { name: /find members/i }));
    expect(await screen.findByRole('link', { name: /alice martin/i })).toBeInTheDocument();

    await act(async () => {
      router.history.back();
    });
    await waitFor(() => expect(screen.getByRole('combobox', { name: /where are you going/i })).toHaveValue(''));
    expect(screen.getByLabelText(/text to find/i)).toHaveValue('');
    expect(screen.getByLabelText(/^radius$/i)).toHaveValue('20');
    expect(document.querySelector<HTMLInputElement>('input[name="location_geoname_id"]')?.value).toBe('');

    await act(async () => {
      router.history.forward();
    });
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: /where are you going/i })).toHaveValue(
        'Paris, Île-de-France, France',
      ),
    );
    expect(screen.getByLabelText(/text to find/i)).toHaveValue('vegan');
    expect(screen.getByLabelText(/^radius$/i)).toHaveValue('50');
    expect(document.querySelector<HTMLInputElement>('input[name="location_geoname_id"]')?.value).toBe('2988507');
  });

  it('opens the member preview panel from a member result card', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/v1/search/members/alice/preview', () =>
        HttpResponse.json({
          data: {
            member: ALICE,
            occupation: 'Engineer',
            about_me: 'I like hosting travellers.',
            languages: ['en'],
            hosting: 'yes',
            reply_rate: null,
            comments_count: { total: 5, positive: 4, neutral: 1, negative: 0 },
            pictures: [],
            profile_url: '/members/alice',
            actions: {
              can_request: true,
              can_message: true,
              request_url: '/new/request/alice',
              message_url: '/new/message/alice',
            },
            existing_conversation: null,
            context: { embed: false, leg: null, back: null, from: null, in: null },
          },
          meta: {},
        }),
      ),
    );

    await openSearchPage();
    await pickParis(user);
    await user.click(screen.getByRole('button', { name: /find members/i }));
    await screen.findByRole('link', { name: /alice martin/i });

    await user.click(screen.getByRole('button', { name: /preview alice martin/i }));
    expect(await screen.findByRole('heading', { name: /member preview/i })).toBeInTheDocument();
    expect(await screen.findByText('Engineer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /request stay/i })).toHaveAttribute(
      'href',
      '/new/request/alice',
    );
    expect(document.body.textContent).not.toMatch(/alice@example|birthdate|street/i);

    await user.click(screen.getByRole('button', { name: /close preview/i }));
    expect(screen.queryByRole('heading', { name: /member preview/i })).not.toBeInTheDocument();
  });

  it('works end-to-end with backend { data, meta } envelope responses', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/v1/search/locations/places', () =>
        HttpResponse.json({
          data: { locations: [PARIS] },
          meta: { request_id: 'test-places', timestamp: '2026-12-20T00:00:00.000Z' },
        }),
      ),
      http.get('*/api/v1/search/members', () =>
        HttpResponse.json({
          data: {
            query: { location: 'Paris, Île-de-France, France', keywords: null },
            filters: { distance: 20 },
            items: [ALICE],
            pagination: { page: 1, per_page: 20, total: 1, total_pages: 1 },
          },
          meta: {
            request_id: 'test-members',
            timestamp: '2026-12-20T00:00:00.000Z',
            page: 1,
            per_page: 20,
            total: 1,
            total_pages: 1,
          },
        }),
      ),
    );

    await openSearchPage();
    await pickParis(user);
    await user.click(screen.getByRole('button', { name: /find members/i }));

    const aliceLink = await screen.findByRole('link', { name: /alice martin/i });
    expect(aliceLink).toHaveAttribute('href', '/members/alice');
    expect(screen.getByText(/page 1 of 1/i)).toBeInTheDocument();
  });
});

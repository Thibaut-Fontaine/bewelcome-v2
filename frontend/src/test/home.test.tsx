import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from './server';
import { authenticatedSessionHandler } from './handlers';
import { renderApp } from './renderApp';

describe('Home page shell', () => {
  it('renders a primary navigation link to Search and a Search call to action on the home page', async () => {
    server.use(authenticatedSessionHandler());
    const user = userEvent.setup();
    renderApp('/');

    const main = await screen.findByRole('main');
    const nav = screen.getByRole('navigation', { name: /primary/i });
    const navSearch = within(nav).getByRole('link', { name: /^search$/i });
    expect(navSearch).toHaveAttribute('href', '/search/locations');

    expect(within(main).getByRole('heading', { level: 1 })).toBeInTheDocument();

    // The in-page call to action is part of the home landing page (missing in the phase-1 stub).
    const cta = within(main).getByRole('link', { name: /search/i });
    expect(cta).toHaveAttribute('href', '/search/locations');

    await user.click(cta);
    expect(await screen.findByRole('heading', { level: 1, name: /search locations/i })).toBeInTheDocument();
  });
});

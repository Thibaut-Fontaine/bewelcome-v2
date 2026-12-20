import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { AuthHeaderControls } from '../auth/AuthHeaderControls';

export interface AppShellProps {
  children: ReactNode;
}

const navLinkClass =
  'rounded-bw-6 px-3 py-2 text-sm font-semibold text-bw-ink hover:bg-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';

const footerLinkClass =
  'rounded-bw-4 text-sm font-medium text-bw-link underline underline-offset-2 hover:text-bw-link-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';

/**
 * Accessible app chrome: skip link, brand header, primary navigation, main
 * landmark and footer with public site links.
 */
export function AppShell({ children }: AppShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-bw-canvas-warm text-bw-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-bw-6 focus:bg-white focus:px-4 focus:py-2 focus:text-bw-link"
      >
        Skip to main content
      </a>

      <header className="border-b border-bw-border bg-bw-brand text-bw-ink">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-bw-6 font-bw-heading text-xl font-bold text-bw-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link"
          >
            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/90 font-bold text-bw-brand-dark"
            >
              B
            </span>
            BeWelcome
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Primary" className="flex flex-wrap items-center gap-1">
              <Link
                to="/"
                activeOptions={{ exact: true }}
                activeProps={{ 'aria-current': 'page' }}
                className={navLinkClass}
              >
                Home
              </Link>
              <Link to="/search/locations" activeProps={{ 'aria-current': 'page' }} className={navLinkClass}>
                Search
              </Link>
              <Link to="/communitynews" activeProps={{ 'aria-current': 'page' }} className={navLinkClass}>
                Community news
              </Link>
              <Link to="/about" activeProps={{ 'aria-current': 'page' }} className={navLinkClass}>
                About
              </Link>
              <Link
                to="/faq/$category"
                params={{ category: 'general' }}
                activeProps={{ 'aria-current': 'page' }}
                className={navLinkClass}
              >
                FAQ
              </Link>
              <Link to="/safety" activeProps={{ 'aria-current': 'page' }} className={navLinkClass}>
                Safety
              </Link>
            </nav>
            <AuthHeaderControls />
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 focus:outline-none sm:py-8"
      >
        {children}
      </main>

      <footer className="border-t border-bw-border bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-sm text-bw-muted">
          <p>BeWelcome — hospitality, travel and cultural exchange.</p>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href="/about" className={footerLinkClass}>About</a>
            <a href="/about/credits" className={footerLinkClass}>Credits</a>
            <a href="/faq/general" className={footerLinkClass}>FAQ</a>
            <a href="/safety" className={footerLinkClass}>Safety</a>
            <a href="/privacy/en" className={footerLinkClass}>Privacy</a>
            <a href="/terms/en" className={footerLinkClass}>Terms</a>
            <a href="/datarights/en" className={footerLinkClass}>Data rights</a>
            <a href="/communitynews" className={footerLinkClass}>Community news</a>
            <a href="/about/feedback" className={footerLinkClass}>Contact</a>
            <a href="/impressum" className={footerLinkClass}>Imprint</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

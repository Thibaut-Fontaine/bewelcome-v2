import { Link } from '@tanstack/react-router';
import { HomeMemberSearch } from '../features/search/HomeMemberSearch';

/**
 * Branded BeWelcome landing placeholder for the first vertical slice.
 * The full legacy home page is out of scope; this gives visitors a single
 * accessible entry point to member search.
 */
export function HomePage() {
  return (
    <section aria-labelledby="home-heading" className="space-y-6">
      <div className="rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm sm:p-10">
        <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">BeWelcome</p>
        <h1
          id="home-heading"
          className="mt-2 max-w-3xl font-bw-heading text-3xl font-bold text-bw-ink sm:text-4xl"
        >
          Travel, host and meet people
        </h1>
        <p className="mt-3 max-w-2xl text-base text-bw-muted">
          BeWelcome is a community of hosts and travellers sharing hospitality and cultural exchange. Find members
          by place to start planning your next stay.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            to="/search/locations"
            className="inline-flex items-center justify-center rounded-bw-6 bg-bw-action px-4 py-2 text-sm font-semibold text-white hover:bg-bw-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link"
          >
            Search for members
          </Link>
          <p className="text-sm text-bw-muted">Choose a city, region or country, then refine by keywords and radius.</p>
        </div>
      </div>

      <HomeMemberSearch />

      <div className="grid gap-4 sm:grid-cols-3">
        <section className="rounded-bw-8 border border-bw-border bg-white p-4" aria-labelledby="home-search-heading">
          <h2 id="home-search-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
            Search by location
          </h2>
          <p className="mt-1 text-sm text-bw-muted">
            Pick a place from the suggestion list and search within 0–200 km or an exact location.
          </p>
        </section>
        <section className="rounded-bw-8 border border-bw-border bg-white p-4" aria-labelledby="home-host-heading">
          <h2 id="home-host-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
            Find hosts
          </h2>
          <p className="mt-1 text-sm text-bw-muted">
            Filter by accommodation, minimum guest capacity, last activity and ordering.
          </p>
        </section>
        <section className="rounded-bw-8 border border-bw-border bg-white p-4" aria-labelledby="home-community-heading">
          <h2 id="home-community-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
            Community first
          </h2>
          <p className="mt-1 text-sm text-bw-muted">
            BeWelcome is built on shared hospitality and cultural exchange between members.
          </p>
        </section>
      </div>
    </section>
  );
}

export default HomePage;

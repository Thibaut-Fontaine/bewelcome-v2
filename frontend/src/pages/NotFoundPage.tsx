import { Link } from '@tanstack/react-router';

export function NotFoundPage() {
  return (
    <section aria-labelledby="not-found-heading" className="mx-auto max-w-xl space-y-4 py-8 text-center">
      <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">404</p>
      <h1 id="not-found-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
        Page not found
      </h1>
      <p className="text-base text-bw-muted">The page you requested does not exist or has moved.</p>
      <p>
        <Link
          to="/"
          className="inline-flex items-center rounded-bw-6 bg-bw-action px-4 py-2 text-sm font-semibold text-white hover:bg-bw-action-hover"
        >
          Back to home
        </Link>
      </p>
    </section>
  );
}

export default NotFoundPage;

import { useQuery } from '@tanstack/react-query';
import { listVisitors } from '../../api/client';
import {
  ErrorState,
  FormAlert,
  LoadingState,
  apiErrorMessage,
  formatDate,
  pageWideClass,
  sectionClass,
  useOwnUsernameCheck,
} from './ui';

export function VisitorsPage({ username }: { username: string }) {
  const { status, own } = useOwnUsernameCheck(username);
  const query = useQuery({
    queryKey: ['member', username, 'visitors'],
    queryFn: ({ signal }) => listVisitors(username, 1, 20, signal),
    enabled: own,
  });

  if (status === 'loading') return <LoadingState label="Checking your session…" />;
  if (!own) {
    return (
      <div className="mx-auto max-w-xl">
        <FormAlert message="You can only view your own visitors." />
      </div>
    );
  }
  if (query.isPending) return <LoadingState label="Loading visitors…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load visitors.')}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const items = query.data.items;

  return (
    <div className={pageWideClass}>
      <header>
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink">Visitors</h1>
        <p className="mt-1 text-sm text-bw-muted">Members who recently visited your profile.</p>
      </header>
      <section className={sectionClass} aria-labelledby="visitors-list-heading">
        <h2 id="visitors-list-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
          Recent visitors
        </h2>
        {items.length === 0 && <p className="text-sm text-bw-muted">No visitors yet.</p>}
        {items.length > 0 && (
          <ul className="space-y-2">
            {items.map((visitor) => (
              <li
                key={visitor.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-bw-6 border border-bw-border p-3 text-sm"
              >
                <span className="font-semibold text-bw-ink">{visitor.visitor_display_name}</span>
                <span className="text-bw-muted">@{visitor.visitor_username}</span>
                <span className="text-xs text-bw-muted">{formatDate(visitor.visited_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default VisitorsPage;

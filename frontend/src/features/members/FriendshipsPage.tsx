import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createFriendship,
  deleteFriendship,
  listFriendships,
  updateFriendship,
} from '../../api/client';
import type { Friendship } from '../../api/types';
import { useSession } from '../../auth/useSession';
import {
  ErrorState,
  FormAlert,
  FormStatus,
  LoadingState,
  apiErrorMessage,
  formatDate,
  pageWideClass,
  primaryButtonClass,
  secondaryButtonClass,
  sectionClass,
} from './ui';

export function FriendshipsPage({ username }: { username: string }) {
  const queryClient = useQueryClient();
  const { member } = useSession();
  const currentUsername = member?.username ?? '';
  const own = currentUsername.toLowerCase() === username.toLowerCase();
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();

  const query = useQuery({
    queryKey: ['member', username, 'friendships'],
    queryFn: ({ signal }) => listFriendships(username, 1, 50, signal),
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['member', username, 'friendships'] });
  };

  const update = useMutation({
    mutationFn: (input: { id: string; action: 'accept' | 'decline' | 'withdraw' | 'cancel' }) =>
      updateFriendship(username, input.id, input.action),
    onSuccess: async () => {
      setFormError(undefined);
      setStatusMessage('Friendship updated.');
      await invalidate();
    },
    onError: (error) => {
      setStatusMessage(undefined);
      setFormError(apiErrorMessage(error, 'We could not update this friendship.'));
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteFriendship(username, id),
    onSuccess: async () => {
      setFormError(undefined);
      setStatusMessage('Friendship removed.');
      await invalidate();
    },
    onError: (error) => {
      setStatusMessage(undefined);
      setFormError(apiErrorMessage(error, 'We could not remove this friendship.'));
    },
  });

  const create = useMutation({
    mutationFn: () => createFriendship(username),
    onSuccess: async () => {
      setFormError(undefined);
      setStatusMessage('Friend request sent.');
      await invalidate();
    },
    onError: (error) => {
      setStatusMessage(undefined);
      setFormError(apiErrorMessage(error, 'We could not send a friend request.'));
    },
  });

  if (query.isPending) return <LoadingState label="Loading friendships…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load friendships.')}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const items = query.data.items;
  const hasRelationWithViewer = items.some(
    (item) =>
      (item.requester_username.toLowerCase() === username.toLowerCase() &&
        item.target_username.toLowerCase() === currentUsername.toLowerCase()) ||
      (item.target_username.toLowerCase() === username.toLowerCase() &&
        item.requester_username.toLowerCase() === currentUsername.toLowerCase()),
  );

  const renderActions = (friendship: Friendship) => {
    const viewer = currentUsername.toLowerCase();
    const requester = friendship.requester_username.toLowerCase();
    const target = friendship.target_username.toLowerCase();
    const viewerIsParticipant = requester === viewer || target === viewer;
    if (!viewerIsParticipant) return null;

    if (friendship.status === 'pending') {
      if (target === viewer) {
        return (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryButtonClass}
              disabled={update.isPending}
              onClick={() => update.mutate({ id: friendship.id, action: 'accept' })}
            >
              Accept
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={update.isPending}
              onClick={() => update.mutate({ id: friendship.id, action: 'decline' })}
            >
              Decline
            </button>
          </div>
        );
      }
      if (requester === viewer) {
        return (
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={update.isPending}
            onClick={() => update.mutate({ id: friendship.id, action: 'withdraw' })}
          >
            Withdraw
          </button>
        );
      }
      return null;
    }
    if (friendship.status === 'confirmed') {
      return (
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={remove.isPending}
          onClick={() => remove.mutate(friendship.id)}
        >
          Remove
        </button>
      );
    }
    return null;
  };

  return (
    <div className={pageWideClass}>
      <header>
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink">Friendships</h1>
        <p className="mt-1 text-sm text-bw-muted">
          {own ? 'Your friends and pending requests.' : `Friendships involving ${username}.`}
        </p>
      </header>
      <FormAlert message={formError} />
      <FormStatus message={statusMessage} />

      <section className={sectionClass} aria-labelledby="friendships-list-heading">
        <h2 id="friendships-list-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
          {own ? 'Your friendships' : 'Friendships'}
        </h2>
        {items.length === 0 && <p className="text-sm text-bw-muted">No friendships yet.</p>}
        {items.length > 0 && (
          <ul className="space-y-3">
            {items.map((friendship) => (
              <li
                key={friendship.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-bw-6 border border-bw-border p-3"
              >
                <div className="text-sm text-bw-ink">
                  <p className="font-semibold">
                    {friendship.requester_username} → {friendship.target_username}
                  </p>
                  <p className="text-xs text-bw-muted">
                    Status: {friendship.status} · {formatDate(friendship.updated_at)}
                  </p>
                </div>
                {renderActions(friendship)}
              </li>
            ))}
          </ul>
        )}
      </section>

      {!own && !hasRelationWithViewer && (
        <div>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            Add friend
          </button>
        </div>
      )}
    </div>
  );
}

export default FriendshipsPage;

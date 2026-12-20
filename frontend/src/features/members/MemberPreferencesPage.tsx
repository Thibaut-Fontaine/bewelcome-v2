import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getMemberPreferences, updateMemberPreferences } from '../../api/client';
import type { PreferenceCatalogItem, PreferencesResponse } from '../../api/types';
import {
  ErrorState,
  FormAlert,
  FormStatus,
  LoadingState,
  apiErrorMessage,
  controlClass,
  labelClass,
  pageCardClass,
  primaryButtonClass,
  useOwnUsernameCheck,
} from './ui';

function preferenceLabel(item: PreferenceCatalogItem): string {
  return item.description || item.code_description || item.codename;
}

function PreferencesForm({
  username,
  data,
}: {
  username: string;
  data: PreferencesResponse;
}) {
  const queryClient = useQueryClient();
  const catalog = data.catalog ?? [];
  const initial: Record<string, string> = {};
  for (const item of catalog) {
    initial[item.codename] = data.preferences[item.codename] ?? item.default_value ?? '';
  }
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();

  const mutation = useMutation({
    mutationFn: (next: Record<string, string>) =>
      updateMemberPreferences(username, next as Record<string, string | null>),
    onSuccess: async (updated) => {
      setFormError(undefined);
      setStatusMessage('Preferences saved.');
      queryClient.setQueryData(['member', username, 'preferences'], updated);
      await queryClient.invalidateQueries({ queryKey: ['member', username, 'preferences'] });
    },
    onError: (error) => {
      setStatusMessage(undefined);
      setFormError(apiErrorMessage(error, 'We could not save your preferences.'));
    },
  });

  return (
    <form
      noValidate
      className={pageCardClass}
      onSubmit={(event) => {
        event.preventDefault();
        setFormError(undefined);
        setStatusMessage(undefined);
        mutation.mutate(values);
      }}
    >
      <header>
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink">Preferences</h1>
        <p className="mt-1 text-sm text-bw-muted">
          Choose how the site behaves for your account. Changes apply to your account only.
        </p>
      </header>
      <FormAlert message={formError} />
      <FormStatus message={statusMessage} />
      {catalog.length === 0 && <p className="text-sm text-bw-muted">No preferences are available.</p>}
      <div className="space-y-4">
        {catalog.map((item) => {
          const id = `pref-${item.codename}`;
          const label = preferenceLabel(item);
          const value = values[item.codename] ?? '';
          return (
            <div key={item.codename}>
              <label htmlFor={id} className={labelClass}>
                {label}
              </label>
              {item.possible_values.length > 0 ? (
                <select
                  id={id}
                  value={value}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setValues((current) => ({ ...current, [item.codename]: nextValue }));
                  }}
                  className={controlClass}
                >
                  {item.possible_values.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={id}
                  type="text"
                  value={value}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setValues((current) => ({ ...current, [item.codename]: nextValue }));
                  }}
                  className={controlClass}
                />
              )}
              {item.code_description && item.code_description !== label && (
                <p className="mt-1 text-xs text-bw-muted">{item.code_description}</p>
              )}
            </div>
          );
        })}
      </div>
      <button type="submit" className={primaryButtonClass} disabled={mutation.isPending}>
        Save preferences
      </button>
    </form>
  );
}

export function MemberPreferencesPage({ username }: { username: string }) {
  const { status, own } = useOwnUsernameCheck(username);
  const query = useQuery({
    queryKey: ['member', username, 'preferences'],
    queryFn: ({ signal }) => getMemberPreferences(username, signal),
    enabled: own,
  });

  if (status === 'loading') return <LoadingState label="Checking your session…" />;
  if (!own) {
    return (
      <div className="mx-auto max-w-xl">
        <FormAlert message="You can only view or change your own preferences." />
      </div>
    );
  }
  if (query.isPending) return <LoadingState label="Loading preferences…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load preferences.')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <PreferencesForm username={username} data={query.data} />;
}

export default MemberPreferencesPage;

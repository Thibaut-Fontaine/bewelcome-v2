import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { getMemberAccount, updateMemberAccount } from '../../api/client';
import type { AccountUpdatePayload, MemberAccount } from '../../api/types';
import {
  ErrorState,
  FieldError,
  FormAlert,
  FormStatus,
  LoadingState,
  apiErrorMessage,
  controlClass,
  fieldErrorsOf,
  isValidDateInput,
  labelClass,
  linkClass,
  pageCardClass,
  primaryButtonClass,
  useOwnUsernameCheck,
} from './ui';

const accountSchema = z.object({
  name: z.string().max(100, { message: 'Name must be at most 100 characters long.' }),
  short_name: z.string().max(100, { message: 'Short name must be at most 100 characters long.' }),
  birthdate: z
    .string()
    .refine((value) => value === '' || isValidDateInput(value), {
      message: 'Birthdate must be a valid date in YYYY-MM-DD format.',
    }),
  gender: z.enum(['', 'male', 'female', 'other']),
  show_name: z.boolean(),
  show_age: z.boolean(),
  show_gender: z.boolean(),
});

type AccountFormValues = z.infer<typeof accountSchema>;

const ACCOUNT_FIELDS: ReadonlyArray<keyof AccountFormValues> = [
  'name',
  'short_name',
  'birthdate',
  'gender',
  'show_name',
  'show_age',
  'show_gender',
];

function toFormValues(account: MemberAccount): AccountFormValues {
  return {
    name: account.name ?? '',
    short_name: account.short_name ?? '',
    birthdate: account.birthdate ?? '',
    gender: account.gender ?? '',
    show_name: account.show_name,
    show_age: account.show_age,
    show_gender: account.show_gender,
  };
}

function toPayload(values: AccountFormValues): AccountUpdatePayload {
  return {
    name: values.name.trim() === '' ? null : values.name,
    short_name: values.short_name.trim() === '' ? null : values.short_name,
    birthdate: values.birthdate.trim() === '' ? null : values.birthdate.trim(),
    gender: values.gender === '' ? null : values.gender,
    show_name: values.show_name,
    show_age: values.show_age,
    show_gender: values.show_gender,
  };
}

function AccountForm({ username, account }: { username: string; account: MemberAccount }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<AccountFormValues>({
    resolver: zodResolver(accountSchema),
    defaultValues: toFormValues(account),
  });

  const mutation = useMutation({
    mutationFn: (values: AccountFormValues) => updateMemberAccount(username, toPayload(values)),
    onSuccess: async (updated) => {
      setFormError(undefined);
      setStatusMessage('Account saved.');
      queryClient.setQueryData(['member', username, 'account'], updated);
      await queryClient.invalidateQueries({ queryKey: ['member', username] });
    },
    onError: (error) => {
      setStatusMessage(undefined);
      let mapped = false;
      for (const fieldError of fieldErrorsOf(error)) {
        if ((ACCOUNT_FIELDS as readonly string[]).includes(fieldError.field ?? '')) {
          setError(fieldError.field as keyof AccountFormValues, {
            type: 'server',
            message: fieldError.message,
          });
          mapped = true;
        }
      }
      if (!mapped) setFormError(apiErrorMessage(error, 'We could not save your account.'));
    },
  });

  return (
    <form
      noValidate
      className={pageCardClass}
      onSubmit={handleSubmit((values) => {
        setFormError(undefined);
        setStatusMessage(undefined);
        mutation.mutate(values);
      })}
    >
      <header className="space-y-1">
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink">Account settings</h1>
        <p className="text-sm text-bw-muted">
          Manage your sign-in identity and profile display settings.
        </p>
      </header>
      <FormAlert message={formError} />
      <FormStatus message={statusMessage} />

      <section className="space-y-2 rounded-bw-6 border border-bw-border p-4" aria-labelledby="account-email-heading">
        <h2 id="account-email-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
          Email
        </h2>
        <p className="text-sm text-bw-ink">{account.email}</p>
        <p className="text-xs text-bw-muted">
          {account.email_confirmed ? 'Email confirmed' : 'Email not confirmed'} · Signed in as @{account.username}
        </p>
        <p className="text-xs text-bw-muted">
          Changing your email address requires a signed confirmation link; that flow is not available yet.
        </p>
      </section>

      <div>
        <label htmlFor="account-name" className={labelClass}>
          Name
        </label>
        <input id="account-name" type="text" {...register('name')} className={controlClass} />
        <FieldError id="account-name-error" message={errors.name?.message} />
      </div>
      <div>
        <label htmlFor="account-short-name" className={labelClass}>
          Short name
        </label>
        <input id="account-short-name" type="text" {...register('short_name')} className={controlClass} />
        <FieldError id="account-short-name-error" message={errors.short_name?.message} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="account-birthdate" className={labelClass}>
            Birthdate
          </label>
          <input id="account-birthdate" type="date" {...register('birthdate')} className={controlClass} />
          <FieldError id="account-birthdate-error" message={errors.birthdate?.message} />
        </div>
        <div>
          <label htmlFor="account-gender" className={labelClass}>
            Gender
          </label>
          <select id="account-gender" {...register('gender')} className={controlClass}>
            <option value="">Not specified</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </select>
          <FieldError id="account-gender-error" message={errors.gender?.message} />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="font-bw-heading text-lg font-semibold text-bw-ink">Profile privacy</legend>
        <label className="flex items-center gap-2 text-sm text-bw-ink">
          <input type="checkbox" {...register('show_name')} className="h-4 w-4 accent-bw-action" />
          Show my name on my profile
        </label>
        <label className="flex items-center gap-2 text-sm text-bw-ink">
          <input type="checkbox" {...register('show_age')} className="h-4 w-4 accent-bw-action" />
          Show my age
        </label>
        <label className="flex items-center gap-2 text-sm text-bw-ink">
          <input type="checkbox" {...register('show_gender')} className="h-4 w-4 accent-bw-action" />
          Show my gender
        </label>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="submit" className={primaryButtonClass} disabled={mutation.isPending}>
          Save account
        </button>
        <Link to="/members/$username/password/change" params={{ username }} className={linkClass}>
          Change password
        </Link>
      </div>
    </form>
  );
}

export function AccountPage({ username }: { username: string }) {
  const { status, own } = useOwnUsernameCheck(username);
  const query = useQuery({
    queryKey: ['member', username, 'account'],
    queryFn: ({ signal }) => getMemberAccount(username, signal),
    enabled: own,
  });

  if (status === 'loading') return <LoadingState label="Checking your session…" />;
  if (!own) {
    return (
      <div className="mx-auto max-w-xl">
        <FormAlert message="You can only view or change your own account." />
      </div>
    );
  }
  if (query.isPending) return <LoadingState label="Loading account…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load your account.')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <AccountForm username={username} account={query.data} />;
}

export default AccountPage;

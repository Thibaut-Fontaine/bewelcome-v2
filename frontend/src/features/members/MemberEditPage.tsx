import { useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  getMemberAccount,
  getMemberProfile,
  updateMemberProfile,
} from '../../api/client';
import type { MemberAccount, MemberProfile, MemberProfileUpdate } from '../../api/types';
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
  pageCardClass,
  primaryButtonClass,
  useOwnUsernameCheck,
} from './ui';

const editSchema = z.object({
  name: z.string().max(100, { message: 'Name must be at most 100 characters long.' }),
  short_name: z.string().max(100, { message: 'Short name must be at most 100 characters long.' }),
  show_name: z.boolean(),
  show_age: z.boolean(),
  show_gender: z.boolean(),
  gender: z.enum(['', 'male', 'female', 'other']),
  birthdate: z
    .string()
    .refine((value) => value === '' || isValidDateInput(value), {
      message: 'Birthdate must be a valid date in YYYY-MM-DD format.',
    }),
  about_me: z.string().max(20_000, { message: 'About me must be at most 20000 characters long.' }),
  occupation: z.string().max(200, { message: 'Occupation must be at most 200 characters long.' }),
  hobbies: z.string().max(5000, { message: 'Hobbies must be at most 5000 characters long.' }),
  books: z.string().max(5000, { message: 'Books must be at most 5000 characters long.' }),
  music: z.string().max(5000, { message: 'Music must be at most 5000 characters long.' }),
  movies: z.string().max(5000, { message: 'Movies must be at most 5000 characters long.' }),
  organizations: z
    .string()
    .max(2000, { message: 'Organisations must be at most 2000 characters long.' }),
  past: z.string().max(5000, { message: 'Past trips must be at most 5000 characters long.' }),
  planned: z.string().max(5000, { message: 'Planned trips must be at most 5000 characters long.' }),
  accommodation: z.enum(['', 'yes', 'no']),
  max_guests: z.string().refine(
    (value) => {
      if (value.trim() === '') return true;
      if (!/^\d+$/.test(value.trim())) return false;
      const parsed = Number(value.trim());
      return parsed >= 0 && parsed <= 100;
    },
    { message: 'Maximum guests must be a whole number between 0 and 100.' },
  ),
  offer_guests: z
    .string()
    .max(2000, { message: 'Offer to guests must be at most 2000 characters long.' }),
  offer_hosts: z
    .string()
    .max(2000, { message: 'Offer as a guest must be at most 2000 characters long.' }),
  where_you_sleep: z
    .string()
    .max(2000, { message: 'Where you sleep must be at most 2000 characters long.' }),
  house_rules: z.string().max(5000, { message: 'House rules must be at most 5000 characters long.' }),
  max_length_of_stay: z
    .string()
    .max(200, { message: 'Maximum length of stay must be at most 200 characters long.' }),
  please_bring: z
    .string()
    .max(2000, { message: 'Please bring must be at most 2000 characters long.' }),
  getting_there: z
    .string()
    .max(2000, { message: 'Getting there must be at most 2000 characters long.' }),
  i_live_with: z.string().max(500, { message: 'I live with must be at most 500 characters long.' }),
  additional_accommodation_info: z
    .string()
    .max(2000, { message: 'Additional info must be at most 2000 characters long.' }),
});

type EditFormValues = z.infer<typeof editSchema>;

const EDIT_FIELDS: ReadonlyArray<keyof EditFormValues> = [
  'name',
  'short_name',
  'show_name',
  'show_age',
  'show_gender',
  'gender',
  'birthdate',
  'about_me',
  'occupation',
  'hobbies',
  'books',
  'music',
  'movies',
  'organizations',
  'past',
  'planned',
  'accommodation',
  'max_guests',
  'offer_guests',
  'offer_hosts',
  'where_you_sleep',
  'house_rules',
  'max_length_of_stay',
  'please_bring',
  'getting_there',
  'i_live_with',
  'additional_accommodation_info',
];

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : value;
}

function toFormValues(profile: MemberProfile, account: MemberAccount): EditFormValues {
  return {
    name: profile.name ?? '',
    short_name: profile.short_name ?? '',
    show_name: account.show_name,
    show_age: account.show_age,
    show_gender: account.show_gender,
    gender: account.gender ?? '',
    birthdate: account.birthdate ?? '',
    about_me: profile.about_me ?? '',
    occupation: profile.occupation ?? '',
    hobbies: profile.hobbies ?? '',
    books: profile.books ?? '',
    music: profile.music ?? '',
    movies: profile.movies ?? '',
    organizations: profile.organizations ?? '',
    past: profile.past ?? '',
    planned: profile.planned ?? '',
    accommodation: profile.accommodation ?? '',
    max_guests:
      profile.max_guests !== null && profile.max_guests !== undefined
        ? String(profile.max_guests)
        : '',
    offer_guests: profile.offer_guests ?? '',
    offer_hosts: profile.offer_hosts ?? '',
    where_you_sleep: profile.where_you_sleep ?? '',
    house_rules: profile.house_rules ?? '',
    max_length_of_stay: profile.max_length_of_stay ?? '',
    please_bring: profile.please_bring ?? '',
    getting_there: profile.getting_there ?? '',
    i_live_with: profile.i_live_with ?? '',
    additional_accommodation_info: profile.additional_accommodation_info ?? '',
  };
}

function toPayload(values: EditFormValues): MemberProfileUpdate {
  return {
    name: nullable(values.name),
    short_name: nullable(values.short_name),
    show_name: values.show_name,
    show_age: values.show_age,
    show_gender: values.show_gender,
    gender: values.gender === '' ? null : values.gender,
    birthdate: values.birthdate.trim() === '' ? null : values.birthdate.trim(),
    about_me: nullable(values.about_me),
    occupation: nullable(values.occupation),
    hobbies: nullable(values.hobbies),
    books: nullable(values.books),
    music: nullable(values.music),
    movies: nullable(values.movies),
    organizations: nullable(values.organizations),
    past: nullable(values.past),
    planned: nullable(values.planned),
    accommodation: values.accommodation === '' ? null : values.accommodation,
    max_guests: values.max_guests.trim() === '' ? null : Number(values.max_guests.trim()),
    offer_guests: nullable(values.offer_guests),
    offer_hosts: nullable(values.offer_hosts),
    where_you_sleep: nullable(values.where_you_sleep),
    house_rules: nullable(values.house_rules),
    max_length_of_stay: nullable(values.max_length_of_stay),
    please_bring: nullable(values.please_bring),
    getting_there: nullable(values.getting_there),
    i_live_with: nullable(values.i_live_with),
    additional_accommodation_info: nullable(values.additional_accommodation_info),
  };
}

function EditField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {children}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function MemberEditForm({
  username,
  profile,
  account,
}: {
  username: string;
  profile: MemberProfile;
  account: MemberAccount;
}) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<EditFormValues>({
    resolver: zodResolver(editSchema),
    defaultValues: toFormValues(profile, account),
  });

  const mutation = useMutation({
    mutationFn: (values: EditFormValues) => updateMemberProfile(username, toPayload(values)),
    onSuccess: async () => {
      setFormError(undefined);
      setStatusMessage('Profile saved.');
      await queryClient.invalidateQueries({ queryKey: ['member', username] });
    },
    onError: (error) => {
      setStatusMessage(undefined);
      let mapped = false;
      for (const fieldError of fieldErrorsOf(error)) {
        if ((EDIT_FIELDS as readonly string[]).includes(fieldError.field ?? '')) {
          setError(fieldError.field as keyof EditFormValues, {
            type: 'server',
            message: fieldError.message,
          });
          mapped = true;
        }
      }
      if (!mapped) setFormError(apiErrorMessage(error, 'We could not save your profile.'));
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
      <header>
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink">Edit profile</h1>
        <p className="mt-1 text-sm text-bw-muted">Update how other members see your profile.</p>
      </header>
      <FormAlert message={formError} />
      <FormStatus message={statusMessage} />

      <fieldset className="space-y-3">
        <legend className="font-bw-heading text-lg font-semibold text-bw-ink">Identity and privacy</legend>
        <EditField id="edit-name" label="Name" error={errors.name?.message}>
          <input id="edit-name" type="text" {...register('name')} className={controlClass} aria-invalid={errors.name ? 'true' : undefined} aria-describedby={errors.name ? 'edit-name-error' : undefined} />
        </EditField>
        <EditField id="edit-short-name" label="Short name" error={errors.short_name?.message}>
          <input
            id="edit-short-name"
            type="text"
            {...register('short_name')}
            className={controlClass}
            aria-invalid={errors.short_name ? 'true' : undefined}
            aria-describedby={errors.short_name ? 'edit-short-name-error' : undefined}
          />
        </EditField>
        <div className="flex flex-wrap gap-4 text-sm text-bw-ink">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" {...register('show_name')} className="h-4 w-4 accent-bw-action" />
            Show my name
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" {...register('show_age')} className="h-4 w-4 accent-bw-action" />
            Show my age
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" {...register('show_gender')} className="h-4 w-4 accent-bw-action" />
            Show my gender
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <EditField id="edit-gender" label="Gender" error={errors.gender?.message}>
            <select id="edit-gender" {...register('gender')} className={controlClass}>
              <option value="">Not specified</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </EditField>
          <EditField id="edit-birthdate" label="Birthdate" error={errors.birthdate?.message}>
            <input
              id="edit-birthdate"
              type="date"
              {...register('birthdate')}
              className={controlClass}
              aria-invalid={errors.birthdate ? 'true' : undefined}
              aria-describedby={errors.birthdate ? 'edit-birthdate-error' : undefined}
            />
          </EditField>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-bw-heading text-lg font-semibold text-bw-ink">About and interests</legend>
        <EditField id="edit-about" label="About me" error={errors.about_me?.message}>
          <textarea id="edit-about" rows={5} {...register('about_me')} className={controlClass} />
        </EditField>
        <div className="grid gap-4 sm:grid-cols-2">
          <EditField id="edit-occupation" label="Occupation" error={errors.occupation?.message}>
            <input id="edit-occupation" type="text" {...register('occupation')} className={controlClass} />
          </EditField>
          <EditField id="edit-hobbies" label="Hobbies" error={errors.hobbies?.message}>
            <input id="edit-hobbies" type="text" {...register('hobbies')} className={controlClass} />
          </EditField>
          <EditField id="edit-books" label="Books" error={errors.books?.message}>
            <input id="edit-books" type="text" {...register('books')} className={controlClass} />
          </EditField>
          <EditField id="edit-music" label="Music" error={errors.music?.message}>
            <input id="edit-music" type="text" {...register('music')} className={controlClass} />
          </EditField>
          <EditField id="edit-movies" label="Movies" error={errors.movies?.message}>
            <input id="edit-movies" type="text" {...register('movies')} className={controlClass} />
          </EditField>
          <EditField id="edit-organizations" label="Organisations" error={errors.organizations?.message}>
            <input id="edit-organizations" type="text" {...register('organizations')} className={controlClass} />
          </EditField>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-bw-heading text-lg font-semibold text-bw-ink">Travel</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <EditField id="edit-past" label="Past trips" error={errors.past?.message}>
            <textarea id="edit-past" rows={3} {...register('past')} className={controlClass} />
          </EditField>
          <EditField id="edit-planned" label="Planned trips" error={errors.planned?.message}>
            <textarea id="edit-planned" rows={3} {...register('planned')} className={controlClass} />
          </EditField>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-bw-heading text-lg font-semibold text-bw-ink">Hosting</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <EditField id="edit-accommodation" label="Accommodation" error={errors.accommodation?.message}>
            <select id="edit-accommodation" {...register('accommodation')} className={controlClass}>
              <option value="">Not specified</option>
              <option value="yes">Yes, I can host</option>
              <option value="no">No, I cannot host</option>
            </select>
          </EditField>
          <EditField id="edit-max-guests" label="Maximum guests" error={errors.max_guests?.message}>
            <input
              id="edit-max-guests"
              type="number"
              inputMode="numeric"
              {...register('max_guests')}
              className={controlClass}
              aria-invalid={errors.max_guests ? 'true' : undefined}
              aria-describedby={errors.max_guests ? 'edit-max-guests-error' : undefined}
            />
          </EditField>
          <EditField id="edit-where-sleep" label="Where you sleep" error={errors.where_you_sleep?.message}>
            <input id="edit-where-sleep" type="text" {...register('where_you_sleep')} className={controlClass} />
          </EditField>
          <EditField id="edit-offer-guests" label="Offer to guests" error={errors.offer_guests?.message}>
            <input id="edit-offer-guests" type="text" {...register('offer_guests')} className={controlClass} />
          </EditField>
          <EditField id="edit-offer-hosts" label="Offer as a guest" error={errors.offer_hosts?.message}>
            <input id="edit-offer-hosts" type="text" {...register('offer_hosts')} className={controlClass} />
          </EditField>
          <EditField id="edit-house-rules" label="House rules" error={errors.house_rules?.message}>
            <textarea id="edit-house-rules" rows={3} {...register('house_rules')} className={controlClass} />
          </EditField>
          <EditField id="edit-max-stay" label="Maximum length of stay" error={errors.max_length_of_stay?.message}>
            <input id="edit-max-stay" type="text" {...register('max_length_of_stay')} className={controlClass} />
          </EditField>
          <EditField id="edit-please-bring" label="Please bring" error={errors.please_bring?.message}>
            <input id="edit-please-bring" type="text" {...register('please_bring')} className={controlClass} />
          </EditField>
          <EditField id="edit-getting-there" label="Getting there" error={errors.getting_there?.message}>
            <input id="edit-getting-there" type="text" {...register('getting_there')} className={controlClass} />
          </EditField>
          <EditField id="edit-i-live-with" label="I live with" error={errors.i_live_with?.message}>
            <input id="edit-i-live-with" type="text" {...register('i_live_with')} className={controlClass} />
          </EditField>
          <EditField
            id="edit-additional-accommodation"
            label="Additional accommodation info"
            error={errors.additional_accommodation_info?.message}
          >
            <input
              id="edit-additional-accommodation"
              type="text"
              {...register('additional_accommodation_info')}
              className={controlClass}
            />
          </EditField>
        </div>
      </fieldset>

      <button type="submit" className={primaryButtonClass} disabled={mutation.isPending}>
        Save profile
      </button>
    </form>
  );
}

export function MemberEditPage({ username }: { username: string }) {
  const { status, own } = useOwnUsernameCheck(username);
  const query = useQuery({
    queryKey: ['member', username, 'edit'],
    queryFn: async ({ signal }) => {
      const [profile, account] = await Promise.all([
        getMemberProfile(username, signal),
        getMemberAccount(username, signal),
      ]);
      return { profile: profile.member, account };
    },
    enabled: own,
  });

  if (status === 'loading') return <LoadingState label="Checking your session…" />;
  if (!own) {
    return (
      <div className="mx-auto max-w-xl">
        <FormAlert message="You can only edit your own profile." />
      </div>
    );
  }
  if (query.isPending) return <LoadingState label="Loading profile editor…" />;
  if (query.isError) {
    return (
      <ErrorState
        message={apiErrorMessage(query.error, 'Could not load the profile editor.')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return (
    <MemberEditForm username={username} profile={query.data.profile} account={query.data.account} />
  );
}

export default MemberEditPage;

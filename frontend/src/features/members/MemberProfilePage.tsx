import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  createMemberComment,
  deleteMemberComment,
  getMemberProfile,
  isApiError,
  listMemberComments,
} from '../../api/client';
import type { CommentRelation } from '../../api/types';
import { useSession } from '../../auth/useSession';
import {
  ErrorState,
  FieldError,
  FormAlert,
  FormStatus,
  LoadingState,
  apiErrorMessage,
  controlClass,
  fieldErrorsOf,
  formatDate,
  labelClass,
  linkClass,
  pageWideClass,
  primaryButtonClass,
  secondaryButtonClass,
  sectionClass,
} from './ui';

const commentSchema = z.object({
  quality: z.enum(['positive', 'neutral', 'negative']),
  relations: z.string(),
  comment: z
    .string()
    .trim()
    .min(1, { message: 'Comment is required.' })
    .max(5000, { message: 'Comment must be at most 5000 characters long.' }),
});

type CommentFormValues = z.infer<typeof commentSchema>;

const COMMENT_RELATIONS: Array<{ value: CommentRelation; label: string }> = [
  { value: 'was_my_guest', label: 'Was my guest' },
  { value: 'hosted_me', label: 'Hosted me' },
  { value: 'only_once', label: 'Only once' },
  { value: 'family', label: 'Family' },
  { value: 'close_friend', label: 'Close friend' },
  { value: 'travelled_Together', label: 'Travelled together' },
  { value: 'friends', label: 'Friends' },
  { value: 'chatted', label: 'Chatted' },
];

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-sm font-semibold text-bw-ink">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-sm text-bw-muted">{value}</dd>
    </div>
  );
}

export interface MemberProfilePageProps {
  username: string;
}

/**
 * /members/$username — public/member profile view.
 * Only safe public fields are rendered (never email/birthdate/legal names).
 */
export function MemberProfilePage({ username }: MemberProfilePageProps) {
  const queryClient = useQueryClient();
  const { status: sessionStatus, member: sessionMember } = useSession();
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [deleteError, setDeleteError] = useState<string | undefined>();

  const profileQuery = useQuery({
    queryKey: ['member', username, 'profile'],
    queryFn: ({ signal }) => getMemberProfile(username, signal),
  });
  const commentsQuery = useQuery({
    queryKey: ['member', username, 'comments'],
    queryFn: ({ signal }) => listMemberComments(username, 1, 50, signal),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<CommentFormValues>({
    resolver: zodResolver(commentSchema),
    defaultValues: { quality: 'positive', relations: '', comment: '' },
  });

  const createComment = useMutation({
    mutationFn: (values: CommentFormValues) =>
      createMemberComment(username, {
        quality: values.quality,
        relations: values.relations === '' ? undefined : (values.relations as CommentRelation),
        comment: values.comment,
      }),
    onSuccess: async () => {
      reset({ quality: 'positive', relations: '', comment: '' });
      setFormError(undefined);
      setStatusMessage('Comment posted.');
      await queryClient.invalidateQueries({ queryKey: ['member', username, 'comments'] });
    },
    onError: (error) => {
      setStatusMessage(undefined);
      let mapped = false;
      for (const fieldError of fieldErrorsOf(error)) {
        if (
          fieldError.field === 'comment' ||
          fieldError.field === 'quality' ||
          fieldError.field === 'relations'
        ) {
          setError(fieldError.field, { type: 'server', message: fieldError.message });
          mapped = true;
        }
      }
      if (!mapped) setFormError(apiErrorMessage(error, 'We could not post your comment.'));
    },
  });

  const removeComment = useMutation({
    mutationFn: (commentId: string) => deleteMemberComment(username, commentId),
    onSuccess: async () => {
      setDeleteError(undefined);
      await queryClient.invalidateQueries({ queryKey: ['member', username, 'comments'] });
    },
    onError: (error) => {
      setDeleteError(apiErrorMessage(error, 'We could not delete the comment.'));
    },
  });

  if (profileQuery.isPending) return <LoadingState label="Loading profile…" />;
  if (profileQuery.isError) {
    const notFound = isApiError(profileQuery.error) && profileQuery.error.status === 404;
    return (
      <ErrorState
        message={notFound ? 'Member not found.' : apiErrorMessage(profileQuery.error, 'Could not load this profile.')}
        onRetry={notFound ? undefined : () => void profileQuery.refetch()}
      />
    );
  }

  const profile = profileQuery.data.member;
  const isOwn =
    sessionStatus === 'authenticated' &&
    sessionMember !== null &&
    sessionMember.username.toLowerCase() === profile.username.toLowerCase();
  const isAuthenticated = sessionStatus === 'authenticated' && sessionMember !== null;
  const comments = commentsQuery.data?.items ?? [];
  const displayName = profile.display_name || profile.name || profile.username;

  return (
    <article className={pageWideClass} aria-labelledby="member-profile-heading">
      <header className="rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-bw-action">Member profile</p>
            <h1
              id="member-profile-heading"
              className="mt-1 font-bw-heading text-3xl font-bold text-bw-ink"
            >
              {displayName}
            </h1>
            <p className="mt-1 text-sm text-bw-muted">@{profile.username}</p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            {isAuthenticated && isOwn && (
              <>
                <Link to="/members/$username/edit" params={{ username: profile.username }} className={linkClass}>
                  Edit profile
                </Link>
                <Link to="/members/$username/preferences" params={{ username: profile.username }} className={linkClass}>
                  Preferences
                </Link>
                <Link to="/members/$username/account" params={{ username: profile.username }} className={linkClass}>
                  Account
                </Link>
                <Link
                  to="/members/$username/password/change"
                  params={{ username: profile.username }}
                  className={linkClass}
                >
                  Change password
                </Link>
              </>
            )}
            {isAuthenticated && (
              <>
                <Link to="/members/$username/notes" params={{ username: profile.username }} className={linkClass}>
                  {isOwn ? 'My notes' : 'Private notes'}
                </Link>
                <Link
                  to="/members/$username/friendships"
                  params={{ username: profile.username }}
                  className={linkClass}
                >
                  Friendships
                </Link>
                {isOwn && (
                  <Link to="/members/$username/visitors" params={{ username: profile.username }} className={linkClass}>
                    Visitors
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
        {profile.about_me && (
          <p className="mt-4 whitespace-pre-line text-base text-bw-ink">{profile.about_me}</p>
        )}
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <Detail label="Occupation" value={profile.occupation} />
          {profile.age !== null && profile.age !== undefined && (
            <div>
              <dt className="text-sm font-semibold text-bw-ink">Age</dt>
              <dd className="mt-0.5 text-sm text-bw-muted">{profile.age}</dd>
            </div>
          )}
          <Detail label="Gender" value={profile.gender} />
        </dl>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {(profile.hobbies || profile.books || profile.music || profile.movies || profile.organizations) && (
          <section className={sectionClass} aria-labelledby="profile-interests-heading">
            <h2 id="profile-interests-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
              Interests
            </h2>
            <dl className="space-y-2">
              <Detail label="Hobbies" value={profile.hobbies} />
              <Detail label="Books" value={profile.books} />
              <Detail label="Music" value={profile.music} />
              <Detail label="Movies" value={profile.movies} />
              <Detail label="Organisations" value={profile.organizations} />
            </dl>
          </section>
        )}

        {(profile.past || profile.planned) && (
          <section className={sectionClass} aria-labelledby="profile-travel-heading">
            <h2 id="profile-travel-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
              Travel
            </h2>
            <dl className="space-y-2">
              <Detail label="Past trips" value={profile.past} />
              <Detail label="Planned trips" value={profile.planned} />
            </dl>
          </section>
        )}

        {(profile.accommodation ||
          profile.max_guests !== null ||
          profile.where_you_sleep ||
          profile.offer_guests ||
          profile.offer_hosts ||
          profile.house_rules ||
          profile.max_length_of_stay ||
          profile.please_bring ||
          profile.getting_there ||
          profile.i_live_with ||
          profile.additional_accommodation_info) && (
          <section className={sectionClass} aria-labelledby="profile-hosting-heading">
            <h2 id="profile-hosting-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
              Hosting
            </h2>
            <dl className="space-y-2">
              <div>
                <dt className="text-sm font-semibold text-bw-ink">Accommodation</dt>
                <dd className="mt-0.5 text-sm text-bw-muted">
                  {profile.accommodation === 'yes' ? 'Can host' : 'Cannot host'}
                </dd>
              </div>
              {profile.max_guests !== null && profile.max_guests !== undefined && (
                <div>
                  <dt className="text-sm font-semibold text-bw-ink">Maximum guests</dt>
                  <dd className="mt-0.5 text-sm text-bw-muted">{profile.max_guests}</dd>
                </div>
              )}
              <Detail label="Where you sleep" value={profile.where_you_sleep} />
              <Detail label="Offer to guests" value={profile.offer_guests} />
              <Detail label="Offer as a guest" value={profile.offer_hosts} />
              <Detail label="House rules" value={profile.house_rules} />
              <Detail label="Maximum length of stay" value={profile.max_length_of_stay} />
              <Detail label="Please bring" value={profile.please_bring} />
              <Detail label="Getting there" value={profile.getting_there} />
              <Detail label="I live with" value={profile.i_live_with} />
              <Detail label="Additional accommodation info" value={profile.additional_accommodation_info} />
            </dl>
          </section>
        )}
      </div>

      <section className={sectionClass} aria-labelledby="profile-comments-heading">
        <h2 id="profile-comments-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
          Comments
        </h2>
        {commentsQuery.isPending && <LoadingState label="Loading comments…" />}
        {commentsQuery.isError && (
          <ErrorState
            message={apiErrorMessage(commentsQuery.error, 'Could not load comments.')}
            onRetry={() => void commentsQuery.refetch()}
          />
        )}
        {deleteError && <FormAlert message={deleteError} />}
        {commentsQuery.isSuccess && comments.length === 0 && (
          <p className="text-sm text-bw-muted">No comments yet.</p>
        )}
        {comments.length > 0 && (
          <ul className="space-y-3">
            {comments.map((comment) => (
              <li key={comment.id} className="rounded-bw-6 border border-bw-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="font-semibold text-bw-ink">
                    {comment.from_display_name || comment.from_username}{' '}
                    <span className="font-normal text-bw-muted">@{comment.from_username}</span>
                  </p>
                  <p className="text-xs text-bw-muted">
                    {comment.quality} · {formatDate(comment.created_at)}
                  </p>
                </div>
                {comment.relations && (
                  <p className="mt-1 text-xs text-bw-muted">Relation: {comment.relations}</p>
                )}
                <p className="mt-2 whitespace-pre-line text-sm text-bw-ink">{comment.textfree}</p>
                {isAuthenticated &&
                  sessionMember &&
                  (comment.from_username.toLowerCase() === sessionMember.username.toLowerCase() || isOwn) && (
                    <button
                      type="button"
                      className={`${secondaryButtonClass} mt-2`}
                      disabled={removeComment.isPending}
                      onClick={() => removeComment.mutate(comment.id)}
                    >
                      Delete comment
                    </button>
                  )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={sectionClass} aria-labelledby="profile-add-comment-heading">
        <h2 id="profile-add-comment-heading" className="font-bw-heading text-lg font-semibold text-bw-ink">
          Add a comment
        </h2>
        {!isAuthenticated && (
          <p className="text-sm text-bw-muted">
            <Link to="/login" search={{ returnTo: `/members/${profile.username}` }} className={linkClass}>
              Log in to comment
            </Link>
          </p>
        )}
        {isAuthenticated && isOwn && (
          <p className="text-sm text-bw-muted">You cannot comment on your own profile.</p>
        )}
        {isAuthenticated && !isOwn && (
          <form
            noValidate
            className="space-y-4"
            onSubmit={handleSubmit((values) => {
              setFormError(undefined);
              setStatusMessage(undefined);
              createComment.mutate(values);
            })}
          >
            <FormAlert message={formError} />
            <FormStatus message={statusMessage} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="comment-quality" className={labelClass}>
                  Quality
                </label>
                <select id="comment-quality" {...register('quality')} className={controlClass}>
                  <option value="positive">Positive</option>
                  <option value="neutral">Neutral</option>
                  <option value="negative">Negative</option>
                </select>
                <FieldError id="comment-quality-error" message={errors.quality?.message} />
              </div>
              <div>
                <label htmlFor="comment-relations" className={labelClass}>
                  Relation
                </label>
                <select id="comment-relations" {...register('relations')} className={controlClass}>
                  <option value="">No specific relation</option>
                  {COMMENT_RELATIONS.map((relation) => (
                    <option key={relation.value} value={relation.value}>
                      {relation.label}
                    </option>
                  ))}
                </select>
                <FieldError id="comment-relations-error" message={errors.relations?.message} />
              </div>
            </div>
            <div>
              <label htmlFor="comment-text" className={labelClass}>
                Comment
              </label>
              <textarea
                id="comment-text"
                rows={4}
                {...register('comment')}
                className={controlClass}
                aria-invalid={errors.comment ? 'true' : undefined}
                aria-describedby={errors.comment ? 'comment-text-error' : undefined}
              />
              <FieldError id="comment-text-error" message={errors.comment?.message} />
            </div>
            <button type="submit" className={primaryButtonClass} disabled={createComment.isPending}>
              Post comment
            </button>
          </form>
        )}
      </section>
    </article>
  );
}

export default MemberProfilePage;

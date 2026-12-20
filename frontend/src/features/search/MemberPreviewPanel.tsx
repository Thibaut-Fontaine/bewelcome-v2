import { useQuery } from '@tanstack/react-query';
import { getMemberPreview, isApiError } from '../../api/client';
import { HOME_MESSAGES } from './messages';

export interface MemberPreviewPanelProps {
  username: string;
  onClose?: () => void;
}

const linkButtonClass =
  'inline-flex items-center justify-center rounded-bw-6 bg-bw-action px-3 py-2 text-sm font-semibold text-white hover:bg-bw-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';
const secondaryLinkClass =
  'inline-flex items-center justify-center rounded-bw-6 border border-bw-input-border bg-white px-3 py-2 text-sm font-semibold text-bw-ink hover:bg-bw-canvas-warm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';

/**
 * EP-177 member preview panel. Shows only typed public fields from the
 * MemberPreview contract (never email, address or birthdate).
 */
export function MemberPreviewPanel({ username, onClose }: MemberPreviewPanelProps) {
  const previewQuery = useQuery({
    queryKey: ['search', 'members', 'preview', username],
    queryFn: ({ signal }) => getMemberPreview(username, {}, signal),
    enabled: username.length > 0,
  });

  const error = previewQuery.error;
  const isUnauthorized = isApiError(error) && error.status === 401;
  const isNotFound = isApiError(error) && error.status === 404;
  const preview = previewQuery.data;

  return (
    <section
      aria-label={HOME_MESSAGES.previewHeading}
      className="mt-4 rounded-bw-8 border border-bw-border bg-white p-4 shadow-bw-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="font-bw-heading text-xl font-semibold text-bw-ink">
          {HOME_MESSAGES.previewHeading}
        </h2>
        {onClose && (
          <button type="button" onClick={onClose} className={secondaryLinkClass}>
            {HOME_MESSAGES.previewClose}
          </button>
        )}
      </div>

      {previewQuery.isLoading ? (
        <p role="status" className="mt-3 text-sm text-bw-muted">
          {HOME_MESSAGES.previewLoading}
        </p>
      ) : previewQuery.isError ? (
        isUnauthorized ? (
          <div
            role="alert"
            className="mt-3 rounded-bw-6 border border-bw-border bg-bw-canvas-warm p-4 text-sm text-bw-ink"
          >
            <p>{HOME_MESSAGES.previewUnauthorized}</p>
            <a href="/login?returnTo=%2F" className={`${linkButtonClass} mt-3`}>
              {HOME_MESSAGES.loginLink}
            </a>
          </div>
        ) : isNotFound ? (
          <p role="status" className="mt-3 text-sm text-bw-muted">
            {HOME_MESSAGES.previewNotFound}
          </p>
        ) : (
          <div
            role="alert"
            className="mt-3 rounded-bw-6 border border-bw-danger bg-red-50 p-4 text-sm text-bw-danger-dark"
          >
            <p className="font-semibold">{HOME_MESSAGES.previewError}</p>
            <button
              type="button"
              onClick={() => {
                void previewQuery.refetch();
              }}
              disabled={previewQuery.isFetching}
              className={`${secondaryLinkClass} mt-3`}
            >
              {HOME_MESSAGES.previewRetry}
            </button>
          </div>
        )
      ) : preview ? (
        <div className="mt-3 space-y-4">
          <div className="flex items-start gap-3">
            {preview.member.avatar_url ? (
              <img
                src={preview.member.avatar_url}
                alt=""
                loading="lazy"
                className="h-14 w-14 shrink-0 rounded-full object-cover"
              />
            ) : null}
            <div>
              <p className="font-bw-heading text-lg font-semibold text-bw-ink">
                {preview.member.display_name?.trim() || preview.member.username}
              </p>
              {(preview.member.display_name?.trim() || '') !== preview.member.username && (
                <p className="text-sm text-bw-muted">@{preview.member.username}</p>
              )}
              {preview.occupation && <p className="text-sm text-bw-ink">{preview.occupation}</p>}
              {preview.member.city || preview.member.country ? (
                <p className="text-sm text-bw-muted">
                  {[preview.member.city, preview.member.country].filter(Boolean).join(', ')}
                </p>
              ) : null}
            </div>
          </div>

          <p className="text-sm text-bw-muted">
            {HOME_MESSAGES.commentCount(preview.comments_count.total)}
            {typeof preview.reply_rate === 'number'
              ? ` · ${HOME_MESSAGES.replyRate(preview.reply_rate)}`
              : ''}
          </p>

          {preview.about_me && (
            <p className="whitespace-pre-line text-sm text-bw-ink">{preview.about_me}</p>
          )}

          {preview.languages && preview.languages.length > 0 && (
            <p className="text-sm text-bw-ink">
              <span className="font-semibold">{HOME_MESSAGES.languagesLabel}: </span>
              {preview.languages.join(', ')}
            </p>
          )}

          {preview.pictures.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-bw-ink">{HOME_MESSAGES.picturesLabel}</h3>
              <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {preview.pictures.slice(0, 6).map((picture) => (
                  <li key={picture.id}>
                    <img
                      src={picture.thumb}
                      alt={picture.title || 'Member picture'}
                      loading="lazy"
                      className="h-16 w-full rounded-bw-4 object-cover"
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {preview.actions.can_request && preview.actions.request_url && (
              <a href={preview.actions.request_url} className={linkButtonClass}>
                {HOME_MESSAGES.requestStay}
              </a>
            )}
            {preview.actions.can_message && preview.actions.message_url && (
              <a href={preview.actions.message_url} className={secondaryLinkClass}>
                {HOME_MESSAGES.sendMessage}
              </a>
            )}
            {preview.actions.can_invite && preview.actions.invite_url && (
              <a href={preview.actions.invite_url} className={linkButtonClass}>
                {HOME_MESSAGES.inviteStay}
              </a>
            )}
            {preview.actions.can_message_leg && preview.actions.message_url && (
              <a href={preview.actions.message_url} className={secondaryLinkClass}>
                {HOME_MESSAGES.sendMessage}
              </a>
            )}
            {preview.existing_conversation && (
              <a href={preview.existing_conversation.url} className={secondaryLinkClass}>
                {HOME_MESSAGES.openConversation}
              </a>
            )}
            <a href={preview.profile_url} className={secondaryLinkClass}>
              {HOME_MESSAGES.viewProfile}
            </a>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default MemberPreviewPanel;

import type { MemberSearchResult } from '../../api/types';

export interface MemberResultCardProps {
  member: MemberSearchResult;
  onPreview?: (username: string) => void;
}

function formatMemberDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(date);
}

/**
 * Minimal member result card using only public `MemberSearchResult` fields.
 * Never renders email, address or birthdate (not in the schema).
 */
export function MemberResultCard({ member, onPreview }: MemberResultCardProps) {
  const displayName = member.display_name?.trim() || member.username;
  const showUsername = displayName !== member.username;
  const place = [member.city, member.country]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
    .join(', ');
  const lastActive = formatMemberDate(member.last_active);

  const details: string[] = [];
  if (typeof member.age === 'number') details.push(String(member.age));
  if (member.gender) details.push(member.gender);
  if (member.accommodation === 'yes') {
    details.push(member.max_guests != null ? `Can host up to ${member.max_guests}` : 'Can host');
  } else if (member.accommodation === 'no') {
    details.push('Cannot host');
  }
  if (typeof member.comment_count === 'number') {
    details.push(member.comment_count === 1 ? '1 comment' : `${member.comment_count} comments`);
  }

  return (
    <li>
      <article className="flex gap-4 rounded-bw-8 border border-bw-border bg-white p-4 shadow-bw-sm">
        {member.avatar_url ? (
          <img
            src={member.avatar_url}
            alt=""
            loading="lazy"
            className="h-14 w-14 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-bw-canvas-warm font-bw-heading text-xl font-bold text-bw-action"
          >
            {displayName.slice(0, 1).toUpperCase()}
          </span>
        )}

        <div className="min-w-0 space-y-1">
          <h2 className="font-bw-heading text-lg font-semibold text-bw-ink">
            <a
              href={member.profile_url}
              className="rounded-bw-4 text-bw-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link"
            >
              {displayName}
            </a>
          </h2>
          {showUsername && <p className="text-sm text-bw-muted">@{member.username}</p>}
          {place && <p className="text-sm text-bw-ink">{place}</p>}
          {details.length > 0 && <p className="text-sm text-bw-muted">{details.join(' · ')}</p>}
          {lastActive && <p className="text-xs text-bw-muted">Last active {lastActive}</p>}
          {onPreview && (
            <button
              type="button"
              onClick={() => onPreview(member.username)}
              aria-label={`Preview ${displayName}`}
              className="rounded-bw-4 text-sm font-semibold text-bw-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link"
            >
              Preview
            </button>
          )}
        </div>
      </article>
    </li>
  );
}

export default MemberResultCard;

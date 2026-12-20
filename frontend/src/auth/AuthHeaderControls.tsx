import { Link } from '@tanstack/react-router';
import { AUTH_MESSAGES } from '../features/auth/messages';
import { useLogout, useSession } from './useSession';

const linkClass =
  'rounded-bw-6 px-3 py-2 text-sm font-semibold text-bw-ink hover:bg-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';
const logoutClass =
  'rounded-bw-6 border border-bw-ink/30 bg-white/80 px-3 py-2 text-sm font-semibold text-bw-ink hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link disabled:cursor-not-allowed disabled:opacity-60';

/**
 * Header auth controls: Login / Sign up links when anonymous; member name,
 * profile/account links and Logout button when authenticated (calls
 * POST /api/v1/auth/logout with CSRF and invalidates the session cache).
 */
export function AuthHeaderControls() {
  const { status, member } = useSession();
  const logout = useLogout();

  if (status === 'loading') return null;

  if (status !== 'authenticated' || !member) {
    return (
      <div className="flex items-center gap-1">
        <Link to="/login" className={linkClass}>
          {AUTH_MESSAGES.headerLoginLink}
        </Link>
        <Link to="/signup" className={linkClass}>
          {AUTH_MESSAGES.headerSignupLink}
        </Link>
      </div>
    );
  }

  const label = member.name || member.username;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="px-1 text-sm font-semibold text-bw-ink">{label}</span>
      <Link to="/members/$username" params={{ username: member.username }} className={linkClass}>
        Profile
      </Link>
      <Link to="/members/$username/edit" params={{ username: member.username }} className={linkClass}>
        Edit profile
      </Link>
      <Link to="/members/$username/account" params={{ username: member.username }} className={linkClass}>
        Account
      </Link>
      <button
        type="button"
        className={logoutClass}
        disabled={logout.isPending}
        onClick={() => {
          logout.mutate();
        }}
      >
        {AUTH_MESSAGES.logoutButton}
      </button>
      {logout.isError && (
        <span role="alert" className="text-xs font-medium text-bw-danger-dark">
          {logout.error instanceof Error && logout.error.message
            ? logout.error.message
            : AUTH_MESSAGES.errors.logoutFallback}
        </span>
      )}
    </div>
  );
}

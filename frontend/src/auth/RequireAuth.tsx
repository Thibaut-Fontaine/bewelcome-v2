import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { sanitizeReturnTo } from './session';
import { useSession } from './useSession';
import { AUTH_MESSAGES } from '../features/auth/messages';

export interface RequireAuthProps {
  children: ReactNode;
}

const buttonClass =
  'inline-flex items-center justify-center rounded-bw-6 border border-bw-input-border bg-white px-4 py-2 text-sm font-semibold text-bw-ink hover:bg-bw-canvas-warm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';

/**
 * Route auth guard. While the session is loading show a status; anonymous
 * visitors are redirected to `/login?returnTo=<current location>` (same-origin
 * path only); authenticated members see their children.
 */
export function RequireAuth({ children }: RequireAuthProps) {
  const { status, refetch } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const returnTo = sanitizeReturnTo(location.href);
  const redirectedRef = useRef(false);

  useEffect(() => {
    if (status === 'authenticated') {
      redirectedRef.current = false;
      return;
    }
    if (status !== 'anonymous' || redirectedRef.current || location.pathname === '/login') return;
    redirectedRef.current = true;
    void navigate({ to: '/login', search: { returnTo }, replace: true });
  }, [status, returnTo, navigate, location.pathname]);

  if (status === 'loading') {
    return (
      <div role="status" className="rounded-bw-8 border border-bw-border bg-white p-6 text-sm text-bw-muted shadow-bw-sm">
        {AUTH_MESSAGES.sessionChecking}
      </div>
    );
  }

  if (status === 'unavailable') {
    return (
      <div role="alert" className="rounded-bw-8 border border-bw-danger bg-red-50 p-4 text-sm text-bw-danger-dark">
        <p className="font-semibold">{AUTH_MESSAGES.sessionUnavailable}</p>
        <button type="button" onClick={refetch} className={`${buttonClass} mt-3`}>
          {AUTH_MESSAGES.sessionRetry}
        </button>
      </div>
    );
  }

  if (status !== 'authenticated') return null;
  return <>{children}</>;
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { loginAccount, logoutAccount } from '../api/client';
import type { AuthSession, LoginRequest, MemberSummary } from '../api/types';
import {
  AUTH_SESSION_QUERY_KEY,
  anonymousAuthSession,
  getSessionMember,
  isAuthenticatedSession,
  sessionQueryOptions,
} from './session';
import type { AuthStatus } from './session';

export interface UseSessionResult {
  session: AuthSession | null;
  status: AuthStatus;
  isAuthenticated: boolean;
  isLoading: boolean;
  isError: boolean;
  member: MemberSummary | null;
  refetch: () => void;
}

/**
 * Query the current session (`GET /api/v1/auth/me`). Anonymous and 401/empty
 * responses normalize to `status: 'anonymous'`.
 */
export function useSession(): UseSessionResult {
  const query = useQuery(sessionQueryOptions());
  const session = query.data ?? null;
  let status: AuthStatus;
  if (query.isPending) status = 'loading';
  else if (query.isError) status = 'unavailable';
  else if (isAuthenticatedSession(session)) status = 'authenticated';
  else status = 'anonymous';

  return {
    session,
    status,
    isAuthenticated: status === 'authenticated',
    isLoading: query.isPending,
    isError: query.isError,
    member: getSessionMember(session),
    refetch: () => {
      void query.refetch();
    },
  };
}

/** Remove user-specific query caches, keeping auth state. */
function clearUserCaches(queryClient: ReturnType<typeof useQueryClient>): void {
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== 'auth',
  });
}

/**
 * Login mutation (`POST /api/v1/auth/login`): on success store the returned
 * session (including CSRF token) and clear old user-specific caches.
 */
export function useLogin(): UseMutationResult<AuthSession, Error, LoginRequest> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: LoginRequest) => loginAccount(payload),
    onSuccess: (session) => {
      clearUserCaches(queryClient);
      queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, session);
    },
  });
}

/**
 * Logout mutation (`POST /api/v1/auth/logout`): sends CSRF, clears user
 * caches and resets the session cache to anonymous on success.
 */
export function useLogout(): UseMutationResult<void, Error, void> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => logoutAccount(),
    onSuccess: () => {
      clearUserCaches(queryClient);
      queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, anonymousAuthSession());
    },
  });
}

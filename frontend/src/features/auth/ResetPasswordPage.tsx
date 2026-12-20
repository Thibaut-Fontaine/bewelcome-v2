import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { resetPassword } from '../../api/client';
import { AUTH_SESSION_QUERY_KEY, anonymousAuthSession } from '../../auth/session';
import { AUTH_MESSAGES } from './messages';
import { parseAuthApiError } from './apiErrors';
import {
  AuthFieldError,
  AuthFormAlert,
  authControlClass,
  authLabelClass,
  authLinkClass,
  authPrimaryButtonClass,
  authSectionClass,
} from './formUi';
import { RESET_PASSWORD_DEFAULT_VALUES, resetPasswordFormSchema } from './schema';
import type { ResetPasswordFormValues } from './schema';

/**
 * /reset-password/$username/$token — Reset password (SCR-AUTH-003, EP-062).
 * Public, CSRF-exempt. Backend consumes the single-use token, updates the
 * password, revokes sessions and returns 422 field=token when invalid/expired.
 */
export function ResetPasswordPage() {
  const { username, token } = useParams({ from: '/reset-password/$username/$token' });
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: RESET_PASSWORD_DEFAULT_VALUES,
  });

  const reset = useMutation({
    mutationFn: (values: ResetPasswordFormValues) =>
      resetPassword(username, token, { password: values.password }),
    onSuccess: () => {
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth' });
      queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, anonymousAuthSession());
    },
  });

  const onSubmit = (values: ResetPasswordFormValues) => {
    clearErrors();
    setFormError(undefined);
    reset.mutate(values, {
      onError: (error) => {
        const { fieldErrors, formMessage } = parseAuthApiError(
          error,
          ['password', 'confirmPassword'],
          AUTH_MESSAGES.errors.resetFallback,
        );
        for (const fieldError of fieldErrors) {
          if (fieldError.field === 'password' || fieldError.field === 'confirmPassword') {
            setError(fieldError.field, { type: 'server', message: fieldError.message });
          }
        }
        setFormError(formMessage);
      },
    });
  };

  if (reset.isSuccess) {
    return (
      <section aria-labelledby="reset-password-heading" className={authSectionClass}>
        <div role="status" className="space-y-3">
          <h1 id="reset-password-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
            {AUTH_MESSAGES.resetTitle}
          </h1>
          <p className="text-sm text-bw-ink">{AUTH_MESSAGES.resetSuccess}</p>
        </div>
        <p className="text-sm text-bw-muted">
          <Link to="/login" className={authLinkClass}>
            {AUTH_MESSAGES.loginLink}
          </Link>
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="reset-password-heading" className={authSectionClass}>
      <header className="space-y-1">
        <h1 id="reset-password-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
          {AUTH_MESSAGES.resetTitle}
        </h1>
      </header>

      <AuthFormAlert message={formError} />

      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label htmlFor="reset-password" className={authLabelClass}>
            {AUTH_MESSAGES.newPasswordLabel}
          </label>
          <input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            {...register('password')}
            className={authControlClass}
            aria-invalid={errors.password ? 'true' : undefined}
            aria-describedby={errors.password ? 'reset-password-error' : undefined}
          />
          <AuthFieldError id="reset-password-error" message={errors.password?.message} />
        </div>

        <div>
          <label htmlFor="reset-confirm-password" className={authLabelClass}>
            {AUTH_MESSAGES.confirmPasswordLabel}
          </label>
          <input
            id="reset-confirm-password"
            type="password"
            autoComplete="new-password"
            {...register('confirmPassword')}
            className={authControlClass}
            aria-invalid={errors.confirmPassword ? 'true' : undefined}
            aria-describedby={errors.confirmPassword ? 'reset-confirm-password-error' : undefined}
          />
          <AuthFieldError id="reset-confirm-password-error" message={errors.confirmPassword?.message} />
        </div>

        <button type="submit" disabled={reset.isPending} className={authPrimaryButtonClass}>
          {AUTH_MESSAGES.resetSubmit}
        </button>
      </form>

      <p className="text-sm text-bw-muted">
        <Link to="/forgot-password" className={authLinkClass}>
          {AUTH_MESSAGES.requestNewResetLink}
        </Link>
      </p>
    </section>
  );
}

export default ResetPasswordPage;

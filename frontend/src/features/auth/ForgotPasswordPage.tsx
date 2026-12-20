import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { requestPasswordForgot } from '../../api/client';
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
import { FORGOT_PASSWORD_DEFAULT_VALUES, forgotPasswordFormSchema } from './schema';
import type { ForgotPasswordFormValues } from './schema';

/**
 * /forgot-password — Request password reset (SCR-AUTH-002, EP-061).
 * Public, CSRF-exempt; always returns the same generic success state.
 */
export function ForgotPasswordPage() {
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordFormSchema),
    defaultValues: FORGOT_PASSWORD_DEFAULT_VALUES,
  });

  const forgot = useMutation({
    mutationFn: (values: ForgotPasswordFormValues) =>
      requestPasswordForgot({ username: values.username.trim() }),
  });

  const onSubmit = (values: ForgotPasswordFormValues) => {
    clearErrors();
    setFormError(undefined);
    forgot.mutate(values, {
      onError: (error) => {
        const { fieldErrors, formMessage } = parseAuthApiError(
          error,
          ['username'],
          AUTH_MESSAGES.errors.forgotFallback,
        );
        for (const fieldError of fieldErrors) {
          if (fieldError.field === 'username') {
            setError('username', { type: 'server', message: fieldError.message });
          }
        }
        setFormError(formMessage);
      },
    });
  };

  if (forgot.isSuccess) {
    return (
      <section aria-labelledby="forgot-password-heading" className={authSectionClass}>
        <h1 id="forgot-password-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
          {AUTH_MESSAGES.forgotTitle}
        </h1>
        <div role="status">
          <p className="text-sm text-bw-ink">{AUTH_MESSAGES.forgotSuccess}</p>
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
    <section aria-labelledby="forgot-password-heading" className={authSectionClass}>
      <header className="space-y-1">
        <h1 id="forgot-password-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
          {AUTH_MESSAGES.forgotTitle}
        </h1>
        <p className="text-sm text-bw-muted">{AUTH_MESSAGES.forgotIntro}</p>
      </header>

      <AuthFormAlert message={formError} />

      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label htmlFor="forgot-username" className={authLabelClass}>
            {AUTH_MESSAGES.usernameLabel}
          </label>
          <input
            id="forgot-username"
            type="text"
            autoComplete="username"
            {...register('username')}
            className={authControlClass}
            aria-invalid={errors.username ? 'true' : undefined}
            aria-describedby={errors.username ? 'forgot-username-error' : undefined}
          />
          <AuthFieldError id="forgot-username-error" message={errors.username?.message} />
        </div>

        <button type="submit" disabled={forgot.isPending} className={authPrimaryButtonClass}>
          {AUTH_MESSAGES.forgotSubmit}
        </button>
      </form>

      <p className="text-sm text-bw-muted">
        <Link to="/login" className={authLinkClass}>
          {AUTH_MESSAGES.loginLink}
        </Link>
      </p>
    </section>
  );
}

export default ForgotPasswordPage;

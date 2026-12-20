import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { signupAccount } from '../../api/client';
import { AUTH_SESSION_QUERY_KEY } from '../../auth/session';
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
import { SIGNUP_DEFAULT_VALUES, signupFormSchema } from './schema';
import type { SignupFormValues } from './schema';

/**
 * /signup — Signup screen (SCR-AUTH-004, EP-065).
 * Backend creates a MailToConfirm member, queues the confirmation email and
 * auto-logs in, returning MemberSession { member, session }; we store the
 * session (including csrf_token) and show the pending-confirmation state.
 */
export function SignupPage() {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupFormSchema),
    defaultValues: SIGNUP_DEFAULT_VALUES,
  });

  const signup = useMutation({
    mutationFn: (values: SignupFormValues) =>
      signupAccount({
        username: values.username.trim(),
        email: values.email.trim(),
        password: values.password,
        terms_privacy: values.terms_privacy,
        locale: 'en',
      }),
    onSuccess: (result) => {
      if (result.session) {
        queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth' });
        queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, result.session);
      }
    },
  });

  const onSubmit = (values: SignupFormValues) => {
    clearErrors();
    setFormError(undefined);
    signup.mutate(values, {
      onError: (error) => {
        const { fieldErrors, formMessage } = parseAuthApiError(
          error,
          ['username', 'email', 'password', 'terms_privacy'],
          AUTH_MESSAGES.errors.signupFallback,
        );
        for (const fieldError of fieldErrors) {
          if (
            fieldError.field === 'username' ||
            fieldError.field === 'email' ||
            fieldError.field === 'password' ||
            fieldError.field === 'terms_privacy'
          ) {
            setError(fieldError.field, { type: 'server', message: fieldError.message });
          }
        }
        setFormError(formMessage);
      },
    });
  };

  if (signup.isSuccess) {
    return (
      <section aria-labelledby="signup-pending-heading" className={authSectionClass}>
        <div role="status" className="space-y-3">
          <h1 id="signup-pending-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
            {AUTH_MESSAGES.signupPendingTitle}
          </h1>
          <p className="text-sm text-bw-muted">{AUTH_MESSAGES.signupPendingBody}</p>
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
    <section aria-labelledby="signup-heading" className={authSectionClass}>
      <header className="space-y-1">
        <h1 id="signup-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
          {AUTH_MESSAGES.signupTitle}
        </h1>
        <p className="text-sm text-bw-muted">{AUTH_MESSAGES.signupIntro}</p>
      </header>

      <AuthFormAlert message={formError} />

      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label htmlFor="signup-username" className={authLabelClass}>
            {AUTH_MESSAGES.signupUsernameLabel}
          </label>
          <input
            id="signup-username"
            type="text"
            autoComplete="username"
            {...register('username')}
            className={authControlClass}
            aria-invalid={errors.username ? 'true' : undefined}
            aria-describedby={errors.username ? 'signup-username-error' : undefined}
          />
          <AuthFieldError id="signup-username-error" message={errors.username?.message} />
        </div>

        <div>
          <label htmlFor="signup-email" className={authLabelClass}>
            {AUTH_MESSAGES.emailLabel}
          </label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            {...register('email')}
            className={authControlClass}
            aria-invalid={errors.email ? 'true' : undefined}
            aria-describedby={errors.email ? 'signup-email-error' : undefined}
          />
          <AuthFieldError id="signup-email-error" message={errors.email?.message} />
        </div>

        <div>
          <label htmlFor="signup-password" className={authLabelClass}>
            {AUTH_MESSAGES.signupPasswordLabel}
          </label>
          <input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            {...register('password')}
            className={authControlClass}
            aria-invalid={errors.password ? 'true' : undefined}
            aria-describedby={errors.password ? 'signup-password-error' : undefined}
          />
          <AuthFieldError id="signup-password-error" message={errors.password?.message} />
        </div>

        <div>
          <label htmlFor="signup-terms" className="inline-flex items-start gap-2 text-sm text-bw-ink">
            <input
              id="signup-terms"
              type="checkbox"
              {...register('terms_privacy')}
              className="mt-0.5 h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
              aria-invalid={errors.terms_privacy ? 'true' : undefined}
              aria-describedby={errors.terms_privacy ? 'signup-terms-error' : undefined}
            />
            {AUTH_MESSAGES.termsLabel}
          </label>
          <AuthFieldError id="signup-terms-error" message={errors.terms_privacy?.message} />
        </div>

        <button type="submit" disabled={signup.isPending} className={authPrimaryButtonClass}>
          {AUTH_MESSAGES.signupSubmit}
        </button>
      </form>

      <p className="text-sm text-bw-muted">
        {AUTH_MESSAGES.signupLoginPrompt}{' '}
        <Link to="/login" className={authLinkClass}>
          {AUTH_MESSAGES.loginLink}
        </Link>
      </p>
    </section>
  );
}

export default SignupPage;

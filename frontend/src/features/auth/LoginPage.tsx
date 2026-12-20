import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DEFAULT_RETURN_TO, sanitizeReturnTo } from '../../auth/session';
import { useLogin, useSession } from '../../auth/useSession';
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
import { LOGIN_DEFAULT_VALUES, loginFormSchema } from './schema';
import type { LoginFormValues } from './schema';

/**
 * /login — Login screen (SCR-AUTH-001, EP-057 + EP-059).
 * Public login is CSRF-exempt; the response carries the session + CSRF token.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { returnTo } = useSearch({ from: '/login' });
  const { status } = useSession();
  const login = useLogin();
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const target = sanitizeReturnTo(returnTo, DEFAULT_RETURN_TO);

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: LOGIN_DEFAULT_VALUES,
  });

  useEffect(() => {
    if (status === 'authenticated') {
      void navigate({ href: target, replace: true });
    }
  }, [status, target, navigate]);

  const onSubmit = (values: LoginFormValues) => {
    clearErrors();
    setFormError(undefined);
    login.mutate(
      {
        username: values.username.trim(),
        password: values.password,
        remember_me: values.remember_me,
      },
      {
        onSuccess: () => {
          void navigate({ href: target, replace: true });
        },
        onError: (error) => {
          const { fieldErrors, formMessage } = parseAuthApiError(
            error,
            ['username', 'password', 'remember_me'],
            AUTH_MESSAGES.errors.loginFallback,
          );
          for (const fieldError of fieldErrors) {
            if (
              fieldError.field === 'username' ||
              fieldError.field === 'password' ||
              fieldError.field === 'remember_me'
            ) {
              setError(fieldError.field, { type: 'server', message: fieldError.message });
            }
          }
          setFormError(formMessage);
        },
      },
    );
  };

  return (
    <section aria-labelledby="login-heading" className={authSectionClass}>
      <header className="space-y-1">
        <h1 id="login-heading" className="font-bw-heading text-3xl font-bold text-bw-ink">
          {AUTH_MESSAGES.loginTitle}
        </h1>
        <p className="text-sm text-bw-muted">{AUTH_MESSAGES.loginIntro}</p>
      </header>

      <AuthFormAlert message={formError} />

      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label htmlFor="login-username" className={authLabelClass}>
            {AUTH_MESSAGES.usernameLabel}
          </label>
          <input
            id="login-username"
            type="text"
            autoComplete="username"
            {...register('username')}
            className={authControlClass}
            aria-invalid={errors.username ? 'true' : undefined}
            aria-describedby={errors.username ? 'login-username-error' : undefined}
          />
          <AuthFieldError id="login-username-error" message={errors.username?.message} />
        </div>

        <div>
          <label htmlFor="login-password" className={authLabelClass}>
            {AUTH_MESSAGES.passwordLabel}
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            {...register('password')}
            className={authControlClass}
            aria-invalid={errors.password ? 'true' : undefined}
            aria-describedby={errors.password ? 'login-password-error' : undefined}
          />
          <AuthFieldError id="login-password-error" message={errors.password?.message} />
        </div>

        <div>
          <label htmlFor="login-remember" className="inline-flex items-center gap-2 text-sm text-bw-ink">
            <input
              id="login-remember"
              type="checkbox"
              {...register('remember_me')}
              className="h-4 w-4 rounded-bw-4 border-bw-input-border accent-bw-action"
            />
            {AUTH_MESSAGES.rememberMeLabel}
          </label>
        </div>

        <button type="submit" disabled={login.isPending} className={authPrimaryButtonClass}>
          {AUTH_MESSAGES.loginSubmit}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-bw-muted">
        <p>
          {AUTH_MESSAGES.signupPrompt}{' '}
          <Link to="/signup" className={authLinkClass}>
            {AUTH_MESSAGES.signupLink}
          </Link>
        </p>
        <p>
          <Link to="/forgot-password" className={authLinkClass}>
            {AUTH_MESSAGES.forgotLink}
          </Link>
        </p>
      </div>
    </section>
  );
}

export default LoginPage;

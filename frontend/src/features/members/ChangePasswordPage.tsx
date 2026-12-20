import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { changeMemberPassword } from '../../api/client';
import {
  FieldError,
  FormAlert,
  FormStatus,
  LoadingState,
  apiErrorMessage,
  controlClass,
  fieldErrorsOf,
  labelClass,
  linkClass,
  pageCardClass,
  primaryButtonClass,
  useOwnUsernameCheck,
} from './ui';

const passwordSchema = z
  .object({
    current: z.string().refine((value) => value.length > 0, {
      message: 'Please enter your current password.',
    }),
    password: z
      .string()
      .refine((value) => value.length > 0 && value.trim().length > 0, {
        message: 'Please enter a new password.',
      })
      .refine((value) => value.length === 0 || value.trim().length === 0 || value.length >= 8, {
        message: 'Password must be at least 8 characters.',
      })
      .refine((value) => value.length <= 4096, {
        message: 'Password must be at most 4096 characters long.',
      }),
    confirmPassword: z.string().refine((value) => value.length > 0, {
      message: 'Please confirm your new password.',
    }),
  })
  .superRefine((values, ctx) => {
    if (
      values.password.length > 0 &&
      values.confirmPassword.length > 0 &&
      values.password !== values.confirmPassword
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
  });

type PasswordFormValues = z.infer<typeof passwordSchema>;

function ChangePasswordForm({ username }: { username: string }) {
  const [formError, setFormError] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current: '', password: '', confirmPassword: '' },
  });

  const mutation = useMutation({
    mutationFn: (values: PasswordFormValues) =>
      changeMemberPassword(username, {
        current: values.current,
        password: values.password,
      }),
    onSuccess: () => {
      reset();
      setFormError(undefined);
      setStatusMessage('Password changed.');
    },
    onError: (error) => {
      setStatusMessage(undefined);
      let mapped = false;
      for (const fieldError of fieldErrorsOf(error)) {
        if (fieldError.field === 'current' || fieldError.field === 'password') {
          setError(fieldError.field, { type: 'server', message: fieldError.message });
          mapped = true;
        }
      }
      if (!mapped) setFormError(apiErrorMessage(error, 'We could not change your password.'));
    },
  });

  return (
    <form
      noValidate
      className={pageCardClass}
      onSubmit={handleSubmit((values) => {
        setFormError(undefined);
        setStatusMessage(undefined);
        mutation.mutate(values);
      })}
    >
      <header>
        <h1 className="font-bw-heading text-3xl font-bold text-bw-ink">Change password</h1>
        <p className="mt-1 text-sm text-bw-muted">
          Enter your current password to confirm the change, then choose a new password of at least 8 characters.
        </p>
      </header>
      <FormAlert message={formError} />
      <FormStatus message={statusMessage} />

      <div>
        <label htmlFor="password-current" className={labelClass}>
          Current password
        </label>
        <input
          id="password-current"
          type="password"
          autoComplete="current-password"
          {...register('current')}
          className={controlClass}
          aria-invalid={errors.current ? 'true' : undefined}
          aria-describedby={errors.current ? 'password-current-error' : undefined}
        />
        <FieldError id="password-current-error" message={errors.current?.message} />
      </div>
      <div>
        <label htmlFor="password-new" className={labelClass}>
          New password
        </label>
        <input
          id="password-new"
          type="password"
          autoComplete="new-password"
          {...register('password')}
          className={controlClass}
          aria-invalid={errors.password ? 'true' : undefined}
          aria-describedby={errors.password ? 'password-new-error' : undefined}
        />
        <FieldError id="password-new-error" message={errors.password?.message} />
      </div>
      <div>
        <label htmlFor="password-confirm" className={labelClass}>
          Confirm new password
        </label>
        <input
          id="password-confirm"
          type="password"
          autoComplete="new-password"
          {...register('confirmPassword')}
          className={controlClass}
          aria-invalid={errors.confirmPassword ? 'true' : undefined}
          aria-describedby={errors.confirmPassword ? 'password-confirm-error' : undefined}
        />
        <FieldError id="password-confirm-error" message={errors.confirmPassword?.message} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="submit" className={primaryButtonClass} disabled={mutation.isPending}>
          Change password
        </button>
        <Link to="/members/$username/account" params={{ username }} className={linkClass}>
          Back to account
        </Link>
      </div>
    </form>
  );
}

export function ChangePasswordPage({ username }: { username: string }) {
  const { status, own } = useOwnUsernameCheck(username);
  if (status === 'loading') return <LoadingState label="Checking your session…" />;
  if (!own) {
    return (
      <div className="mx-auto max-w-xl">
        <FormAlert message="You can only change your own password." />
      </div>
    );
  }
  return <ChangePasswordForm username={username} />;
}

export default ChangePasswordPage;

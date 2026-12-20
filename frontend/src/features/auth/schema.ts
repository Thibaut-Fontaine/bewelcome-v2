import { z } from 'zod';
import { AUTH_MESSAGES } from './messages';

/** Same legacy username pattern as backend/src/validation/authSchemas.ts. */
export const USERNAME_PATTERN = /^[a-z](?!.*[-_.][-_.])[a-z0-9-._]{2,18}[a-z0-9]$/i;

const V = AUTH_MESSAGES.validation;

const loginUsernameSchema = z
  .string()
  .trim()
  .min(1, V.usernameRequired)
  .refine((value) => value.length <= 320, { message: 'Username must be at most 320 characters long.' });

const loginPasswordSchema = z.string().refine((value) => value.length > 0, {
  message: V.passwordRequired,
});

export const loginFormSchema = z.object({
  username: loginUsernameSchema,
  password: loginPasswordSchema,
  remember_me: z.boolean(),
});
export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const LOGIN_DEFAULT_VALUES: LoginFormValues = {
  username: '',
  password: '',
  remember_me: false,
};

const signupUsernameSchema = z
  .string()
  .trim()
  .min(1, V.usernameSignupRequired)
  .refine((value) => value.length <= 20, { message: V.usernameLength })
  .refine((value) => value.length === 0 || value.length > 20 || USERNAME_PATTERN.test(value), {
    message: V.usernameInvalid,
  })
  .refine((value) => !/^retired_/i.test(value), { message: 'Username is reserved.' });

const signupEmailSchema = z
  .string()
  .trim()
  .min(1, V.emailRequired)
  .refine((value) => value.length <= 254, { message: 'Email must be at most 254 characters long.' })
  .refine((value) => value.length === 0 || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), {
    message: V.emailInvalid,
  });

/** Password rules for signup/reset (backend requires 8..4096, non-blank). */
const newPasswordSchema = (requiredMessage: string) =>
  z
    .string()
    .refine((value) => value.length > 0 && value.trim().length > 0, { message: requiredMessage })
    .refine((value) => value.length === 0 || value.trim().length === 0 || value.length >= 8, {
      message: V.passwordTooShort,
    })
    .refine((value) => value.length <= 4096, {
      message: 'Password must be at most 4096 characters long.',
    });

export const signupFormSchema = z.object({
  username: signupUsernameSchema,
  email: signupEmailSchema,
  password: newPasswordSchema(V.passwordRequired),
  terms_privacy: z.boolean().refine((value) => value === true, { message: V.termsRequired }),
});
export type SignupFormValues = z.infer<typeof signupFormSchema>;

export const SIGNUP_DEFAULT_VALUES: SignupFormValues = {
  username: '',
  email: '',
  password: '',
  terms_privacy: false,
};

export const forgotPasswordFormSchema = z.object({
  username: loginUsernameSchema,
});
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;

export const FORGOT_PASSWORD_DEFAULT_VALUES: ForgotPasswordFormValues = {
  username: '',
};

export const resetPasswordFormSchema = z
  .object({
    password: newPasswordSchema(V.newPasswordRequired),
    confirmPassword: z.string().refine((value) => value.length > 0, {
      message: V.confirmPasswordRequired,
    }),
  })
  .superRefine((values, ctx) => {
    if (values.password.length > 0 && values.confirmPassword.length > 0 && values.password !== values.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: V.passwordsMismatch,
      });
    }
  });
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

export const RESET_PASSWORD_DEFAULT_VALUES: ResetPasswordFormValues = {
  password: '',
  confirmPassword: '',
};

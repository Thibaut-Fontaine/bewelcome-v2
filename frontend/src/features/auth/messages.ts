/**
 * Auth feature copy (M8 foundation, English literals; i18n deferred).
 * Shared by auth screens and asserted by auth tests.
 */
export const AUTH_MESSAGES = {
  // Header / shared auth navigation.
  headerLoginLink: 'Login',
  headerSignupLink: 'Sign up',
  logoutButton: 'Logout',
  loginLink: 'Log in',

  // Login.
  loginTitle: 'Log in',
  loginIntro: 'Log in to search for BeWelcome members.',
  usernameLabel: 'Username or email',
  passwordLabel: 'Password',
  rememberMeLabel: 'Remember me',
  loginSubmit: 'Log in',
  signupPrompt: 'Need an account?',
  signupLink: 'Sign up',
  forgotLink: 'Forgot password?',

  // Signup.
  signupTitle: 'Sign up',
  signupIntro: 'Create your BeWelcome account.',
  signupUsernameLabel: 'Username',
  emailLabel: 'Email',
  signupPasswordLabel: 'Password',
  termsLabel: 'I accept the terms of use and privacy policy',
  signupSubmit: 'Create account',
  signupPendingTitle: 'Check your email',
  signupPendingBody:
    'We sent a confirmation link to your email address. Confirm it to activate your account.',
  signupLoginPrompt: 'Already have an account?',

  // Forgot password.
  forgotTitle: 'Forgot password',
  forgotIntro: 'Enter your username or email and we will send you reset instructions if an account matches.',
  forgotSubmit: 'Send reset instructions',
  forgotSuccess:
    'If an account matches that username or email, we have sent password reset instructions.',

  // Reset password.
  resetTitle: 'Reset password',
  newPasswordLabel: 'New password',
  confirmPasswordLabel: 'Confirm password',
  resetSubmit: 'Reset password',
  resetSuccess: 'Your password has been reset. You can now log in.',
  requestNewResetLink: 'Request a new reset link',

  // Validation copy.
  validation: {
    usernameRequired: 'Please enter your username or email.',
    usernameSignupRequired: 'Please enter a username.',
    usernameLength: 'Username must be between 4 and 20 characters.',
    usernameInvalid:
      'Username may contain letters, numbers, dots, hyphens and underscores, and must start with a letter.',
    emailRequired: 'Please enter your email address.',
    emailInvalid: 'Please enter a valid email address.',
    passwordRequired: 'Please enter your password.',
    newPasswordRequired: 'Please enter a new password.',
    confirmPasswordRequired: 'Please confirm your password.',
    passwordTooShort: 'Password must be at least 8 characters.',
    termsRequired: 'Please accept the terms of use and privacy policy.',
    passwordsMismatch: 'Passwords do not match.',
  },

  // Non-422/network fallbacks.
  errors: {
    loginFallback: 'We could not log you in. Please check your details and try again.',
    signupFallback: 'We could not create your account. Please try again.',
    forgotFallback: 'We could not process your request. Please try again.',
    resetFallback: 'We could not reset your password. The link may be invalid or expired.',
    logoutFallback: 'We could not log you out. Please try again.',
  },

  // Session guard states.
  sessionChecking: 'Checking your session…',
  sessionUnavailable: 'We could not check your session. Please try again.',
  sessionRetry: 'Retry',
} as const;

import { isApiError } from '../../api/client';
import type { ApiFieldError } from '../../api/types';
import { useSession } from '../../auth/useSession';

export const pageCardClass =
  'mx-auto max-w-3xl space-y-5 rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm';
export const pageWideClass = 'mx-auto max-w-4xl space-y-6';
export const sectionClass = 'space-y-3 rounded-bw-8 border border-bw-border bg-white p-5 shadow-bw-sm';
export const labelClass = 'block text-sm font-medium text-bw-ink';
export const controlClass =
  'mt-1 block w-full rounded-bw-6 border border-bw-input-border bg-white px-3 py-2 text-sm text-bw-ink shadow-bw-sm focus:border-bw-link focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';
export const primaryButtonClass =
  'inline-flex items-center justify-center rounded-bw-6 bg-bw-action px-4 py-2 text-sm font-semibold text-white hover:bg-bw-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link disabled:cursor-not-allowed disabled:opacity-60';
export const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-bw-6 border border-bw-input-border bg-white px-4 py-2 text-sm font-semibold text-bw-ink hover:bg-bw-canvas-warm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link disabled:cursor-not-allowed disabled:opacity-60';
export const linkClass =
  'font-semibold text-bw-link underline underline-offset-2 hover:text-bw-link-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm font-medium text-bw-danger">
      {message}
    </p>
  );
}

export function FormAlert({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-bw-6 border border-bw-danger bg-red-50 p-3 text-sm text-bw-danger-dark"
    >
      {message}
    </div>
  );
}

export function FormStatus({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="rounded-bw-6 border border-bw-border bg-bw-canvas-warm p-3 text-sm font-medium text-bw-ink"
    >
      {message}
    </div>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="rounded-bw-8 border border-bw-border bg-white p-6 text-sm text-bw-muted shadow-bw-sm"
    >
      {label}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  retryLabel = 'Try again',
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="space-y-3 rounded-bw-8 border border-bw-danger bg-red-50 p-4 text-sm text-bw-danger-dark"
    >
      <p className="font-semibold">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={secondaryButtonClass}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function useOwnUsernameCheck(username: string) {
  const { status, member } = useSession();
  const own =
    status === 'authenticated' &&
    member !== null &&
    member.username.toLowerCase() === username.toLowerCase();
  return { status, member, own };
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().slice(0, 10);
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (isApiError(error)) {
    const messages = error.errors
      .map((item) => item.message)
      .filter((message) => typeof message === 'string' && message.trim().length > 0);
    if (messages.length > 0) return messages.join(' ');
    if (error.message) return error.message;
  }
  return fallback;
}

export function fieldErrorsOf(error: unknown): ApiFieldError[] {
  if (!isApiError(error)) return [];
  return error.errors.filter(
    (item) => typeof item.field === 'string' && item.field.length > 0,
  );
}

export function isValidDateInput(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

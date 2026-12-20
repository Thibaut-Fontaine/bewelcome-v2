export const authSectionClass =
  'mx-auto max-w-md space-y-4 rounded-bw-8 border border-bw-border bg-white p-6 shadow-bw-sm';
export const authLabelClass = 'block text-sm font-medium text-bw-ink';
export const authControlClass =
  'mt-1 block w-full rounded-bw-6 border border-bw-input-border bg-white px-3 py-2 text-sm text-bw-ink shadow-bw-sm focus:border-bw-link focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';
export const authPrimaryButtonClass =
  'inline-flex items-center justify-center rounded-bw-6 bg-bw-action px-4 py-2 text-sm font-semibold text-white hover:bg-bw-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link disabled:cursor-not-allowed disabled:opacity-60';
export const authLinkClass =
  'font-semibold text-bw-link underline underline-offset-2 hover:text-bw-link-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bw-link';

export function AuthFieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm font-medium text-bw-danger">
      {message}
    </p>
  );
}

export function AuthFormAlert({ message }: { message?: string }) {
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

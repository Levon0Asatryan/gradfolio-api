/**
 * The only routes an unconfirmed email/password sign-up may call (VER-API); every
 * other authenticated route answers it 403 EMAIL_NOT_VERIFIED. To open a route to
 * such callers, add a line here.
 *
 * Only what the frontend's `/verify-email` page needs belongs here. That page makes
 * no API call today (Continue is a fresh sign-in, Sign out is `/auth/logout`), so the
 * one entry is the resend-confirmation-email endpoint (NEW-1).
 */
export const UNVERIFIED_EMAIL_ALLOWLIST: readonly { method: string; path: string }[] = [
  { method: 'POST', path: '/v1/me/verification-email' },
];

/** Express routes ignore case and a trailing slash, so the match does too. */
const canonical = (path: string): string => path.toLowerCase().replace(/\/+$/, '');

export function isOpenToUnverifiedEmail(method: string, path: string): boolean {
  return UNVERIFIED_EMAIL_ALLOWLIST.some(
    (r) => r.method === method.toUpperCase() && canonical(r.path) === canonical(path),
  );
}

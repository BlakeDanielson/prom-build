/** Supabase email-link types the organizer app verifies itself (see supabase/templates/). */
export const emailLinkTypes = ['recovery', 'invite', 'signup', 'email'] as const;
export type EmailLinkType = (typeof emailLinkTypes)[number];
const isEmailLinkType = (value: string | null): value is EmailLinkType =>
  emailLinkTypes.includes(value as EmailLinkType);

/** What an email link from Supabase Auth brought the organizer back with. */
export type AuthRedirect =
  | { kind: 'recovery' | 'invite' | 'signup' }
  | { kind: 'error'; code: string }
  // A link straight to the app; the app verifies the one-time token hash itself.
  | { kind: 'verify'; type: EmailLinkType; tokenHash: string }
  | null;

/**
 * Reads the auth callback before the client consumes it. Supabase's own verify endpoint puts
 * tokens or an error in the fragment (implicit flow) and some errors in the query string; only
 * the type and error code are kept from those. Schoolstub's email templates instead link straight
 * to the app with a one-time `token_hash` (in the fragment, or the query string), which is kept
 * only so the page can verify it once. It is never stored or reported.
 */
export function readAuthRedirect(hash: string, search: string): AuthRedirect {
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  const query = new URLSearchParams(search);
  const code =
    fragment.get('error_code') ??
    query.get('error_code') ??
    fragment.get('error') ??
    query.get('error');
  if (code) return { kind: 'error', code: code.slice(0, 64) };
  const linkParams = fragment.has('token_hash') ? fragment : query;
  const tokenHash = linkParams.get('token_hash');
  if (tokenHash !== null) {
    const type = linkParams.get('type');
    return /^[A-Za-z0-9_-]{8,256}$/.test(tokenHash) && isEmailLinkType(type)
      ? { kind: 'verify', type, tokenHash }
      : { kind: 'error', code: 'invalid_link' };
  }
  if (!fragment.get('access_token')) return null;
  const type = fragment.get('type');
  return type === 'recovery' || type === 'invite' || type === 'signup' ? { kind: type } : null;
}

const authKeys = ['error', 'error_code', 'error_description', 'token_hash', 'type'];
/**
 * The current address without email-link tokens or errors, so a reload, bookmark or shared
 * address never repeats or exposes them. Other query parameters (school or event context) stay.
 */
export function addressWithoutAuth(href: string) {
  const url = new URL(href);
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  // `type` belongs to the link only when a token hash came with it.
  const linked = url.searchParams.has('token_hash');
  for (const key of authKeys) if (key !== 'type' || linked) url.searchParams.delete(key);
  const keepHash = url.hash && !authKeys.some((key) => fragment.has(key)) ? url.hash : '';
  return url.pathname + url.search + keepHash;
}

export function redirectMessage(code: string) {
  if (code === 'network')
    return 'That email link could not be checked. Check your connection, then open the link from your email again.';
  return code === 'otp_expired' || code === 'access_denied'
    ? 'That email link has expired or was already used. Request a new one below.'
    : 'That email link could not be used. Request a new one below.';
}
/** For someone who is still signed in from before they opened a link that failed. */
export function signedInRedirectMessage(code: string) {
  return code === 'network'
    ? 'That email link could not be checked. You are still signed in.'
    : 'That email link has expired or was already used. You are still signed in.';
}
/** Sorts a failed verification without keeping provider text. */
export function linkFailureCode(
  error: { code?: string; name?: string; status?: number } | null | undefined,
) {
  if (error?.status === 0 || error?.name === 'AuthRetryableFetchError') return 'network';
  return typeof error?.code === 'string' && /^[a-z_]{1,64}$/.test(error.code)
    ? error.code
    : 'verify_failed';
}

export const passwordRule = 'Use at least 12 characters and enter the same password twice.';
export function passwordProblem(password: string, confirm: string) {
  return password.length < 12 || password !== confirm ? passwordRule : null;
}

type AuthFailure = { code?: string; name?: string; status?: number } | null | undefined;
/** Plain-language messages for Supabase Auth refusals. Unknown failures stay generic. */
export function authMessage(
  error: AuthFailure,
  action: 'password' | 'reset' | 'signup' | 'resend',
) {
  const code = error?.code;
  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    error?.status === 429
  )
    return 'Too many emails were requested. Wait a few minutes, then try again.';
  if (code === 'weak_password')
    return 'Choose a stronger password: longer, and not one used on other sites.';
  if (code === 'same_password') return 'Choose a password different from your current one.';
  if (
    code === 'reauthentication_needed' ||
    code === 'session_expired' ||
    code === 'session_not_found' ||
    error?.name === 'AuthSessionMissingError' ||
    error?.status === 401
  )
    return 'Your sign-in has expired. Use “Forgot your password?” to get a new link.';
  if (code === 'signup_disabled')
    return 'New accounts are not open right now. Ask the Schoolstub team or your organizer for access.';
  if (code === 'email_address_invalid' || code === 'validation_failed')
    return 'Enter a valid email address.';
  if (action === 'password')
    return 'Password could not be saved. Check your connection and try again.';
  if (action === 'signup')
    return 'Account could not be created. Check your connection and try again.';
  return 'The email could not be requested. Check your connection and try again.';
}

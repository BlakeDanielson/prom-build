/** What an email link from Supabase Auth brought the organizer back with. */
export type AuthRedirect =
  { kind: 'recovery' | 'invite' | 'signup' } | { kind: 'error'; code: string } | null;

/**
 * Reads the auth callback before the client consumes it. Supabase puts tokens or an error in the
 * fragment (implicit flow) and some errors in the query string. Only the type and error code are
 * kept; tokens are never read or stored here.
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
  if (!fragment.get('access_token')) return null;
  const type = fragment.get('type');
  return type === 'recovery' || type === 'invite' || type === 'signup' ? { kind: type } : null;
}

export function redirectMessage(code: string) {
  return code === 'otp_expired' || code === 'access_denied'
    ? 'That email link has expired or was already used. Request a new one below.'
    : 'That email link could not be used. Request a new one below.';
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

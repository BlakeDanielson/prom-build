import type { SupabaseClient } from '@supabase/supabase-js';
import { guardOf } from './session-guard';

export type ApiResult = { ok: boolean; status: number; body: Record<string, any> };

/**
 * POST to one of the app's own server routes with the organizer's session token. Throws only when
 * no answer arrived (connection lost, timeout or unreadable reply): the caller must then treat the
 * request as unconfirmed and retry it unchanged.
 */
export async function postServer(
  db: SupabaseClient,
  path: string,
  body: unknown,
  timeout = 30000,
): Promise<ApiResult> {
  const { data, error } = await db.auth.getSession();
  if (error || !data.session)
    return { ok: false, status: 401, body: { message: 'Sign in again.' } };
  // Throws, sending nothing, when another tab has since signed this browser into another account.
  guardOf(db)?.check(path, `Bearer ${data.session.access_token}`);
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const parsed = (await response.json()) as Record<string, any>;
  return { ok: response.ok, status: response.status, body: parsed ?? {} };
}

/** Whether a server route has its configuration. Unknown counts as unavailable. */
export async function serverAvailable(path: string): Promise<boolean> {
  try {
    const response = await fetch(path, { cache: 'no-store' });
    const value = (await response.json()) as { available?: unknown };
    return value.available === true;
  } catch {
    return false;
  }
}

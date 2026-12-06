import { createClient } from '@supabase/supabase-js';

export const reply = (status: number, message: string, extra: Record<string, unknown> = {}) =>
  Response.json({ message, ...extra }, { status, headers: { 'Cache-Control': 'no-store' } });

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Server-only Supabase settings. The service-role key never leaves the server. */
export function serviceSupabase(env: Record<string, string | undefined> = process.env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL,
    key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secret = env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key && secret ? { url, key, secret } : null;
}

export function serviceClient(
  config: { url: string; secret: string },
  fetcher: typeof fetch = fetch,
) {
  return createClient(config.url, config.secret, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetcher },
  });
}

/** Same-origin JSON body with a size limit; null when unreadable. */
export async function readJson(request: Request, max: number): Promise<unknown | 'too_large'> {
  try {
    const body = await request.text();
    if (body.length > max) return 'too_large';
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/** Cheap checks before any network call: a bearer token and the app's own origin. */
export function requestGuard(request: Request): Response | null {
  if (!request.headers.get('authorization')?.startsWith('Bearer '))
    return reply(401, 'Sign in again.');
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return reply(403, 'Request origin unavailable.');
  return null;
}

/**
 * Organizer requests carry the Supabase session token. The user is verified with Supabase Auth;
 * every authorization decision about events and attendees is then made in the database.
 */
export async function organizerFromRequest(
  request: Request,
  config: { url: string; key: string },
  fetcher: typeof fetch = fetch,
): Promise<{ userId: string } | Response> {
  const guard = requestGuard(request);
  if (guard) return guard;
  const client = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetcher },
  });
  const { data, error } = await client.auth.getUser(
    request.headers.get('authorization')!.slice('Bearer '.length),
  );
  if (error || !data.user) return reply(401, 'Sign in again.');
  return { userId: data.user.id };
}

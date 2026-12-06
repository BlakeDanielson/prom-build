import { createClient } from '@supabase/supabase-js';
import { problemCode } from './diagnostics';
import { reportProblem } from './report';
import { createAccountGuard, registerGuard, sessionStorageKey } from './session-guard';

// The shared scanner reports these itself, with door-specific context.
const doorOperations = new Set([
  'rpc.door_snapshot',
  'rpc.resolve_ticket',
  'rpc.record_attendance',
  'rpc.record_ticket_attendance',
  'rpc.recover_attendance',
  'rpc.recover_reconciliation',
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Names the failed call from its path only; query strings and bodies are never reported. */
export function operationName(url: string): string | null {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const match =
    /^\/rest\/v1\/rpc\/([a-z_]{1,48})$/.exec(path) ??
    /^\/rest\/v1\/([a-z_]{1,48})$/.exec(path) ??
    /^\/auth\/v1\/([a-z_]{1,48})$/.exec(path);
  if (!match) return null;
  const kind = path.startsWith('/auth/') ? 'auth' : path.includes('/rpc/') ? 'rpc' : 'table';
  return `${kind}.${match[1]}`;
}
function eventOf(body: unknown): string | undefined {
  if (typeof body !== 'string' || body.length > 20000) return undefined;
  try {
    const event = (JSON.parse(body) as { p_event?: unknown })?.p_event;
    return typeof event === 'string' && uuid.test(event) ? event : undefined;
  } catch {
    return undefined;
  }
}

/** Wraps fetch so that any failed organizer request produces one redacted report. */
export function reportingFetch(base: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const operation = operationName(url);
    const report = (code: string) => {
      if (!operation || doorOperations.has(operation)) return;
      reportProblem({
        area: 'organizer.api',
        code,
        role: 'organizer',
        online: navigator.onLine,
        operation,
        eventId: eventOf(init?.body),
      });
    };
    let response: Response;
    try {
      response = await base(input, init);
    } catch (error) {
      // A deliberately cancelled request is not a problem.
      if ((error as { name?: string })?.name !== 'AbortError') report('network');
      throw error;
    }
    // Wrong passwords and expired sign-ins are ordinary; only auth service failures are reported.
    if (!response.ok && (!operation?.startsWith('auth.') || response.status >= 500)) {
      let code = `http_${response.status}`;
      try {
        const parsed = problemCode(await response.clone().json());
        if (parsed !== 'network') code = parsed;
      } catch {
        // Keep the status code.
      }
      report(code);
    }
    return response;
  };
}

// Only the public key is used. Database policies enforce access on every request.
export function workspaceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  // Every request passes the account guard first, so a tab can never act as another tab's sign-in.
  const guard = createAccountGuard();
  const storageKey = sessionStorageKey(url);
  const client = createClient(url, key, {
    // The same key supabase-js picks by default, named here so the workspace can watch it.
    auth: { storageKey },
    global: { fetch: guard.fetch(reportingFetch()) },
  });
  registerGuard(client, guard);
  return { client, guard, storageKey };
}

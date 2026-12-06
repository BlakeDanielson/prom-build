/**
 * Supabase keeps one session per browser and shares it with every open tab. An organizer tab must
 * never carry on as whichever account another tab signed in last, so the workspace binds its
 * client to the user it loaded for and this guard refuses any request made as someone else.
 */

export type SessionUser = { id: string; email: string | null };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The browser storage key supabase-js uses by default for this project's session. */
export function sessionStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

/** The user id (`sub`) of a bearer JWT, or null for a missing, malformed or non-user token. */
export function tokenSubject(authorization: string | null | undefined): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]*)$/.exec(
    authorization?.trim() ?? '',
  );
  if (!match) return null;
  try {
    const base64 = match[2].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as {
      sub?: unknown;
    };
    return typeof payload?.sub === 'string' && uuid.test(payload.sub) ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Reads the user out of a stored session value; unreadable or empty values mean signed out. */
export function storedSessionUser(raw: string | null): SessionUser | null {
  if (!raw) return null;
  try {
    const user = (JSON.parse(raw) as { user?: { id?: unknown; email?: unknown } })?.user;
    if (typeof user?.id !== 'string' || !uuid.test(user.id)) return null;
    return { id: user.id, email: typeof user.email === 'string' ? user.email : null };
  } catch {
    return null;
  }
}

/**
 * Attendance requests that an organizer started on this tab and that are not settled yet, with the
 * organizer who must settle them. Only read here: nothing about a switch clears or cancels them.
 */
export function organizerRecoveryMarkers(
  storage: Storage,
): { eventId: string; organizerId: string }[] {
  const markers: { eventId: string; organizerId: string }[] = [];
  try {
    for (let index = 0; index < storage.length; index++) {
      const match = /^nightlight-recovery:v1:([0-9a-f-]{36}):organizer:([0-9a-f-]{36})$/i.exec(
        storage.key(index) ?? '',
      );
      if (match) markers.push({ eventId: match[1], organizerId: match[2] });
    }
  } catch {
    // Unreadable storage: the door and correction views already block on this themselves.
  }
  return markers;
}

export class AccountChangedError extends Error {
  constructor() {
    super('The signed-in account changed in another tab. Nothing was sent.');
    this.name = 'AccountChangedError';
  }
}

export type AccountGuard = {
  /** The account this tab works as, or null before sign-in and after its own sign-out. */
  readonly bound: string | null;
  readonly stopped: boolean;
  bind(userId: string | null): void;
  /** Blocks every further request from this tab until it is reloaded. */
  stop(): void;
  onStop(listener: () => void): () => void;
  /** Refuses (without sending) requests made as anyone but the bound user. */
  check(url: string, authorization: string | null): void;
  fetch(base: typeof fetch): typeof fetch;
};

function pathOf(url: string): string {
  try {
    return new URL(url, 'http://localhost').pathname;
  } catch {
    return '';
  }
}

export function createAccountGuard(): AccountGuard {
  let bound: string | null = null;
  let stopped = false;
  const listeners = new Set<() => void>();
  const guard: AccountGuard = {
    get bound() {
      return bound;
    },
    get stopped() {
      return stopped;
    },
    bind(userId) {
      if (stopped) return;
      bound = userId;
    },
    stop() {
      if (stopped || !bound) return;
      stopped = true;
      for (const listener of listeners) listener();
    },
    onStop(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check(url, authorization) {
      if (!bound) return;
      const path = pathOf(url);
      // Session refresh and password sign-in carry no user token. Refusing a refresh could make
      // Supabase drop the session that the other tab is now using, so these always pass.
      if (path.endsWith('/auth/v1/token')) return;
      const subject = tokenSubject(authorization);
      const auth = path.includes('/auth/v1/');
      // Auth calls without a user token (for example a reset request) act as no one.
      if (auth && !subject) return;
      if (stopped || subject !== bound) {
        guard.stop();
        throw new AccountChangedError();
      }
    },
    fetch(base) {
      return async (input, init) => {
        const request = input instanceof Request ? input : null;
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const headers = new Headers(init?.headers ?? request?.headers);
        guard.check(url, headers.get('Authorization'));
        return base(input, init);
      };
    },
  };
  return guard;
}

// Clients created for the workspace and their guards, so server-route calls can be checked too.
const guards = new WeakMap<object, AccountGuard>();
export function registerGuard(client: object, guard: AccountGuard) {
  guards.set(client, guard);
}
export function guardOf(client: object): AccountGuard | undefined {
  return guards.get(client);
}

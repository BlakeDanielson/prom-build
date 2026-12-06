import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AccountChangedError,
  createAccountGuard,
  organizerRecoveryMarkers,
  sessionStorageKey,
  storedSessionUser,
  tokenSubject,
} from '../lib/live/session-guard';

const a = '00000000-0000-0000-0000-00000000000a';
const b = '00000000-0000-0000-0000-00000000000b';
const event = '20000000-0000-0000-0000-000000000001';
function jwt(sub: unknown) {
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub, role: 'authenticated' })).toString('base64url'),
    'sig',
  ].join('.');
}
const bearer = (sub: unknown) => `Bearer ${jwt(sub)}`;
function memoryStorage(entries: Record<string, string>): Storage {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
  };
}

test('the watched storage key matches the supabase-js default for the project URL', () => {
  assert.equal(sessionStorageKey('https://abcd.supabase.co'), 'sb-abcd-auth-token');
  assert.equal(sessionStorageKey('http://127.0.0.1:54321'), 'sb-127-auth-token');
});

test('token subjects are read only from well-formed user tokens', () => {
  assert.equal(tokenSubject(bearer(a)), a);
  assert.equal(tokenSubject(bearer('not-a-uuid')), null);
  assert.equal(tokenSubject('Bearer sb_publishable_test_only'), null);
  assert.equal(tokenSubject(`Bearer ${jwt(a)}.extra`), null);
  assert.equal(tokenSubject('Bearer a.%%%.b'), null);
  assert.equal(tokenSubject(null), null);
});

test('stored sessions name their user; empty or unreadable values mean signed out', () => {
  assert.deepEqual(
    storedSessionUser(JSON.stringify({ user: { id: b, email: 'b@example.test' } })),
    {
      id: b,
      email: 'b@example.test',
    },
  );
  assert.deepEqual(storedSessionUser(JSON.stringify({ user: { id: b } })), { id: b, email: null });
  assert.equal(storedSessionUser(null), null);
  assert.equal(storedSessionUser('{'), null);
  assert.equal(storedSessionUser(JSON.stringify({ user: { id: 'x' } })), null);
});

test('an unbound guard lets sign-in proceed, then binds to one account', () => {
  const guard = createAccountGuard();
  guard.check('https://x.supabase.co/rest/v1/events', bearer(b));
  guard.bind(a);
  guard.check('https://x.supabase.co/rest/v1/events', bearer(a));
  guard.check('/api/tickets/email', bearer(a));
  assert.equal(guard.stopped, false);
});

test('a request carrying another account or no account is refused and stops the tab', () => {
  for (const authorization of [bearer(b), 'Bearer sb_publishable_test_only', null]) {
    const guard = createAccountGuard();
    let stops = 0;
    guard.onStop(() => stops++);
    guard.bind(a);
    assert.throws(
      () => guard.check('https://x.supabase.co/rest/v1/rpc/record_attendance', authorization),
      AccountChangedError,
    );
    assert.equal(guard.stopped, true);
    assert.equal(stops, 1);
    // Once stopped, even the original account's requests stay blocked until reload.
    assert.throws(() => guard.check('/api/tickets/email', bearer(a)), AccountChangedError);
    guard.bind(b);
    assert.equal(guard.bound, a);
    assert.equal(stops, 1);
  }
});

test('auth calls as another account are refused, but session refresh always passes', () => {
  const guard = createAccountGuard();
  guard.bind(a);
  guard.check('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', null);
  guard.check('https://x.supabase.co/auth/v1/recover', 'Bearer sb_publishable_test_only');
  guard.check('https://x.supabase.co/auth/v1/user', bearer(a));
  assert.throws(
    () => guard.check('https://x.supabase.co/auth/v1/user', bearer(b)),
    AccountChangedError,
  );
  guard.check('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', bearer(b));
});

test('the guarded fetch refuses before anything is sent', async () => {
  const guard = createAccountGuard();
  const sent: string[] = [];
  const guarded = guard.fetch(async (input) => {
    sent.push(String(input));
    return new Response('[]');
  });
  guard.bind(a);
  await guarded('https://x.supabase.co/rest/v1/events', {
    headers: new Headers({ Authorization: bearer(a) }),
  });
  await assert.rejects(
    guarded('https://x.supabase.co/rest/v1/attendees', { headers: { Authorization: bearer(b) } }),
    AccountChangedError,
  );
  await assert.rejects(
    guarded(
      new Request('https://x.supabase.co/rest/v1/events', {
        headers: { Authorization: bearer(a) },
      }),
    ),
    AccountChangedError,
  );
  assert.deepEqual(sent, ['https://x.supabase.co/rest/v1/events']);
});

test('recovery markers are listed with their operator and left in place', () => {
  const storage = memoryStorage({
    [`nightlight-recovery:v1:${event}:organizer:${a}`]: '{}',
    [`nightlight-recovery:v1:${event}:pass:${'f'.repeat(64)}`]: '{}',
    unrelated: 'x',
  });
  assert.deepEqual(organizerRecoveryMarkers(storage), [{ eventId: event, organizerId: a }]);
  assert.equal(storage.length, 3);
  const broken = memoryStorage({});
  broken.key = () => {
    throw new Error('blocked');
  };
  assert.deepEqual(organizerRecoveryMarkers(broken), []);
});

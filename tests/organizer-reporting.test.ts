import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operationName, reportingFetch } from '../lib/live/client';
const base = 'https://example.supabase.co';
const event = '20000000-0000-0000-0000-000000000001';
test('operation names come from the path only', () => {
  assert.equal(operationName(`${base}/rest/v1/rpc/issue_ticket`), 'rpc.issue_ticket');
  assert.equal(
    operationName(`${base}/rest/v1/attendees?select=*&name=eq.Fictional%20Guest`),
    'table.attendees',
  );
  assert.equal(operationName(`${base}/auth/v1/token?grant_type=password`), 'auth.token');
  assert.equal(operationName(`${base}/storage/v1/object/x`), null);
  assert.equal(operationName('not a url'), null);
});
test('failed organizer calls produce one redacted report; successes and ordinary sign-in failures do not', async () => {
  const sent: Record<string, unknown>[] = [];
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, fetch: g.fetch };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  g.window = { addEventListener() {} };
  g.fetch = async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(null, { status: 204 });
  };
  try {
    const responses: Record<string, () => Promise<Response>> = {
      '/rest/v1/rpc/issue_ticket': async () =>
        Response.json({ code: '42501', message: 'Fictional Guest unavailable' }, { status: 403 }),
      '/rest/v1/attendees': async () => Response.json([{ name: 'Fictional Guest' }]),
      '/auth/v1/token': async () => Response.json({ error: 'invalid_grant' }, { status: 400 }),
      '/rest/v1/rpc/door_snapshot': async () => Response.json({ code: '42501' }, { status: 403 }),
      '/rest/v1/rpc/set_admission_review': async () => {
        throw new TypeError('Failed to fetch');
      },
      '/rest/v1/rpc/import_roster': async () =>
        new Response('<html>bad gateway</html>', { status: 502 }),
    };
    const wrapped = reportingFetch(async (input) => responses[new URL(String(input)).pathname]());
    const body = JSON.stringify({
      p_event: event,
      p_note: 'Fictional private note',
      p_credential: 'nightlight:v1:' + 'a'.repeat(64),
    });
    const forbidden = await wrapped(`${base}/rest/v1/rpc/issue_ticket`, { method: 'POST', body });
    assert.equal(forbidden.status, 403);
    // The caller still receives the original body.
    assert.equal((await forbidden.json()).code, '42501');
    await wrapped(`${base}/rest/v1/attendees?name=eq.Fictional`);
    await wrapped(`${base}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      body: '{"password":"fictional"}',
    });
    await wrapped(`${base}/rest/v1/rpc/door_snapshot`, { method: 'POST', body });
    await assert.rejects(
      wrapped(`${base}/rest/v1/rpc/set_admission_review`, { method: 'POST', body }),
    );
    await wrapped(`${base}/rest/v1/rpc/import_roster`, { method: 'POST', body: '[]' });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(sent, [
      {
        area: 'organizer.api',
        code: '42501',
        role: 'organizer',
        online: true,
        operation: 'rpc.issue_ticket',
        eventId: event,
      },
      {
        area: 'organizer.api',
        code: 'network',
        role: 'organizer',
        online: true,
        operation: 'rpc.set_admission_review',
        eventId: event,
      },
      {
        area: 'organizer.api',
        code: 'http_502',
        role: 'organizer',
        online: true,
        operation: 'rpc.import_roster',
      },
    ]);
    const all = JSON.stringify(sent);
    for (const secret of ['Fictional', 'nightlight:v1', 'password', 'invalid_grant'])
      assert.equal(all.includes(secret), false);
  } finally {
    g.window = saved.window;
    g.fetch = saved.fetch;
  }
});

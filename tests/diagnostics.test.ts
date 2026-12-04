import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProblemReport, problemCode, redactDetail } from '../lib/live/diagnostics';
import { receiveProblemReport } from '../lib/server/diagnostics';
const event = '20000000-0000-0000-0000-000000000001',
  credential = 'nightlight:v1:' + 'a'.repeat(64),
  pass = 'b'.repeat(64);
const valid = { area: 'door.save', code: '40001', role: 'volunteer', online: true, eventId: event };
test('problem reports accept only fixed vocabulary and identifiers', () => {
  assert.deepEqual(parseProblemReport(valid), valid);
  // Unknown fields, including anything personal a caller might add, are dropped.
  assert.deepEqual(
    parseProblemReport({ ...valid, name: 'Fictional Guest', token: pass, credential }),
    valid,
  );
  for (const bad of [
    null,
    [],
    'door.save',
    { ...valid, area: 'door.anything' },
    { ...valid, role: 'admin' },
    { ...valid, code: 'Fictional Guest <x>' },
    { ...valid, code: 'x'.repeat(25) },
    { ...valid, code: 40001 },
    { ...valid, online: 'yes' },
    { ...valid, eventId: 'not-a-uuid' },
    { ...valid, requestId: credential },
    // Operation names only belong to organizer API reports, and only in their fixed shape.
    { ...valid, operation: 'rpc.issue_ticket' },
    { ...valid, area: 'organizer.api', operation: 'rpc.Fictional Guest' },
    { ...valid, area: 'organizer.api', operation: 'table.attendees?name=eq.x' },
    { ...valid, area: 'organizer.api', operation: 'rpc.' + 'a'.repeat(49) },
    // Free text is refused everywhere except unhandled script errors.
    { ...valid, detail: 'Fictional Guest could not be saved' },
  ])
    assert.equal(parseProblemReport(bad), null);
  assert.deepEqual(
    parseProblemReport({
      ...valid,
      area: 'organizer.api',
      role: 'organizer',
      operation: 'table.attendees',
    }),
    { ...valid, area: 'organizer.api', role: 'organizer', operation: 'table.attendees' },
  );
  const unhandled = parseProblemReport({
    area: 'client.unhandled',
    code: 'error',
    role: 'public',
    online: true,
    detail: `TypeError: failed for fictional@example.test with ${credential} at /door?event=${event}#pass=${pass}`,
  });
  assert.ok(unhandled?.detail);
  for (const secret of [credential, 'a'.repeat(64), pass, 'fictional@example.test', event])
    assert.equal(unhandled.detail.includes(secret), false);
});
test('redaction removes credentials, tokens, addresses and query strings, and bounds length', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmaWN0aW9uYWwifQ.c2lnbmF0dXJlLXZhbHVl';
  const text = redactDetail(
    `Error: ${jwt} ${credential} a@b.test ${pass} https://x.test/p?q=1\n` + 'z '.repeat(200),
  );
  for (const secret of [jwt, credential, 'a@b.test', pass, 'q=1', '\n'])
    assert.equal(text.includes(secret), false);
  assert.ok(text.length <= 160);
  assert.equal(redactDetail(undefined), '');
});
test('problem codes come from error codes only, never messages', () => {
  assert.equal(problemCode({ code: 'P0001', message: 'Fictional Guest is on hold' }), 'P0001');
  assert.equal(problemCode({ code: 'PGRST301' }), 'PGRST301');
  assert.equal(problemCode({ message: 'TypeError: Failed to fetch' }), 'network');
  assert.equal(problemCode({ code: 'has spaces and <tags>' }), 'network');
  assert.equal(problemCode(null), 'network');
  assert.equal(problemCode(new Error('Fictional Guest')), 'network');
});
test('diagnostics endpoint logs one redacted line for same-origin reports and rejects the rest', async () => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (line: unknown) => void lines.push(String(line));
  const request = (body: string, origin = 'https://app.example.test', agent = 'iPhone') =>
    new Request('https://app.example.test/api/diagnostics', {
      method: 'POST',
      headers: {
        origin,
        'user-agent': agent,
        authorization: `Bearer ${pass}`,
        cookie: 'session=fictional',
      },
      body,
    });
  try {
    const ok = await receiveProblemReport(
      request(JSON.stringify({ ...valid, name: 'Fictional Guest', p_token: pass })),
    );
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    assert.equal(lines.length, 1);
    const logged = JSON.parse(lines[0]);
    assert.deepEqual(logged, {
      type: 'schoolstub_problem',
      source: 'client',
      release: 'local',
      ...valid,
      device: 'ios',
    });
    // Request headers, including credentials a browser might attach, are never logged.
    assert.equal(lines[0].includes(pass), false);
    assert.equal(lines[0].includes('Fictional'), false);
    assert.equal(lines[0].includes('session='), false);
    assert.equal(
      (await receiveProblemReport(request(JSON.stringify(valid), 'https://other.example.test')))
        .status,
      403,
    );
    assert.equal((await receiveProblemReport(request('not json'))).status, 400);
    assert.equal((await receiveProblemReport(request(JSON.stringify({ area: 'x' })))).status, 400);
    assert.equal(
      (await receiveProblemReport(request(JSON.stringify({ ...valid, pad: 'x'.repeat(2000) }))))
        .status,
      413,
    );
    assert.equal(lines.length, 1);
  } finally {
    console.error = original;
  }
});

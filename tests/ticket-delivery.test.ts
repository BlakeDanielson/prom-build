import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import {
  credentialHash,
  credentialKeys,
  deriveCredential,
  recoverCredential,
  ticketMaterial,
} from '../lib/server/ticket-credentials';
import { ticketMessage } from '../lib/server/ticket-message';
import { handleTicketEmail, deliveryEnvironment } from '../lib/server/ticket-delivery';
import { handleTicketIssue } from '../lib/server/ticket-issue';
import { validTicketCredential } from '../lib/live/tickets';

// Obviously fake test secrets.
const SECRET = 'fictional-test-secret-'.padEnd(48, 'x'),
  OLD_SECRET = 'older-fictional-test-secret-'.padEnd(48, 'y');
const ticketId = '50000000-0000-4000-8000-000000000001';

test('credentials are stable, version-aware, format-compatible and require the secret', () => {
  assert.equal(credentialKeys({}), null);
  assert.equal(credentialKeys({ TICKET_CREDENTIAL_SECRET: 'short' }), null);
  assert.equal(
    credentialKeys({ TICKET_CREDENTIAL_SECRET: SECRET, TICKET_CREDENTIAL_KEY_VERSION: '0' }),
    null,
  );
  assert.equal(
    credentialKeys({ TICKET_CREDENTIAL_SECRET: SECRET, TICKET_CREDENTIAL_KEY_VERSION: 'two' }),
    null,
  );
  const keys = credentialKeys({ TICKET_CREDENTIAL_SECRET: SECRET })!;
  assert.equal(keys.version, 1);
  const credential = deriveCredential(keys, ticketId, 1);
  assert.ok(validTicketCredential(credential));
  assert.equal(deriveCredential(keys, ticketId.toUpperCase(), 1), credential);
  // Exactly HMAC-SHA256(secret, ticket id + ':' + version), and sha256 of the hex part is stored.
  const hex = createHmac('sha256', SECRET).update(`${ticketId}:1`).digest('hex');
  assert.equal(credential, `nightlight:v1:${hex}`);
  assert.equal(credentialHash(credential), createHash('sha256').update(hex).digest('hex'));
  assert.notEqual(deriveCredential(keys, '50000000-0000-4000-8000-000000000002', 1), credential);
  assert.throws(() => deriveCredential(keys, ticketId, 2), /unavailable/);
  assert.throws(() => deriveCredential(keys, 'not-a-uuid', 1));

  // Rotation: version 2 is current; version 1 tickets still re-derive with the retained secret.
  const rotated = credentialKeys({
    TICKET_CREDENTIAL_SECRET: 'rotated-fictional-test-secret-'.padEnd(48, 'z'),
    TICKET_CREDENTIAL_KEY_VERSION: '2',
    TICKET_CREDENTIAL_SECRET_V1: SECRET,
  })!;
  assert.equal(rotated.version, 2);
  assert.equal(deriveCredential(rotated, ticketId, 1), credential);
  assert.notEqual(deriveCredential(rotated, ticketId, 2), credential);
  const material = ticketMaterial(rotated);
  assert.equal(material.keyVersion, 2);
  assert.equal(material.hash, credentialHash(material.credential));
  // A different secret for the same version is detected instead of producing a dead link.
  const wrong = credentialKeys({ TICKET_CREDENTIAL_SECRET: OLD_SECRET })!;
  assert.throws(() => recoverCredential(wrong, ticketId, 1, credentialHash(credential)));
  assert.equal(recoverCredential(keys, ticketId, 1, credentialHash(credential)), credential);
});

test('ticket message escapes names and carries only ticket-card fields', () => {
  const m = ticketMessage({
    attendeeName: 'Ava <script>alert(1)</script>',
    eventName: 'Prom "Night" & Co\r\nBcc: x@example.test',
    eventDate: '2027-04-30',
    venue: "O'Neil Hall",
    link: 'https://app.example.test/ticket#code=nightlight%3Av1%3A' + 'a'.repeat(64),
  });
  assert.ok(!m.html.includes('<script>'));
  assert.ok(m.html.includes('Ava &lt;script&gt;'));
  assert.ok(m.html.includes('O&#39;Neil Hall'));
  assert.ok(!m.subject.includes('\n'));
  assert.ok(m.text.includes('Friday, April 30, 2027'));
  assert.deepEqual(
    ticketMessage({
      attendeeName: 'A',
      eventName: 'B',
      eventDate: '2027-04-30',
      venue: 'C',
      link: 'https://x.test/ticket',
    }),
    ticketMessage({
      attendeeName: 'A',
      eventName: 'B',
      eventDate: '2027-04-30',
      venue: 'C',
      link: 'https://x.test/ticket',
    }),
  );
});

const event = '20000000-0000-0000-0000-000000000001',
  attendee = '30000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001';
const vars = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'public-test',
  SUPABASE_SERVICE_ROLE_KEY: 'server-test',
  RESEND_API_KEY: 'email-test',
  TICKET_EMAIL_FROM: 'Schoolstub <tickets@example.test>',
  TICKET_APP_ORIGIN: 'https://app.example.test',
  TICKET_CREDENTIAL_SECRET: SECRET,
};
async function withEnv(fn: () => Promise<void>) {
  const old = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}
const post = (path: string, data: unknown, auth = true, origin = 'https://app.example.test') =>
  new Request(`https://app.example.test${path}`, {
    method: 'POST',
    headers: { origin, ...(auth ? { authorization: 'Bearer synthetic' } : {}) },
    body: JSON.stringify(data),
  });

/** A small in-memory stand-in for the delivery functions, holding real state. */
function fakeBackend() {
  const keys = credentialKeys({ TICKET_CREDENTIAL_SECRET: SECRET })!;
  const state = {
    authFails: false,
    member: true,
    tickets: new Map<string, { hash: string; version: number; attendee: string }>(),
    deliveries: new Map<string, any>(),
    byKey: new Map<string, string>(),
    provider: [] as ('ok' | 'network' | '429' | '500' | '422')[],
    sends: [] as { key: string | null; body: any }[],
    providerIds: new Set<string>(),
    calls: 0,
  };
  const fetcher: typeof fetch = async (url, init) => {
    state.calls++;
    const path = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (path.includes('/auth/v1/user'))
      return state.authFails
        ? Response.json({ message: 'bad' }, { status: 401 })
        : Response.json({ id: user, aud: 'authenticated' });
    const rpc = path.match(/\/rpc\/(\w+)$/)?.[1];
    const deny = () => Response.json({ code: '42501', message: 'denied' }, { status: 403 });
    if (rpc === 'queue_ticket_deliveries') {
      if (!state.member || body.p_actor !== user) return deny();
      if (body.p_source === 'checkout') return Response.json({ code: '0A000' }, { status: 400 });
      const results = body.p_items.map((item: any) => {
        const k = `${body.p_source}/${item.key}/${item.attendee}`;
        const existing = state.byKey.get(k);
        if (existing) {
          const d = state.deliveries.get(existing);
          if (d.recipient !== item.recipient) throw new Error('reuse');
          return {
            attendee: item.attendee,
            outcome: 'existing',
            delivery: { id: d.id, status: d.status },
          };
        }
        let ticket = [...state.tickets.entries()].find(
          ([, t]) => t.attendee === item.attendee,
        )?.[0];
        if (!ticket) {
          ticket = item.new_ticket as string;
          state.tickets.set(ticket, {
            hash: item.new_hash,
            version: body.p_key_version,
            attendee: item.attendee,
          });
        }
        const id = crypto.randomUUID();
        state.deliveries.set(id, {
          id,
          ticket,
          recipient: item.recipient,
          status: 'queued',
          attempts: 0,
          sender: body.p_sender,
          origin: body.p_origin,
        });
        state.byKey.set(k, id);
        return {
          attendee: item.attendee,
          outcome: 'queued',
          issued: true,
          delivery: { id, status: 'queued' },
        };
      });
      return Response.json({ results });
    }
    if (rpc === 'begin_ticket_delivery') {
      if (!state.member) return deny();
      const d = state.deliveries.get(body.p_delivery);
      if (!d) return deny();
      if (d.status === 'accepted') return Response.json({ outcome: 'accepted' });
      d.status = 'sending';
      d.attempts++;
      const t = state.tickets.get(d.ticket)!;
      return Response.json({
        outcome: 'send',
        attempt: d.attempts,
        id: d.id,
        event_id: event,
        attendee_id: attendee,
        ticket_id: d.ticket,
        key_version: t.version,
        token_hash: t.hash,
        recipient: d.recipient,
        attendee_name: 'Fictional <Guest>',
        event_name: 'Fictional prom',
        event_date: '2027-04-30',
        venue: 'Test hall',
        sender: d.sender,
        origin: d.origin,
      });
    }
    if (rpc === 'finish_ticket_delivery') {
      const d = state.deliveries.get(body.p_delivery);
      if (d.status !== 'accepted') {
        if (body.p_outcome === 'accepted') d.status = 'accepted';
        else if (d.attempts === body.p_attempt)
          d.status = body.p_outcome === 'rate_limited' ? 'queued' : body.p_outcome;
      }
      return Response.json(d.status);
    }
    if (rpc === 'issue_recoverable_ticket') {
      if (!state.member) return deny();
      const prior = state.tickets.get(body.p_ticket);
      if (prior)
        return Response.json({
          outcome: 'replayed',
          id: body.p_ticket,
          key_version: prior.version,
          hash: prior.hash,
        });
      state.tickets.set(body.p_ticket, {
        hash: body.p_hash,
        version: body.p_key_version,
        attendee: body.p_attendee,
      });
      return Response.json({
        outcome: 'issued',
        id: body.p_ticket,
        key_version: body.p_key_version,
        hash: body.p_hash,
      });
    }
    if (path === 'https://api.resend.com/emails') {
      const key = new Headers(init?.headers).get('Idempotency-Key');
      state.sends.push({ key, body });
      const mode = state.provider.shift() ?? 'ok';
      if (mode === 'network') throw new TypeError('fetch failed');
      if (mode === '429') return Response.json({ name: 'daily_quota_exceeded' }, { status: 429 });
      if (mode === '500') return Response.json({}, { status: 500 });
      if (mode === '422') return Response.json({ name: 'validation_error' }, { status: 422 });
      // Like the provider's idempotency: a repeated key returns the first result.
      state.providerIds.add(key!);
      return Response.json({ id: `provider-${key}` });
    }
    throw new Error(`Unexpected request ${path}`);
  };
  return { state, fetcher, keys };
}

test('delivery route authenticates, records before sending and replays an identical payload', async () => {
  await withEnv(async () => {
    const { state, fetcher, keys } = fakeBackend();
    const key = crypto.randomUUID();
    const deliver = (extra: Record<string, unknown> = {}) => ({
      action: 'deliver',
      eventId: event,
      confirmed: true,
      item: { attendeeId: attendee, recipient: 'Family@Example.test', idempotencyKey: key },
      ...extra,
    });
    const call = async (data: unknown, auth = true, origin?: string) => {
      const r = await handleTicketEmail(post('/api/tickets/email', data, auth, origin), fetcher);
      return { status: r.status, body: await r.json() };
    };
    // Cheap refusals happen before any network request.
    assert.equal((await call(deliver(), false)).status, 401);
    assert.equal((await call(deliver(), true, 'https://foreign.test')).status, 403);
    assert.equal((await call(deliver({ confirmed: false }))).status, 400);
    assert.equal(
      (
        await call({
          ...deliver(),
          item: { attendeeId: attendee, recipient: 'a@b', idempotencyKey: key },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call({
          action: 'queue',
          eventId: event,
          confirmed: true,
          resend: false,
          items: Array(51).fill(deliver().item),
        })
      ).status,
      400,
    );
    assert.equal(state.calls, 0);
    state.authFails = true;
    assert.equal((await call(deliver())).status, 401);
    state.authFails = false;
    state.member = false;
    assert.equal((await call(deliver())).status, 403);
    state.member = true;
    assert.equal(state.sends.length, 0);

    // A lost provider answer is uncertain; the retry re-derives and sends the identical payload.
    state.provider.push('network');
    const first = await call(deliver());
    assert.equal(first.body.result.status, 'uncertain');
    const retry = await call(deliver());
    assert.equal(retry.body.result.status, 'accepted');
    assert.equal(retry.body.result.outcome, 'existing');
    assert.equal(retry.body.result.deliveryId, first.body.result.deliveryId);
    assert.equal(state.sends.length, 2);
    assert.deepEqual(state.sends[0].body, state.sends[1].body);
    assert.equal(state.sends[0].key, first.body.result.deliveryId);
    assert.equal(state.sends[1].key, first.body.result.deliveryId);
    const sent = state.sends[0].body;
    assert.deepEqual(sent.to, ['Family@Example.test']);
    assert.equal(sent.from, vars.TICKET_EMAIL_FROM);
    assert.ok(sent.html.includes('Fictional &lt;Guest&gt;'));
    const code = new URLSearchParams(new URL(sent.text.match(/https:\S+/)[0]).hash.slice(1)).get(
      'code',
    )!;
    const ticket = [...state.tickets.keys()][0];
    assert.equal(code, deriveCredential(keys, ticket, 1));
    // Replaying an accepted delivery sends nothing.
    assert.equal((await call(deliver())).body.result.status, 'accepted');
    assert.equal(state.sends.length, 2);
    // Nothing secret or personal is ever returned to the browser.
    assert.ok(!JSON.stringify(retry.body).includes('nightlight:v1:'));

    // Provider rate limit pauses the bulk send; later items are not started.
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const a = `30000000-0000-0000-0000-00000000010${i}`;
      const q = await call({
        action: 'queue',
        eventId: event,
        confirmed: true,
        resend: false,
        items: [
          { attendeeId: a, recipient: `f${i}@example.test`, idempotencyKey: crypto.randomUUID() },
        ],
      });
      ids.push(q.body.results[0].deliveryId);
    }
    state.provider.push('ok', '429');
    const batch = await call({ action: 'send', eventId: event, deliveryIds: ids });
    assert.deepEqual(
      batch.body.results.map((r: any) => r.status),
      ['accepted', 'paused', 'not_started'],
    );
    assert.equal(batch.body.results[1].reason, 'daily_quota');
    assert.equal(state.deliveries.get(ids[1]).status, 'queued');
    // Resuming later uses the same delivery IDs; accepted ones are not sent again.
    const sendsBefore = state.sends.length;
    const resumed = await call({ action: 'send', eventId: event, deliveryIds: ids });
    assert.deepEqual(
      resumed.body.results.map((r: any) => r.status),
      ['accepted', 'accepted', 'accepted'],
    );
    assert.equal(state.sends.length, sendsBefore + 2);
    // Provider errors: 5xx is uncertain (may have been sent), 4xx failed (refused).
    const extra = (
      await call({
        action: 'queue',
        eventId: event,
        confirmed: true,
        resend: false,
        items: [
          {
            attendeeId: '30000000-0000-0000-0000-000000000201',
            recipient: 'g@example.test',
            idempotencyKey: crypto.randomUUID(),
          },
          {
            attendeeId: '30000000-0000-0000-0000-000000000202',
            recipient: 'h@example.test',
            idempotencyKey: crypto.randomUUID(),
          },
        ],
      })
    ).body.results.map((r: any) => r.deliveryId);
    state.provider.push('500', '422');
    const mixed = await call({ action: 'send', eventId: event, deliveryIds: extra });
    assert.deepEqual(
      mixed.body.results.map((r: any) => [r.status, r.reason]),
      [
        ['uncertain', 'provider_500'],
        ['failed', 'provider_422'],
      ],
    );
    // Checkout is reserved for the payment webhook and never accepted from the browser.
    assert.equal(
      (await call({ ...deliver(), source: 'checkout' })).body.result.outcome,
      'existing',
    );

    // Missing secret: delivery shows the setup state and contacts nothing.
    delete process.env.TICKET_CREDENTIAL_SECRET;
    assert.equal(deliveryEnvironment(), null);
    const calls = state.calls;
    const off = await call(deliver());
    assert.equal(off.status, 503);
    assert.equal(off.body.code, 'unavailable');
    assert.equal(state.calls, calls);
  });
});

test('issue route returns a recoverable credential and the same one on a retried request', async () => {
  await withEnv(async () => {
    const { state, fetcher, keys } = fakeBackend();
    const body = {
      action: 'single',
      eventId: event,
      attendeeId: attendee,
      ticketId,
      replace: false,
    };
    const call = async (data: unknown) => {
      const r = await handleTicketIssue(post('/api/tickets/issue', data), fetcher);
      return { status: r.status, body: await r.json() };
    };
    const first = await call(body);
    assert.equal(first.status, 200);
    assert.equal(first.body.credential, deriveCredential(keys, ticketId, 1));
    const stored = state.tickets.get(ticketId)!;
    assert.equal(stored.hash, credentialHash(first.body.credential));
    assert.ok(!JSON.stringify([...state.tickets.values()]).includes('nightlight:v1:'));
    const again = await call(body);
    assert.equal(again.body.credential, first.body.credential);
    assert.equal((await call({ ...body, ticketId: 'bad' })).status, 400);
    state.member = false;
    assert.equal((await call({ ...body, ticketId: crypto.randomUUID() })).status, 403);
    delete process.env.TICKET_CREDENTIAL_SECRET;
    assert.equal((await call(body)).status, 503);
  });
});

test('bulk preview groups attendees, flags shared addresses and never plans a second unfinished send', async () => {
  const { planBulkEmail } = await import('../lib/live/bulk-email');
  const base = {
    external_id: 'X',
    withdrawn: false,
    departed: false,
    ticket: null,
    emailed: false,
    delivery: null,
  };
  const delivery = (status: string, extra: Record<string, unknown> = {}) => ({
    id: '70000000-0000-4000-8000-000000000001',
    ticket_id: 't',
    recipient: 'x@example.test',
    status,
    expired: false,
    attempts: 1,
    last_error: null,
    created_at: '2026-12-06T00:00:00Z',
    accepted_at: null,
    current: true,
    ...extra,
  });
  const people: any[] = [
    { ...base, id: 'a', name: 'Zoe', email: 'Shared@example.test' },
    {
      ...base,
      id: 'b',
      name: 'Ada',
      email: 'shared@example.test',
      ticket: { id: 't', recoverable: true },
    },
    { ...base, id: 'c', name: 'No email', email: null },
    {
      ...base,
      id: 'd',
      name: 'Older',
      email: 'd@example.test',
      ticket: { id: 't', recoverable: false },
    },
    { ...base, id: 'e', name: 'Out', email: 'e@example.test', departed: true },
    { ...base, id: 'f', name: 'Gone', email: 'f@example.test', withdrawn: true },
    {
      ...base,
      id: 'g',
      name: 'Sent',
      email: 'g@example.test',
      ticket: { id: 't', recoverable: true },
      emailed: true,
    },
    {
      ...base,
      id: 'h',
      name: 'Busy',
      email: 'h@example.test',
      ticket: { id: 't', recoverable: true },
      delivery: delivery('uncertain'),
    },
    {
      ...base,
      id: 'i',
      name: 'Old',
      email: 'i@example.test',
      ticket: { id: 't', recoverable: true },
      delivery: delivery('uncertain', { expired: true }),
    },
  ];
  const plan = planBulkEmail(people, false);
  assert.deepEqual(
    plan.newTicket.map((p) => p.id),
    ['a'],
  );
  assert.deepEqual(
    plan.existing.map((p) => p.id),
    ['b'],
  );
  assert.deepEqual(Object.fromEntries(plan.skipped.map((s) => [s.attendee.id, s.reason])), {
    c: 'no_email',
    d: 'legacy_ticket',
    e: 'departed',
    f: 'withdrawn',
    g: 'already_emailed',
    h: 'unfinished',
    i: 'unconfirmed',
  });
  assert.deepEqual(plan.shared, [{ email: 'shared@example.test', names: ['Ada', 'Zoe'] }]);
  const resend = planBulkEmail(people, true);
  assert.deepEqual(
    resend.existing.map((p) => p.id),
    ['b', 'g', 'i'],
  );
  assert.ok(resend.skipped.some((s) => s.attendee.id === 'h' && s.reason === 'unfinished'));
});

test('ticket message can carry later extra links (for example a wallet pass) from one place', () => {
  const base = {
    attendeeName: 'Ava',
    eventName: 'Prom',
    eventDate: '2027-04-30',
    venue: 'Hall',
    link: 'https://app.example.test/ticket#code=x',
  };
  const plain = ticketMessage(base);
  assert.ok(plain.text.includes('#code=x\n\nOpen on your phone'));
  const extra = ticketMessage({
    ...base,
    extraLinks: [
      { label: 'Add to <Wallet>', url: 'https://app.example.test/pass?x=1&y=2' },
      { label: 'Unsafe', url: 'javascript:alert(1)' },
    ],
  });
  assert.ok(
    extra.text.includes('#code=x\nAdd to <Wallet>: https://app.example.test/pass?x=1&y=2\n\n'),
  );
  assert.ok(
    extra.html.includes(
      'href="https://app.example.test/pass?x=1&amp;y=2">Add to &lt;Wallet&gt;</a>',
    ),
  );
  assert.ok(!extra.text.includes('javascript:') && !extra.html.includes('javascript:'));
});

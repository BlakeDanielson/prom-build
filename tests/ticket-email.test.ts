import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendTicketEmail, emailConfig } from '../lib/server/ticket-email';
const input = {
  eventId: '20000000-0000-0000-0000-000000000001',
  attendeeId: '30000000-0000-0000-0000-000000000001',
  requestId: '40000000-0000-0000-0000-000000000001',
  credential: 'nightlight:v1:' + 'a'.repeat(64),
  recipient: 'fictional@example.test',
  confirmed: true,
};
const request = (data: unknown = input, auth = true, origin = 'https://app.example.test') =>
  new Request('https://app.example.test/api/tickets/email', {
    method: 'POST',
    headers: { origin, ...(auth ? { authorization: 'Bearer synthetic' } : {}) },
    body: JSON.stringify(data),
  });
test('email endpoint authenticates, revalidates tickets and retries the same provider key without exposing secrets', async () => {
  const vars = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'public-test',
    SUPABASE_SERVICE_ROLE_KEY: 'server-test',
    RESEND_API_KEY: 'email-test',
    TICKET_EMAIL_FROM: 'Nightlight <tickets@example.test>',
    TICKET_APP_ORIGIN: 'https://app.example.test',
  };
  const old = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    let failAuth = false,
      failPrepare = false,
      providerFail = true,
      accepted = false,
      failAck = false;
    const sends: { headers: Headers; body: any }[] = [];
    let calls = 0;
    const mock: typeof fetch = async (url, init) => {
      calls++;
      const path = String(url);
      if (path.includes('/auth/v1/user'))
        return Response.json(
          failAuth
            ? { message: 'bad' }
            : { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated' },
          { status: failAuth ? 401 : 200 },
        );
      if (path.includes('/rpc/prepare_ticket_email'))
        return Response.json(
          failPrepare
            ? { code: '42501', message: 'denied' }
            : {
                id: input.requestId,
                recipient: input.recipient,
                event_name: 'Fictional event',
                attendee_name: 'Fictional attendee',
                accepted,
              },
          { status: failPrepare ? 403 : 200 },
        );
      if (path === 'https://api.resend.com/emails') {
        sends.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
        if (providerFail) throw new Error('network');
        return Response.json({ id: 'synthetic-provider' });
      }
      if (path.includes('/rpc/accept_ticket_email')) {
        if (failAck) return Response.json({ code: 'error' }, { status: 500 });
        accepted = true;
        return Response.json(null);
      }
      throw new Error('Unexpected request');
    };
    assert.equal((await sendTicketEmail(request(input, false), mock)).status, 401);
    assert.equal(
      (await sendTicketEmail(request(input, true, 'https://foreign.test'), mock)).status,
      403,
    );
    assert.equal(
      (await sendTicketEmail(request({ ...input, confirmed: false }), mock)).status,
      400,
    );
    assert.equal(calls, 0);
    failAuth = true;
    assert.equal((await sendTicketEmail(request(), mock)).status, 401);
    failAuth = false;
    failPrepare = true;
    const blocked = await sendTicketEmail(request(), mock);
    assert.equal(blocked.status, 409);
    assert.match((await blocked.json()).message, /earlier attempt may have been sent/);
    assert.equal(sends.length, 0);
    failPrepare = false;
    assert.equal((await sendTicketEmail(request(), mock)).status, 502);
    providerFail = false;
    failAck = true;
    assert.equal((await sendTicketEmail(request(), mock)).status, 502);
    failAck = false;
    assert.equal((await sendTicketEmail(request(), mock)).status, 200);
    assert.equal(sends.length, 3);
    assert.deepEqual(sends[0].body, sends[2].body);
    assert.equal(sends[0].headers.get('Idempotency-Key'), sends[2].headers.get('Idempotency-Key'));
    assert.ok(sends[0].body.text.includes('/ticket#code='));
    assert.deepEqual(sends[0].body.to, [input.recipient]);
    assert.equal((await sendTicketEmail(request(), mock)).status, 200);
    assert.equal(sends.length, 3);
    delete process.env.RESEND_API_KEY;
    assert.equal(emailConfig(), null);
    assert.equal((await sendTicketEmail(request(), mock)).status, 503);
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

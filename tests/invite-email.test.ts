import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inviteMessage, sendInviteEmail } from '../lib/server/invite-email';
const input = {
  organizationId: '10000000-0000-0000-0000-000000000001',
  inviteId: '50000000-0000-0000-0000-000000000001',
  requestId: '40000000-0000-0000-0000-000000000001',
};
const request = (data: unknown = input, auth = true, origin = 'https://app.example.test') =>
  new Request('https://app.example.test/api/organizers/invite-email', {
    method: 'POST',
    headers: { origin, ...(auth ? { authorization: 'Bearer synthetic-manager' } : {}) },
    body: JSON.stringify(data),
  });
test('invitation email runs as the manager, retries the same provider key and needs no service key', async () => {
  const vars = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'public-test',
    SUPABASE_SERVICE_ROLE_KEY: '',
    RESEND_API_KEY: 'email-test',
    TICKET_EMAIL_FROM: 'Schoolstub <tickets@example.test>',
    TICKET_APP_ORIGIN: 'https://app.example.test',
  };
  const old = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    let prepareError: { status: number; code: string } | null = null,
      providerFail = true,
      accepted = false;
    const sends: { headers: Headers; body: any }[] = [];
    const rpcAuth: (string | null)[] = [];
    const mock: typeof fetch = async (url, init) => {
      const path = String(url);
      const headers = new Headers(init?.headers);
      if (path.includes('/rpc/prepare_organizer_invite_email')) {
        rpcAuth.push(headers.get('authorization'));
        return prepareError
          ? Response.json(
              { code: prepareError.code, message: 'refused' },
              { status: prepareError.status },
            )
          : Response.json({
              id: input.requestId,
              email: 'invitee@example.test',
              organization_name: 'Fictional\r\nPTSA',
              inviter_email: 'manager@example.test',
              expires_at: '2027-01-15T12:00:00Z',
              accepted,
            });
      }
      if (path === 'https://api.resend.com/emails') {
        sends.push({ headers, body: JSON.parse(String(init?.body)) });
        if (providerFail) throw new Error('network');
        return Response.json({ id: 'synthetic-provider' });
      }
      if (path.includes('/rpc/accept_organizer_invite_email')) {
        rpcAuth.push(headers.get('authorization'));
        accepted = true;
        return Response.json(null);
      }
      throw new Error('Unexpected request');
    };
    assert.equal((await sendInviteEmail(request(input, false), mock)).status, 401);
    assert.equal(
      (await sendInviteEmail(request(input, true, 'https://foreign.test'), mock)).status,
      403,
    );
    assert.equal((await sendInviteEmail(request({ ...input, inviteId: 'x' }), mock)).status, 400);

    // A lost provider response is retried with the same idempotency key.
    const first = await sendInviteEmail(request(), mock);
    assert.equal(first.status, 502);
    assert.equal((await first.json()).uncertain, true);
    providerFail = false;
    const second = await sendInviteEmail(request(), mock);
    assert.equal(second.status, 200);
    assert.equal(sends.length, 2);
    assert.deepEqual(
      sends.map((s) => s.headers.get('idempotency-key')),
      [`schoolstub-invite/${input.requestId}`, `schoolstub-invite/${input.requestId}`],
    );
    assert.deepEqual(sends[1].body.to, ['invitee@example.test']);
    assert.equal(
      sends[1].body.subject,
      "You're invited to help organize Fictional PTSA on Schoolstub",
    );
    assert.match(sends[1].body.text, /https:\/\/app\.example\.test\/organizer/);
    assert.match(sends[1].body.text, /expires on January 15, 2027/);
    // Every database call carries the manager's own sign-in.
    assert.ok(rpcAuth.every((a) => a === 'Bearer synthetic-manager'));
    // Once accepted, a repeat does not send again.
    assert.equal((await sendInviteEmail(request(), mock)).status, 200);
    assert.equal(sends.length, 2);

    for (const [code, status] of [
      ['54000', 429],
      ['55000', 409],
      ['42501', 403],
    ] as const) {
      prepareError = { status: 400, code };
      assert.equal((await sendInviteEmail(request(), mock)).status, status);
    }
    process.env.RESEND_API_KEY = '';
    assert.equal((await sendInviteEmail(request(), mock)).status, 503);
  } finally {
    for (const [k, v] of Object.entries(old))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  }
});

test('invitation text names the address to sign in with and carries no secret', () => {
  const message = inviteMessage({
    organization_name: 'Fictional PTSA',
    inviter_email: 'manager@example.test',
    email: 'invitee@example.test',
    expires_at: '2027-01-15T12:00:00Z',
    origin: 'https://app.example.test',
  });
  assert.match(message.text, /using this email address: invitee@example\.test/);
  assert.doesNotMatch(message.text, /token|code=|#/);
});

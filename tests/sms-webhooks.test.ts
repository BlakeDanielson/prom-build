import { test } from 'node:test';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import { organizerSmsRequest } from '../lib/server/sms/organizer';
import { smsWebhook } from '../lib/server/sms/webhook';
import { smsDb } from './helpers/sms-db';
test('callback ingress rejects altered URLs/bodies, persists before ACK and works while dispatch is disabled', async (t) => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://fictional.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fictional-public-key',
    SUPABASE_SERVICE_ROLE_KEY: 'fictional-service-key',
    SMS_ENCRYPTION_KEY: 'a'.repeat(64),
    SMS_DIGEST_KEY: 'b'.repeat(64),
    SMS_APP_ORIGIN: 'https://fictional.example.test',
    TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32),
    TWILIO_AUTH_TOKEN: 'fictional-secret',
    TWILIO_MESSAGING_SERVICE_SID: 'MG' + 'b'.repeat(32),
    TWILIO_VERIFY_SERVICE_SID: 'VA' + 'c'.repeat(32),
    SMS_DISPATCH_ENABLED: 'false',
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const mutations: Record<string, unknown>[] = [];
  let failure = false;
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.match(String(url), /\/rest\/v1\/rpc\/sms_receive_inbound$/);
    mutations.push(JSON.parse(String(init?.body)));
    return Response.json(failure ? { code: 'XX000', message: 'Fictional storage failure' } : null, {
      status: failure ? 500 : 200,
    });
  });
  const url = env.SMS_APP_ORIGIN + '/api/sms/inbound',
    params = {
      AccountSid: env.TWILIO_ACCOUNT_SID,
      MessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID,
      MessageSid: 'SM' + 'd'.repeat(32),
      From: '+12025550123',
      OptOutType: 'STOP',
    };
  const signature = twilio.getExpectedTwilioSignature(env.TWILIO_AUTH_TOKEN, url, params);
  const request = (data = params, sig = signature) =>
    new Request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sig },
      body: new URLSearchParams(data),
    });
  try {
    assert.equal((await smsWebhook(request(params, 'invalid'), 'inbound')).status, 403);
    assert.equal(mutations.length, 0);
    assert.equal(
      (await smsWebhook(request({ ...params, OptOutType: 'START' }), 'inbound')).status,
      403,
    );
    assert.equal(mutations.length, 0);
    assert.equal(
      (
        await smsWebhook(
          new Request(url + '?altered=true', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'x-twilio-signature': signature,
            },
            body: new URLSearchParams(params),
          }),
          'inbound',
        )
      ).status,
      403,
    );
    const wrongUrlSignature = twilio.getExpectedTwilioSignature(
      env.TWILIO_AUTH_TOKEN,
      'https://other.example.test/api/sms/inbound',
      params,
    );
    assert.equal((await smsWebhook(request(params, wrongUrlSignature), 'inbound')).status, 403);
    delete process.env.TWILIO_VERIFY_SERVICE_SID; // Enrollment configuration must not gate STOP ingestion.
    assert.equal((await smsWebhook(request(), 'inbound')).status, 200);
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].p_keyword, 'STOP');
    assert.ok(!JSON.stringify(mutations).includes(params.From));
    failure = true;
    assert.equal((await smsWebhook(request(), 'inbound')).status, 503);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
test('wrong-number suppression and restore quarantine prevent new submissions without deleting attendance', async () => {
  const { db, rpc, as, enroll, event, attendee, user } = await smsDb();
  try {
    const contact = await enroll();
    await as();
    await rpc('record_attendance', [event, attendee, 'check_in', 0, crypto.randomUUID(), null]);
    await as('service_role');
    await rpc('sms_wrong_number', [user, contact.association]);
    await db.exec('reset role');
    assert.equal(
      (await db.query<any>('select state from sms_deliveries')).rows[0].state,
      'suppressed',
    );
    assert.equal(
      (await db.query<any>('select reason from sms_suppressions')).rows[0].reason,
      'wrong_number',
    );
    await rpc('sms_restore_quarantine');
    assert.equal(
      (await db.query<any>('select enabled from sms_sender_scopes')).rows[0].enabled,
      false,
    );
    assert.equal((await db.query('select * from attendance_log')).rows.length, 1);
    assert.equal((await db.query('select * from sms_suppressions')).rows.length, 1);
  } finally {
    await db.close();
  }
});

test('organizer pause sends the complete RPC signature without requiring new enrollment settings', async (t) => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://fictional.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fictional-key',
    SUPABASE_SERVICE_ROLE_KEY: 'fictional-service',
    SMS_ENCRYPTION_KEY: 'a'.repeat(64),
    SMS_DIGEST_KEY: 'b'.repeat(64),
    SMS_APP_ORIGIN: 'https://fictional.example.test',
    SMS_SENDER_SCOPE_ID: crypto.randomUUID(),
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  let paused = false;
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith('/auth/v1/user'))
      return Response.json({ id: crypto.randomUUID(), aud: 'authenticated' });
    assert.match(String(url), /\/rest\/v1\/rpc\/sms_configure_event$/);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.p_mode, 'disabled');
    assert.equal(body.p_start, null);
    assert.equal(body.p_end, null);
    assert.equal(body.p_name, null);
    assert.equal(body.p_support, null);
    paused = true;
    return Response.json(null);
  });
  try {
    const response = await organizerSmsRequest(
      new Request(env.SMS_APP_ORIGIN + '/api/sms/organizer', {
        method: 'POST',
        headers: {
          Origin: env.SMS_APP_ORIGIN,
          Authorization: 'Bearer fictional-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'configure',
          eventId: crypto.randomUUID(),
          mode: 'disabled',
          timezone: 'America/Phoenix',
        }),
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(paused, true);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

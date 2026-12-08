import { test } from 'node:test';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import { twilioProvider, validTwilioSignature, type SmsProvider } from '../lib/server/sms/provider';
import { runSmsWorker } from '../lib/server/sms/worker';
import { encryptPhone } from '../lib/server/sms/crypto';
import type { Rpc } from '../lib/server/sms/runtime';
const config = {
  accountSid: 'AC' + 'a'.repeat(32),
  authToken: 'fictional-test-secret',
  serviceSid: 'MG' + 'b'.repeat(32),
  verifySid: 'VA' + 'c'.repeat(32),
  callbackOrigin: 'https://fictional.example.test',
};
const input = {
  attemptId: crypto.randomUUID(),
  phone: '+12025550123',
  body: 'Fictional test message',
  deadline: Date.now() + 600000,
};
test('Twilio sends once, caps freshness, quarantines ambiguous HTTP outcomes and never retries automatically', async () => {
  for (const scenario of [
    'timeout',
    '500',
    'malformed',
    'wrong-account',
    'accepted',
    '429',
    'expired',
  ]) {
    let calls = 0;
    const fetcher: typeof fetch = async (_url, init) => {
      calls++;
      const params = new URLSearchParams(init?.body as URLSearchParams);
      assert.ok(Number(params.get('ValidityPeriod')) <= 600);
      assert.equal(
        params.get('StatusCallback'),
        `${config.callbackOrigin}/api/sms/status?attempt=${input.attemptId}`,
      );
      if (scenario === 'timeout') throw new Error('network timeout');
      if (scenario === '500' || scenario === '429')
        return new Response('{}', { status: Number(scenario) });
      if (scenario === 'malformed') return new Response('invalid');
      return Response.json({
        sid: 'SM' + 'd'.repeat(32),
        account_sid: scenario === 'wrong-account' ? 'ACwrong' : config.accountSid,
      });
    };
    const result = await twilioProvider(config, fetcher).send({
      ...input,
      deadline: scenario === 'expired' ? Date.now() + 500 : Date.now() + 600000,
    });
    assert.equal(
      result.outcome,
      scenario === 'accepted'
        ? 'provider_accepted'
        : scenario === '429'
          ? 'retry_due'
          : scenario === 'expired'
            ? 'expired'
            : 'acceptance_unknown',
    );
    assert.equal(calls, scenario === 'expired' ? 0 : 1);
  }
});
test('Verify checks are tied to the provider challenge and codes are never stored', async () => {
  const seen: { url: string; body: URLSearchParams }[] = [];
  const provider = twilioProvider(config, async (url, init) => {
    seen.push({ url: String(url), body: new URLSearchParams(init?.body as URLSearchParams) });
    return Response.json({ sid: 'VE' + 'e'.repeat(32), status: 'approved' });
  });
  const sid = await provider.startVerification(input.phone);
  assert.equal(await provider.checkVerification(sid, '123456'), true);
  assert.equal(seen[0].body.get('To'), input.phone);
  assert.equal(seen[1].body.get('VerificationSid'), sid);
  assert.equal(seen[1].body.has('To'), false);
});
test('official signature validation binds complete parameters and exact configured public URL', () => {
  const url = config.callbackOrigin + '/api/sms/inbound',
    params = {
      AccountSid: config.accountSid,
      MessageSid: 'SM' + 'f'.repeat(32),
      From: input.phone,
      OptOutType: 'STOP',
    };
  const signature = twilio.getExpectedTwilioSignature(config.authToken, url, params);
  assert.equal(validTwilioSignature(config, url, params, signature), true);
  assert.equal(
    validTwilioSignature(config, url, { ...params, OptOutType: 'START' }, signature),
    false,
  );
  assert.equal(
    validTwilioSignature(
      config,
      'https://attacker.example.test/api/sms/inbound',
      params,
      signature,
    ),
    false,
  );
});
test('worker persists authorization before HTTP, rechecks STOP, and cannot resend after SID storage failure', async () => {
  const key = Buffer.alloc(32, 1),
    endpoint = crypto.randomUUID();
  let sends = 0,
    reserved = false,
    finished = false;
  const calls: string[] = [];
  const rpc: Rpc = async <T>(name: string) => {
    calls.push(name);
    if (name === 'sms_due')
      return [
        {
          id: crypto.randomUUID(),
          kind: 'arrival',
          student_name: 'Fictional A.',
          event_name: 'Fictional event',
          timezone: 'America/Phoenix',
          checked_in_at: '2026-04-25T06:00:00Z',
          checked_out_at: null,
        },
      ] as T;
    if (name === 'sms_reserve') {
      if (reserved) return null as T;
      reserved = true;
      return {
        endpoint_id: endpoint,
        ciphertext: encryptPhone(input.phone, key, endpoint),
        account_sid: config.accountSid,
        service_sid: config.serviceSid,
        deadline: new Date(Date.now() + 600000).toISOString(),
      } as T;
    }
    if (name === 'sms_dispatch_check') return true as T;
    if (name === 'sms_finish') {
      finished = true;
      throw new Error('Lost DB response');
    }
    return null as T;
  };
  const provider: SmsProvider = {
    send: async () => {
      sends++;
      assert.ok(reserved);
      return { outcome: 'provider_accepted', sid: 'SM' + 'a'.repeat(32) };
    },
    startVerification: async () => '',
    checkVerification: async () => false,
  };
  await assert.rejects(runSmsWorker(rpc, provider, key, config.accountSid, config.serviceSid));
  assert.equal(finished, true);
  await runSmsWorker(rpc, provider, key, config.accountSid, config.serviceSid);
  assert.equal(sends, 1);
  assert.ok(calls.indexOf('sms_reserve') < calls.indexOf('sms_dispatch_check'));
});

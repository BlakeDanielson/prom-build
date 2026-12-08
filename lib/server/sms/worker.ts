import { randomUUID } from 'node:crypto';
import { decryptPhone, tokenHash } from './crypto';
import { noticeBody, smsSegments, type NoticeKind, type Facts } from './policy';
import { type SmsProvider, twilioProvider } from './provider';
import { smsConfig, providerConfig, rpcClient, safeSecret, reply, type Rpc } from './runtime';
type Due = Facts & {
  id: string;
  kind: NoticeKind;
  student_name: string;
  event_name: string;
  timezone: string;
};
export async function runSmsWorker(
  rpc: Rpc,
  provider: SmsProvider,
  key: Buffer,
  expectedAccount: string,
  expectedService: string,
) {
  await rpc('sms_sweep');
  if (provider.status) {
    const unresolved =
      await rpc<{ id: string; provider_sid: string; account_sid: string }[]>('sms_unsettled');
    for (const attempt of unresolved) {
      if (attempt.account_sid !== expectedAccount) continue;
      const receipt = await provider.status(attempt.provider_sid);
      if (receipt)
        await rpc('sms_status', {
          p_attempt: attempt.id,
          p_account: expectedAccount,
          p_sid: receipt.sid,
          p_status: receipt.status,
          p_error: receipt.error,
          p_receipt: tokenHash(JSON.stringify(receipt)),
        });
    }
  }
  const due = await rpc<Due[]>('sms_due');
  let attempted = 0;
  for (const delivery of due) {
    // Rendering errors leave an explicit review item; no network operation has occurred.
    let body: string;
    try {
      body = noticeBody(
        delivery.kind,
        delivery.student_name,
        delivery.event_name,
        delivery,
        delivery.timezone,
      );
    } catch {
      await rpc('sms_render_failed', { p_delivery: delivery.id });
      continue;
    }
    const attempt = randomUUID();
    const reserved = await rpc<{
      endpoint_id: string;
      ciphertext: string;
      account_sid: string;
      service_sid: string;
      deadline: string;
    } | null>('sms_reserve', {
      p_delivery: delivery.id,
      p_attempt: attempt,
      p_body: body,
      p_hash: tokenHash(body),
      p_segments: smsSegments(body).segments,
    });
    if (!reserved) continue;
    // Fail closed if deployment's provider scope doesn't match durable authorization.
    if (reserved.account_sid !== expectedAccount || reserved.service_sid !== expectedService) {
      await rpc('sms_finish', { p_attempt: attempt, p_outcome: 'suppressed', p_sid: null });
      continue;
    }
    let phone: string;
    try {
      phone = decryptPhone(reserved.ciphertext, key, reserved.endpoint_id);
    } catch {
      await rpc('sms_finish', { p_attempt: attempt, p_outcome: 'suppressed', p_sid: null });
      continue;
    }
    if (!(await rpc<boolean>('sms_dispatch_check', { p_attempt: attempt }))) {
      await rpc('sms_finish', { p_attempt: attempt, p_outcome: 'suppressed', p_sid: null });
      continue;
    }
    attempted++;
    // If acknowledgement persistence fails, leave dispatching for quarantine. Never call send again.
    const result = await provider.send({
      attemptId: attempt,
      phone,
      body,
      deadline: Date.parse(reserved.deadline),
    });
    await rpc('sms_finish', {
      p_attempt: attempt,
      p_outcome: result.outcome,
      p_sid: result.sid,
      p_retry_after: result.outcome === 'retry_due' ? result.retryAfter : 0,
    });
  }
  return { attempted };
}
export async function workerRequest(request: Request) {
  if (
    !safeSecret(
      request.headers.get('authorization'),
      process.env.SMS_WORKER_SECRET && `Bearer ${process.env.SMS_WORKER_SECRET}`,
    )
  )
    return reply(401, 'Unauthorized');
  const config = smsConfig(),
    provider = providerConfig();
  if (!config || !provider) return reply(503, 'SMS dispatch is unavailable.');
  if (process.env.SMS_DISPATCH_ENABLED !== 'true') {
    try {
      await rpcClient(config)('sms_sweep');
      return reply(200, 'Dispatch is paused; deadlines and suppressions reconciled.');
    } catch {
      return reply(503, 'Paused queue maintenance needs review.');
    }
  }
  try {
    return reply(
      200,
      'Worker completed.',
      await runSmsWorker(
        rpcClient(config),
        twilioProvider(provider),
        config.encryption,
        provider.accountSid,
        provider.serviceSid,
      ),
    );
  } catch {
    return reply(503, 'Worker needs review; uncertain submissions will not be retried.');
  }
}

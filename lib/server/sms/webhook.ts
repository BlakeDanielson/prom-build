import { phoneDigest, tokenHash } from './crypto';
import { validTwilioSignature } from './provider';
import { smsConfig, providerConfig, rpcClient, uuid, reply } from './runtime';
export async function smsWebhook(request: Request, kind: 'status' | 'inbound') {
  const config = smsConfig(),
    provider = providerConfig();
  // Deliberately independent of dispatch switches and event enrollment windows.
  if (!config || !provider) return reply(503, 'Callback storage unavailable');
  try {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
      return reply(400, 'Invalid callback');
    const raw = await request.text();
    if (raw.length > 16384) return reply(413, 'Callback too large');
    const parsed = new URLSearchParams(raw),
      params: Record<string, string> = {};
    for (const [key, value] of parsed) {
      if (key in params) return reply(400, 'Duplicate callback field');
      params[key] = value;
    }
    const incoming = new URL(request.url),
      attempt = incoming.searchParams.get('attempt');
    if (kind === 'status' && (!attempt || !uuid.test(attempt)))
      return reply(400, 'Invalid callback');
    const url = `${config.origin}/api/sms/${kind}${kind === 'status' ? `?attempt=${attempt}` : ''}`;
    if (incoming.href !== url) return reply(403, 'Invalid callback URL');
    if (
      !validTwilioSignature(
        provider,
        url,
        params,
        request.headers.get('x-twilio-signature') || '',
      ) ||
      params.AccountSid !== provider.accountSid
    )
      return reply(403, 'Invalid callback');
    const rpc = rpcClient(config);
    if (kind === 'status') {
      await rpc('sms_status', {
        p_attempt: attempt,
        p_account: params.AccountSid,
        p_sid: params.MessageSid,
        p_status: params.MessageStatus,
        p_error: params.ErrorCode || null,
        p_receipt: tokenHash(JSON.stringify(Object.entries(params).sort())),
      });
    } else {
      if (params.MessagingServiceSid !== provider.serviceSid)
        return reply(403, 'Invalid sender scope');
      const keyword = params.OptOutType?.toUpperCase();
      // Advanced Opt-Out is required; raw text is never trusted to clear provider suppression.
      await rpc('sms_receive_inbound', {
        p_account: provider.accountSid,
        p_service: provider.serviceSid,
        p_sid: params.MessageSid,
        p_digest: phoneDigest(params.From, config.digest),
        p_keyword: ['STOP', 'START', 'HELP'].includes(keyword) ? keyword : 'OTHER',
      });
    }
    return new Response('<Response/>', {
      status: 200,
      headers: { 'Content-Type': 'text/xml', 'Cache-Control': 'no-store' },
    });
  } catch {
    return reply(503, 'Callback not committed; retry required');
  }
}

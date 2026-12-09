import { createHmac } from 'node:crypto';
import { decryptPhone, opaqueToken, tokenHash } from './crypto';
import { twilioProvider } from './provider';
import {
  smsConfig,
  providerConfig,
  rpcClient,
  reply,
  smallJson,
  sameOrigin,
  token,
} from './runtime';
export const consentDisclosure =
  'I agree to receive Schoolstub arrival and departure texts for this student and event, including reviewed corrections. Participation is optional and does not affect admission. Usually 3 texts per event: an opt-in confirmation, arrival and departure, plus any reviewed correction. Message and data rates may apply. Messages may be delayed or missing and can appear on a phone lock screen. Departure does not confirm pickup or arrival home. Reply STOP to stop texts from this sender across events, or HELP for support. This is not an emergency or monitored chat service. Terms: schoolstub.com/terms. Privacy: schoolstub.com/privacy.';
function sessionHash(request: Request) {
  const value = request.headers
    .get('cookie')
    ?.split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('__Host-schoolstub-guardian='))
    ?.split('=')[1];
  return value && token.test(value) ? tokenHash(value) : null;
}
export async function guardianRequest(request: Request) {
  const config = smsConfig(),
    provider = providerConfig();
  if (!config || !provider || !provider.verifySid)
    return reply(
      503,
      'Parent texting enrollment is unavailable. Contact your event organizer to withdraw or update a contact.',
    );
  if (!sameOrigin(request, config.origin)) return reply(403, 'Request unavailable');
  try {
    const input = await smallJson(request),
      rpc = rpcClient(config),
      session = sessionHash(request);
    if (input.action === 'exchange') {
      if (typeof input.invitation !== 'string' || !token.test(input.invitation))
        return reply(400, 'Invitation unavailable');
      const credential = opaqueToken();
      await rpc('sms_exchange_invitation', {
        p_invite: tokenHash(input.invitation),
        p_session: tokenHash(credential),
      });
      const response = reply(200, 'Request a code for the phone approved by your organizer.');
      response.headers.set(
        'Set-Cookie',
        `__Host-schoolstub-guardian=${credential}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=1800`,
      );
      return response;
    }
    if (!session)
      return reply(401, 'Session unavailable. Use a fresh invitation or contact your organizer.');
    if (input.action === 'challenge' && input.requested === true) {
      if (process.env.SMS_VERIFICATION_ENABLED !== 'true')
        return reply(503, 'Phone verification is disabled. Contact your organizer.');
      // Only the trusted deployment edge may set x-real-ip. HMAC avoids persisting the address.
      const ip = request.headers.get('x-real-ip') || 'unidentified';
      const ipDigest = createHmac('sha256', config.digest).update(ip).digest('hex');
      const endpoint = await rpc<{ endpoint_id: string; ciphertext: string }>(
        'sms_begin_verification',
        { p_session: session, p_ip_digest: ipDigest },
      );
      const sid = await twilioProvider(provider).startVerification(
        decryptPhone(endpoint.ciphertext, config.encryption, endpoint.endpoint_id),
      );
      await rpc('sms_set_challenge', { p_session: session, p_sid: sid });
      return reply(200, 'Code requested. A request does not confirm delivery.');
    }
    if (
      input.action === 'verify' &&
      typeof input.code === 'string' &&
      /^\d{4,10}$/.test(input.code)
    ) {
      const sid = await rpc<string>('sms_check_challenge', { p_session: session });
      if (!(await twilioProvider(provider).checkVerification(sid, input.code)))
        return reply(400, 'Code not verified.');
      await rpc('sms_verify_session', { p_session: session, p_sid: sid });
      return reply(200, 'Phone verified.', {
        context: await rpc('sms_guardian_context', { p_session: session }),
        disclosure: consentDisclosure,
      });
    }
    if (input.action === 'context')
      return reply(200, 'Subscription details.', {
        context: await rpc('sms_guardian_context', { p_session: session }),
        disclosure: consentDisclosure,
      });
    if (
      input.action === 'consent' &&
      (input.choice === 'withdraw' || (input.choice === 'opt_in' && input.confirmed === true))
    ) {
      const context = await rpc<{
        student: string;
        event: string;
        starts_at: string;
        ends_at: string;
        timezone: string;
        support: string;
      }>('sms_guardian_context', { p_session: session });
      // Persist exactly what the UI disclosed, including immutable scope and notification hours.
      const disclosure = `${consentDisclosure} Student: ${context.student}. Event: ${context.event}. Window: ${context.starts_at} through ${context.ends_at} plus 30 minutes (${context.timezone}). Support: ${context.support}.`;
      await rpc('sms_record_consent', {
        p_session: session,
        p_action: input.choice,
        p_disclosure: disclosure,
      });
      return reply(
        200,
        input.choice === 'withdraw'
          ? 'Consent withdrawn. Messages already in transit may arrive.'
          : 'Event consent recorded. This does not guarantee delivery.',
      );
    }
    return reply(400, 'Review the request.');
  } catch {
    return reply(
      409,
      'Request unavailable or limited. Contact your organizer for help or withdrawal; no student details are available without verification.',
    );
  }
}

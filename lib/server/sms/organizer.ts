import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { encryptPhone, normalizePhone, opaqueToken, phoneDigest, tokenHash } from './crypto';
import { smsConfig, rpcClient, reply, smallJson, sameOrigin, uuid } from './runtime';
export async function organizerSmsRequest(request: Request) {
  const config = smsConfig();
  if (!config)
    return reply(503, 'Parent texting is not configured. Attendance continues normally.');
  if (!sameOrigin(request, config.origin)) return reply(403, 'Request unavailable');
  const bearer = request.headers.get('authorization');
  if (!bearer?.startsWith('Bearer ')) return reply(401, 'Sign in again.');
  try {
    const db = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.auth.getUser(bearer.slice(7));
    if (error || !data.user) return reply(401, 'Sign in again.');
    const input = await smallJson(request),
      rpc = rpcClient(config),
      actor = data.user.id;
    if (typeof input.eventId !== 'string' || !uuid.test(input.eventId))
      return reply(400, 'Event required');
    if (input.action === 'snapshot')
      return reply(200, 'Messaging status.', {
        snapshot: await rpc('sms_organizer_snapshot', { p_actor: actor, p_event: input.eventId }),
        health: await rpc('sms_health', { p_actor: actor, p_event: input.eventId }),
      });
    if (input.action === 'configure') {
      const scope = process.env.SMS_SENDER_SCOPE_ID;
      if (!scope || !uuid.test(scope)) return reply(503, 'Sender scope has not been provisioned.');
      await rpc('sms_configure_event', {
        p_actor: actor,
        p_event: input.eventId,
        p_scope: scope,
        p_timezone: input.timezone,
        p_start: input.startsAt ?? null,
        p_end: input.endsAt ?? null,
        p_name: input.displayName ?? null,
        p_support: input.support ?? null,
        p_freshness: 600,
        p_mode: input.mode,
      });
      return reply(200, 'Settings saved. Dispatch still requires deployment activation.');
    }
    if (
      input.action === 'invite' &&
      input.approved === true &&
      typeof input.attendeeId === 'string' &&
      uuid.test(input.attendeeId) &&
      typeof input.phone === 'string'
    ) {
      const phone = normalizePhone(input.phone),
        endpoint = randomUUID(),
        invitation = opaqueToken();
      await rpc('sms_create_invitation', {
        p_actor: actor,
        p_event: input.eventId,
        p_attendee: input.attendeeId,
        p_endpoint: endpoint,
        p_ciphertext: encryptPhone(phone, config.encryption, endpoint),
        p_digest: phoneDigest(phone, config.digest),
        p_suffix: phone.slice(-4),
        p_name: input.displayName,
        p_reference: input.reference,
        p_token_hash: tokenHash(invitation),
      });
      return reply(200, 'Private invitation created. Share through your approved channel.', {
        invitation: `${config.origin}/guardian#invite=${invitation}`,
      });
    }
    if (
      input.action === 'wrong_number' &&
      typeof input.associationId === 'string' &&
      uuid.test(input.associationId)
    ) {
      await rpc('sms_wrong_number', { p_actor: actor, p_association: input.associationId });
      return reply(
        200,
        'Number suppressed across this sender’s events. In-flight messages require incident review.',
      );
    }
    if (
      input.action === 'revoke' &&
      typeof input.associationId === 'string' &&
      uuid.test(input.associationId)
    ) {
      await rpc('sms_revoke_association', { p_actor: actor, p_association: input.associationId });
      return reply(
        200,
        'Association revoked. Create a fresh reviewed invitation for a replacement phone.',
      );
    }
    if (
      input.action === 'recover_review' &&
      typeof input.deliveryId === 'string' &&
      uuid.test(input.deliveryId) &&
      typeof input.requestId === 'string' &&
      uuid.test(input.requestId)
    ) {
      const outcome = await rpc('sms_recover_review', {
        p_actor: actor,
        p_delivery: input.deliveryId,
        p_request: input.requestId,
      });
      return reply(200, `Review ${outcome}.`);
    }
    if (
      input.action === 'review' &&
      typeof input.deliveryId === 'string' &&
      uuid.test(input.deliveryId) &&
      typeof input.requestId === 'string' &&
      uuid.test(input.requestId) &&
      typeof input.approve === 'boolean'
    ) {
      await rpc('sms_review_delivery', {
        p_actor: actor,
        p_delivery: input.deliveryId,
        p_request: input.requestId,
        p_approve: input.approve,
      });
      return reply(200, 'Review recorded. Provider delivery is not guaranteed.');
    }
    return reply(400, 'Review the request.');
  } catch {
    return reply(
      409,
      'Request blocked. Refresh status and review access, eligibility and any earlier result before trying again.',
    );
  }
}

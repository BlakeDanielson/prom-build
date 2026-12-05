import { createClient } from '@supabase/supabase-js';
import { problemCode } from '../live/diagnostics';
import { logProblem } from './diagnostics';
import { invitationText } from '../live/invites';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (status: number, message: string, extra: Record<string, unknown> = {}) =>
  Response.json({ message, ...extra }, { status, headers: { 'Cache-Control': 'no-store' } });

/** Invitation email uses the ticket sender and the manager's own sign-in, not the service key. */
export function inviteEmailConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    apiKey = process.env.RESEND_API_KEY,
    from = process.env.TICKET_EMAIL_FROM,
    origin = process.env.TICKET_APP_ORIGIN;
  if (!url || !key || !apiKey || !from || !origin) return null;
  try {
    const u = new URL(origin);
    if (
      u.protocol !== 'https:' ||
      u.origin !== origin ||
      u.username ||
      u.password ||
      /[\r\n]/.test(from)
    )
      return null;
  } catch {
    return null;
  }
  return { url, key, apiKey, from, origin };
}

export function inviteMessage(job: {
  organization_name: string;
  inviter_email: string;
  email: string;
  expires_at: string;
  origin: string;
}) {
  return invitationText({
    organization: job.organization_name,
    inviter: job.inviter_email,
    email: job.email,
    expiresAt: job.expires_at,
    origin: job.origin,
  });
}

export async function sendInviteEmail(request: Request, fetcher: typeof fetch = fetch) {
  const config = inviteEmailConfig();
  if (!config) return reply(503, 'Email is not set up here. Copy the invitation message instead.');
  const auth = request.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return reply(401, 'Sign in again.');
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return reply(403, 'Request origin unavailable.');
  let input: { organizationId: string; inviteId: string; requestId: string };
  try {
    const body = await request.text();
    if (body.length > 1024) return reply(413, 'Request too large.');
    input = JSON.parse(body);
    if (
      !input ||
      !uuid.test(input.organizationId) ||
      !uuid.test(input.inviteId) ||
      !uuid.test(input.requestId)
    )
      throw new Error();
  } catch {
    return reply(400, 'Choose one invitation.');
  }
  try {
    // Every check runs in the database as the signed-in manager.
    const db = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetcher, headers: { Authorization: auth } },
    });
    const { data: job, error } = await db.rpc('prepare_organizer_invite_email', {
      p_org: input.organizationId,
      p_invite: input.inviteId,
      p_request: input.requestId,
    });
    if (error) {
      const code = problemCode(error);
      if (code !== '42501')
        logProblem('server', {
          area: 'email.invite',
          code,
          stage: 'reserve',
          requestId: input.requestId,
        });
      return error.code === '54000'
        ? reply(429, 'Email limit reached for now. Copy the invitation message instead.')
        : error.code === '55000'
          ? reply(409, 'This invitation is no longer open.')
          : error.code === '42501'
            ? reply(403, 'Only managers can email invitations.')
            : reply(409, 'This email was not sent. Retry, or copy the invitation message.');
    }
    if (
      !job ||
      job.id !== input.requestId ||
      typeof job.email !== 'string' ||
      typeof job.organization_name !== 'string' ||
      typeof job.inviter_email !== 'string' ||
      typeof job.expires_at !== 'string'
    )
      throw new Error('Invalid reservation');
    if (job.accepted)
      return reply(200, 'Email accepted by the provider. Inbox delivery is not confirmed.', {
        accepted: true,
      });
    const message = inviteMessage({ ...job, origin: config.origin });
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `schoolstub-invite/${job.id}`,
      },
      body: JSON.stringify({ from: config.from, to: [job.email], ...message }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      logProblem('server', {
        area: 'email.invite',
        code: `provider_${response.status}`,
        stage: 'provider',
        requestId: input.requestId,
      });
      return reply(502, 'Email not confirmed. Retry this same email.', { uncertain: true });
    }
    const result = await response.json();
    if (typeof result.id !== 'string') throw new Error('Missing provider acknowledgement');
    const saved = await db.rpc('accept_organizer_invite_email', {
      p_request: job.id,
      p_provider: result.id,
    });
    if (saved.error) throw saved.error;
    return reply(200, 'Email accepted by the provider. Inbox delivery is not confirmed.', {
      accepted: true,
    });
  } catch (error) {
    // The message is deliberately not logged: it can contain the address or provider text.
    logProblem('server', {
      area: 'email.invite',
      code: problemCode(error),
      stage: 'unconfirmed',
      requestId: input.requestId,
    });
    return reply(502, 'Email not confirmed. Retry this same email.', { uncertain: true });
  }
}

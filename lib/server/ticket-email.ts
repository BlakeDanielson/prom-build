import { createClient } from '@supabase/supabase-js';
import { ticketEmail, ticketLink } from '../live/distribution';
import { validTicketCredential } from '../live/tickets';
import { problemCode } from '../live/diagnostics';
import { logProblem } from './diagnostics';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (status: number, message: string, extra: Record<string, unknown> = {}) =>
  Response.json({ message, ...extra }, { status, headers: { 'Cache-Control': 'no-store' } });
export function emailConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secret = process.env.SUPABASE_SERVICE_ROLE_KEY,
    apiKey = process.env.RESEND_API_KEY,
    from = process.env.TICKET_EMAIL_FROM,
    origin = process.env.TICKET_APP_ORIGIN;
  if (!url || !key || !secret || !apiKey || !from || !origin) return null;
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
  return { url, key, secret, apiKey, from, origin };
}
export async function sendTicketEmail(request: Request, fetcher: typeof fetch = fetch) {
  const config = emailConfig();
  if (!config)
    return reply(503, 'Email delivery is not configured. Use a private link or print instead.');
  const auth = request.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return reply(401, 'Sign in again.');
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return reply(403, 'Request origin unavailable.');
  let input: {
    eventId: string;
    attendeeId: string;
    credential: string;
    recipient: string;
    requestId: string;
    confirmed: boolean;
  };
  try {
    const body = await request.text();
    if (body.length > 4096) return reply(413, 'Request too large.');
    input = JSON.parse(body);
    if (
      !input ||
      !uuid.test(input.eventId) ||
      !uuid.test(input.attendeeId) ||
      !uuid.test(input.requestId) ||
      !validTicketCredential(input.credential) ||
      input.confirmed !== true
    )
      throw new Error();
    input.recipient = ticketEmail(input.recipient);
  } catch {
    return reply(400, 'Confirm one recipient and a valid ticket.');
  }
  const options = {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetcher },
  };
  try {
    const client = createClient(config.url, config.key, options);
    const { data: user, error: authError } = await client.auth.getUser(auth.slice(7));
    if (authError || !user.user) return reply(401, 'Sign in again.');
    const admin = createClient(config.url, config.secret, options);
    const { data: job, error } = await admin.rpc('prepare_ticket_email', {
      p_actor: user.user.id,
      p_event: input.eventId,
      p_attendee: input.attendeeId,
      p_credential: input.credential,
      p_recipient: input.recipient,
      p_request: input.requestId,
      p_sender: config.from,
      p_origin: config.origin,
    });
    if (error) {
      logProblem('server', {
        area: 'email.send',
        code: problemCode(error),
        stage: 'reserve',
        eventId: input.eventId,
        requestId: input.requestId,
      });
      return reply(
        error.code === '54000' ? 429 : 409,
        'This attempt was blocked. Check access, ticket validity, recipient and retry window. An earlier attempt may have been sent.',
      );
    }
    if (
      !job ||
      job.id !== input.requestId ||
      typeof job.attendee_name !== 'string' ||
      typeof job.event_name !== 'string' ||
      job.recipient !== input.recipient
    )
      throw new Error('Invalid reservation');
    if (job.accepted)
      return reply(200, 'Email accepted by the provider. Inbox delivery is not confirmed.', {
        accepted: true,
      });
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `nightlight-ticket/${job.id}`,
      },
      body: JSON.stringify({
        from: config.from,
        to: [job.recipient],
        subject: `Your ticket for ${job.event_name}`,
        text: `${job.attendee_name},\n\nYour private ticket for ${job.event_name}:\n${ticketLink(config.origin, input.credential)}\n\nOpen on your phone and save the QR image before the event. Keep this link private. Admission still requires organizer clearance and an identity check. Contact your organizer if this reached the wrong person.`,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      logProblem('server', {
        area: 'email.send',
        code: `provider_${response.status}`,
        stage: 'provider',
        eventId: input.eventId,
        requestId: input.requestId,
      });
      return reply(
        502,
        'Email acceptance is unconfirmed. Retry the same request; do not start another send.',
        { uncertain: true },
      );
    }
    const result = await response.json();
    if (typeof result.id !== 'string') throw new Error('Missing provider acknowledgement');
    const saved = await admin.rpc('accept_ticket_email', {
      p_request: job.id,
      p_provider: result.id,
    });
    if (saved.error) throw saved.error;
    return reply(200, 'Email accepted by the provider. Inbox delivery is not confirmed.', {
      accepted: true,
    });
  } catch (error) {
    // The message is deliberately not logged: it can contain the recipient or provider text.
    logProblem('server', {
      area: 'email.send',
      code: problemCode(error),
      stage: 'unconfirmed',
      eventId: input.eventId,
      requestId: input.requestId,
    });
    return reply(
      502,
      'Email acceptance is unconfirmed. Keep this ticket open and retry the same request.',
      { uncertain: true },
    );
  }
}

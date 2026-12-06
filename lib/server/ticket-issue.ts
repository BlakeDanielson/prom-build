import { problemCode } from '../live/diagnostics';
import { logProblem } from './diagnostics';
import { credentialKeys, recoverCredential, ticketMaterial } from './ticket-credentials';
import {
  organizerFromRequest,
  readJson,
  reply,
  requestGuard,
  serviceClient,
  serviceSupabase,
  uuid,
} from './organizer-request';

/**
 * Every new ticket is issued on the server so its credential is recoverable. The browser chooses the
 * new ticket's id (a request ID): retrying with the same id after a lost response returns the same
 * ticket and the same credential instead of replacing it again.
 */
export function issueEnvironment(env: Record<string, string | undefined> = process.env) {
  const supabase = serviceSupabase(env),
    keys = credentialKeys(env);
  return supabase && keys ? { supabase, keys } : null;
}

const errorReply = (code: string, stage: string, eventId: string) => {
  if (code === 'P0003')
    return reply(409, 'This attendee was withdrawn. Restore them before issuing a ticket.', {
      code: 'withdrawn',
    });
  if (code === 'P0004')
    return reply(409, 'This event is archived. Tickets cannot be issued.', { code: 'archived' });
  if (code === '55000')
    return reply(409, 'An active ticket already exists. Refresh and replace it explicitly.', {
      code: 'active_ticket',
    });
  if (code === '42501')
    return reply(403, 'You no longer have access to this event.', { code: 'access' });
  if (code === '22023')
    return reply(409, 'Ticket not issued. Departed attendees cannot receive a new ticket.', {
      code: 'refused',
    });
  logProblem('server', { area: 'organizer.api', code, operation: `rpc.${stage}`, eventId });
  return reply(502, 'Ticket not confirmed. Retry this same request.', { code: 'uncertain' });
};

export async function handleTicketIssue(request: Request, fetcher: typeof fetch = fetch) {
  const env = issueEnvironment();
  if (!env)
    return reply(503, 'Ticket issuing is not set up on this server yet.', { code: 'unavailable' });
  const guard = requestGuard(request);
  if (guard) return guard;
  const body = await readJson(request, 32768);
  if (body === 'too_large') return reply(413, 'Request too large.');
  const input = body as Record<string, unknown> | null;
  let parsed:
    | { action: 'single'; eventId: string; attendeeId: string; ticketId: string; replace: boolean }
    | { action: 'batch'; eventId: string; items: { attendeeId: string; ticketId: string }[] };
  try {
    if (!input || typeof input.eventId !== 'string' || !uuid.test(input.eventId)) throw new Error();
    if (input.action === 'single') {
      if (
        typeof input.attendeeId !== 'string' ||
        !uuid.test(input.attendeeId) ||
        typeof input.ticketId !== 'string' ||
        !uuid.test(input.ticketId) ||
        typeof input.replace !== 'boolean'
      )
        throw new Error();
      parsed = {
        action: 'single',
        eventId: input.eventId,
        attendeeId: input.attendeeId,
        ticketId: input.ticketId,
        replace: input.replace,
      };
    } else if (input.action === 'batch') {
      const items = input.items as { attendeeId: unknown; ticketId: unknown }[];
      if (
        !Array.isArray(items) ||
        items.length < 1 ||
        items.length > 200 ||
        items.some(
          (i) =>
            !i ||
            typeof i.attendeeId !== 'string' ||
            !uuid.test(i.attendeeId) ||
            typeof i.ticketId !== 'string' ||
            !uuid.test(i.ticketId),
        ) ||
        new Set(items.map((i) => i.attendeeId)).size !== items.length ||
        new Set(items.map((i) => i.ticketId)).size !== items.length
      )
        throw new Error();
      parsed = {
        action: 'batch',
        eventId: input.eventId,
        items: items as { attendeeId: string; ticketId: string }[],
      };
    } else throw new Error();
  } catch {
    return reply(400, 'Choose valid attendees.', { code: 'invalid' });
  }
  let organizer: { userId: string } | Response;
  try {
    organizer = await organizerFromRequest(request, env.supabase, fetcher);
  } catch {
    return reply(502, 'Ticket not confirmed. Retry this same request.', { code: 'uncertain' });
  }
  if (organizer instanceof Response) return organizer;
  const db = serviceClient(env.supabase, fetcher),
    keys = env.keys;
  try {
    if (parsed.action === 'single') {
      const material = ticketMaterial(keys, parsed.ticketId.toLowerCase());
      const { data, error } = await db.rpc('issue_recoverable_ticket', {
        p_actor: organizer.userId,
        p_event: parsed.eventId,
        p_attendee: parsed.attendeeId,
        p_ticket: material.ticketId,
        p_hash: material.hash,
        p_key_version: material.keyVersion,
        p_replace: parsed.replace,
      });
      if (error) return errorReply(problemCode(error), 'issue_recoverable_ticket', parsed.eventId);
      const r = data as { id?: string; key_version?: number; hash?: string };
      if (r?.id !== material.ticketId || typeof r.hash !== 'string' || !r.key_version)
        throw new Error('Invalid response');
      return reply(200, 'Ticket issued.', {
        ticketId: r.id,
        credential: recoverCredential(keys, r.id, r.key_version, r.hash),
      });
    }
    const materials = parsed.items.map((i) => ({
      attendeeId: i.attendeeId,
      ...ticketMaterial(keys, i.ticketId.toLowerCase()),
    }));
    const { data, error } = await db.rpc('issue_recoverable_ticket_batch', {
      p_actor: organizer.userId,
      p_event: parsed.eventId,
      p_items: materials.map((m) => ({ attendee: m.attendeeId, ticket: m.ticketId, hash: m.hash })),
      p_key_version: keys.version,
    });
    if (error)
      return errorReply(problemCode(error), 'issue_recoverable_ticket_batch', parsed.eventId);
    const r = data as {
      issued: {
        id: string;
        name: string;
        external_id: string;
        ticket: string;
        key_version: number;
        hash: string;
      }[];
      skipped: { id: string; reason: string }[];
    };
    if (!Array.isArray(r?.issued) || !Array.isArray(r?.skipped)) throw new Error('Invalid');
    return reply(200, 'Tickets issued.', {
      issued: r.issued.map((t) => ({
        id: t.id,
        name: t.name,
        external_id: t.external_id,
        ticket: t.ticket,
        credential: recoverCredential(keys, t.ticket, t.key_version, t.hash),
      })),
      skipped: r.skipped,
    });
  } catch (error) {
    logProblem('server', {
      area: 'organizer.api',
      code: problemCode(error),
      operation: `rpc.issue_recoverable_ticket${parsed.action === 'batch' ? '_batch' : ''}`,
      eventId: parsed.eventId,
    });
    return reply(502, 'Ticket not confirmed. Retry this same request.', { code: 'uncertain' });
  }
}

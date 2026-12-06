import { ticketEmail, ticketLink } from '../live/distribution';
import { problemCode } from '../live/diagnostics';
import { logProblem } from './diagnostics';
import {
  credentialKeys,
  recoverCredential,
  ticketMaterial,
  type CredentialKeys,
} from './ticket-credentials';
import { ticketMessage } from './ticket-message';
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
 * The ticket delivery pipeline: "deliver this attendee's ticket to this recipient".
 *
 * 1. queue   Records a delivery under the attendee lock, issuing a recoverable ticket first when the
 *            attendee has none. Recipient, request key and message facts are fixed from here on.
 * 2. send    Starts an attempt (recorded before the provider is called), re-derives the credential
 *            on the server, sends with provider idempotency key = delivery ID and records the result.
 *
 * Every step is idempotent: the same request key returns the same delivery, and the same delivery
 * re-derives the same credential and sends an identical payload under the same provider key, so a
 * retry, a resumed bulk send or (later) a payment-webhook retry never produces a second email.
 *
 * Organizer requests are authorized by the signed-in user's active membership, checked in the
 * database. A future checkout webhook will call deliverTicket with source 'checkout', its own
 * server-side authority (a verified, paid order) and the checkout session as the request key; the
 * database refuses 'checkout' until orders exist.
 */
export type DeliverySource = 'organizer_single' | 'organizer_bulk' | 'checkout';
export type DeliveryAuthority = { kind: 'organizer'; userId: string };
export type DeliveryItem = {
  attendeeId: string;
  recipient: string;
  idempotencyKey: string;
  /** The ticket the organizer is looking at; the delivery is skipped if it is no longer current. */
  ticketId?: string | null;
};
export type DeliveryConfig = {
  keys: CredentialKeys;
  apiKey: string;
  from: string;
  origin: string;
};
type RpcError = { code?: string; message?: string } | null;
export type RpcClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: RpcError }>;
};
export type DeliveryDeps = {
  db: RpcClient;
  config: DeliveryConfig;
  fetcher?: typeof fetch;
};

export type SkipReason =
  | 'withdrawn'
  | 'departed'
  | 'legacy_ticket'
  | 'ticket_changed'
  | 'unfinished'
  | 'already_emailed'
  | 'unconfirmed'
  | 'attendee_limit'
  | 'organization_limit';
export type QueueResult = {
  attendeeId: string;
  outcome: 'queued' | 'existing' | 'skipped';
  reason?: SkipReason;
  deliveryId?: string;
  status?: string;
  issued?: boolean;
};
export type SendStatus =
  'accepted' | 'failed' | 'uncertain' | 'paused' | 'refused' | 'in_progress' | 'not_started';
export type SendResult = {
  deliveryId: string;
  status: SendStatus;
  reason?: string;
  retryAfter?: number;
};

export class DeliveryError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** Email delivery needs Supabase server access, the credential secret and a provider sender. */
export function deliveryEnvironment(env: Record<string, string | undefined> = process.env) {
  const supabase = serviceSupabase(env),
    keys = credentialKeys(env),
    apiKey = env.RESEND_API_KEY,
    from = env.TICKET_EMAIL_FROM,
    origin = env.TICKET_APP_ORIGIN;
  if (!supabase || !keys || !apiKey || !from || !origin) return null;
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
  return { supabase, config: { keys, apiKey, from, origin } satisfies DeliveryConfig };
}

const skipReasons: SkipReason[] = [
  'withdrawn',
  'departed',
  'legacy_ticket',
  'ticket_changed',
  'unfinished',
  'already_emailed',
  'unconfirmed',
  'attendee_limit',
  'organization_limit',
];

export async function queueDeliveries(
  deps: DeliveryDeps,
  authority: DeliveryAuthority,
  input: { eventId: string; source: DeliverySource; items: DeliveryItem[]; resend: boolean },
): Promise<QueueResult[]> {
  const { keys } = deps.config;
  // A candidate ticket for each attendee. The database uses it only for attendees with no ticket.
  const items = input.items.map((item) => {
    const material = ticketMaterial(keys);
    return {
      attendee: item.attendeeId,
      recipient: item.recipient,
      key: item.idempotencyKey,
      ticket: item.ticketId ?? null,
      new_ticket: material.ticketId,
      new_hash: material.hash,
    };
  });
  const { data, error } = await deps.db.rpc('queue_ticket_deliveries', {
    p_actor: authority.userId,
    p_event: input.eventId,
    p_source: input.source,
    p_items: items,
    p_resend: input.resend,
    p_key_version: keys.version,
    p_sender: deps.config.from,
    p_origin: deps.config.origin,
  });
  if (error) throw new DeliveryError(problemCode(error));
  const rows = (data as { results?: unknown })?.results;
  if (!Array.isArray(rows) || rows.length !== items.length) throw new DeliveryError('invalid');
  const wanted = new Set(input.items.map((i) => i.attendeeId));
  return rows.map((row) => {
    const r = row as {
      attendee?: string;
      outcome?: string;
      reason?: string;
      issued?: boolean;
      delivery?: { id?: string; status?: string };
    };
    if (!r.attendee || !wanted.has(r.attendee)) throw new DeliveryError('invalid');
    if (r.outcome === 'skipped') {
      if (!skipReasons.includes(r.reason as SkipReason)) throw new DeliveryError('invalid');
      return { attendeeId: r.attendee, outcome: 'skipped', reason: r.reason as SkipReason };
    }
    if (
      (r.outcome !== 'queued' && r.outcome !== 'existing') ||
      typeof r.delivery?.id !== 'string' ||
      typeof r.delivery.status !== 'string'
    )
      throw new DeliveryError('invalid');
    return {
      attendeeId: r.attendee,
      outcome: r.outcome,
      deliveryId: r.delivery.id,
      status: r.delivery.status,
      issued: r.issued === true,
    };
  });
}

type ProviderResult =
  | { kind: 'accepted'; id: string }
  | { kind: 'rate_limited'; code: string; retryAfter?: number }
  | { kind: 'failed'; code: string }
  | { kind: 'uncertain'; code: string };

/** Resend's send API. Only an explicit refusal counts as "not sent"; anything unclear is uncertain. */
export async function sendWithResend(
  fetcher: typeof fetch,
  apiKey: string,
  idempotencyKey: string,
  payload: Record<string, unknown>,
): Promise<ProviderResult> {
  let response: Response;
  try {
    response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    return {
      kind: 'uncertain',
      code: (error as Error)?.name === 'TimeoutError' ? 'timeout' : 'network',
    };
  }
  if (response.status === 429) {
    let name = '';
    try {
      name = String(((await response.json()) as { name?: unknown })?.name ?? '');
    } catch {}
    const seconds = Number(response.headers.get('retry-after'));
    return {
      kind: 'rate_limited',
      code: name === 'daily_quota_exceeded' ? 'daily_quota' : 'rate_limited',
      retryAfter: Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 86400) : undefined,
    };
  }
  // 409: a concurrent request with the same key is in flight, or the key was reused differently.
  if (response.status === 409 || response.status >= 500)
    return { kind: 'uncertain', code: `provider_${response.status}` };
  if (!response.ok) return { kind: 'failed', code: `provider_${response.status}` };
  try {
    const result = (await response.json()) as { id?: unknown };
    if (typeof result.id === 'string' && result.id.length <= 200)
      return { kind: 'accepted', id: result.id };
  } catch {}
  return { kind: 'uncertain', code: 'invalid_response' };
}

type Attempt = {
  outcome: 'send';
  attempt: number;
  id: string;
  event_id: string;
  ticket_id: string;
  key_version: number;
  token_hash: string;
  recipient: string;
  attendee_name: string;
  event_name: string;
  event_date: string;
  venue: string;
  sender: string;
  origin: string;
};

/**
 * The exact provider payload for an attempt: built only from saved facts and the derived link.
 * Later delivery options (a wallet pass link or a .pkpass attachment) are added here, derived from
 * the same ticket ID, so every retry still sends an identical payload.
 */
export function deliveryPayload(
  attempt: Attempt,
  credential: string,
  extras: {
    links?: { label: string; url: string }[];
    attachments?: { filename: string; content: string; content_type?: string }[];
  } = {},
) {
  return {
    ...(extras.attachments?.length ? { attachments: extras.attachments } : {}),
    from: attempt.sender,
    to: [attempt.recipient],
    ...ticketMessage({
      attendeeName: attempt.attendee_name,
      eventName: attempt.event_name,
      eventDate: attempt.event_date,
      venue: attempt.venue,
      link: ticketLink(attempt.origin, credential),
      extraLinks: extras.links,
    }),
  };
}

async function finish(
  db: RpcClient,
  id: string,
  attempt: number,
  outcome: 'accepted' | 'failed' | 'rate_limited' | 'uncertain',
  provider: string | null,
  code: string | null,
) {
  // One quick second try: losing the record of an accepted email makes the next retry wait.
  for (let i = 0; i < 2; i++) {
    try {
      const { error } = await db.rpc('finish_ticket_delivery', {
        p_delivery: id,
        p_attempt: attempt,
        p_outcome: outcome,
        p_provider: provider,
        p_error: code,
      });
      if (!error) return true;
    } catch {}
  }
  return false;
}

export async function sendDelivery(
  deps: DeliveryDeps,
  authority: DeliveryAuthority,
  deliveryId: string,
): Promise<SendResult> {
  const fetcher = deps.fetcher ?? fetch;
  let begun: unknown;
  try {
    const { data, error } = await deps.db.rpc('begin_ticket_delivery', {
      p_actor: authority.userId,
      p_delivery: deliveryId,
    });
    if (error) {
      if (error.code === '42501') return { deliveryId, status: 'refused', reason: 'access' };
      throw error;
    }
    begun = data;
  } catch (error) {
    // Nothing reached the provider in this request; retrying the same delivery is safe.
    logProblem('server', {
      area: 'email.send',
      code: problemCode(error),
      stage: 'begin',
      requestId: deliveryId,
    });
    return { deliveryId, status: 'uncertain', reason: 'database' };
  }
  const state = begun as { outcome?: string; reason?: string } | null;
  if (state?.outcome === 'accepted') return { deliveryId, status: 'accepted' };
  if (state?.outcome === 'in_progress') return { deliveryId, status: 'in_progress' };
  if (state?.outcome === 'refused')
    return { deliveryId, status: 'refused', reason: String(state.reason ?? 'refused') };
  const attempt = begun as Attempt;
  if (state?.outcome !== 'send' || attempt.id !== deliveryId || !Number.isInteger(attempt.attempt))
    return { deliveryId, status: 'uncertain', reason: 'database' };
  let credential: string, payload: ReturnType<typeof deliveryPayload>;
  try {
    credential = recoverCredential(
      deps.config.keys,
      attempt.ticket_id,
      attempt.key_version,
      attempt.token_hash,
    );
    payload = deliveryPayload(attempt, credential);
    ticketEmail(attempt.recipient);
  } catch {
    // A rotated or changed secret would produce a link the door rejects: never send it.
    await finish(deps.db, deliveryId, attempt.attempt, 'failed', null, 'credential_mismatch');
    logProblem('server', {
      area: 'email.send',
      code: 'credential_mismatch',
      stage: 'derive',
      eventId: attempt.event_id,
      requestId: deliveryId,
    });
    return { deliveryId, status: 'failed', reason: 'credential_mismatch' };
  }
  const result = await sendWithResend(fetcher, deps.config.apiKey, deliveryId, payload);
  if (result.kind === 'accepted') {
    const saved = await finish(deps.db, deliveryId, attempt.attempt, 'accepted', result.id, null);
    if (saved) return { deliveryId, status: 'accepted' };
    logProblem('server', {
      area: 'email.send',
      code: 'unrecorded',
      stage: 'record',
      eventId: attempt.event_id,
      requestId: deliveryId,
    });
    return { deliveryId, status: 'uncertain', reason: 'record' };
  }
  logProblem('server', {
    area: 'email.send',
    code: result.code,
    stage: 'provider',
    eventId: attempt.event_id,
    requestId: deliveryId,
  });
  if (result.kind === 'rate_limited') {
    await finish(deps.db, deliveryId, attempt.attempt, 'rate_limited', null, null);
    return { deliveryId, status: 'paused', reason: result.code, retryAfter: result.retryAfter };
  }
  await finish(deps.db, deliveryId, attempt.attempt, result.kind, null, result.code);
  return { deliveryId, status: result.kind, reason: result.code };
}

/** Queue and send one delivery: the single-send path, and later the checkout webhook. */
export async function deliverTicket(
  deps: DeliveryDeps,
  authority: DeliveryAuthority,
  input: { eventId: string; source: DeliverySource; item: DeliveryItem; resend: boolean },
): Promise<
  Omit<QueueResult, 'reason' | 'status'> & {
    reason?: string;
    status?: SendStatus | string;
    retryAfter?: number;
  }
> {
  const [queued] = await queueDeliveries(deps, authority, {
    eventId: input.eventId,
    source: input.source,
    items: [input.item],
    resend: input.resend,
  });
  if (queued.outcome === 'skipped' || !queued.deliveryId) return queued;
  return { ...queued, ...(await sendDelivery(deps, authority, queued.deliveryId)) };
}

// ---------------------------------------------------------------------------------------------
// Organizer route: /api/tickets/email

const MAX_QUEUE = 50,
  MAX_SEND = 5,
  SEND_BUDGET_MS = 20000;

const errorReply = (code: string) =>
  code === '54000'
    ? reply(429, 'Your organization reached its email limit (1,000 in 24 hours). Try later.', {
        code: 'organization_limit',
      })
    : code === 'P0004'
      ? reply(409, 'This event is archived. Tickets cannot be sent.', { code: 'archived' })
      : code === '42501'
        ? reply(403, 'You no longer have access to this event.', { code: 'access' })
        : code === '22023'
          ? reply(409, 'This request was already used for a different recipient.', {
              code: 'request_used',
            })
          : reply(502, 'Not confirmed. Retry this same send.', { code: 'uncertain' });

function item(value: unknown, withTicket: boolean): DeliveryItem {
  const v = value as Record<string, unknown>;
  if (
    !v ||
    typeof v.attendeeId !== 'string' ||
    !uuid.test(v.attendeeId) ||
    typeof v.idempotencyKey !== 'string' ||
    !uuid.test(v.idempotencyKey) ||
    typeof v.recipient !== 'string' ||
    (withTicket && v.ticketId != null && (typeof v.ticketId !== 'string' || !uuid.test(v.ticketId)))
  )
    throw new Error('Invalid item');
  return {
    attendeeId: v.attendeeId,
    idempotencyKey: v.idempotencyKey,
    recipient: ticketEmail(v.recipient),
    ticketId: withTicket ? ((v.ticketId as string | null | undefined) ?? null) : null,
  };
}

export function emailAvailable() {
  return !!deliveryEnvironment();
}

export async function handleTicketEmail(request: Request, fetcher: typeof fetch = fetch) {
  const env = deliveryEnvironment();
  if (!env)
    return reply(503, 'Email delivery is not set up here. Use a private link or print instead.', {
      code: 'unavailable',
    });
  const guard = requestGuard(request);
  if (guard) return guard;
  const body = await readJson(request, 32768);
  if (body === 'too_large') return reply(413, 'Request too large.');
  const input = body as Record<string, unknown> | null;
  type Parsed =
    | { action: 'deliver'; eventId: string; item: DeliveryItem }
    | { action: 'queue'; eventId: string; items: DeliveryItem[]; resend: boolean }
    | { action: 'send'; eventId: string; deliveryIds: string[] };
  let parsed: Parsed;
  try {
    if (!input || typeof input.eventId !== 'string' || !uuid.test(input.eventId)) throw new Error();
    if (input.action === 'deliver') {
      if (input.confirmed !== true) throw new Error();
      parsed = { action: 'deliver', eventId: input.eventId, item: item(input.item, true) };
    } else if (input.action === 'queue') {
      if (
        input.confirmed !== true ||
        typeof input.resend !== 'boolean' ||
        !Array.isArray(input.items) ||
        input.items.length < 1 ||
        input.items.length > MAX_QUEUE
      )
        throw new Error();
      const items = input.items.map((i) => item(i, false));
      if (new Set(items.map((i) => i.attendeeId)).size !== items.length) throw new Error();
      parsed = { action: 'queue', eventId: input.eventId, items, resend: input.resend };
    } else if (input.action === 'send') {
      const ids = input.deliveryIds;
      if (
        !Array.isArray(ids) ||
        ids.length < 1 ||
        ids.length > MAX_SEND ||
        ids.some((id) => typeof id !== 'string' || !uuid.test(id)) ||
        new Set(ids).size !== ids.length
      )
        throw new Error();
      parsed = { action: 'send', eventId: input.eventId, deliveryIds: ids as string[] };
    } else throw new Error();
  } catch {
    return reply(400, 'Confirm each recipient and choose valid attendees.', { code: 'invalid' });
  }
  let organizer: { userId: string } | Response;
  try {
    organizer = await organizerFromRequest(request, env.supabase, fetcher);
  } catch {
    return reply(502, 'Not confirmed. Retry this same send.', { code: 'uncertain' });
  }
  if (organizer instanceof Response) return organizer;
  const authority: DeliveryAuthority = { kind: 'organizer', userId: organizer.userId };
  const deps: DeliveryDeps = {
    db: serviceClient(env.supabase, fetcher),
    config: env.config,
    fetcher,
  };
  try {
    if (parsed.action === 'deliver') {
      const result = await deliverTicket(deps, authority, {
        eventId: parsed.eventId,
        source: 'organizer_single',
        item: parsed.item,
        // Sending one ticket is always an explicit choice, so it may repeat an earlier email.
        resend: true,
      });
      return reply(200, 'Done.', { result });
    }
    if (parsed.action === 'queue') {
      const results = await queueDeliveries(deps, authority, {
        eventId: parsed.eventId,
        source: 'organizer_bulk',
        items: parsed.items,
        resend: parsed.resend,
      });
      return reply(200, 'Saved.', { results });
    }
    const started = Date.now(),
      results: SendResult[] = [];
    let stop = false;
    for (const id of parsed.deliveryIds) {
      // Stay well inside the function time limit; the browser sends the rest in its next request.
      if (stop || Date.now() - started > SEND_BUDGET_MS) {
        results.push({ deliveryId: id, status: 'not_started' });
        continue;
      }
      const result = await sendDelivery(deps, authority, id);
      results.push(result);
      if (result.status === 'paused') stop = true;
    }
    return reply(200, 'Done.', { results });
  } catch (error) {
    const code = error instanceof DeliveryError ? error.code : problemCode(error);
    if (!['54000', 'P0004', '42501', '22023'].includes(code))
      logProblem('server', {
        area: 'email.send',
        code,
        stage: parsed.action,
        eventId: parsed.eventId,
      });
    return errorReply(code);
  }
}

'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { postServer, serverAvailable } from '@/lib/live/server-api';
import {
  deliverySummary,
  errorLabels,
  parseOverview,
  planBulkEmail,
  skipLabels,
  unfinished,
  type DeliveryOverview,
  type OverviewAttendee,
} from '@/lib/live/bulk-email';

type ItemState =
  'waiting' | 'queued' | 'accepted' | 'failed' | 'unconfirmed' | 'paused' | 'skipped' | 'refused';
type RunItem = {
  attendeeId: string;
  name: string;
  recipient: string;
  key: string;
  deliveryId?: string;
  state: ItemState;
  reason?: string;
};
type Stop = null | 'lost' | 'paused' | 'limit' | 'blocked' | 'unconfirmed' | 'done';

const QUEUE_CHUNK = 25,
  SEND_CHUNK = 4;
const stateLabels: Record<ItemState, string> = {
  waiting: 'Not started',
  queued: 'Saved, waiting to send',
  accepted: 'Accepted by the email service',
  failed: 'Not sent',
  unconfirmed: 'Unconfirmed',
  paused: 'Paused',
  skipped: 'Skipped',
  refused: 'Not sent',
};
const chunks = <T,>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, i * size + size),
  );

/**
 * Bulk ticket email. Each attendee's delivery is saved by the server before anything is sent and
 * keeps its ID, so a retry, a resume after reload or a paused send never emails anyone twice.
 */
export default function BulkTicketEmail({
  db,
  eventId,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  onLockChange: (locked: boolean) => void;
}) {
  const [available, setAvailable] = useState<boolean | null>(null),
    [open, setOpen] = useState(false),
    [overview, setOverview] = useState<DeliveryOverview | null>(null),
    [loadNotice, setLoadNotice] = useState(''),
    [scope, setScope] = useState<'all' | 'selected'>('all'),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [query, setQuery] = useState(''),
    [resend, setResend] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [items, setItems] = useState<RunItem[] | null>(null),
    [running, setRunning] = useState(false),
    [stop, setStop] = useState<Stop>(null),
    [stopMessage, setStopMessage] = useState(''),
    [runResend, setRunResend] = useState(false);
  const list = useRef<RunItem[]>([]),
    working = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void serverAvailable('/api/tickets/email').then((v) => {
      if (alive.current) setAvailable(v);
    });
    return () => {
      alive.current = false;
    };
  }, []);
  const unresolved = running || stop === 'lost' || stop === 'unconfirmed';
  useEffect(() => {
    onLockChange(unresolved);
  }, [unresolved, onLockChange]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (unresolved) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unresolved]);

  const load = useCallback(async () => {
    setLoadNotice('Loading attendees and earlier emails…');
    try {
      const { data, error } = await db.rpc('ticket_delivery_overview', { p_event: eventId });
      if (error) throw error;
      const parsed = parseOverview(data);
      if (!alive.current) return;
      setOverview(parsed);
      setLoadNotice('');
    } catch {
      if (alive.current) {
        setOverview(null);
        setLoadNotice('Could not load email status. Refresh before sending.');
      }
    }
  }, [db, eventId]);

  const chosen = useMemo(() => {
    if (!overview) return [];
    return scope === 'all'
      ? overview.attendees
      : overview.attendees.filter((a) => selected.has(a.id));
  }, [overview, scope, selected]);
  const plan = useMemo(() => planBulkEmail(chosen, resend), [chosen, resend]);
  const included = [...plan.newTicket, ...plan.existing];
  const pendingResume = overview?.attendees.filter(unfinished) ?? [];
  const remaining = overview ? Math.max(0, overview.limit - overview.used) : 0;
  const shown = (overview?.attendees ?? []).filter(
    (a) =>
      !a.withdrawn &&
      (!query.trim() ||
        `${a.name} ${a.external_id}`.toLowerCase().includes(query.trim().toLowerCase())),
  );

  function update() {
    if (alive.current) setItems(list.current.map((i) => ({ ...i })));
  }

  /** Records any unsaved deliveries, then sends every saved one that is not finished. */
  async function run(resendChoice: boolean) {
    if (working.current) return;
    working.current = true;
    setRunning(true);
    setStop(null);
    setStopMessage('');
    const halt = (kind: Stop, message: string) => {
      if (!alive.current) return;
      setStop(kind);
      setStopMessage(message);
    };
    try {
      for (const chunk of chunks(
        list.current.filter((i) => i.state === 'waiting'),
        QUEUE_CHUNK,
      )) {
        let response;
        try {
          response = await postServer(db, '/api/tickets/email', {
            action: 'queue',
            eventId,
            confirmed: true,
            resend: resendChoice,
            items: chunk.map((i) => ({
              attendeeId: i.attendeeId,
              recipient: i.recipient,
              idempotencyKey: i.key,
            })),
          });
        } catch {
          return halt(
            'lost',
            'The connection was lost while saving this send. Retry this same send: nobody will be emailed twice.',
          );
        }
        if (response.status === 429) {
          for (const i of list.current)
            if (i.state === 'waiting') {
              i.state = 'skipped';
              i.reason = 'organization_limit';
            }
          update();
          return halt(
            'limit',
            'Your organization reached its limit of 1,000 ticket emails in 24 hours. Send the rest later.',
          );
        }
        if (!response.ok) {
          if (response.status >= 500)
            return halt('lost', 'Saving this send was not confirmed. Retry this same send.');
          return halt('blocked', response.body.message ?? 'This send was refused.');
        }
        for (const r of response.body.results as {
          attendeeId: string;
          outcome: string;
          reason?: string;
          deliveryId?: string;
          status?: string;
        }[]) {
          const item = list.current.find((i) => i.attendeeId === r.attendeeId);
          if (!item) continue;
          if (r.outcome === 'skipped') {
            item.state = 'skipped';
            item.reason = r.reason;
          } else {
            item.deliveryId = r.deliveryId;
            item.state = r.status === 'accepted' ? 'accepted' : 'queued';
          }
        }
        update();
      }
      const toSend = list.current.filter(
        (i) =>
          i.deliveryId &&
          (i.state === 'queued' || i.state === 'unconfirmed' || i.state === 'paused'),
      );
      for (const chunk of chunks(toSend, SEND_CHUNK)) {
        let response;
        try {
          response = await postServer(
            db,
            '/api/tickets/email',
            { action: 'send', eventId, deliveryIds: chunk.map((i) => i.deliveryId) },
            50000,
          );
        } catch {
          response = null;
        }
        if (!response || (!response.ok && response.status >= 500)) {
          for (const i of chunk) i.state = 'unconfirmed';
          update();
          return halt(
            'lost',
            'The connection was lost while sending. Retry this same send: emails already accepted are not sent again.',
          );
        }
        if (!response.ok) return halt('blocked', response.body.message ?? 'Sending was refused.');
        let paused = false;
        for (const r of response.body.results as {
          deliveryId: string;
          status: string;
          reason?: string;
        }[]) {
          const item = chunk.find((i) => i.deliveryId === r.deliveryId);
          if (!item) continue;
          item.reason = r.reason;
          if (r.status === 'accepted') item.state = 'accepted';
          else if (r.status === 'failed') item.state = 'failed';
          else if (r.status === 'refused') item.state = 'refused';
          else if (r.status === 'paused') {
            item.state = 'paused';
            paused = true;
          } else if (r.status === 'not_started') item.state = paused ? 'paused' : 'queued';
          else item.state = 'unconfirmed';
        }
        update();
        if (paused) {
          for (const i of list.current) if (i.state === 'queued') i.state = 'paused';
          update();
          return halt(
            'paused',
            'Paused: the email service’s sending limit was reached. Nothing was lost. Resume later, from this page or after reloading.',
          );
        }
      }
      if (list.current.some((i) => i.state === 'queued'))
        return halt('lost', 'Some emails were not started. Retry this same send.');
      if (list.current.some((i) => i.state === 'unconfirmed'))
        return halt(
          'unconfirmed',
          'Some emails are unconfirmed. They may have been sent. Retry this same send to confirm them; nobody is emailed twice.',
        );
      halt(
        'done',
        'Finished. “Accepted” means the email service took the email; inbox delivery is not confirmed.',
      );
    } finally {
      working.current = false;
      if (alive.current) setRunning(false);
    }
  }

  function start() {
    if (!confirmed || !included.length || working.current) return;
    list.current = included.map((a) => ({
      attendeeId: a.id,
      name: a.name,
      recipient: a.email!,
      key: crypto.randomUUID(),
      state: 'waiting',
    }));
    setRunResend(resend);
    update();
    void run(resend);
  }

  function resume() {
    if (working.current || !pendingResume.length) return;
    list.current = pendingResume.map((a) => ({
      attendeeId: a.id,
      name: a.name,
      recipient: a.delivery!.recipient,
      key: '',
      deliveryId: a.delivery!.id,
      state: 'queued',
    }));
    setRunResend(false);
    update();
    void run(false);
  }

  async function discard() {
    const queued = pendingResume.filter((a) => a.delivery?.status === 'queued');
    if (!queued.length || working.current) return;
    working.current = true;
    setLoadNotice('Discarding emails that were never sent…');
    try {
      for (const a of queued) {
        const { error } = await db.rpc('cancel_ticket_delivery', {
          p_event: eventId,
          p_delivery: a.delivery!.id,
        });
        if (error) throw error;
      }
    } catch {
      setLoadNotice('Discarding was not confirmed. Refresh and check again.');
      working.current = false;
      return;
    }
    working.current = false;
    await load();
  }

  function finish() {
    list.current = [];
    setItems(null);
    setStop(null);
    setStopMessage('');
    setConfirmed(false);
    void load();
  }

  const counts = items
    ? {
        accepted: items.filter((i) => i.state === 'accepted').length,
        unconfirmed: items.filter((i) => i.state === 'unconfirmed').length,
        failed: items.filter((i) => i.state === 'failed' || i.state === 'refused').length,
        skipped: items.filter((i) => i.state === 'skipped').length,
        waiting: items.filter((i) => ['waiting', 'queued', 'paused'].includes(i.state)).length,
      }
    : null;
  const personList = (people: OverviewAttendee[]) => (
    <ul className="roster-list">
      {people.map((a) => (
        <li key={a.id}>
          <strong>{a.name}</strong>
          <p>
            {a.external_id} · {a.email ?? 'no email'} · Last email: {deliverySummary(a.delivery)}
          </p>
        </li>
      ))}
    </ul>
  );

  return (
    <section className="organizer-space-card" aria-label="Email tickets">
      <h2>Email tickets</h2>
      <p>
        Email each attendee their private ticket at the contact email saved for them. People without
        a ticket get a new one; people with a recent ticket get the same ticket again.
      </p>
      {available === false ? (
        <p className="live-note">
          Ticket email is not set up on this server. Print tickets or copy private links instead.
        </p>
      ) : !open ? (
        <button
          disabled={!available}
          onClick={() => {
            setOpen(true);
            void load();
          }}
        >
          Email tickets…
        </button>
      ) : items ? (
        <div className="bulk-email-run">
          <p role="status" aria-live="polite">
            {running ? 'Sending… ' : ''}
            {counts!.accepted} accepted · {counts!.unconfirmed} unconfirmed · {counts!.failed} not
            sent · {counts!.skipped} skipped · {counts!.waiting} waiting
          </p>
          {stopMessage && <p className="live-note">{stopMessage}</p>}
          <ul className="roster-list" aria-label="Email progress">
            {items.map((i) => (
              <li key={i.attendeeId}>
                <strong>{i.name}</strong>
                <p>
                  {i.recipient} · {stateLabels[i.state]}
                  {i.reason && i.state !== 'accepted'
                    ? ` (${skipLabels[i.reason] ?? errorLabels[i.reason] ?? i.reason.replace(/_/g, ' ')})`
                    : ''}
                </p>
              </li>
            ))}
          </ul>
          {!running && (stop === 'lost' || stop === 'unconfirmed') && (
            <button onClick={() => void run(runResend)}>Retry this same send</button>
          )}
          {!running && stop === 'paused' && (
            <button onClick={() => void run(runResend)}>Resume sending</button>
          )}
          {!running && stop !== 'lost' && stop !== 'unconfirmed' && (
            <button className="secondary-button" onClick={finish}>
              {stop === 'paused' ? 'Close and resume later' : 'Done'}
            </button>
          )}
          {!running && (stop === 'lost' || stop === 'unconfirmed') && (
            <button className="secondary-button" onClick={finish}>
              Stop and review (unconfirmed emails may have been sent)
            </button>
          )}
        </div>
      ) : (
        <>
          {loadNotice && <p role="status">{loadNotice}</p>}
          {overview && (
            <>
              <p>
                Your organization has used {overview.used} of {overview.limit.toLocaleString()}{' '}
                ticket emails in the last 24 hours. Provider acceptance does not confirm inbox
                delivery.
              </p>
              {pendingResume.length > 0 && (
                <div className="organizer-space-banner">
                  <p>
                    {pendingResume.length} email{pendingResume.length === 1 ? '' : 's'} from an
                    earlier send {pendingResume.length === 1 ? 'is' : 'are'} not finished. Resuming
                    uses the same saved emails, so nobody is emailed twice.
                  </p>
                  {personList(pendingResume)}
                  <button onClick={resume}>Resume unfinished sends</button>{' '}
                  {pendingResume.some((a) => a.delivery?.status === 'queued') && (
                    <button className="secondary-button" onClick={() => void discard()}>
                      Discard emails not yet sent
                    </button>
                  )}
                </div>
              )}
              <fieldset>
                <legend>Who to email</legend>
                <label className="ticket-consent">
                  <input
                    type="radio"
                    name="bulk-scope"
                    checked={scope === 'all'}
                    onChange={() => setScope('all')}
                  />
                  All attendees
                </label>
                <label className="ticket-consent">
                  <input
                    type="radio"
                    name="bulk-scope"
                    checked={scope === 'selected'}
                    onChange={() => setScope('selected')}
                  />
                  Choose attendees
                </label>
              </fieldset>
              {scope === 'selected' && (
                <>
                  <label>
                    Search attendees to email
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Name or roster ID"
                    />
                  </label>
                  <button
                    className="text-button"
                    onClick={() => setSelected(new Set([...selected, ...shown.map((a) => a.id)]))}
                  >
                    Select all shown
                  </button>{' '}
                  <button className="text-button" onClick={() => setSelected(new Set())}>
                    Clear selection
                  </button>
                  <ul className="roster-list">
                    {shown.map((a) => (
                      <li key={a.id}>
                        <label className="ticket-consent">
                          <input
                            type="checkbox"
                            checked={selected.has(a.id)}
                            onChange={(e) => {
                              const next = new Set(selected);
                              if (e.target.checked) next.add(a.id);
                              else next.delete(a.id);
                              setSelected(next);
                            }}
                          />
                          {a.name} · {a.external_id}
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <label className="ticket-consent">
                <input
                  type="checkbox"
                  checked={resend}
                  onChange={(e) => {
                    setResend(e.target.checked);
                    setConfirmed(false);
                  }}
                />
                Re-send to people who were already emailed (they get the same ticket again)
              </label>
              <h3>Preview</h3>
              <details open={plan.newTicket.length > 0}>
                <summary>Will get a new ticket by email ({plan.newTicket.length})</summary>
                {personList(plan.newTicket)}
              </details>
              <details open={plan.existing.length > 0}>
                <summary>Will get their existing ticket again ({plan.existing.length})</summary>
                {personList(plan.existing)}
              </details>
              <details>
                <summary>Skipped ({plan.skipped.length})</summary>
                <ul className="roster-list">
                  {plan.skipped.map(({ attendee: a, reason }) => (
                    <li key={a.id}>
                      <strong>{a.name}</strong>
                      <p>
                        {a.external_id} · {skipLabels[reason]} · Last email:{' '}
                        {deliverySummary(a.delivery)}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>
              {plan.shared.length > 0 && (
                <div className="live-note" aria-label="Shared addresses">
                  <p>
                    Some addresses are shared by several attendees (for example siblings). Each
                    attendee still gets their own email with their own ticket:
                  </p>
                  <ul>
                    {plan.shared.map((s) => (
                      <li key={s.email}>
                        {s.email}: {s.names.join(', ')}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {included.length > remaining && (
                <p className="live-note">
                  Only {remaining} more ticket emails can be sent in the next 24 hours. The rest
                  will be skipped; send them later.
                </p>
              )}
              <p className="live-note">
                These addresses were entered by organizers and are not verified. Each email contains
                that attendee’s private ticket link.
              </p>
              <label className="ticket-consent">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={!included.length}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                I checked these addresses and have permission to send each attendee’s ticket.
              </label>
              <button disabled={!confirmed || !included.length} onClick={start}>
                Send {included.length} email{included.length === 1 ? '' : 's'}
              </button>{' '}
            </>
          )}
          <button className="secondary-button" onClick={() => void load()}>
            Refresh email status
          </button>{' '}
          <button
            className="secondary-button"
            onClick={() => {
              setOpen(false);
              setConfirmed(false);
            }}
          >
            Close
          </button>
        </>
      )}
    </section>
  );
}

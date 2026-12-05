'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describeLeadChange, type LeadChange } from '@/lib/live/event-leads';

type Organizer = { user_id: string; email: string; manager: boolean; lead: boolean };
type Leads = {
  manager: boolean;
  archived: boolean;
  organizers: Organizer[];
  history: (LeadChange & { recorded_at: string })[];
};
type Attempt = { user_id: string; email: string; lead: boolean };
const day = (value: string) =>
  new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * Who may correct attendance and enter backup-roster times for one event. Managers assign and
 * remove leads; everyone on the team can see them. The database checks every change, ends lead
 * rights when someone leaves the organization and refuses new leads on archived events.
 */
export default function EventLeads({
  db,
  eventId,
  eventName,
  userId,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  eventName: string;
  userId: string;
  onLockChange: (locked: boolean) => void;
}) {
  const [leads, setLeads] = useState<Leads | null>(null),
    [failed, setFailed] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [confirming, setConfirming] = useState<Attempt | null>(null),
    [pending, setPending] = useState<Attempt | null>(null);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const { data, error } = await db.rpc('event_leads', { p_event: eventId });
    const next = data as Leads | null;
    if (error || !next || !Array.isArray(next.organizers) || !Array.isArray(next.history))
      throw new Error('unavailable');
    return next;
  }, [db, eventId]);
  const refresh = useCallback(async () => {
    try {
      const next = await load();
      if (alive.current) {
        setLeads(next);
        setFailed(false);
      }
    } catch {
      if (alive.current) setFailed(true);
    }
  }, [load]);
  useEffect(() => {
    alive.current = true;
    load()
      .then((next) => alive.current && setLeads(next))
      .catch(() => alive.current && setFailed(true));
    return () => {
      alive.current = false;
    };
  }, [load]);
  const locked = busy || !!pending;
  useEffect(() => onLockChange(locked), [locked, onLockChange]);
  useEffect(() => () => onLockChange(false), [onLockChange]);

  async function save(attempt: Attempt) {
    if (busy) return;
    if (!navigator.onLine) {
      setNotice('Offline. Reconnect before changing event leads.');
      return;
    }
    setBusy(true);
    setNotice('');
    setConfirming(null);
    try {
      const { data, error } = await Promise.resolve(
        db.rpc('set_event_lead', {
          p_event: eventId,
          p_user: attempt.user_id,
          p_lead: attempt.lead,
        }),
      ).then(
        (r) => r,
        () => ({ data: null, error: { code: 'network' } }),
      );
      if (!alive.current) return;
      const code = (error as { code?: string } | null)?.code;
      if (code === '42501') {
        setPending(null);
        setNotice(
          'Not changed: only managers assign event leads, and leads must be current organizers. The list has been reloaded.',
        );
      } else if (code === 'P0004') {
        setPending(null);
        setNotice('This event is archived. Restore it before adding an event lead.');
      } else if (error || !data) {
        // Assigning or removing twice is safe, so the same change can simply be sent again.
        setPending(attempt);
        setNotice('Change not confirmed. Retry this same change.');
        return;
      } else {
        setPending(null);
        const self = attempt.user_id === userId;
        setNotice(
          attempt.lead
            ? `${self ? 'You are' : `${attempt.email} is`} now an event lead for ${eventName}.`
            : `${self ? 'You are' : `${attempt.email} is`} no longer an event lead for ${eventName}.`,
        );
      }
      await refresh();
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const title = <h2>Event leads for {eventName}</h2>;
  if (failed && !leads)
    return (
      <section className="organizer-space-card" aria-label="Event leads">
        {title}
        <p role="status">Event leads unavailable. Check your connection and reload.</p>
      </section>
    );
  if (!leads)
    return (
      <section className="organizer-space-card" aria-label="Event leads">
        {title}
        <p role="status">Loading event leads…</p>
      </section>
    );
  const current = leads.organizers.filter((o) => o.lead);
  return (
    <section className="organizer-space-card" aria-label="Event leads">
      {title}
      <p>
        Event leads can correct attendance and enter times from a backup roster for this event.
        Every change is kept in the attendee&apos;s history.{' '}
        {leads.manager
          ? 'As a manager you choose the leads.'
          : 'Ask a manager to add or remove a lead.'}
      </p>
      <p>
        {current.length
          ? `${current.length === 1 ? 'Lead' : 'Leads'}: ${current.map((o) => o.email).join(', ')}.`
          : 'No event lead yet. Without one, nobody can correct attendance for this event.'}
      </p>
      {leads.archived && (
        <p className="scanner-help">
          This event is archived. Leads can be removed but not added; corrections are off until it
          is restored.
        </p>
      )}
      <ul className="team-list" aria-label="Organizers and event leads">
        {leads.organizers.map((o) => {
          const self = o.user_id === userId;
          const asking = confirming?.user_id === o.user_id ? confirming : null;
          return (
            <li key={o.user_id}>
              <div>
                <strong>{o.email}</strong>
                <span>
                  {o.lead ? 'Event lead' : 'Not a lead'}
                  {o.manager && ' · Manager'}
                  {self && ' · You'}
                </span>
              </div>
              {asking ? (
                <div className="team-confirm" role="group" aria-label={`Confirm ${o.email}`}>
                  <p>
                    {asking.lead
                      ? `Make ${self ? 'yourself' : o.email} an event lead? Leads can change recorded arrival and departure times for ${eventName}.`
                      : `Remove ${self ? 'yourself' : o.email} as an event lead? ${self ? 'You' : 'They'} can no longer correct attendance for ${eventName}. Past corrections stay in history.`}
                  </p>
                  <button disabled={busy} onClick={() => void save(asking)}>
                    {asking.lead ? 'Make event lead' : 'Remove event lead'}
                  </button>{' '}
                  <button
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                leads.manager &&
                (o.lead || !leads.archived) && (
                  <div className="team-actions">
                    <button
                      className="text-button"
                      disabled={locked}
                      onClick={() => {
                        setNotice('');
                        setConfirming({ user_id: o.user_id, email: o.email, lead: !o.lead });
                      }}
                    >
                      {o.lead ? 'Remove lead' : 'Make lead'}
                    </button>
                  </div>
                )
              )}
            </li>
          );
        })}
      </ul>
      {pending && (
        <button disabled={busy} onClick={() => void save(pending)}>
          Retry this same change
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      {leads.history.length > 0 && (
        <details>
          <summary>Event lead history</summary>
          <ul className="history-list">
            {leads.history.map((h, n) => (
              <li key={n}>
                {describeLeadChange(h)} · {day(h.recorded_at)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

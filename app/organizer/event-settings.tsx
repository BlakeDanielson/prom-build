'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { validateEvent } from '@/lib/live/validation';

export type ManagedEvent = {
  id: string;
  organization_id: string;
  name: string;
  venue: string;
  event_date: string;
  capacity: number;
  version: number;
  archived_at: string | null;
};
type Facts = { name: string; venue: string; event_date: string; capacity: number };
type Change = {
  version: number;
  action: 'edit' | 'archive' | 'restore';
  previous: Facts;
  current: Facts;
  reason: string | null;
  revoked_passes: number;
  recorded_at: string;
};
type Attempt =
  | { kind: 'edit'; facts: Facts; reason: string; version: number; request: string }
  | { kind: 'archive'; archived: boolean; reason: string; request: string };

const labels: [keyof Facts, string][] = [
  ['name', 'name'],
  ['event_date', 'date'],
  ['venue', 'venue'],
  ['capacity', 'limit'],
];

/** Edits event details and archives or restores the event, with an audited history. */
export default function EventSettings({
  db,
  event,
  activeAttendees,
  onSaved,
  onLockChange,
}: {
  db: SupabaseClient;
  event: ManagedEvent;
  activeAttendees: number;
  onSaved: (event: ManagedEvent) => void;
  onLockChange: (locked: boolean) => void;
}) {
  const [changes, setChanges] = useState<Change[] | null>(null),
    [editing, setEditing] = useState(false),
    [draft, setDraft] = useState<Facts>(event),
    [reason, setReason] = useState(''),
    [confirmArchive, setConfirmArchive] = useState(false);
  const [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Attempt | null>(null),
    [notice, setNotice] = useState('');
  const alive = useRef(true),
    working = useRef(false);
  const archived = !!event.archived_at;

  const load = useCallback(async () => {
    const [history, current] = await Promise.all([
      db
        .from('event_changes')
        .select('version,action,previous,current,reason,revoked_passes,recorded_at')
        .eq('event_id', event.id)
        .order('version', { ascending: false }),
      db.from('events').select('*').eq('id', event.id),
    ]);
    const saved = (current.data as ManagedEvent[] | null)?.find((row) => row.id === event.id);
    if (history.error || current.error || !saved) throw new Error('unavailable');
    return { history: history.data as Change[], current: saved };
  }, [db, event.id]);

  useEffect(() => {
    alive.current = true;
    load()
      .then(({ history, current }) => {
        if (!alive.current) return;
        setChanges(history);
        if (current.version !== event.version) onSaved(current);
      })
      .catch(() => {
        if (alive.current) setNotice('Event history unavailable. Refresh before making changes.');
      });
    return () => {
      alive.current = false;
    };
    // Load once per event; later updates come from this component's own saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  useEffect(() => onLockChange(busy || !!pending), [busy, pending, onLockChange]);
  useEffect(() => () => onLockChange(false), [onLockChange]);

  async function refreshAfter() {
    const result = await load().catch(() => null);
    if (!alive.current || !result) return null;
    setChanges(result.history);
    onSaved(result.current);
    return result.current;
  }

  async function save(attempt: Attempt) {
    if (working.current) return;
    if (!navigator.onLine) {
      setNotice('Offline. Reconnect before saving. Nothing is queued.');
      return;
    }
    working.current = true;
    setBusy(true);
    setPending(null);
    setNotice('Saving…');
    try {
      const { data, error } =
        attempt.kind === 'edit'
          ? await db.rpc('update_event', {
              p_event: event.id,
              p_name: attempt.facts.name,
              p_venue: attempt.facts.venue,
              p_date: attempt.facts.event_date,
              p_capacity: attempt.facts.capacity,
              p_expected_version: attempt.version,
              p_request: attempt.request,
              p_reason: attempt.reason || null,
            })
          : await db.rpc('set_event_archived', {
              p_event: event.id,
              p_archived: attempt.archived,
              p_request: attempt.request,
              p_reason: attempt.reason || null,
            });
      if (!alive.current) return;
      if (error) {
        if (error.code === '40001') {
          const current = await refreshAfter();
          setNotice(
            current
              ? `Someone else changed this event (now "${current.name}", ${current.event_date}, ${current.venue}, limit ${current.capacity}). Your edits are still in the form. Review them and save again.`
              : 'Someone else changed this event. Refresh before saving again.',
          );
        } else if (error.code === '23514')
          setNotice(
            `The limit cannot be lower than the ${error.details || activeAttendees} attendees on the roster. Withdraw people first, or choose a higher limit.`,
          );
        else if (error.code === '55000')
          setNotice(
            'The public event page still invites families. Set it to Cancelled or Archived under Public event page below, then archive the event.',
          );
        else if (error.code === 'P0004')
          setNotice('This event is archived. Restore it before editing.');
        else if (error.code === '22023')
          setNotice(
            'Use a name of up to 120 characters, a venue of up to 200, a valid date, a limit of 1–200 and a short note.',
          );
        else if (error.code === '42501')
          setNotice('You no longer have access to change this event.');
        else {
          // Unknown outcome: only the same request may be retried, so it cannot apply twice.
          setPending(attempt);
          setNotice('Change not confirmed. Retry this same change, or reload to see the result.');
        }
        return;
      }
      if (data?.event) onSaved(data.event as ManagedEvent);
      setEditing(false);
      setConfirmArchive(false);
      setReason('');
      if (data?.outcome === 'unchanged')
        setNotice(attempt.kind === 'edit' ? 'Nothing changed.' : 'Already in that state.');
      else if (attempt.kind === 'edit')
        setNotice('Event details saved. Scanners and tickets show them at their next refresh.');
      else if (attempt.archived)
        setNotice(
          `Event archived.${data?.revoked_passes ? ` ${data.revoked_passes} volunteer ${data.revoked_passes === 1 ? 'link was' : 'links were'} turned off.` : ''} Records and the export stay available.`,
        );
      else
        setNotice('Event restored. Earlier volunteer links stay off; create new ones under Team.');
      await refreshAfter();
    } catch {
      if (alive.current) {
        setPending(attempt);
        setNotice('Change not confirmed. Retry this same change, or reload to see the result.');
      }
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const facts = {
      name: draft.name.trim(),
      venue: draft.venue.trim(),
      event_date: draft.event_date,
      capacity: Number(draft.capacity),
    };
    const invalid = validateEvent(facts);
    if (invalid) {
      setNotice(invalid);
      return;
    }
    if (facts.capacity < activeAttendees) {
      setNotice(
        `The limit cannot be lower than the ${activeAttendees} attendees on the roster. Withdraw people first, or choose a higher limit.`,
      );
      return;
    }
    void save({
      kind: 'edit',
      facts,
      reason: reason.trim(),
      version: event.version,
      request: crypto.randomUUID(),
    });
  }

  const locked = busy || !!pending;
  const dateChanged = editing && draft.event_date !== event.event_date;
  return (
    <section className="organizer-space-card" aria-label="Event details">
      <h2>Event details</h2>
      {archived && (
        <p className="live-note">
          Archived on {new Date(event.archived_at!).toLocaleString()}. Scanning, tickets and roster
          changes are off. Records, history and the export stay available.
        </p>
      )}
      {editing ? (
        <form onSubmit={submit}>
          <label>
            Event name
            <input
              value={draft.name}
              maxLength={120}
              required
              disabled={locked}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            Event date
            <input
              type="date"
              value={draft.event_date}
              required
              disabled={locked}
              onChange={(e) => setDraft({ ...draft, event_date: e.target.value })}
            />
          </label>
          <label>
            Venue
            <input
              value={draft.venue}
              maxLength={200}
              required
              disabled={locked}
              onChange={(e) => setDraft({ ...draft, venue: e.target.value })}
            />
          </label>
          <label>
            Attendee limit
            <input
              type="number"
              min={Math.max(1, activeAttendees)}
              max={200}
              value={draft.capacity}
              required
              disabled={locked}
              onChange={(e) => setDraft({ ...draft, capacity: Number(e.target.value) })}
            />
          </label>
          <p className="live-note">
            {activeAttendees} attendees are on the roster, so the limit cannot go below that.
            {dateChanged &&
              ' Tickets already sent keep working and show the new date when opened. Ticket emails already sent still show the old date.'}
          </p>
          <label>
            Note (optional)
            <input
              value={reason}
              maxLength={300}
              disabled={locked}
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example: venue moved"
            />
          </label>
          {pending ? (
            <button type="button" disabled={busy} onClick={() => void save(pending)}>
              Retry this same change
            </button>
          ) : (
            <>
              <button type="submit" disabled={busy || changes === null}>
                Save event details
              </button>{' '}
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setNotice('');
                }}
              >
                Cancel
              </button>
            </>
          )}
        </form>
      ) : (
        <>
          <dl className="event-facts">
            <div>
              <dt>Name</dt>
              <dd>{event.name}</dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>{event.event_date}</dd>
            </div>
            <div>
              <dt>Venue</dt>
              <dd>{event.venue}</dd>
            </div>
            <div>
              <dt>Attendee limit</dt>
              <dd>{event.capacity}</dd>
            </div>
          </dl>
          {!archived && (
            <button
              className="text-button"
              disabled={locked || changes === null}
              onClick={() => {
                setDraft({
                  name: event.name,
                  venue: event.venue,
                  event_date: event.event_date,
                  capacity: event.capacity,
                });
                setReason('');
                setNotice('');
                setEditing(true);
              }}
            >
              Edit event details
            </button>
          )}
        </>
      )}
      {!editing && (
        <div>
          <h3>{archived ? 'Restore event' : 'Archive event'}</h3>
          {pending?.kind === 'archive' ? (
            <button disabled={busy} onClick={() => void save(pending)}>
              Retry this same change
            </button>
          ) : archived ? (
            <button
              disabled={locked || changes === null}
              onClick={() =>
                void save({
                  kind: 'archive',
                  archived: false,
                  reason: '',
                  request: crypto.randomUUID(),
                })
              }
            >
              Restore event
            </button>
          ) : confirmArchive ? (
            <div className="live-note">
              <p>
                Archive {event.name}? Volunteer links stop working now. Scanning, tickets and roster
                changes are turned off. Attendance records and the export stay available, and you
                can restore the event later.
              </p>
              <label>
                Note (optional)
                <input
                  value={reason}
                  maxLength={300}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="For example: event finished"
                />
              </label>
              <button
                disabled={busy}
                onClick={() =>
                  void save({
                    kind: 'archive',
                    archived: true,
                    reason: reason.trim(),
                    request: crypto.randomUUID(),
                  })
                }
              >
                Confirm archive
              </button>{' '}
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  setConfirmArchive(false);
                  setReason('');
                }}
              >
                Keep event open
              </button>
            </div>
          ) : (
            <>
              <p>Archive the event when it is over to keep your event list tidy.</p>
              <button
                className="secondary-button"
                disabled={locked || changes === null}
                onClick={() => {
                  setConfirmArchive(true);
                  setNotice('');
                }}
              >
                Archive event
              </button>
            </>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {!!changes?.length && (
        <details>
          <summary>Event history ({changes.length})</summary>
          <ul>
            {changes.map((change) => (
              <li key={change.version}>
                {new Date(change.recorded_at).toLocaleString()}:{' '}
                {change.action === 'edit'
                  ? labels
                      .filter(([key]) => change.previous[key] !== change.current[key])
                      .map(
                        ([key, label]) =>
                          `${label} ${change.previous[key]} → ${change.current[key]}`,
                      )
                      .join('; ')
                  : change.action === 'archive'
                    ? `Archived${change.revoked_passes ? `, ${change.revoked_passes} volunteer links turned off` : ''}`
                    : 'Restored'}
                {change.reason && ` (${change.reason})`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

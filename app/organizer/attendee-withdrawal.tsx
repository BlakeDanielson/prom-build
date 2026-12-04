'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Entry = {
  action: 'withdraw' | 'restore';
  reason: string | null;
  revoked_tickets: number;
  recorded_at: string;
};
type Attempt = { withdrawn: boolean; reason: string; request: string };

/**
 * Withdraws an attendee instead of deleting them, or restores them. The database revokes their
 * tickets, removes them from the door list and frees their place; their history stays.
 */
export default function AttendeeWithdrawal({
  db,
  eventId,
  person,
  onChange,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  person: { id: string; name: string; withdrawn_at: string | null };
  onChange: (withdrawnAt: string | null) => void;
  onLockChange: (locked: boolean) => void;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null),
    [confirming, setConfirming] = useState(false),
    [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Attempt | null>(null),
    [notice, setNotice] = useState('');
  const alive = useRef(true),
    working = useRef(false);
  const withdrawn = !!person.withdrawn_at;

  const load = useCallback(async () => {
    const [history, current] = await Promise.all([
      db
        .from('attendee_withdrawals')
        .select('action,reason,revoked_tickets,recorded_at')
        .eq('attendee_id', person.id)
        .order('recorded_at', { ascending: false }),
      db.from('attendees').select('id,withdrawn_at').eq('id', person.id),
    ]);
    const saved = (current.data as { id: string; withdrawn_at: string | null }[] | null)?.find(
      (row) => row.id === person.id,
    );
    if (history.error || current.error || !saved) throw new Error('unavailable');
    return { history: history.data as Entry[], withdrawnAt: saved.withdrawn_at };
  }, [db, person.id]);

  useEffect(() => {
    alive.current = true;
    load()
      .then(({ history, withdrawnAt }) => {
        if (!alive.current) return;
        setEntries(history);
        if ((withdrawnAt ?? null) !== (person.withdrawn_at ?? null)) onChange(withdrawnAt ?? null);
      })
      .catch(() => {
        if (alive.current) setNotice('Withdrawal status unavailable. Refresh before changing it.');
      });
    return () => {
      alive.current = false;
    };
    // Load once per attendee; later updates come from this component's own saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  useEffect(() => onLockChange(busy || !!pending), [busy, pending, onLockChange]);
  useEffect(() => () => onLockChange(false), [onLockChange]);

  async function save(attempt: Attempt) {
    if (working.current) return;
    if (!navigator.onLine) {
      setNotice('Offline. Reconnect before changing this attendee. Nothing is queued.');
      return;
    }
    working.current = true;
    setBusy(true);
    setPending(null);
    setNotice(attempt.withdrawn ? 'Withdrawing…' : 'Restoring…');
    try {
      const { data, error } = await db.rpc('set_attendee_withdrawn', {
        p_event: eventId,
        p_attendee: person.id,
        p_withdrawn: attempt.withdrawn,
        p_request: attempt.request,
        p_reason: attempt.reason || null,
      });
      if (!alive.current) return;
      if (error) {
        if (error.code === '55000')
          setNotice(
            `${person.name} has checked in, so they keep their attendance record and cannot be withdrawn.`,
          );
        else if (error.code === '23514')
          setNotice(
            'The event is full. Withdraw someone else or raise the attendee limit, then restore this attendee.',
          );
        else if (error.code === '42501')
          setNotice('You no longer have access to change this attendee.');
        else if (error.code === '22023') setNotice('Use a note of up to 300 characters.');
        else {
          // Unknown outcome: only the same request may be retried, so it cannot apply twice.
          setPending(attempt);
          setNotice('Change not confirmed. Retry this same change, or reload to see the result.');
        }
        return;
      }
      const { history, withdrawnAt } = await load().catch(() => ({
        history: null,
        withdrawnAt: attempt.withdrawn ? new Date().toISOString() : null,
      }));
      if (!alive.current) return;
      if (history) setEntries(history);
      onChange(withdrawnAt);
      setConfirming(false);
      setReason('');
      setNotice(
        data?.outcome === 'unchanged'
          ? attempt.withdrawn
            ? 'This attendee was already withdrawn.'
            : 'This attendee was already on the roster.'
          : attempt.withdrawn
            ? `${person.name} was withdrawn. ${data?.revoked_tickets ? 'Their ticket no longer works. ' : ''}Their place is free and they are off the door list.`
            : `${person.name} is back on the roster and door list. Issue a new ticket; their old one stays cancelled.`,
      );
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

  const start = (next: boolean) =>
    void save({ withdrawn: next, reason: reason.trim(), request: crypto.randomUUID() });

  return (
    <section className="organizer-space-card" aria-label="Withdrawal">
      <h2>{withdrawn ? 'Withdrawn' : 'Withdraw attendee'}</h2>
      {withdrawn ? (
        <p>
          {person.name} was withdrawn on {new Date(person.withdrawn_at!).toLocaleString()}. They are
          not on the door list and do not use a place. Their records are kept.
        </p>
      ) : (
        <p>
          If {person.name} is no longer coming, withdraw them instead of deleting. You can restore
          them later.
        </p>
      )}
      {pending ? (
        <button disabled={busy} onClick={() => void save(pending)}>
          Retry this same change
        </button>
      ) : withdrawn ? (
        <button disabled={busy || entries === null} onClick={() => start(false)}>
          Restore attendee
        </button>
      ) : confirming ? (
        <div className="live-note">
          <p>
            Withdraw {person.name}? Their ticket will stop working, they leave the door list and
            their place is freed. No message is sent to the family.
          </p>
          <label>
            Note (optional)
            <input
              value={reason}
              maxLength={300}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example: plans changed"
            />
          </label>
          <button disabled={busy} onClick={() => start(true)}>
            Confirm withdrawal
          </button>{' '}
          <button
            className="secondary-button"
            disabled={busy}
            onClick={() => {
              setConfirming(false);
              setReason('');
            }}
          >
            Keep attendee
          </button>
        </div>
      ) : (
        <button
          className="secondary-button"
          disabled={busy || entries === null}
          onClick={() => {
            setConfirming(true);
            setNotice('');
          }}
        >
          Withdraw {person.name}
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      {!!entries?.length && (
        <details>
          <summary>Withdrawal history ({entries.length})</summary>
          <ul>
            {entries.map((entry) => (
              <li key={entry.recorded_at + entry.action}>
                {new Date(entry.recorded_at).toLocaleString()}:{' '}
                {entry.action === 'withdraw' ? 'Withdrawn' : 'Restored'}
                {entry.revoked_tickets > 0 && ', ticket cancelled'}
                {entry.reason && ` (${entry.reason})`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

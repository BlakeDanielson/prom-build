'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { latestReviews, type AdmissionStatus } from '@/lib/live/admission';

type Person = { id: string; name: string; external_id: string };
type Current = { status: AdmissionStatus; version: number };
type Attempt = { ids: string[]; expected: number[]; note: string; request: string };
type Outcome = {
  cleared: { id: string }[];
  skipped: { id: string; reason: 'withdrawn' | 'changed' | 'already_cleared' | 'on_hold' }[];
};

const skipReason: Record<Outcome['skipped'][number]['reason'], string> = {
  changed: 'changed on another device; check them individually',
  on_hold: 'on hold',
  already_cleared: 'already cleared',
  withdrawn: 'withdrawn',
};

/**
 * Clears several attendees for admission in one confirmed step. Each person keeps their own
 * versioned review; anyone reviewed elsewhere since this list loaded is skipped, never overridden.
 */
export default function AdmissionBatch({
  db,
  eventId,
  roster,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  roster: Person[];
  onLockChange: (locked: boolean) => void;
}) {
  const [reviews, setReviews] = useState<Map<string, Current> | null>(null),
    [open, setOpen] = useState(false),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [filter, setFilter] = useState(''),
    [note, setNote] = useState(''),
    [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Attempt | null>(null),
    [notice, setNotice] = useState('');
  const alive = useRef(true),
    working = useRef(false);

  const load = useCallback(async () => {
    const { data, error } = await db
      .from('admission_reviews')
      .select('attendee_id,status,version')
      .eq('event_id', eventId);
    if (error || !Array.isArray(data)) throw new Error('unavailable');
    return latestReviews(data);
  }, [db, eventId]);
  const refresh = useCallback(async () => {
    try {
      const next = await load();
      if (alive.current) setReviews(next);
    } catch {
      if (alive.current) {
        setReviews(null);
        setNotice('Admission status unavailable. Refresh before clearing attendees.');
      }
    }
  }, [load]);
  useEffect(() => {
    alive.current = true;
    load()
      .then((next) => {
        if (alive.current) setReviews(next);
      })
      .catch(() => {
        if (alive.current)
          setNotice('Admission status unavailable. Refresh before clearing attendees.');
      });
    return () => {
      alive.current = false;
    };
  }, [load]);
  useEffect(() => onLockChange(busy || !!pending), [busy, pending, onLockChange]);
  useEffect(() => () => onLockChange(false), [onLockChange]);

  const statusOf = useCallback(
    (id: string) => reviews?.get(id) ?? { status: 'pending' as const, version: 0 },
    [reviews],
  );
  const needing = useMemo(
    () => roster.filter((p) => reviews && statusOf(p.id).status === 'pending'),
    [roster, reviews, statusOf],
  );
  const counts = useMemo(() => {
    const result = { pending: 0, cleared: 0, hold: 0 };
    if (reviews) for (const p of roster) result[statusOf(p.id).status]++;
    return result;
  }, [roster, reviews, statusOf]);
  const shown = needing.filter((p) =>
    `${p.name} ${p.external_id}`.toLowerCase().includes(filter.toLowerCase().trim()),
  );
  const locked = busy || !!pending;

  async function save(attempt: Attempt) {
    if (working.current) return;
    if (!navigator.onLine) {
      setNotice('Offline. Reconnect before clearing attendees. Nothing is queued.');
      return;
    }
    working.current = true;
    setBusy(true);
    setPending(null);
    setNotice('Clearing attendees…');
    try {
      const { data, error } = await db.rpc('clear_admission_batch', {
        p_event: eventId,
        p_attendees: attempt.ids,
        p_expected: attempt.expected,
        p_note: attempt.note,
        p_request: attempt.request,
      });
      if (!alive.current) return;
      if (error) {
        if (error.code === '42501')
          setNotice('You no longer have access to review these attendees. Refresh the roster.');
        else if (error.code === '22023')
          setNotice('Choose up to 200 attendees and give a note of up to 300 characters.');
        else if (error.code === 'P0004')
          setNotice('This event is archived. Restore it before clearing attendees.');
        else {
          // Unknown outcome: only the same request may be retried, so nobody is cleared twice.
          setPending(attempt);
          setNotice('Clearance not confirmed. Retry this same batch, or reload to see the result.');
        }
        return;
      }
      const outcome = data as Outcome;
      const names = new Map(roster.map((p) => [p.id, p.name]));
      const skipped = outcome.skipped.map(
        (s) => `${names.get(s.id) ?? 'An attendee'} (${skipReason[s.reason]})`,
      );
      setNotice(
        `${outcome.cleared.length} cleared for admission.` +
          (skipped.length ? ` Not changed: ${skipped.join('; ')}.` : '') +
          ' Door staff see the new status at their next refresh.',
      );
      setSelected(new Set());
      setNote('');
      setAttested(false);
      setOpen(false);
      await refresh();
    } catch {
      if (alive.current) {
        setPending(attempt);
        setNotice('Clearance not confirmed. Retry this same batch, or reload to see the result.');
      }
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function start() {
    const ids = needing.filter((p) => selected.has(p.id)).map((p) => p.id);
    if (!ids.length || !note.trim() || !attested) return;
    void save({
      ids,
      // The versions this organizer saw: anyone reviewed since then is skipped by the database.
      expected: ids.map((id) => statusOf(id).version),
      note: note.trim(),
      request: crypto.randomUUID(),
    });
  }

  const chosen = needing.filter((p) => selected.has(p.id)).length;
  return (
    <section className="organizer-space-card" aria-label="Admission clearance">
      <h2>Admission clearance</h2>
      <p>
        {reviews
          ? `${counts.pending} need review · ${counts.cleared} cleared · ${counts.hold} on hold`
          : 'Loading admission status…'}
      </p>
      {pending ? (
        <button disabled={busy} onClick={() => void save(pending)}>
          Retry this same batch
        </button>
      ) : !open ? (
        <button
          className="secondary-button"
          disabled={!reviews || !needing.length || locked}
          onClick={() => {
            setOpen(true);
            setNotice('');
          }}
        >
          Clear several attendees
        </button>
      ) : (
        <div>
          <p>
            Choose attendees whose requirements you have reviewed. People on hold are not listed;
            review each of them on their attendee page.
          </p>
          <label>
            Find attendees
            <input
              value={filter}
              disabled={locked}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Name or roster ID"
            />
          </label>
          <button
            type="button"
            className="text-button"
            disabled={locked || !shown.length}
            onClick={() => setSelected(new Set([...selected, ...shown.map((p) => p.id)]))}
          >
            Select all shown ({shown.length})
          </button>{' '}
          <button
            type="button"
            className="text-button"
            disabled={locked || !selected.size}
            onClick={() => setSelected(new Set())}
          >
            Clear selection
          </button>
          <ul className="roster-list batch-pick-list" aria-label="Attendees needing review">
            {shown.map((p) => (
              <li key={p.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(p.id)}
                    disabled={locked}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(p.id);
                      else next.delete(p.id);
                      setSelected(next);
                    }}
                  />
                  {p.name} · {p.external_id}
                </label>
              </li>
            ))}
          </ul>
          {!shown.length && <p>No attendees needing review match.</p>}
          <label>
            Review note
            <input
              value={note}
              maxLength={300}
              disabled={locked}
              onChange={(e) => setNote(e.target.value)}
              placeholder="For example: permission slips received"
            />
          </label>
          <p className="scanner-help">
            Saved on each person’s review and visible only to organizers. Do not paste medical
            information, payment details or agreement text.
          </p>
          <label className="admission-attestation">
            <input
              type="checkbox"
              checked={attested}
              disabled={locked}
              onChange={(e) => setAttested(e.target.checked)}
            />
            I have verified the required permissions for each selected attendee through our event’s
            process.
          </label>
          <button disabled={locked || !chosen || !note.trim() || !attested} onClick={start}>
            Clear {chosen} for admission
          </button>{' '}
          <button
            type="button"
            className="secondary-button"
            disabled={locked}
            onClick={() => {
              setOpen(false);
              setSelected(new Set());
              setAttested(false);
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      <p className="live-note">Clearance records your review. It is not a signature or payment.</p>
    </section>
  );
}

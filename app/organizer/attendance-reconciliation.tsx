'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  attendanceRecoveryKey,
  readPendingAttendance,
  persistPendingAttendance,
  clearPendingAttendance,
  type PendingAttendance,
} from '@/lib/live/recovery';
type State = {
  version: number;
  status: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
};
type Adjustment = {
  id: string;
  source: string;
  reference: string | null;
  reason: string;
  recorded_at: string;
  actor_user_id: string;
  before_state: State;
  after_state: State;
};
type Review = { state: State; can_correct: boolean; adjustments: Adjustment[] };
const labels: Record<string, string> = {
  not_arrived: 'Not arrived',
  inside: 'Inside',
  departed: 'Departed',
};
const localTime = (value: string | null) => {
  if (!value) return '';
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
};
// Native datetime inputs may omit trailing :00 seconds. Compare displayed times numerically.
const formTime = (value: string, original: string | null) =>
  !value
    ? null
    : original && Date.parse(value) === Date.parse(localTime(original))
      ? original
      : new Date(value).toISOString();
const display = (value: string | null) => (value ? new Date(value).toLocaleString() : 'None');
export default function AttendanceReconciliation({
  db,
  eventId,
  attendeeId,
  organizerId,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  attendeeId: string;
  organizerId: string;
  onLockChange: (locked: boolean) => void;
}) {
  const [review, setReview] = useState<Review | null>(null),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [key, setKey] = useState<string | null>(null);
  const [marker, setMarker] = useState<PendingAttendance | null>(null),
    [storageError, setStorageError] = useState(false),
    [source, setSource] = useState('correction'),
    [leadNames, setLeadNames] = useState<string[] | null>(null);
  const [draft, setDraft] = useState<{
    p_in: string | null;
    p_out: string | null;
    p_source: string;
    p_reference: string | null;
    p_reason: string;
    p_expected_version: number;
  } | null>(null);
  const arrivalInput = useRef<HTMLInputElement>(null),
    departureInput = useRef<HTMLInputElement>(null);
  const working = useRef(false),
    alive = useRef(true),
    revision = useRef(0);
  const load = useCallback(async () => {
    const seq = ++revision.current;
    setReview(null);
    try {
      const k = await attendanceRecoveryKey(eventId, null, organizerId);
      const pending = readPendingAttendance(sessionStorage, k, eventId);
      if (!alive.current || seq !== revision.current) return;
      setKey(k);
      setMarker(pending);
      setStorageError(false);
      const { data, error } = await db.rpc('attendance_review', {
        p_event: eventId,
        p_attendee: attendeeId,
      });
      if (!alive.current || seq !== revision.current) return;
      if (
        error ||
        !data?.state ||
        !Number.isInteger(data.state.version) ||
        !Array.isArray(data.adjustments)
      )
        throw Error('Review unavailable');
      setReview(data);
    } catch {
      if (alive.current && seq === revision.current) {
        setNotice('Review or recovery storage unavailable. Reload before making changes.');
        setReview(null);
      }
    }
  }, [db, eventId, attendeeId, organizerId]);
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      revision.current++;
    };
  }, [load]);
  // Name the current leads for organizers who are not one, so they know whom to ask.
  const canCorrect = review?.can_correct;
  useEffect(() => {
    if (canCorrect !== false) return;
    let current = true;
    Promise.resolve(db.rpc('event_leads', { p_event: eventId }))
      .then(({ data, error }) => {
        if (!current || error || !Array.isArray(data?.organizers)) return;
        setLeadNames(
          (data.organizers as { email: string; lead: boolean }[])
            .filter((o) => o.lead)
            .map((o) => o.email),
        );
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [db, eventId, canCorrect]);
  useEffect(() => {
    onLockChange(busy || !!draft || marker?.action === 'reconcile');
  }, [busy, draft, marker, onLockChange]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (marker?.action === 'reconcile' || busy) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [marker, busy]);
  function prepare(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!review || marker || busy) return;
    const f = new FormData(e.currentTarget);
    const start = String(f.get('arrival') || ''),
      end = String(f.get('departure') || '');
    const p_in = formTime(start, review.state.checked_in_at);
    const p_out = formTime(end, review.state.checked_out_at);
    if (
      (p_out && (!p_in || Date.parse(p_out) < Date.parse(p_in))) ||
      (p_in && Date.parse(p_in) > Date.now()) ||
      (p_out && Date.parse(p_out) > Date.now())
    ) {
      setNotice('Use past times, with departure at or after arrival.');
      return;
    }
    setDraft({
      p_in,
      p_out,
      p_source: source,
      p_reference: source === 'paper' ? String(f.get('reference')).trim() : null,
      p_reason: String(f.get('reason')).trim(),
      p_expected_version: review.state.version,
    });
    setNotice('');
  }
  async function save() {
    if (!draft || !key || working.current || !navigator.onLine) {
      setNotice('Connect before saving. Nothing is queued offline.');
      return;
    }
    const pending: PendingAttendance = {
      version: 1,
      eventId,
      attendeeId,
      action: 'reconcile',
      requestId: crypto.randomUUID(),
    };
    try {
      persistPendingAttendance(sessionStorage, key, pending);
    } catch {
      setStorageError(true);
      setNotice('Could not preserve recovery identifiers. No request was sent.');
      return;
    }
    working.current = true;
    setBusy(true);
    setMarker(pending);
    try {
      const { data, error } = await db.rpc('reconcile_attendance', {
        p_event: eventId,
        p_attendee: attendeeId,
        ...draft,
        p_request: pending.requestId,
      });
      if (!alive.current) return;
      if (error || !['saved', 'replayed'].includes(data?.outcome)) {
        setNotice(
          error?.code === '40001'
            ? 'Another operator changed attendance. Resolve this request, then review the latest state.'
            : error?.code === 'P0003'
              ? 'This attendee was withdrawn. Resolve this request, then restore them before recording attendance.'
              : error?.code === 'P0001'
                ? 'Admission is not cleared. Resolve this request before updating readiness.'
                : error?.code === '23505'
                  ? 'This backup roster reference was already used. Resolve this request and inspect history.'
                  : error?.code === '42501'
                    ? 'You are not an event lead for this event any more. Resolve this request; a manager can assign leads on the Team tab.'
                    : 'Save not confirmed. Resolve this request before another change.',
        );
        return;
      }
      clearPendingAttendance(sessionStorage, key);
      setMarker(null);
      setDraft(null);
      setNotice(
        'Attendance adjustment confirmed. Original history is preserved. No parent message was sent.',
      );
      await load();
    } catch {
      if (alive.current) setNotice('Save not confirmed. Resolve this request when connected.');
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function recover() {
    if (!marker || !key || marker.action !== 'reconcile' || working.current || !navigator.onLine)
      return;
    working.current = true;
    setBusy(true);
    try {
      const { data, error } = await db.rpc('recover_reconciliation', {
        p_event: eventId,
        p_attendee: marker.attendeeId,
        p_request: marker.requestId,
      });
      if (!alive.current) return;
      if (error || !['saved', 'cancelled'].includes(data?.outcome)) throw Error('Unresolved');
      clearPendingAttendance(sessionStorage, key);
      setMarker(null);
      setDraft(null);
      setNotice(
        data.outcome === 'saved'
          ? 'Recovered: the adjustment was saved. Review the current record below.'
          : 'The absent adjustment was cancelled. A delayed request can no longer save it. Review and confirm again if needed.',
      );
      await load();
    } catch {
      if (alive.current)
        setNotice(
          'Recovery not confirmed. Keep this request reference and retry with authorized access.',
        );
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="organizer-space-card" aria-label="Attendance reconciliation">
      <h2>Correct attendance or enter a backup roster</h2>
      <p>
        For this event&apos;s leads, whom a manager assigns on the Team tab. Record what actually
        happened; this does not authorize re-entry. Original scans remain in history.
      </p>
      <p>
        Printed tickets with QR codes are scanned normally. Use backup roster entry only for arrival
        or departure times written down during an outage.
      </p>
      {notice && <p role="status">{notice}</p>}
      {marker ? (
        <div>
          <h3>Resolve interrupted attendance</h3>
          <p>Request reference: {marker.requestId}</p>
          {marker.action === 'reconcile' ? (
            <button disabled={busy} onClick={() => void recover()}>
              Resolve interrupted adjustment
            </button>
          ) : (
            <p>
              Open the scanner to settle the earlier attendance request before making a correction.
            </p>
          )}
        </div>
      ) : draft ? (
        <div>
          <h3>Confirm attendance adjustment</h3>
          <p>
            Before: {labels[review?.state.status ?? '']} · Arrival{' '}
            {display(review?.state.checked_in_at ?? null)} · Departure{' '}
            {display(review?.state.checked_out_at ?? null)}
          </p>
          <p>
            After: Arrival {display(draft.p_in)} · Departure {display(draft.p_out)}
          </p>
          <p>
            {draft.p_source === 'paper' ? 'Backup roster entry' : 'Correction'} {draft.p_reference}{' '}
            · {draft.p_reason}
          </p>
          <p>
            This changes current headcounts and closeout reports. Use a correction only to repair a
            mistaken record, never to admit someone who actually departed.
          </p>
          <button disabled={busy || storageError} onClick={() => void save()}>
            Confirm adjustment
          </button>{' '}
          <button disabled={busy} className="secondary-button" onClick={() => setDraft(null)}>
            Cancel adjustment
          </button>
        </div>
      ) : review ? (
        <>
          <p>
            Current attendance: <strong>{labels[review.state.status]}</strong> · Revision{' '}
            {review.state.version}
          </p>
          {review.can_correct ? (
            <form key={review.state.version} onSubmit={prepare}>
              <label>
                Record type
                <select value={source} onChange={(e) => setSource(e.target.value)}>
                  <option value="correction">Correct a mistaken record</option>
                  <option value="paper">Enter attendance from backup roster</option>
                </select>
              </label>
              <p>
                Times use this device’s timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone}
                . Leave arrival blank only to correct a record to Not arrived; leave departure blank
                for Inside. Backup roster entry adds missing attendance recorded during an outage.
              </p>
              <label>
                Actual arrival
                <input
                  ref={arrivalInput}
                  name="arrival"
                  type="datetime-local"
                  step="1"
                  defaultValue={localTime(review.state.checked_in_at)}
                  required={source === 'paper'}
                />
              </label>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (arrivalInput.current) arrivalInput.current.value = '';
                }}
              >
                Clear arrival time
              </button>
              <label>
                Actual departure
                <input
                  ref={departureInput}
                  name="departure"
                  type="datetime-local"
                  step="1"
                  defaultValue={localTime(review.state.checked_out_at)}
                />
              </label>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (departureInput.current) departureInput.current.value = '';
                }}
              >
                Clear departure time
              </button>
              <p>
                Clearing a field only changes this form. Review and confirm the adjustment to save
                it.
              </p>
              {source === 'paper' && (
                <label>
                  Backup roster sheet / row reference
                  <input name="reference" required maxLength={100} placeholder="Sheet 2, row 14" />
                </label>
              )}
              <label>
                Reason or evidence reference
                <textarea name="reason" required maxLength={300} rows={3} />
              </label>
              <label>
                <input type="checkbox" required /> I verified the attendee, times and source record.
                This repairs history or enters attendance from a backup roster; it does not grant
                re-entry.
              </label>
              <button disabled={busy || storageError}>Review adjustment</button>
            </form>
          ) : (
            <p>
              Your account is not an event lead for this event.{' '}
              {leadNames?.length
                ? `Ask ${leadNames.join(' or ')} to make the change, or ask a manager to make you a lead on the Team tab.`
                : 'Ask a manager to make you a lead on the Team tab.'}
            </p>
          )}
          <h3>Adjustment history</h3>
          <ul className="roster-list">
            {review.adjustments.map((a) => (
              <li key={a.id}>
                <strong>
                  {a.source === 'paper' ? 'Backup roster entry' : 'Correction'} · {a.reference}
                </strong>
                <span>
                  Recorded {display(a.recorded_at)} · Organizer {a.actor_user_id}
                </span>
                <span>
                  {labels[a.before_state.status]} → {labels[a.after_state.status]} · Arrival{' '}
                  {display(a.after_state.checked_in_at)} · Departure{' '}
                  {display(a.after_state.checked_out_at)}
                </span>
                <span>{a.reason}</span>
              </li>
            ))}
          </ul>
          {!review.adjustments.length && <p>No adjustments recorded.</p>}
        </>
      ) : (
        <p>Attendance review unavailable.</p>
      )}
      {!marker && !draft && (
        <button
          className="text-button"
          disabled={busy}
          onClick={() => {
            setStorageError(false);
            void load();
          }}
        >
          Reload attendance review
        </button>
      )}
    </section>
  );
}

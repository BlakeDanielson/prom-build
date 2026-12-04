'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { admissionLabel, type AdmissionStatus } from '@/lib/live/admission';

type Review = {
  status: AdmissionStatus;
  version: number;
  history: {
    status: AdmissionStatus;
    note: string;
    version: number;
    actor_user_id: string;
    recorded_at: string;
  }[];
};
type Attempt = { status: AdmissionStatus; note: string; version: number; request: string };
export default function AdmissionReview({
  db,
  eventId,
  attendeeId,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  attendeeId: string;
  onLockChange: (locked: boolean) => void;
}) {
  const [review, setReview] = useState<Review | null>(null),
    [status, setStatus] = useState<AdmissionStatus>('pending'),
    [note, setNote] = useState('');
  const [attested, setAttested] = useState(false),
    [pending, setPending] = useState<Attempt | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [editing, setEditing] = useState(false);
  const alive = useRef(true),
    working = useRef(false),
    revision = useRef(0),
    loadedVersion = useRef<number | null>(null);
  const load = useCallback(async () => {
    const request = ++revision.current;
    try {
      const { data, error } = await db.rpc('admission_review', {
        p_event: eventId,
        p_attendee: attendeeId,
      });
      if (!alive.current || request !== revision.current) return;
      if (
        error ||
        !data ||
        !Number.isInteger(data.version) ||
        !Array.isArray(data.history) ||
        !(data.status in admissionLabel)
      ) {
        setReview(null);
        setNotice(
          'Admission review unavailable. Refresh or ask your administrator to check access and setup.',
        );
        return;
      }
      if (loadedVersion.current !== data.version) {
        if (loadedVersion.current !== null && !working.current)
          setNotice('Admission review changed. Read the latest decision before submitting.');
        setStatus(data.status);
        setNote('');
        setAttested(false);
        loadedVersion.current = data.version;
      }
      setReview(data);
    } catch {
      if (alive.current && request === revision.current) {
        setReview(null);
        setNotice('Could not refresh admission review. Check your connection.');
      }
    }
  }, [db, eventId, attendeeId]);
  useEffect(() => {
    alive.current = true;
    void load();
    const timer = setInterval(() => {
      if (!working.current) void load();
    }, 10000);
    return () => {
      alive.current = false;
      revision.current++;
      clearInterval(timer);
    };
  }, [load]);
  useEffect(() => {
    onLockChange(busy || !!pending);
    return () => onLockChange(false);
  }, [busy, pending, onLockChange]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (pending) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);
  async function save(attempt: Attempt) {
    if (working.current) return;
    if (!navigator.onLine) {
      setNotice('Offline. No new review was sent. Reconnect before saving.');
      return;
    }
    working.current = true;
    revision.current++;
    setBusy(true);
    setPending(attempt);
    setNotice('Saving admission review…');
    try {
      const { error } = await db.rpc('set_admission_review', {
        p_event: eventId,
        p_attendee: attendeeId,
        p_status: attempt.status,
        p_note: attempt.note,
        p_expected_version: attempt.version,
        p_request: attempt.request,
      });
      if (!alive.current) return;
      if (error) {
        if (['42501', '40001', '22023', '23505', 'PGRST202', '42883'].includes(error.code)) {
          setPending(null);
          setAttested(false);
          setNotice(
            error.code === '40001'
              ? 'Another organizer changed this review. Refresh, review their decision, and submit again.'
              : 'Review was rejected. Check access, setup and the review fields.',
          );
        } else {
          setReview(null);
          setNotice('Save not confirmed. Retry the same review to check its result safely.');
        }
      } else {
        setPending(null);
        setNote('');
        setAttested(false);
        setEditing(false);
        setNotice('Admission review saved.');
      }
      await load();
    } catch {
      if (alive.current) {
        setReview(null);
        setNotice('Save not confirmed. Reconnect and retry the same review.');
      }
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !review ||
      pending ||
      working.current ||
      !note.trim() ||
      (status === 'cleared' && !attested)
    )
      return;
    void save({ status, note: note.trim(), version: review.version, request: crypto.randomUUID() });
  }
  return (
    <section className="organizer-space-card admission-review" aria-label="Admission readiness">
      <h2>Admission readiness</h2>
      <p>Review the attendee’s required permissions before clearing admission.</p>
      <p>
        <strong>Current status: {review ? admissionLabel[review.status] : 'Unavailable'}</strong>
      </p>
      {notice && <p role="status">{notice}</p>}
      {pending ? (
        <div>
          <p>Resolve this unconfirmed review before leaving the attendee.</p>
          <button disabled={busy} onClick={() => void save(pending)}>
            Retry admission review
          </button>
        </div>
      ) : (
        review &&
        (editing ? (
          <form onSubmit={submit}>
            <label>
              Admission decision
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as AdmissionStatus);
                  setAttested(false);
                }}
              >
                <option value="pending">Needs review</option>
                <option value="cleared">Cleared</option>
                <option value="hold">On hold</option>
              </select>
            </label>
            <label>
              Review reason or external reference
              <textarea
                required
                maxLength={300}
                rows={2}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <p className="scanner-help">
              Visible only to organizers. Use a short reference; do not paste medical information,
              payment details or agreement text.
            </p>
            {status === 'cleared' && (
              <label className="admission-attestation">
                <input
                  type="checkbox"
                  checked={attested}
                  onChange={(event) => setAttested(event.target.checked)}
                />
                I have verified this attendee’s required permissions through our event’s process.
              </label>
            )}
            <button disabled={busy || !note.trim() || (status === 'cleared' && !attested)}>
              Save admission review
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setEditing(false);
                setNote('');
                setAttested(false);
              }}
            >
              Cancel review
            </button>
          </form>
        ) : (
          <button
            onClick={() => {
              setStatus(review.status);
              setEditing(true);
              setNotice('');
            }}
          >
            Review admission
          </button>
        ))
      )}
      <button
        className="text-button"
        disabled={busy || !!pending}
        onClick={() => {
          setNotice('');
          void load();
        }}
      >
        Refresh admission review
      </button>
      <details>
        <summary>Review history{review ? ` (${review.history.length})` : ''}</summary>
        {review ? (
          review.history.length ? (
            <ol className="roster-list">
              {review.history.map((entry) => (
                <li key={entry.version}>
                  <strong>{admissionLabel[entry.status]}</strong>
                  <span>{entry.note}</span>
                  <span>
                    {new Date(entry.recorded_at).toLocaleString()} · Review {entry.version}
                  </span>
                  <span className="review-actor">Organizer ID: {entry.actor_user_id}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p>No review recorded. Check-in is blocked until an organizer clears this attendee.</p>
          )
        ) : (
          <p>History unavailable.</p>
        )}
      </details>
      <p className="live-note">
        This records your external review, not a signature or payment. Door staff see status only.
        Checkout remains available.
      </p>
    </section>
  );
}

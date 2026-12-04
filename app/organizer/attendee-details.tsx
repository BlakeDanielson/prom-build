'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Person = { id: string; external_id: string; name: string };
type Change = {
  version: number;
  previous_name: string;
  previous_external_id: string;
  name: string;
  external_id: string;
  reason: string | null;
  recorded_at: string;
};
type Attempt = {
  name: string;
  externalId: string;
  reason: string;
  version: number;
  request: string;
};

export default function AttendeeDetails({
  db,
  eventId,
  person,
  onSaved,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  person: Person;
  onSaved: (person: Person) => void;
  onLockChange: (locked: boolean) => void;
}) {
  const [changes, setChanges] = useState<Change[] | null>(null),
    [editing, setEditing] = useState(false),
    [name, setName] = useState(person.name),
    [externalId, setExternalId] = useState(person.external_id),
    [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Attempt | null>(null),
    [notice, setNotice] = useState('');
  const alive = useRef(true),
    working = useRef(false);
  const version = changes?.[0]?.version ?? 0;

  /** Reads the change history and the current saved details together. */
  const load = useCallback(async () => {
    const [history, current] = await Promise.all([
      db
        .from('attendee_changes')
        .select('version,previous_name,previous_external_id,name,external_id,reason,recorded_at')
        .eq('attendee_id', person.id)
        .order('version', { ascending: false }),
      db.from('attendees').select('id,name,external_id').eq('id', person.id),
    ]);
    const saved = (current.data as Person[] | null)?.find((row) => row.id === person.id);
    if (history.error || current.error || !saved) throw new Error('unavailable');
    return { history: history.data as Change[], current: saved };
  }, [db, person.id]);

  useEffect(() => {
    alive.current = true;
    load()
      .then(({ history, current }) => {
        if (!alive.current) return;
        setChanges(history);
        if (current.name !== person.name || current.external_id !== person.external_id)
          onSaved(current);
      })
      .catch(() => {
        if (alive.current) setNotice('Edit history unavailable. Refresh before editing.');
      });
    return () => {
      alive.current = false;
    };
    // Load once per attendee; later updates come from this component's own saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  useEffect(() => onLockChange(busy || !!pending), [busy, pending, onLockChange]);
  useEffect(() => () => onLockChange(false), [onLockChange]);

  function startEditing() {
    setName(person.name);
    setExternalId(person.external_id);
    setReason('');
    setNotice('');
    setEditing(true);
  }

  async function save(attempt: Attempt) {
    if (working.current) return;
    if (!navigator.onLine) {
      setNotice('Offline. Reconnect before saving changes.');
      return;
    }
    working.current = true;
    setBusy(true);
    setPending(null);
    setNotice('Saving changes…');
    try {
      const { data, error } = await db.rpc('edit_attendee', {
        p_event: eventId,
        p_attendee: person.id,
        p_name: attempt.name,
        p_external_id: attempt.externalId,
        p_expected_version: attempt.version,
        p_request: attempt.request,
        p_reason: attempt.reason || null,
      });
      if (!alive.current) return;
      if (error) {
        if (error.code === '40001') {
          // Keep the organizer's draft, but show what is saved now before they decide.
          const { history, current } = await load();
          if (!alive.current) return;
          setChanges(history);
          onSaved(current);
          setNotice(
            `Someone else changed this attendee to "${current.name}" (${current.external_id}). Your edits are still in the form. Review them and save again.`,
          );
        } else if (error.code === '23505')
          setNotice('Another attendee already uses this roster ID. Choose a different one.');
        else if (error.code === '22023')
          setNotice(
            'Use a name of up to 120 characters, a roster ID of up to 80 characters and a short note.',
          );
        else if (error.code === '42501')
          setNotice('You no longer have access to change this attendee.');
        else {
          setPending(attempt);
          setNotice('Save not confirmed.');
        }
        return;
      }
      if (data?.outcome === 'unchanged') {
        setEditing(false);
        setNotice('Nothing changed.');
        return;
      }
      const updated = { id: person.id, name: data.name, external_id: data.external_id };
      onSaved(updated);
      setEditing(false);
      setNotice('Changes saved. Scanners show them at their next refresh.');
      const { history } = await load().catch(() => ({ history: null }));
      if (alive.current && history) setChanges(history);
    } catch {
      if (alive.current) {
        setPending(attempt);
        setNotice('Save not confirmed.');
      }
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }

  /** Settles an unconfirmed save by looking for its request in the saved history. */
  async function check(attempt: Attempt) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const found = await db
        .from('attendee_changes')
        .select('version')
        .eq('event_id', eventId)
        .eq('request_id', attempt.request)
        .maybeSingle();
      const { history, current } = await load();
      if (found.error || !alive.current) throw new Error('unavailable');
      setChanges(history);
      onSaved(current);
      setPending(null);
      if (found.data) {
        setEditing(false);
        setNotice('Your change was saved.');
      } else
        // If the lost request arrives later, its old expected version makes it fail safely.
        setNotice('Your change was not saved. The form still has your edits; save again.');
    } catch {
      if (alive.current) setNotice('Still unable to check. Reconnect and try again.');
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    void save({
      name: name.trim(),
      externalId: externalId.trim(),
      reason: reason.trim(),
      version,
      request: crypto.randomUUID(),
    });
  }

  const idChanged = externalId.trim() !== person.external_id;
  return (
    <section className="organizer-space-card" aria-label="Attendee details">
      <h2>Attendee details</h2>
      {editing ? (
        <form onSubmit={submit}>
          <label>
            Name
            <input
              value={name}
              maxLength={120}
              required
              disabled={busy || !!pending}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Roster ID
            <input
              value={externalId}
              maxLength={80}
              required
              disabled={busy || !!pending}
              onChange={(e) => setExternalId(e.target.value)}
            />
          </label>
          {idChanged && (
            <p className="live-note">
              Roster imports match people by roster ID. Use the new ID in any CSV you import later,
              or this person will be added again.
            </p>
          )}
          <label>
            Note (optional)
            <input
              value={reason}
              maxLength={300}
              disabled={busy || !!pending}
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example: spelling corrected"
            />
          </label>
          {pending ? (
            <>
              <button type="button" disabled={busy} onClick={() => void save(pending)}>
                Retry this same change
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => void check(pending)}
              >
                Check whether it saved
              </button>
            </>
          ) : (
            <>
              <button type="submit" disabled={busy || changes === null}>
                Save changes
              </button>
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
          <p>
            {person.name} · Roster ID {person.external_id}
          </p>
          <button className="text-button" disabled={changes === null} onClick={startEditing}>
            Edit name or roster ID
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {!!changes?.length && (
        <details>
          <summary>Edit history ({changes.length})</summary>
          <ul>
            {changes.map((change) => (
              <li key={change.version}>
                {new Date(change.recorded_at).toLocaleString()}:{' '}
                {change.previous_name !== change.name &&
                  `name "${change.previous_name}" → "${change.name}"`}
                {change.previous_name !== change.name &&
                  change.previous_external_id !== change.external_id &&
                  '; '}
                {change.previous_external_id !== change.external_id &&
                  `roster ID ${change.previous_external_id} → ${change.external_id}`}
                {change.reason && ` (${change.reason})`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

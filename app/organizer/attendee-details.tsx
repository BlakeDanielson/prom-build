'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { attendeeEmail } from '@/lib/live/roster-import';

type Person = { id: string; external_id: string; name: string };
type Saved = Person & { email: string | null };
type Change = {
  version: number;
  previous_name: string;
  previous_external_id: string;
  name: string;
  external_id: string;
  previous_email: string | null;
  email: string | null;
  reason: string | null;
  recorded_at: string;
};
type Attempt = {
  name: string;
  externalId: string;
  email: string | null;
  reason: string;
  version: number;
  request: string;
};
const label = (p: Saved): Person => ({ id: p.id, name: p.name, external_id: p.external_id });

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
    // The contact email is organizer-only and stays in this card; it is never put in the roster.
    [savedEmail, setSavedEmail] = useState<string | null>(null),
    [email, setEmail] = useState(''),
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
        .select(
          'version,previous_name,previous_external_id,name,external_id,previous_email,email,reason,recorded_at',
        )
        .eq('attendee_id', person.id)
        .order('version', { ascending: false }),
      db.from('attendees').select('id,name,external_id,email').eq('id', person.id),
    ]);
    const saved = (current.data as Saved[] | null)?.find((row) => row.id === person.id);
    if (history.error || current.error || !saved) throw new Error('unavailable');
    return { history: history.data as Change[], current: saved };
  }, [db, person.id]);

  useEffect(() => {
    alive.current = true;
    load()
      .then(({ history, current }) => {
        if (!alive.current) return;
        setChanges(history);
        setSavedEmail(current.email);
        if (current.name !== person.name || current.external_id !== person.external_id)
          onSaved(label(current));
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
    setEmail(savedEmail ?? '');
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
        p_email: attempt.email,
        p_set_email: true,
      });
      if (!alive.current) return;
      if (error) {
        if (error.code === '40001') {
          // Keep the organizer's draft, but show what is saved now before they decide.
          const { history, current } = await load();
          if (!alive.current) return;
          setChanges(history);
          setSavedEmail(current.email);
          onSaved(label(current));
          setNotice(
            `Someone else changed this attendee to "${current.name}" (${current.external_id}${current.email ? `, ${current.email}` : ''}). Your edits are still in the form. Review them and save again.`,
          );
        } else if (error.code === '23505')
          setNotice('Another attendee already uses this roster ID. Choose a different one.');
        else if (error.code === '22023')
          setNotice(
            'Use a name of up to 120 characters, a roster ID of up to 80 characters, one email address (or none) and a short note.',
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
      onSaved({ id: person.id, name: data.name, external_id: data.external_id });
      setSavedEmail(data.email ?? null);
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
      setSavedEmail(current.email);
      onSaved(label(current));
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
    let normalized: string | null;
    try {
      normalized = attendeeEmail(email);
    } catch (error) {
      setNotice((error as Error).message);
      return;
    }
    void save({
      name: name.trim(),
      externalId: externalId.trim(),
      email: normalized,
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
          <label>
            Contact email (optional)
            <input
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              maxLength={254}
              autoComplete="off"
              disabled={busy || !!pending}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <p className="live-note">
            Only organizers see this email. It is an address you entered, not a verified guardian
            contact, and saving it does not send anything.
          </p>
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
          {changes !== null && <p>Contact email (organizers only): {savedEmail ?? 'none saved'}</p>}
          <button className="text-button" disabled={changes === null} onClick={startEditing}>
            Edit name, roster ID or email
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
                {(change.previous_name !== change.name ||
                  change.previous_external_id !== change.external_id) &&
                  change.previous_email !== change.email &&
                  '; '}
                {change.previous_email !== change.email &&
                  `email ${change.previous_email ?? '(none)'} → ${change.email ?? '(none)'}`}
                {change.reason && ` (${change.reason})`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

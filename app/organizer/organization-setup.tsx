'use client';
import { FormEvent, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export type CreatedOrganization = { id: string; name: string };
type Attempt = { name: string; request: string };

/**
 * Creates a school or group with the signed-in organizer as its manager. A lost response can only
 * be retried with the same request, which returns the organization already made.
 */
export default function OrganizationSetup({
  db,
  email,
  first,
  onCreated,
  onLockChange,
}: {
  db: SupabaseClient;
  email?: string;
  first: boolean;
  onCreated: (organization: CreatedOrganization) => void;
  onLockChange: (locked: boolean) => void;
}) {
  const [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Attempt | null>(null),
    [message, setMessage] = useState('');
  useEffect(() => onLockChange(busy || !!pending), [busy, pending, onLockChange]);
  useEffect(() => () => onLockChange(false), [onLockChange]);

  async function save(attempt: Attempt) {
    if (busy) return;
    if (!navigator.onLine) {
      setMessage('Offline. Reconnect before creating your organization.');
      return;
    }
    setBusy(true);
    setPending(null);
    setMessage('');
    try {
      const { data, error } = await db.rpc('create_organization', {
        p_name: attempt.name,
        p_request: attempt.request,
      });
      if (error) {
        if (error.code === '42501')
          setMessage('Confirm your email address first, then sign in again.');
        else if (error.code === '23514')
          setMessage(
            'You have already created 3 organizations. Contact the Schoolstub team if you need another.',
          );
        else if (error.code === '22023') setMessage('Give a name of 1–120 characters.');
        else {
          setPending(attempt);
          setMessage('Not confirmed. Retry creating it, or reload to see whether it was saved.');
        }
        return;
      }
      setName('');
      onCreated(data.organization as CreatedOrganization);
    } catch {
      setPending(attempt);
      setMessage('Not confirmed. Retry creating it, or reload to see whether it was saved.');
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    void save({ name: clean, request: crypto.randomUUID() });
  }

  return (
    <section className="organizer-space-card" aria-label="Set up your school or group">
      <h2>{first ? 'Set up your school or group' : 'Add another school or group'}</h2>
      {first && (
        <p>
          Name the school, booster club or committee running the event. You can invite co-organizers
          once it is set up.
        </p>
      )}
      <form onSubmit={submit}>
        <label>
          School or group name
          <input
            value={pending ? pending.name : name}
            maxLength={120}
            required
            disabled={busy || !!pending}
            onChange={(e) => setName(e.target.value)}
            placeholder="For example: Lincoln High After-Prom Committee"
          />
        </label>
        {pending ? (
          <button type="button" disabled={busy} onClick={() => void save(pending)}>
            Retry creating {pending.name}
          </button>
        ) : (
          <button disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create organization'}
          </button>
        )}
      </form>
      {message && <p role="status">{message}</p>}
      {first && email && (
        <p className="scanner-help">
          Joining a team that already uses Schoolstub? Ask them to invite {email} instead.
        </p>
      )}
    </section>
  );
}

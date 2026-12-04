'use client';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { appLinkOrigin } from '@/lib/live/links';
type Pass = { id: string; label: string; expires_at: string; revoked_at: string | null };
export default function VolunteerAccess({ db, eventId }: { db: SupabaseClient; eventId: string }) {
  const [passes, setPasses] = useState<Pass[]>([]),
    [link, setLink] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db
      .from('volunteer_passes')
      .select('id,label,expires_at,revoked_at')
      .eq('event_id', eventId)
      .order('created_at', { ascending: false });
    if (error) {
      setPasses([]);
      setNotice('Could not load volunteer access.');
    } else setPasses(data ?? []);
  }, [db, eventId]);
  useEffect(() => {
    void load();
  }, [load]);
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      values = new FormData(form);
    setBusy(true);
    setLink('');
    setNotice('');
    try {
      const { data, error } = await db.rpc('create_volunteer_pass', {
        p_event: eventId,
        p_label: String(values.get('label')).trim(),
        p_hours: Number(values.get('hours')),
      });
      if (error) {
        setNotice(
          'Could not confirm the new link. Refresh the list before retrying; revoke any unused pass.',
        );
        return;
      }
      setLink(`${appLinkOrigin(window.location.origin)}/door?event=${eventId}#pass=${data.token}`);
      form.reset();
      setNotice('Link created. Copy it now; it cannot be retrieved later.');
      await load();
    } catch {
      setNotice(
        'Connection interrupted. Refresh the list and revoke any unused pass before retrying.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    setBusy(true);
    setNotice('');
    try {
      const { error } = await db.rpc('revoke_volunteer_pass', { p_pass: id });
      if (error) setNotice('Revocation not confirmed. Retry before assuming access has ended.');
      else {
        setLink('');
        setNotice('Access revoked. Future door requests using this pass will be denied.');
        await load();
      }
    } catch {
      setNotice('Revocation not confirmed. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Volunteer access">
      <h3>Volunteer access</h3>
      <p>
        Create one private link per volunteer. Anyone holding it can view this event’s roster and
        record attendance until it expires or you revoke it. They cannot edit the roster or manage
        events. Share privately; do not post publicly.
      </p>
      <form onSubmit={create}>
        <label>
          Volunteer or device name
          <input name="label" required maxLength={80} />
        </label>
        <label>
          Access duration
          <select name="hours" defaultValue="12">
            <option value="1">1 hour</option>
            <option value="12">12 hours</option>
            <option value="24">24 hours</option>
          </select>
        </label>
        <button disabled={busy}>Create volunteer link</button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {link && (
        <label>
          Private volunteer link
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
          <span>Copy this link and send it privately to the named volunteer.</span>
        </label>
      )}
      <button disabled={busy} onClick={() => void load()}>
        Refresh volunteer access
      </button>
      <ul className="roster-list">
        {passes.map((pass) => (
          <li key={pass.id}>
            <strong>{pass.label}</strong>
            <span>
              {pass.revoked_at
                ? 'Revoked'
                : new Date(pass.expires_at).getTime() < Date.now()
                  ? 'Expired'
                  : `Expires ${new Date(pass.expires_at).toLocaleString()}`}
            </span>
            {!pass.revoked_at && new Date(pass.expires_at).getTime() > Date.now() && (
              <button disabled={busy} onClick={() => void revoke(pass.id)}>
                Revoke {pass.label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

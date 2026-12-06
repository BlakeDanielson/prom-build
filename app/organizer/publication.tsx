'use client';
import { useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
type Site = { id: string; name: string };
type Publication = {
  site_id: string;
  slug: string;
  title: string;
  description: string;
  artwork_url: string | null;
  status: string;
  version: number;
};
export default function PublicationEditor({
  db,
  eventId,
  organizationId,
  eventName,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  organizationId: string;
  eventName: string;
  onLockChange: (locked: boolean) => void;
}) {
  const [domains, setDomains] = useState<{ site_id: string; hostname: string }[]>([]);
  const [sites, setSites] = useState<Site[]>([]),
    [saved, setSaved] = useState<Publication | null>(null),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [revision, setRevision] = useState(0),
    [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    let alive = true;
    setReady(false);
    Promise.all([
      db.from('public_sites').select('id,name').eq('organization_id', organizationId),
      db.from('public_events').select('*').eq('event_id', eventId).maybeSingle(),
      db
        .from('public_domains')
        .select('site_id,hostname')
        .eq('is_primary', true)
        .eq('active', true),
    ])
      .then(([s, p, d]) => {
        if (!alive) return;
        if (s.error || p.error || d.error) {
          setNotice('Public page settings could not be loaded.');
          return;
        }
        setDomains(d.data ?? []);
        setSites(s.data ?? []);
        setSaved(p.data);
        setReady(true);
        setUncertain(false);
        onLockChange(false);
      })
      .catch(() => {
        if (alive) setNotice('Public page settings could not be loaded.');
      });
    return () => {
      alive = false;
    };
  }, [db, eventId, organizationId, revision, onLockChange]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !ready || uncertain) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    onLockChange(true);
    setNotice('');
    try {
      const { data, error } = await db.rpc('save_public_event', {
        p_event: eventId,
        p_site: String(f.get('site')),
        p_slug: String(f.get('slug')).trim(),
        p_title: String(f.get('title')).trim(),
        p_description: String(f.get('description')).trim(),
        p_artwork: String(f.get('artwork')).trim(),
        p_status: String(f.get('status')),
        p_version: saved?.version ?? 0,
      });
      if (error) throw error;
      setSaved(data);
      setNotice('Public page saved.');
      onLockChange(false);
    } catch {
      setUncertain(true);
      setNotice(
        'Save was not confirmed. Reload saved settings to check the result before another change. The address may already be reserved or your access may have changed.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="organizer-space-card">
      <h2>Public event page</h2>
      <p>
        Share approved event information on your school or group’s address. This does not sell
        tickets or publish your roster.
      </p>
      {saved && domains.find((d) => d.site_id === saved.site_id) && (
        <p>
          Public address:{' '}
          {['published', 'sold_out', 'cancelled'].includes(saved.status) ? (
            <a
              href={`https://${domains.find((d) => d.site_id === saved.site_id)!.hostname}/${saved.slug}`}
              target="_blank"
              rel="noreferrer"
            >
              View public event ↗
            </a>
          ) : (
            <span>Not published</span>
          )}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!ready ? (
        <p>Loading public page settings…</p>
      ) : !sites.length ? (
        <p>
          A Schoolstub administrator must approve your school or group’s branding and address before
          you can publish.
        </p>
      ) : (
        <form key={`${eventId}-${saved?.version ?? 0}-${revision}`} onSubmit={save}>
          <label>
            School or group
            <select
              name="site"
              defaultValue={saved?.site_id ?? sites[0].id}
              disabled={busy || uncertain || !!saved}
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {saved && <input type="hidden" name="site" value={saved.site_id} />}
          </label>
          <label>
            Event address
            <input
              name="slug"
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              maxLength={80}
              defaultValue={saved?.slug ?? ''}
              placeholder="spring-concert-2027"
              required
              disabled={busy || uncertain}
            />
          </label>
          <p className="live-note">
            Use lowercase words separated by hyphens. Previous addresses continue to point to this
            event and cannot be reused.
          </p>
          <label>
            Public title
            <input
              name="title"
              maxLength={120}
              defaultValue={saved?.title ?? eventName}
              required
              disabled={busy || uncertain}
            />
          </label>
          <label>
            Event description
            <textarea
              name="description"
              maxLength={5000}
              rows={5}
              defaultValue={saved?.description ?? ''}
              disabled={busy || uncertain}
            />
          </label>
          <label>
            Approved artwork URL (optional)
            <input
              name="artwork"
              type="url"
              pattern="https://.*"
              defaultValue={saved?.artwork_url ?? ''}
              disabled={busy || uncertain}
            />
          </label>
          <label>
            Visibility
            <select
              name="status"
              defaultValue={saved?.status ?? 'draft'}
              disabled={busy || uncertain}
            >
              <option value="draft">Draft — private</option>
              <option value="published">Published — event information</option>
              <option value="sold_out">Published — sold out</option>
              <option value="cancelled">Published — cancelled</option>
              <option value="archived">Archived — private</option>
            </select>
          </label>
          <p>
            Publishing makes the title, description, artwork, saved event date and venue public.
            Confirm you have permission to publish this information. Sold out is your recorded
            status, not live inventory.
          </p>
          <button disabled={busy || uncertain}>{busy ? 'Saving…' : 'Save public page'}</button>
        </form>
      )}
      {(!ready || uncertain) && (
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() => setRevision((v) => v + 1)}
        >
          Reload saved settings
        </button>
      )}
    </section>
  );
}

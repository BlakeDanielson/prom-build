'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { workspaceClient } from '@/lib/live/client';
import { validateEvent } from '@/lib/live/validation';
import { parseRosterCsv, previewRosterImport, type RosterEntry } from '@/lib/live/roster-import';
import DoorPanel from './door-panel';
import Tickets from './tickets';
import AttendanceHistory from './attendance-history';
import VolunteerAccess from './volunteer-access';
import './workspace.css';

type Organization = { id: string; name: string };
type Event = { id: string; organization_id: string; name: string; venue: string; event_date: string; capacity: number };
type Person = { id: string; external_id: string; name: string };
export default function Workspace() {
  const [db] = useState(workspaceClient);
  const [user, setUser] = useState<User | null>(null);
  const identity = useRef<string | null>(null);
  const [loadedUser, setLoadedUser] = useState<string | null>(null);
  const [loadedEvent, setLoadedEvent] = useState<string | null>(null);
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<RosterEntry[] | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [active, setActive] = useState<Event | null>(null);
  const [roster, setRoster] = useState<Person[]>([]);

  useEffect(() => {
    if (!db) return;
    let alive = true;
    db.auth.getUser().then(({data}) => { if (alive) { setUser(data.user); setReady(true); } }).catch(() => { if (alive) { setReady(true); setNotice('Could not verify your sign-in. Please try again.'); } });
    const {data} = db.auth.onAuthStateChange((_event, session) => {
      if (!alive) return;
      setUser(session?.user ?? null);
      if (identity.current !== (session?.user.id ?? null)) {
        identity.current = session?.user.id ?? null;
        setActive(null); setRoster([]); setEvents([]); setOrganizations([]); setLoadedUser(null);
      }
      setReady(true);
    });
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, [db]);

  useEffect(() => {
    if (!db || !user) return;
    let alive = true;
    Promise.all([db.from('organizations').select('id,name'), db.from('events').select('*').order('event_date')]).then(([orgs, saved]) => {
      if (!alive) return;
      if (orgs.error || saved.error) { setNotice('Could not load your workspace. Check your connection and try signing in again.'); return; }
      setOrganizations(orgs.data ?? []); setEvents(saved.data ?? []); setLoadedUser(user.id);
    });
    return () => { alive = false; };
  }, [db, user?.id]);

  useEffect(() => {
    setRoster([]); setLoadedEvent(null); setCsv(''); setPreview(null);
    if (!db || !active) return;
    let alive = true;
    db.from('attendees').select('id,external_id,name').eq('event_id', active.id).order('name').then(({data,error}) => {
      if (!alive) return;
      if (error) setNotice('Roster unavailable. Check your connection or ask your organizer to confirm access.');
      else { setRoster(data ?? []); setLoadedEvent(active.id); }
    });
    return () => { alive = false; };
  }, [db, active]);

  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!db || busy) return;
    const form = new FormData(e.currentTarget); setBusy(true); setNotice('');
    try {
      const {error} = await db.auth.signInWithPassword({email: String(form.get('email')).trim(), password: String(form.get('password'))});
      if (error) setNotice('Sign-in failed. Check your email and password, or contact your organizer.');
    } catch { setNotice('Unable to connect. Please try again.'); } finally { setBusy(false); }
  }
  async function savePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!db || !user || busy) return;
    const element = e.currentTarget, form = new FormData(element);
    const password = String(form.get('newPassword'));
    if (password.length < 12 || password !== form.get('confirmPassword')) {
      setNotice('Use at least 12 characters and enter the same password twice.'); return;
    }
    setBusy(true); setNotice('');
    try {
      const {error} = await db.auth.updateUser({password});
      if (error) setNotice('Password could not be saved. Try a stronger password or request a fresh invitation.');
      else { element.reset(); setNotice('Password saved. You can use your email and password to sign in next time.'); }
    } catch { setNotice('Connection interrupted. Please try again.'); } finally { setBusy(false); }
  }
  async function createEvent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!db || busy) return;
    const element = e.currentTarget, form = new FormData(element);
    const input = {name: String(form.get('name')).trim(), venue: String(form.get('venue')).trim(), event_date: String(form.get('date')), capacity: Number(form.get('capacity'))};
    const error = validateEvent(input); if (error) { setNotice(error); return; }
    setBusy(true); setNotice('');
    try {
      const result = await db.from('events').insert({...input, organization_id: String(form.get('organization'))}).select().single();
      if (result.error) { setNotice('Event was not saved. Check your access and connection before trying again.'); return; }
      setEvents(previous => [...previous,result.data]); setActive(result.data); element.reset(); setNotice('Event saved.');
    } catch { setNotice('Connection interrupted. Reload to check whether the event saved before retrying.'); } finally { setBusy(false); }
  }
  async function addAttendee(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!db || !active || busy) return;
    const element = e.currentTarget, form = new FormData(element);
    const name = String(form.get('name')).trim(), external_id = String(form.get('external_id')).trim();
    if (!name || name.length > 120 || !external_id || external_id.length > 80) { setNotice('Enter a name and organizer roster ID within the field limits.'); return; }
    setBusy(true); setNotice('');
    try {
      const {data,error} = await db.from('attendees').insert({event_id: active.id, name, external_id}).select('id,name,external_id').single();
      if (error) { setNotice(error.code === '23505' ? 'That roster ID is already saved for this event.' : 'Attendee was not saved. Check capacity, access and connection.'); return; }
      setRoster(previous => [...previous,data]); element.reset(); setNotice('Attendee saved. This does not record an agreement or grant admission.');
    } catch { setNotice('Connection interrupted. Reload and check this roster ID before retrying.'); } finally { setBusy(false); }
  }
  function reviewCsv() {
    setNotice(''); setPreview(null);
    try {
      const entries = parseRosterCsv(csv);
      previewRosterImport(entries, roster, active!.capacity);
      setPreview(entries);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not read the CSV.'); }
  }
  async function importCsv() {
    if (!db || !active || !preview || busy || loadedEvent !== active.id) return;
    setBusy(true); setNotice('');
    try {
      // Recheck the current roster; the database also locks capacity and rejects collisions atomically.
      const current = await db.from('attendees').select('id,name,external_id').eq('event_id', active.id).order('name');
      if (current.error) throw new Error('Could not refresh the roster. Nothing was imported.');
      setRoster(current.data);
      const plan = previewRosterImport(preview, current.data, active.capacity);
      if (!plan.additions.length) { setNotice('All these attendees are already saved. Nothing was changed.'); setPreview(null); return; }
      const result = await db.from('attendees').insert(plan.additions.map(person => ({...person, event_id: active.id}))).select('id,name,external_id');
      if (result.error) throw new Error('Import was not confirmed. Refresh and preview again to check capacity, duplicate IDs and access.');
      setRoster([...current.data, ...result.data]); setPreview(null); setCsv('');
      setNotice(`${result.data.length} attendees imported. ${plan.skipped} already saved attendees skipped.`);
    } catch (error) {
      setPreview(null);
      setNotice(error instanceof Error ? error.message : 'Connection interrupted. Refresh and preview again before retrying.');
    } finally { setBusy(false); }
  }
  async function signOut() {
    if (!db) return;
    const {error} = await db.auth.signOut();
    if (error) { setNotice('Sign-out failed. Please try again before leaving this device.'); return; }
    setUser(null); setActive(null); setRoster([]); setEvents([]); setOrganizations([]); setNotice('Signed out.');
  }

  return <main className="organizer-space">
    <header className="organizer-space-header"><a href="/">☾ Nightlight</a><span>Organizer workspace</span>{user && <button disabled={busy} onClick={signOut}>Sign out</button>}</header>
    <section className="organizer-space-intro"><p className="organizer-space-eyebrow">A calmer event starts here</p><h1>{user ? 'Your events, together.' : 'Welcome, organizers.'}</h1><p>Prepare your event and keep your roster in one place.</p></section>
    <p className="organizer-space-banner">Early access · Live roster and attendance storage. Agreements and parent notifications are not enabled. Use fictional attendees until your pilot is approved.</p>
    {user && <details className="organizer-space-card"><summary>Set or change your password</summary><p>First time here? Set a password so you can return to this workspace.</p><form onSubmit={savePassword}><label>New password<input name="newPassword" type="password" autoComplete="new-password" minLength={12} required /></label><label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required /></label><button disabled={busy}>Save password</button></form></details>}
    {notice && <p role="status" className="organizer-space-notice">{notice}</p>}
    {!db ? <section className="organizer-space-card"><h2>Workspace setup is in progress</h2><p>Organizer sign-in will be available once the secure database is connected.</p><a href="/">Explore the interactive demo →</a></section>
    : !ready ? <p role="status">Checking your sign-in…</p>
    : !user ? <section className="organizer-space-card"><h2>Sign in to your workspace</h2><p>Access is by invitation. Contact your event organizer if you need an account or password reset.</p><form onSubmit={signIn}><label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label><button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form></section>
    : loadedUser !== user.id ? <p role="status">Loading your workspace… If this persists, reload to retry.</p>
    : <div className="organizer-space-columns"><section className="organizer-space-card"><h2>Saved events</h2>{!events.length && <p>No events yet. Create your first event below.</p>}<div className="event-list">{events.map(event => <button disabled={busy} key={event.id} aria-pressed={active?.id === event.id} onClick={() => {setActive(event); setNotice('');}}><strong>{event.name}</strong><span>{event.event_date} · {event.venue}</span></button>)}</div>
      {organizations.length ? <><h2>Create an event</h2><form onSubmit={createEvent}><label>Organization<select name="organization">{organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label><label>Event name<input name="name" maxLength={120} required /></label><label>Venue<input name="venue" maxLength={200} required /></label><label>Event date<input name="date" type="date" required /></label><label>Attendee limit<input name="capacity" type="number" min={1} max={200} defaultValue={200} required /></label><button disabled={busy}>Save event</button></form></> : <p>Your account has no organization access. Ask your organizer to add you; signing in alone does not grant access to events.</p>}
    </section><section className="organizer-space-card">{active ? <><p className="organizer-space-eyebrow">{active.event_date} · {active.venue}</p><h2>{active.name}</h2><p>{loadedEvent !== active.id ? 'Loading roster…' : roster.length} of {active.capacity} attendees saved</p><h3>Add an attendee</h3><form onSubmit={addAttendee}><label>Organizer roster ID<input name="external_id" maxLength={80} required /></label><label>Attendee name<input name="name" maxLength={120} required /></label><button disabled={busy || loadedEvent !== active.id}>Save attendee</button></form><h3>Import a roster</h3><p>Paste CSV exported from a spreadsheet with exactly two headers: <code>external_id,name</code>. Existing matching records are skipped; conflicting IDs must be corrected.</p><label>Roster CSV<textarea rows={6} maxLength={100000} disabled={busy} value={csv} onChange={e => {setCsv(e.target.value); setPreview(null);}} placeholder={'external_id,name\nTEST-002,Fictional Attendee Two'} /></label><button disabled={busy || loadedEvent !== active.id || !csv.trim()} onClick={reviewCsv}>Preview import</button>
      {preview && <section aria-label="Import preview"><h4>Review {preview.length} records</h4><p>Already saved matching records will be skipped. No existing names will change.</p><ul className="roster-list">{preview.map(person => <li key={person.external_id}><strong>{person.name}</strong><span>{person.external_id} · {roster.some(saved => saved.external_id === person.external_id) ? 'Already saved' : 'New attendee'}</span></li>)}</ul><button disabled={busy} onClick={importCsv}>{busy ? 'Importing…' : 'Confirm roster import'}</button></section>}
      <Tickets key={`tickets-${active.id}`} db={db} eventId={active.id} eventName={active.name} roster={roster}/><VolunteerAccess key={`access-${active.id}`} db={db} eventId={active.id}/><DoorPanel key={`door-${active.id}`} db={db} eventId={active.id}/><AttendanceHistory key={`history-${active.id}`} db={db} eventId={active.id} roster={roster}/><h3>Roster</h3>{roster.length ? <ul className="roster-list">{roster.map(person => <li key={person.id}><strong>{person.name}</strong><span>{person.external_id}</span></li>)}</ul> : <p>{loadedEvent !== active.id ? 'Loading saved attendees…' : 'No attendees saved yet.'}</p>}</> : <><h2>Make room for a great night.</h2><p>Select an event to prepare its roster. Saved records will still be here when you return.</p></>}</section></div>}
  </main>;
}

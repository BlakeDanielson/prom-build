'use client';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { workspaceClient } from '@/lib/live/client';
import { validateEvent } from '@/lib/live/validation';
import { parseRosterCsv, previewRosterImport, type RosterEntry } from '@/lib/live/roster-import';
import SchoolstubMark from '../schoolstub-mark';
import EventOverview from './event-overview';
import PublicationEditor from './publication';
import { staffContext } from '@/lib/public/routing';
import { ArrowLeft, ScanLine, LayoutDashboard, Users, Activity, Settings } from 'lucide-react';
import DoorPanel from './door-panel';
import Tickets from './tickets';
import TicketBatch from './ticket-batch';
import AdmissionReview from './admission-review';
import AttendeeDetails from './attendee-details';
import AttendeeWithdrawal from './attendee-withdrawal';
import AttendanceReconciliation from './attendance-reconciliation';
import AttendanceHistory from './attendance-history';
import AttendanceExport from './attendance-export';
import VolunteerAccess from './volunteer-access';
import './workspace.css';

type Organization = { id: string; name: string };
type Event = {
  id: string;
  organization_id: string;
  name: string;
  venue: string;
  event_date: string;
  capacity: number;
};
type Person = { id: string; external_id: string; name: string; withdrawn_at: string | null };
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
  const [organizationId, setOrganizationId] = useState('');
  const [contextDenied, setContextDenied] = useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [active, setActive] = useState<Event | null>(null);
  const [roster, setRoster] = useState<Person[]>([]);
  const [view, setView] = useState<
    'overview' | 'attendees' | 'team' | 'activity' | 'settings' | 'scanner' | 'reconcile'
  >('overview');
  const [person, setPerson] = useState<Person | null>(null),
    [query, setQuery] = useState('');
  const [account, setAccount] = useState(false),
    [create, setCreate] = useState(false),
    [add, setAdd] = useState(false),
    [importing, setImporting] = useState(false);
  const [sharedLocked, setDoorLocked] = useState(false),
    [detailsLocked, setDetailsLocked] = useState(false),
    [withdrawalLocked, setWithdrawalLocked] = useState(false);
  const doorLocked = sharedLocked || detailsLocked || withdrawalLocked;
  // A corrected name or roster ID must show in the heading, the roster list and every child view.
  const updatePerson = useCallback((next: Pick<Person, 'id'> & Partial<Person>) => {
    setPerson((current) => (current?.id === next.id ? { ...current, ...next } : current));
    setRoster((list) =>
      list.map((entry) => (entry.id === next.id ? { ...entry, ...next } : entry)),
    );
  }, []);
  // Withdrawn attendees keep their row and roster ID but no longer use a place or get tickets.
  const activeRoster = useMemo(() => roster.filter((entry) => !entry.withdrawn_at), [roster]);
  const withdrawnRoster = useMemo(() => roster.filter((entry) => entry.withdrawn_at), [roster]);
  const matches = (p: Person) =>
    `${p.name} ${p.external_id}`.toLowerCase().includes(query.toLowerCase().trim());
  const row = (p: Person) => (
    <li key={p.id} className="attendee-row">
      <div>
        <strong>{p.name}</strong>
        <span>
          {p.external_id}
          {p.withdrawn_at && ' · Withdrawn'}
        </span>
      </div>
      <button
        className="secondary-button"
        disabled={doorLocked}
        onClick={() => {
          setPerson(p);
          window.scrollTo(0, 0);
        }}
      >
        View {p.name}
      </button>
    </li>
  );
  function navigate(next: typeof view) {
    if (doorLocked) return;
    setAccount(false);
    setPerson(null);
    setView(next);
    setNotice('');
    window.scrollTo(0, 0);
  }
  function choose(event: Event) {
    if (doorLocked) return;
    setActive(event);
    setView('overview');
    setPerson(null);
    setCreate(false);
    setNotice('');
  }

  useEffect(() => {
    if (!db) return;
    let alive = true;
    db.auth
      .getUser()
      .then(({ data }) => {
        if (alive) {
          setUser(data.user);
          setReady(true);
        }
      })
      .catch(() => {
        if (alive) {
          setReady(true);
          setNotice('Could not verify your sign-in. Please try again.');
        }
      });
    const { data } = db.auth.onAuthStateChange((_event, session) => {
      if (!alive) return;
      setUser(session?.user ?? null);
      if (identity.current !== (session?.user.id ?? null)) {
        identity.current = session?.user.id ?? null;
        setOrganizationId('');
        setContextDenied(false);
        setActive(null);
        setPerson(null);
        setDoorLocked(false);
        setRoster([]);
        setEvents([]);
        setOrganizations([]);
        setLoadedUser(null);
      }
      setReady(true);
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [db]);

  useEffect(() => {
    if (!db || !user) return;
    let alive = true;
    const requested = staffContext(new URLSearchParams(window.location.search));
    (async () => {
      // The RPC checks current membership in PostgreSQL; context is never authorization.
      const context =
        requested && requested !== 'invalid'
          ? await db.rpc('staff_site_context', { p_site: requested.site, p_event: requested.event })
          : null;
      if (!alive) return;
      if (requested === 'invalid' || context?.error) {
        setContextDenied(true);
        setLoadedUser(user.id);
        return;
      }
      const [orgs, saved] = await Promise.all([
        db.from('organizations').select('id,name'),
        db.from('events').select('*').order('event_date'),
      ]);
      if (!alive) return;
      if (orgs.error || saved.error) {
        setNotice('Could not load your workspace. Check your connection and try signing in again.');
        return;
      }
      const org = context?.data?.organization_id;
      if (requested && (!org || !orgs.data?.some((o) => o.id === org))) {
        setContextDenied(true);
        setLoadedUser(user.id);
        return;
      }
      setContextDenied(false);
      setOrganizations(orgs.data ?? []);
      setEvents(saved.data ?? []);
      setOrganizationId(org ?? '');
      if (context?.data?.event_id) {
        const selected = saved.data?.find(
          (e) => e.id === context.data.event_id && e.organization_id === org,
        );
        if (!selected) {
          setContextDenied(true);
        } else setActive(selected);
      }
      setLoadedUser(user.id);
    })().catch(() => {
      if (alive) setNotice('Could not verify school access. Reload to try again.');
    });
    return () => {
      alive = false;
    };
  }, [db, user?.id]);

  useEffect(() => {
    setRoster([]);
    setLoadedEvent(null);
    setCsv('');
    setPreview(null);
    if (!db || !active) return;
    let alive = true;
    db.from('attendees')
      .select('id,external_id,name,withdrawn_at')
      .eq('event_id', active.id)
      .order('name')
      .then(({ data, error }) => {
        if (!alive) return;
        if (error)
          setNotice(
            'Roster unavailable. Check your connection or ask your organizer to confirm access.',
          );
        else {
          setRoster(data ?? []);
          setLoadedEvent(active.id);
        }
      });
    return () => {
      alive = false;
    };
  }, [db, active]);

  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!db || busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setNotice('');
    try {
      const { error } = await db.auth.signInWithPassword({
        email: String(form.get('email')).trim(),
        password: String(form.get('password')),
      });
      if (error)
        setNotice('Sign-in failed. Check your email and password, or contact your organizer.');
    } catch {
      setNotice('Unable to connect. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function savePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!db || !user || busy) return;
    const element = e.currentTarget,
      form = new FormData(element);
    const password = String(form.get('newPassword'));
    if (password.length < 12 || password !== form.get('confirmPassword')) {
      setNotice('Use at least 12 characters and enter the same password twice.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const { error } = await db.auth.updateUser({ password });
      if (error)
        setNotice(
          'Password could not be saved. Try a stronger password or request a fresh invitation.',
        );
      else {
        element.reset();
        setNotice('Password saved. You can use your email and password to sign in next time.');
      }
    } catch {
      setNotice('Connection interrupted. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function createEvent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!db || busy) return;
    const element = e.currentTarget,
      form = new FormData(element);
    const input = {
      name: String(form.get('name')).trim(),
      venue: String(form.get('venue')).trim(),
      event_date: String(form.get('date')),
      capacity: Number(form.get('capacity')),
    };
    const error = validateEvent(input);
    if (error) {
      setNotice(error);
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const result = await db
        .from('events')
        .insert({ ...input, organization_id: String(form.get('organization')) })
        .select()
        .single();
      if (result.error) {
        setNotice('Event was not saved. Check your access and connection before trying again.');
        return;
      }
      setEvents((previous) => [...previous, result.data]);
      setActive(result.data);
      setView('overview');
      setPerson(null);
      setCreate(false);
      element.reset();
      setNotice('Event saved.');
    } catch {
      setNotice('Connection interrupted. Reload to check whether the event saved before retrying.');
    } finally {
      setBusy(false);
    }
  }
  async function addAttendee(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!db || !active || busy) return;
    const element = e.currentTarget,
      form = new FormData(element);
    const name = String(form.get('name')).trim(),
      external_id = String(form.get('external_id')).trim();
    if (!name || name.length > 120 || !external_id || external_id.length > 80) {
      setNotice('Enter a name and organizer roster ID within the field limits.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const { data, error } = await db
        .from('attendees')
        .insert({ event_id: active.id, name, external_id })
        .select('id,name,external_id,withdrawn_at')
        .single();
      if (error) {
        setNotice(
          error.code === '23505'
            ? withdrawnRoster.some((entry) => entry.external_id === external_id)
              ? 'That roster ID belongs to a withdrawn attendee. Open them under Withdrawn and restore them instead.'
              : 'That roster ID is already saved for this event.'
            : error.code === '23514'
              ? `The event is full (${active.capacity} places). Withdraw someone or raise the limit first.`
              : 'Attendee was not saved. Check capacity, access and connection.',
        );
        return;
      }
      setRoster((previous) => [...previous, data]);
      setAdd(false);
      element.reset();
      setNotice('Attendee saved. This does not record an agreement or grant admission.');
    } catch {
      setNotice('Connection interrupted. Reload and check this roster ID before retrying.');
    } finally {
      setBusy(false);
    }
  }
  function reviewCsv() {
    setNotice('');
    setPreview(null);
    try {
      const entries = parseRosterCsv(csv);
      previewRosterImport(entries, roster, active!.capacity);
      setPreview(entries);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not read the CSV.');
    }
  }
  async function importCsv() {
    if (!db || !active || !preview || busy || loadedEvent !== active.id) return;
    setBusy(true);
    setNotice('');
    try {
      // Recheck the current roster; the database also locks capacity and rejects collisions atomically.
      const current = await db
        .from('attendees')
        .select('id,name,external_id,withdrawn_at')
        .eq('event_id', active.id)
        .order('name');
      if (current.error) throw new Error('Could not refresh the roster. Nothing was imported.');
      setRoster(current.data);
      const plan = previewRosterImport(preview, current.data, active.capacity);
      if (!plan.additions.length) {
        setNotice('All these attendees are already saved. Nothing was changed.');
        setPreview(null);
        return;
      }
      const result = await db
        .from('attendees')
        .insert(plan.additions.map((person) => ({ ...person, event_id: active.id })))
        .select('id,name,external_id,withdrawn_at');
      if (result.error)
        throw new Error(
          'Import was not confirmed. Refresh and preview again to check capacity, duplicate IDs and access.',
        );
      setRoster([...current.data, ...result.data]);
      setPreview(null);
      setCsv('');
      setImporting(false);
      setNotice(
        `${result.data.length} attendees imported. ${plan.skipped} already saved attendees skipped.`,
      );
    } catch (error) {
      setPreview(null);
      setNotice(
        error instanceof Error
          ? error.message
          : 'Connection interrupted. Refresh and preview again before retrying.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    if (!db) return;
    const { error } = await db.auth.signOut();
    if (error) {
      setNotice('Sign-out failed. Please try again before leaving this device.');
      return;
    }
    setUser(null);
    setActive(null);
    setPerson(null);
    setRoster([]);
    setEvents([]);
    setOrganizations([]);
    setNotice('Signed out.');
  }

  const scanner = view === 'scanner' && !!active;
  return (
    <main className={`organizer-space ${scanner ? 'scanner-workspace' : ''}`}>
      <header className="organizer-space-header">
        <span className="live-brand">
          <SchoolstubMark /> Schoolstub
        </span>
        <span>{scanner ? 'Door scanner' : 'Organizer workspace'}</span>
        <button
          className="secondary-button"
          disabled={busy || doorLocked}
          onClick={() => setAccount(!account)}
        >
          Account
        </button>
      </header>
      {account && (
        <section className="organizer-space-card account-panel">
          <h2>Account</h2>
          <p>{user?.email}</p>
          {user ? (
            <>
              <details>
                <summary>Set or change your password</summary>
                <form onSubmit={savePassword}>
                  <label>
                    New password
                    <input
                      name="newPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={12}
                      required
                    />
                  </label>
                  <label>
                    Confirm new password
                    <input
                      name="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={12}
                      required
                    />
                  </label>
                  <button disabled={busy}>Save password</button>
                </form>
              </details>
              <button disabled={busy || doorLocked} onClick={signOut}>
                Sign out
              </button>
            </>
          ) : (
            <p>Sign in below to manage your account.</p>
          )}
          <button className="secondary-button" onClick={() => setAccount(false)}>
            Close account
          </button>
        </section>
      )}
      <p className="organizer-space-banner">
        Early access · Use fictional attendees until your pilot is approved. Agreements and parent
        notifications are not enabled.
      </p>
      {notice && (
        <p role="status" className="organizer-space-notice">
          {notice}
        </p>
      )}
      {!db ? (
        <section className="organizer-space-card">
          <h1>Workspace setup is in progress</h1>
          <a href="/">Explore the interactive demo</a>
        </section>
      ) : !ready ? (
        <p role="status">Checking your sign-in…</p>
      ) : !user ? (
        <section className="organizer-space-card signin-card">
          <h1>Welcome, organizers.</h1>
          <p>Sign in to prepare your event and manage attendance. Access is by invitation.</p>
          <form onSubmit={signIn}>
            <label>
              Email
              <input name="email" type="email" autoComplete="username" required />
            </label>
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
          <p>Need access or a password reset? Contact your organizer.</p>
        </section>
      ) : loadedUser !== user.id ? (
        <p role="status">Loading your workspace… If this persists, reload to retry.</p>
      ) : contextDenied ? (
        <section className="organizer-space-card">
          <h1>School access unavailable</h1>
          <p>
            Your account does not have access to this school or the sign-in link is invalid. Contact
            the organizer for access.
          </p>
          <a href="/organizer">Open your own workspace</a>
        </section>
      ) : !active ? (
        <section className="event-picker">
          <div className="live-heading">
            <div>
              <h1>Your events</h1>
              <p>Choose an event to get started.</p>
            </div>
            {organizations.length > 0 && (
              <button onClick={() => setCreate(!create)}>Create event</button>
            )}
          </div>
          <label>
            School or group
            <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)}>
              <option value="">All your organizations</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </label>
          <div className="event-list">
            {events
              .filter((event) => !organizationId || event.organization_id === organizationId)
              .map((event) => (
                <button key={event.id} onClick={() => choose(event)}>
                  <strong>{event.name}</strong>
                  <span>
                    {event.event_date} · {event.venue}
                  </span>
                </button>
              ))}
          </div>
          {!events.length && <p>No events saved yet.</p>}
          {!organizations.length && (
            <p>Your account has no organization access. Ask your organizer to add you.</p>
          )}
          {create && (
            <section className="organizer-space-card">
              <h2>Create an event</h2>
              <form onSubmit={createEvent}>
                <label>
                  Organization
                  <select name="organization" defaultValue={organizationId}>
                    {organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Event name
                  <input name="name" maxLength={120} required />
                </label>
                <label>
                  Venue
                  <input name="venue" maxLength={200} required />
                </label>
                <label>
                  Event date
                  <input name="date" type="date" required />
                </label>
                <label>
                  Attendee limit
                  <input
                    name="capacity"
                    type="number"
                    min={1}
                    max={200}
                    defaultValue={200}
                    required
                  />
                </label>
                <button disabled={busy}>Save event</button>
              </form>
              <button className="secondary-button" onClick={() => setCreate(false)}>
                Cancel
              </button>
            </section>
          )}
        </section>
      ) : scanner ? (
        <>
          <button
            className="text-button scanner-back"
            disabled={doorLocked}
            onClick={() => navigate('overview')}
          >
            <ArrowLeft aria-hidden="true" /> Exit scanner
          </button>
          <DoorPanel
            db={db}
            eventId={active.id}
            organizerId={user.id}
            onLockChange={setDoorLocked}
          />
        </>
      ) : (
        <div className="live-shell">
          <nav className="live-nav" aria-label="Event navigation">
            <button
              className="event-switch"
              disabled={doorLocked}
              onClick={() => {
                setActive(null);
                setPerson(null);
              }}
            >
              <ArrowLeft aria-hidden="true" /> All events
            </button>
            {(
              [
                ['overview', 'Overview', LayoutDashboard],
                ['attendees', 'Attendees', Users],
                ['team', 'Team', Users],
                ['activity', 'Activity', Activity],
                ['settings', 'Settings', Settings],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                disabled={doorLocked}
                aria-current={view === key ? 'page' : undefined}
                onClick={() => navigate(key)}
              >
                <Icon aria-hidden="true" />
                {label}
              </button>
            ))}
          </nav>
          <div className="live-content">
            <div className="live-heading">
              <div>
                <h1>
                  {person
                    ? person.name
                    : view === 'overview'
                      ? active.name
                      : view === 'settings'
                        ? 'Event details'
                        : view.charAt(0).toUpperCase() + view.slice(1)}
                </h1>
                <p>
                  {person ? person.external_id : active.event_date} ·{' '}
                  {view === 'overview' ? active.venue : active.name}
                </p>
              </div>
              <button disabled={doorLocked} onClick={() => navigate('scanner')}>
                <ScanLine aria-hidden="true" /> Open scanner
              </button>
            </div>
            {loadedEvent !== active.id ? (
              <p role="status">Loading roster…</p>
            ) : (
              <>
                {view === 'overview' && (
                  <EventOverview
                    key={active.id}
                    db={db}
                    eventId={active.id}
                    roster={activeRoster}
                    capacity={active.capacity}
                    onAttendees={() => navigate('attendees')}
                    onTeam={() => navigate('team')}
                  />
                )}
                {view === 'attendees' &&
                  (person ? (
                    <>
                      <button
                        className="text-button"
                        disabled={doorLocked}
                        onClick={() => setPerson(null)}
                      >
                        <ArrowLeft aria-hidden="true" /> Back to attendees
                      </button>
                      <AttendeeDetails
                        key={`details-${person.id}`}
                        db={db}
                        eventId={active.id}
                        person={person}
                        onSaved={updatePerson}
                        onLockChange={setDetailsLocked}
                      />
                      <AdmissionReview
                        key={person.id}
                        db={db}
                        eventId={active.id}
                        attendeeId={person.id}
                        onLockChange={setDoorLocked}
                      />
                      <div className="live-grid attendee-grid">
                        <section className="organizer-space-card">
                          {person.withdrawn_at ? (
                            <p>
                              Withdrawn attendees have no ticket. Restore {person.name} below to
                              issue a new one.
                            </p>
                          ) : (
                            <Tickets
                              key={person.id}
                              db={db}
                              eventId={active.id}
                              eventName={active.name}
                              roster={roster}
                              attendeeId={person.id}
                              onLockChange={setDoorLocked}
                            />
                          )}
                        </section>
                        <section className="organizer-space-card">
                          <AttendanceHistory
                            key={person.id}
                            db={db}
                            eventId={active.id}
                            roster={roster}
                            attendeeId={person.id}
                            expanded
                          />
                          <button
                            disabled={doorLocked || !!person.withdrawn_at}
                            onClick={() => setView('reconcile')}
                          >
                            Correct attendance / enter backup roster
                          </button>
                          <p className="live-note">
                            Checkout is final. Re-entry is not available. Event leads can audit and
                            correct mistaken records.
                          </p>
                        </section>
                      </div>
                      <AttendeeWithdrawal
                        key={`withdrawal-${person.id}`}
                        db={db}
                        eventId={active.id}
                        person={person}
                        onChange={(withdrawn_at) => updatePerson({ id: person.id, withdrawn_at })}
                        onLockChange={setWithdrawalLocked}
                      />
                    </>
                  ) : (
                    <>
                      <div className="roster-toolbar">
                        <label>
                          Search attendees
                          <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Name or roster ID"
                          />
                        </label>
                        <button
                          disabled={doorLocked}
                          onClick={() => {
                            setAdd(!add);
                            setImporting(false);
                          }}
                        >
                          Add attendee
                        </button>
                        <button
                          className="secondary-button"
                          disabled={doorLocked}
                          onClick={() => {
                            setImporting(!importing);
                            setAdd(false);
                          }}
                        >
                          Import roster
                        </button>
                      </div>
                      {add && (
                        <section className="organizer-space-card">
                          <h2>Add an attendee</h2>
                          <form onSubmit={addAttendee}>
                            <label>
                              Organizer roster ID
                              <input name="external_id" maxLength={80} required />
                            </label>
                            <label>
                              Attendee name
                              <input name="name" maxLength={120} required />
                            </label>
                            <button disabled={busy || loadedEvent !== active.id}>
                              Save attendee
                            </button>
                          </form>
                          <button className="secondary-button" onClick={() => setAdd(false)}>
                            Cancel
                          </button>
                        </section>
                      )}
                      {importing && (
                        <section className="organizer-space-card">
                          <h2>Import a roster</h2>
                          <p>
                            Paste CSV exported from a spreadsheet with exactly two headers:{' '}
                            <code>external_id,name</code>. Existing matching records are skipped;
                            conflicting IDs must be corrected.
                          </p>
                          <label>
                            Roster CSV
                            <textarea
                              rows={6}
                              maxLength={100000}
                              disabled={busy}
                              value={csv}
                              onChange={(e) => {
                                setCsv(e.target.value);
                                setPreview(null);
                              }}
                              placeholder={'external_id,name\nTEST-002,Fictional Attendee Two'}
                            />
                          </label>
                          <button
                            disabled={busy || loadedEvent !== active.id || !csv.trim()}
                            onClick={reviewCsv}
                          >
                            Preview import
                          </button>
                          {preview && (
                            <section aria-label="Import preview">
                              <h4>Review {preview.length} records</h4>
                              <p>
                                Already saved matching records will be skipped. No existing names
                                will change.
                              </p>
                              <ul className="roster-list">
                                {preview.map((person) => (
                                  <li key={person.external_id}>
                                    <strong>{person.name}</strong>
                                    <span>
                                      {person.external_id} ·{' '}
                                      {roster.some(
                                        (saved) => saved.external_id === person.external_id,
                                      )
                                        ? 'Already saved'
                                        : 'New attendee'}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                              <button disabled={busy} onClick={importCsv}>
                                {busy ? 'Importing…' : 'Confirm roster import'}
                              </button>
                            </section>
                          )}
                          <button className="secondary-button" onClick={() => setImporting(false)}>
                            Close import
                          </button>
                        </section>
                      )}
                      <TicketBatch
                        key={active.id}
                        db={db}
                        eventId={active.id}
                        eventName={active.name}
                        eventDate={active.event_date}
                        venue={active.venue}
                        roster={activeRoster}
                        onLockChange={setDoorLocked}
                      />
                      <section className="organizer-space-card">
                        <h2>Roster</h2>
                        <p>
                          {activeRoster.length} of {active.capacity} places used
                          {withdrawnRoster.length > 0 && ` · ${withdrawnRoster.length} withdrawn`}
                        </p>
                        <ul className="roster-list">{activeRoster.filter(matches).map(row)}</ul>
                        {!roster.length && (
                          <p>No attendees saved yet. Add one or import your roster.</p>
                        )}
                        {roster.length > 0 && !roster.some(matches) && (
                          <p>No matching attendees.</p>
                        )}
                        {withdrawnRoster.some(matches) && (
                          <details open={!!query.trim()}>
                            <summary>Withdrawn ({withdrawnRoster.filter(matches).length})</summary>
                            <ul className="roster-list">
                              {withdrawnRoster.filter(matches).map(row)}
                            </ul>
                          </details>
                        )}
                      </section>
                    </>
                  ))}
                {view === 'team' && (
                  <section className="organizer-space-card">
                    <VolunteerAccess key={active.id} db={db} eventId={active.id} />
                  </section>
                )}
                {view === 'reconcile' && person && (
                  <>
                    <button
                      className="text-button"
                      disabled={doorLocked}
                      onClick={() => setView('attendees')}
                    >
                      Back to attendee
                    </button>
                    <AttendanceReconciliation
                      db={db}
                      eventId={active.id}
                      attendeeId={person.id}
                      organizerId={user.id}
                      onLockChange={setDoorLocked}
                    />
                  </>
                )}
                {view === 'activity' && (
                  <>
                    <AttendanceExport key={active.id} db={db} eventId={active.id} />
                    <section className="organizer-space-card">
                      <AttendanceHistory
                        key={active.id}
                        db={db}
                        eventId={active.id}
                        roster={roster}
                        expanded
                      />
                    </section>
                  </>
                )}
                {view === 'settings' && (
                  <>
                    <PublicationEditor
                      key={active.id}
                      db={db}
                      eventId={active.id}
                      organizationId={active.organization_id}
                      eventName={active.name}
                      onLockChange={setDoorLocked}
                    />
                    <section className="organizer-space-card">
                      <h2>Saved event details</h2>
                      <dl className="event-facts">
                        <div>
                          <dt>Name</dt>
                          <dd>{active.name}</dd>
                        </div>
                        <div>
                          <dt>Date</dt>
                          <dd>{active.event_date}</dd>
                        </div>
                        <div>
                          <dt>Venue</dt>
                          <dd>{active.venue}</dd>
                        </div>
                        <div>
                          <dt>Attendee limit</dt>
                          <dd>{active.capacity}</dd>
                        </div>
                      </dl>
                      <p>These details are read-only. Event editing is not available yet.</p>
                    </section>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

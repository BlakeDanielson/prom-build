'use client';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { workspaceClient } from '@/lib/live/client';
import {
  addressWithoutAuth,
  linkFailureCode,
  readAuthRedirect,
  redirectMessage,
  signedInRedirectMessage,
} from '@/lib/live/account';
import {
  organizerRecoveryMarkers,
  storedSessionUser,
  type SessionUser,
} from '@/lib/live/session-guard';
import { ChoosePassword, PasswordForm, SignInCard } from './account';
import { validateEvent } from '@/lib/live/validation';
import { attendeeEmail } from '@/lib/live/roster-import';
import SchoolstubMark from '../schoolstub-mark';
import EventOverview from './event-overview';
import Messaging from './messaging';
import PublicationEditor from './publication';
import { staffContext } from '@/lib/public/routing';
import {
  ArrowLeft,
  ScanLine,
  LayoutDashboard,
  Users,
  Activity,
  MessageSquare,
  Settings,
} from 'lucide-react';
import DoorPanel from './door-panel';
import Tickets from './tickets';
import TicketBatch from './ticket-batch';
import BulkTicketEmail from './bulk-ticket-email';
import AdmissionReview from './admission-review';
import AdmissionBatch from './admission-batch';
import AttendeeDetails from './attendee-details';
import AttendeeWithdrawal from './attendee-withdrawal';
import RosterImport from './roster-import';
import EventSettings, { type ManagedEvent } from './event-settings';
import OrganizationSetup, { type CreatedOrganization } from './organization-setup';
import Organizers, { MyInvitations } from './organizers';
import EventLeads from './event-leads';
import AttendanceReconciliation from './attendance-reconciliation';
import AttendanceHistory from './attendance-history';
import AttendanceExport from './attendance-export';
import VolunteerAccess from './volunteer-access';
import './workspace.css';

type Organization = { id: string; name: string };
type Event = ManagedEvent;
type Person = { id: string; external_id: string; name: string; withdrawn_at: string | null };
export default function Workspace() {
  // Read the email-link result before the auth client consumes and clears it.
  const [redirect] = useState(() =>
    typeof window === 'undefined'
      ? null
      : readAuthRedirect(window.location.hash, window.location.search),
  );
  const [live] = useState(workspaceClient);
  const db = live?.client ?? null;
  // Set once another tab switches this browser's sign-in; the tab then stops until reloaded.
  const [switched, setSwitched] = useState<{
    previous: string;
    current: SessionUser | null;
    unresolved: number;
  } | null>(null);
  const boundEmail = useRef('');
  // Interrupted saves this tab kept for another organizer after an account switch and reload.
  const [otherOperatorSaves, setOtherOperatorSaves] = useState(0);
  const signingOut = useRef(false);
  // True while this tab verifies an email link itself: the sign-in that follows is this tab's own
  // account change (the link's owner on a shared browser), not another tab's.
  const verifyingLink = useRef(false);
  // The account this tab signed in through its own email link, if any.
  const linkAccount = useRef<string | null>(null);
  const [choosing, setChoosing] = useState<'recovery' | 'invite' | null>(() =>
    redirect?.kind === 'recovery' || redirect?.kind === 'invite' ? redirect.kind : null,
  );
  // A direct app link is verified once here before anything else is shown.
  const [checkingLink, setCheckingLink] = useState(redirect?.kind === 'verify');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const identity = useRef<string | null>(null);
  const [loadedUser, setLoadedUser] = useState<string | null>(null);
  const [loadedEvent, setLoadedEvent] = useState<string | null>(null);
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
    | 'overview'
    | 'attendees'
    | 'team'
    | 'activity'
    | 'settings'
    | 'scanner'
    | 'reconcile'
    | 'messages'
  >('overview');
  const [person, setPerson] = useState<Person | null>(null),
    [query, setQuery] = useState('');
  const [account, setAccount] = useState(false),
    [create, setCreate] = useState(false),
    [add, setAdd] = useState(false),
    [importing, setImporting] = useState(false),
    [pendingCreate, setPendingCreate] = useState<{
      organization: string;
      input: { name: string; venue: string; event_date: string; capacity: number };
      request: string;
    } | null>(null);
  const [sharedLocked, setDoorLocked] = useState(false),
    [detailsLocked, setDetailsLocked] = useState(false),
    [withdrawalLocked, setWithdrawalLocked] = useState(false),
    [eventLocked, setEventLocked] = useState(false),
    [batchLocked, setBatchLocked] = useState(false),
    [bulkEmailLocked, setBulkEmailLocked] = useState(false),
    [orgLocked, setOrgLocked] = useState(false),
    [teamLocked, setTeamLocked] = useState(false),
    [leadsLocked, setLeadsLocked] = useState(false),
    // Bumped after a team change so the event lead list reloads.
    [teamVersion, setTeamVersion] = useState(0),
    // Bumped to reload organizations and events after joining or leaving one.
    [reloadKey, setReloadKey] = useState(0);
  const doorLocked =
    sharedLocked ||
    detailsLocked ||
    withdrawalLocked ||
    eventLocked ||
    batchLocked ||
    bulkEmailLocked ||
    orgLocked ||
    teamLocked ||
    leadsLocked;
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
  const archived = !!active?.archived_at;
  const eventButton = (event: Event) => (
    <button key={event.id} onClick={() => choose(event)}>
      <strong>{event.name}</strong>
      <span>
        {event.event_date} · {event.venue}
        {event.archived_at && ' · Archived'}
      </span>
    </button>
  );
  function choose(event: Event) {
    if (doorLocked) return;
    setActive(event);
    setView('overview');
    setPerson(null);
    setCreate(false);
    setNotice('');
  }

  const linkHandled = useRef(false);
  useEffect(() => {
    // An error link leaves its code in the address; remove it so a reload does not repeat it.
    if (redirect?.kind !== 'error') return;
    window.history.replaceState(window.history.state, '', addressWithoutAuth(window.location.href));
  }, [redirect]);
  useEffect(() => {
    if (!live) return;
    const { client: db, guard, storageKey } = live;
    let alive = true;
    /**
     * Stops the tab for good: another tab signed this browser out or into a different account.
     * Loaded records leave the view, and recovery markers stay in storage for their own operator.
     */
    const halt = (next: SessionUser | null) => {
      if (!alive) return;
      const previous = guard.bound;
      guard.stop();
      setSwitched((current) => ({
        previous: current?.previous ?? (boundEmail.current || 'your account'),
        current: next,
        unresolved:
          current?.unresolved ??
          (previous
            ? organizerRecoveryMarkers(sessionStorage).filter((m) => m.organizerId === previous)
                .length
            : 0),
      }));
      setAccount(false);
      setChoosing(null);
      setActive(null);
      setPerson(null);
      setRoster([]);
      setEvents([]);
      setOrganizations([]);
      setNotice('');
    };
    /** Whether `next` would change the account this tab works as, other than by its own sign-out. */
    const changes = (next: SessionUser | null) =>
      guard.stopped ||
      (!!guard.bound &&
        next?.id !== guard.bound &&
        !(signingOut.current && !next) &&
        !(verifyingLink.current && !!next));
    const accept = (next: User | null) => {
      if (!alive) return false;
      if (changes(next && { id: next.id, email: next.email ?? null })) {
        halt(next && { id: next.id, email: next.email ?? null });
        return false;
      }
      if (verifyingLink.current && next) linkAccount.current = next.id;
      guard.bind(next?.id ?? null);
      boundEmail.current = next?.email ?? '';
      setUser(next);
      setOtherOperatorSaves(
        next
          ? organizerRecoveryMarkers(sessionStorage).filter((m) => m.organizerId !== next.id).length
          : 0,
      );
      return true;
    };
    // A request refused for carrying another account's token: show who is signed in now.
    const unwatchGuard = guard.onStop(() => {
      void db.auth.getSession().then(
        ({ data }) =>
          halt(
            data.session && { id: data.session.user.id, email: data.session.user.email ?? null },
          ),
        () => halt(null),
      );
    });
    // Supabase also tells other tabs through a broadcast channel; storage events cover browsers
    // and moments where that message is late or missing.
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      if (event.key !== null && event.key !== storageKey) return;
      const next = storedSessionUser(event.key === null ? null : event.newValue);
      if (changes(next)) halt(next);
    };
    window.addEventListener('storage', onStorage);
    db.auth
      .getUser()
      .then(({ data, error }) => {
        if (alive) {
          // A failed check is not a sign-out; the session events decide that.
          // A check that began as the browser's earlier account can answer after this tab's own
          // email link signed someone else in; that late answer must not stop the tab.
          const stale = !!linkAccount.current && data.user?.id !== linkAccount.current;
          if (!stale && (data.user || !error || !guard.bound)) accept(data.user);
          setReady(true);
        }
      })
      .catch(() => {
        if (alive) {
          setReady(true);
          setNotice('Could not verify your sign-in. Please try again.');
        }
      });
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      // Checked first, so another tab's reset link never opens a password form here.
      if (!accept(session?.user ?? null)) {
        setReady(true);
        return;
      }
      if (event === 'PASSWORD_RECOVERY') setChoosing('recovery');
      if (event === 'INITIAL_SESSION' && session && redirect && !linkHandled.current) {
        linkHandled.current = true;
        if (redirect.kind === 'signup') setNotice('Email confirmed. You are signed in.');
        else if (redirect.kind === 'error')
          setNotice('That email link has expired or was already used. You are still signed in.');
      }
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
      unwatchGuard();
      window.removeEventListener('storage', onStorage);
    };
  }, [live, redirect]);

  // Verifies a direct email link (token hash) exactly once, even when effects run twice.
  const linkStarted = useRef(false);
  useEffect(() => {
    if (!db || redirect?.kind !== 'verify' || linkStarted.current) return;
    linkStarted.current = true;
    const { type, tokenHash } = redirect;
    // The one-time token leaves the address before it is used, so it is never kept in history.
    window.history.replaceState(window.history.state, '', addressWithoutAuth(window.location.href));
    async function failed(code: string) {
      const signedIn = await db!.auth
        .getSession()
        .then(({ data }) => !!data.session)
        .catch(() => false);
      if (signedIn) setNotice(signedInRedirectMessage(code));
      else setLinkError(code);
    }
    (async () => {
      // Let the client finish loading any saved session first, so it cannot replace the new one.
      await db.auth.getSession();
      verifyingLink.current = true;
      const { data, error } = await db.auth
        .verifyOtp({ token_hash: tokenHash, type })
        .finally(() => {
          verifyingLink.current = false;
        });
      if (error || !data.session) return failed(linkFailureCode(error));
      if (type === 'recovery' || type === 'invite') setChoosing(type);
      else setNotice('Email confirmed. You are signed in.');
    })()
      .catch(() => failed('network'))
      .finally(() => setCheckingLink(false));
  }, [db, redirect]);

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
  }, [db, user?.id, reloadKey]);

  // Reload the roster only when a different event is opened, not when its details change.
  const activeId = active?.id;
  useEffect(() => {
    setRoster([]);
    setLoadedEvent(null);
    if (!db || !activeId) return;
    let alive = true;
    db.from('attendees')
      .select('id,external_id,name,withdrawn_at')
      .eq('event_id', activeId)
      .order('name')
      .then(({ data, error }) => {
        if (!alive) return;
        if (error)
          setNotice(
            'Roster unavailable. Check your connection or ask your organizer to confirm access.',
          );
        else {
          setRoster(data ?? []);
          setLoadedEvent(activeId);
        }
      });
    return () => {
      alive = false;
    };
  }, [db, activeId]);

  async function createEvent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!db || busy) return;
    const form = new FormData(e.currentTarget);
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
    await saveNewEvent({
      organization: String(form.get('organization')),
      input,
      request: crypto.randomUUID(),
    });
  }
  /** A retry reuses the request ID, so a lost response can never create a second event. */
  async function saveNewEvent(attempt: NonNullable<typeof pendingCreate>) {
    if (!db || busy) return;
    if (!navigator.onLine) {
      setNotice('Offline. Reconnect before creating the event. Nothing is queued.');
      return;
    }
    setBusy(true);
    setPendingCreate(null);
    setNotice('');
    try {
      const { data, error } = await db.rpc('create_event', {
        p_organization: attempt.organization,
        p_name: attempt.input.name,
        p_venue: attempt.input.venue,
        p_date: attempt.input.event_date,
        p_capacity: attempt.input.capacity,
        p_request: attempt.request,
      });
      if (error) {
        if (error.code === '42501')
          setNotice('You do not have access to create events for this organization.');
        else if (error.code === '22023')
          setNotice('Check the event name, venue, date and attendee limit, then save again.');
        else {
          setPendingCreate(attempt);
          setNotice('Event not confirmed. Retry to save it once; this cannot create a duplicate.');
        }
        return;
      }
      const created = data.event as Event;
      setEvents((previous) => [...previous.filter((event) => event.id !== created.id), created]);
      setActive(created);
      setView('overview');
      setPerson(null);
      setCreate(false);
      setNotice(data.outcome === 'replayed' ? 'Event was already saved.' : 'Event saved.');
    } catch {
      setPendingCreate(attempt);
      setNotice('Event not confirmed. Retry to save it once; this cannot create a duplicate.');
    } finally {
      setBusy(false);
    }
  }
  const updateEvent = useCallback((next: Event) => {
    setActive((current) => (current?.id === next.id ? next : current));
    setEvents((list) => list.map((event) => (event.id === next.id ? next : event)));
  }, []);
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
    let email: string | null;
    try {
      email = attendeeEmail(String(form.get('email') ?? ''));
    } catch (error) {
      setNotice((error as Error).message);
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const { data, error } = await db
        .from('attendees')
        .insert({ event_id: active.id, name, external_id, ...(email ? { email } : {}) })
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
  function joined(org: { id: string; name: string }) {
    setReloadKey((key) => key + 1);
    setNotice(`You joined ${org.name}. Its events are listed below.`);
  }
  function left() {
    setTeamLocked(false);
    setActive(null);
    setPerson(null);
    setView('overview');
    setReloadKey((key) => key + 1);
  }
  const teamOrganization =
    organizations.find((o) => o.id === organizationId) ??
    (organizations.length === 1 ? organizations[0] : undefined);
  function organizationCreated(org: CreatedOrganization) {
    setOrganizations((list) => (list.some((o) => o.id === org.id) ? list : [...list, org]));
    setOrganizationId(org.id);
    setCreate(true);
    setNotice(`${org.name} is ready. Create your first event below.`);
  }
  async function signOut() {
    if (!db) return;
    signingOut.current = true;
    const { error } = await db.auth.signOut().finally(() => {
      signingOut.current = false;
    });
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
        {user && !switched && (
          <span className="signed-in-as" title={user.email}>
            <span className="signed-in-label">Signed in as </span>
            <strong>{user.email}</strong>
          </span>
        )}
        <button
          className="secondary-button"
          disabled={busy || doorLocked || !!switched}
          onClick={() => setAccount(!account)}
        >
          Account
        </button>
      </header>
      {account && !switched && (
        <section className="organizer-space-card account-panel">
          <h2>Account</h2>
          <p>{user?.email}</p>
          {user ? (
            <>
              <details>
                <summary>Set or change your password</summary>
                <PasswordForm
                  db={db!}
                  disabled={busy}
                  onSaved={() =>
                    setNotice(
                      'Password saved. Use your email and new password to sign in next time.',
                    )
                  }
                />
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
      {user && !switched && otherOperatorSaves > 0 && (
        <p className="organizer-space-banner" role="note">
          This tab still holds an unconfirmed attendance save started by another organizer account.
          It is kept, not cancelled: that organizer must sign in again on this tab to settle it.
        </p>
      )}
      {switched ? (
        <AccountSwitched {...switched} />
      ) : !db ? (
        <section className="organizer-space-card">
          <h1>Workspace setup is in progress</h1>
          <a href="/">Explore the interactive demo</a>
        </section>
      ) : !ready ? (
        <p role="status">Checking your sign-in…</p>
      ) : checkingLink ? (
        <p role="status">Checking your email link…</p>
      ) : !user ? (
        <SignInCard
          db={db}
          initialMode={redirect?.kind === 'error' || linkError ? 'reset' : 'signin'}
          initialMessage={
            linkError
              ? redirectMessage(linkError)
              : redirect?.kind === 'error'
                ? redirectMessage(redirect.code)
                : ''
          }
        />
      ) : choosing ? (
        <ChoosePassword
          db={db}
          reason={choosing}
          email={user.email}
          onDone={(saved) => {
            setChoosing(null);
            setNotice(
              saved
                ? 'Password saved. Use your email and new password to sign in next time.'
                : 'You can set a password later from Account.',
            );
          }}
        />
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
              <h1>{organizations.length ? 'Your events' : 'Welcome to Schoolstub'}</h1>
              <p>
                {organizations.length
                  ? 'Choose an event to get started.'
                  : 'Set up your school or group to create your first event.'}
              </p>
            </div>
            {organizations.length > 0 && (
              <button onClick={() => setCreate(!create)}>Create event</button>
            )}
          </div>
          <MyInvitations db={db} onJoined={joined} />
          {organizations.length > 0 && (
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
          )}
          <div className="event-list">
            {events
              .filter((event) => !organizationId || event.organization_id === organizationId)
              .filter((event) => !event.archived_at)
              .map(eventButton)}
          </div>
          {events.some(
            (event) =>
              event.archived_at && (!organizationId || event.organization_id === organizationId),
          ) && (
            <details>
              <summary>Archived events</summary>
              <div className="event-list">
                {events
                  .filter((event) => !organizationId || event.organization_id === organizationId)
                  .filter((event) => event.archived_at)
                  .map(eventButton)}
              </div>
            </details>
          )}
          {!events.length && organizations.length > 0 && <p>No events saved yet.</p>}
          {!organizations.length && (
            <OrganizationSetup
              db={db}
              email={user.email}
              first
              onCreated={organizationCreated}
              onLockChange={setOrgLocked}
            />
          )}
          {create && (
            <section className="organizer-space-card">
              <h2>Create an event</h2>
              <form onSubmit={createEvent}>
                <fieldset disabled={!!pendingCreate || busy}>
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
                </fieldset>
                {pendingCreate ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void saveNewEvent(pendingCreate)}
                  >
                    Retry saving this event
                  </button>
                ) : (
                  <button disabled={busy}>Save event</button>
                )}
              </form>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  // An unconfirmed event may exist; reload so it appears rather than being re-created.
                  if (pendingCreate && db)
                    void db
                      .from('events')
                      .select('*')
                      .order('event_date')
                      .then(({ data }) => {
                        if (data) setEvents(data);
                      });
                  setPendingCreate(null);
                  setCreate(false);
                }}
              >
                Cancel
              </button>
            </section>
          )}
          {teamOrganization && !create && (
            <details>
              <summary>Organizers for {teamOrganization.name}</summary>
              <Organizers
                key={teamOrganization.id}
                db={db}
                organizationId={teamOrganization.id}
                organizationName={teamOrganization.name}
                userId={user.id}
                onLeft={left}
                onLockChange={setTeamLocked}
              />
            </details>
          )}
          {organizations.length > 0 && !create && (
            <details>
              <summary>Add another school or group</summary>
              <OrganizationSetup
                db={db}
                first={false}
                onCreated={organizationCreated}
                onLockChange={setOrgLocked}
              />
            </details>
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
                ['messages', 'Messages', MessageSquare],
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
              {!archived && (
                <button disabled={doorLocked} onClick={() => navigate('scanner')}>
                  <ScanLine aria-hidden="true" /> Open scanner
                </button>
              )}
            </div>
            {archived && (
              <p className="organizer-space-banner" role="note">
                This event is archived. Scanning, tickets and roster changes are off; records and
                the export stay available. Restore it under Settings to make changes.
              </p>
            )}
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
                      {!archived && (
                        <AttendeeDetails
                          key={`details-${person.id}`}
                          db={db}
                          eventId={active.id}
                          person={person}
                          onSaved={updatePerson}
                          onLockChange={setDetailsLocked}
                        />
                      )}
                      {!archived && (
                        <AdmissionReview
                          key={person.id}
                          db={db}
                          eventId={active.id}
                          attendeeId={person.id}
                          onLockChange={setDoorLocked}
                        />
                      )}
                      <div className="live-grid attendee-grid">
                        <section className="organizer-space-card">
                          {archived ? (
                            <p>This event is archived. Tickets cannot be issued or sent.</p>
                          ) : person.withdrawn_at ? (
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
                            disabled={doorLocked || !!person.withdrawn_at || archived}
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
                      {!archived && (
                        <AttendeeWithdrawal
                          key={`withdrawal-${person.id}`}
                          db={db}
                          eventId={active.id}
                          person={person}
                          onChange={(withdrawn_at) => updatePerson({ id: person.id, withdrawn_at })}
                          onLockChange={setWithdrawalLocked}
                        />
                      )}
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
                          disabled={doorLocked || archived}
                          onClick={() => {
                            setAdd(!add);
                            setImporting(false);
                          }}
                        >
                          Add attendee
                        </button>
                        <button
                          className="secondary-button"
                          disabled={doorLocked || archived}
                          onClick={() => {
                            setImporting(!importing);
                            setAdd(false);
                          }}
                        >
                          Import roster
                        </button>
                      </div>
                      {add && !archived && (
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
                            <label>
                              Contact email (optional, organizers only, not verified)
                              <input
                                name="email"
                                inputMode="email"
                                autoCapitalize="none"
                                spellCheck={false}
                                maxLength={254}
                                autoComplete="off"
                              />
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
                      {importing && !archived && (
                        <RosterImport
                          // Sibling keys must be unique: a key shared with TicketBatch left a closed
                          // importer on screen, frozen mid-import (Cedar Ridge rehearsal, Dec 2026).
                          key={`import-${active.id}`}
                          db={db}
                          eventId={active.id}
                          capacity={active.capacity}
                          ready={loadedEvent === active.id}
                          onImported={(list, message) => {
                            setRoster(list);
                            setImporting(false);
                            setNotice(message);
                          }}
                          onClose={() => setImporting(false)}
                        />
                      )}
                      {!archived && (
                        <AdmissionBatch
                          key={`clearance-${active.id}`}
                          db={db}
                          eventId={active.id}
                          roster={activeRoster}
                          onLockChange={setBatchLocked}
                        />
                      )}
                      {!archived && (
                        <TicketBatch
                          key={`tickets-${active.id}`}
                          db={db}
                          eventId={active.id}
                          eventName={active.name}
                          eventDate={active.event_date}
                          venue={active.venue}
                          roster={activeRoster}
                          onLockChange={setDoorLocked}
                        />
                      )}
                      {!archived && (
                        <BulkTicketEmail
                          key={`email-${active.id}`}
                          db={db}
                          eventId={active.id}
                          onLockChange={setBulkEmailLocked}
                        />
                      )}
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
                  <Organizers
                    key={active.organization_id}
                    db={db}
                    organizationId={active.organization_id}
                    organizationName={
                      organizations.find((o) => o.id === active.organization_id)?.name ??
                      'this organization'
                    }
                    userId={user.id}
                    onLeft={left}
                    onLockChange={setTeamLocked}
                    onChanged={() => setTeamVersion((n) => n + 1)}
                  />
                )}
                {view === 'team' && (
                  <EventLeads
                    key={`${active.id}:${teamVersion}`}
                    db={db}
                    eventId={active.id}
                    eventName={active.name}
                    userId={user.id}
                    onLockChange={setLeadsLocked}
                  />
                )}
                {view === 'team' && (
                  <section className="organizer-space-card">
                    {archived ? (
                      <p>
                        This event is archived, so volunteer links are off. Restore it to share new
                        ones.
                      </p>
                    ) : (
                      <VolunteerAccess key={active.id} db={db} eventId={active.id} />
                    )}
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
                {view === 'messages' && (
                  <Messaging
                    key={active.id}
                    db={db}
                    eventId={active.id}
                    operatorId={user.id}
                    roster={roster}
                  />
                )}
                {view === 'settings' && (
                  <>
                    <EventSettings
                      key={`settings-${active.id}`}
                      db={db}
                      event={active}
                      activeAttendees={activeRoster.length}
                      onSaved={updateEvent}
                      onLockChange={setEventLocked}
                    />
                    <PublicationEditor
                      key={`publication-${active.id}`}
                      db={db}
                      eventId={active.id}
                      organizationId={active.organization_id}
                      eventName={active.name}
                      onLockChange={setDoorLocked}
                    />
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

/** Shown instead of the workspace once another tab changes who this browser is signed in as. */
function AccountSwitched({
  previous,
  current,
  unresolved,
}: {
  previous: string;
  current: SessionUser | null;
  unresolved: number;
}) {
  const reloading = useRef(false);
  useEffect(() => {
    // Closing the tab would lose the kept request; a reload keeps it.
    const warn = (event: BeforeUnloadEvent) => {
      if (unresolved && !reloading.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unresolved]);
  return (
    <section className="organizer-space-card account-switched" role="alert">
      <h1>
        {current
          ? `This browser is now signed in as ${current.email ?? 'another account'}.`
          : 'This browser is no longer signed in.'}
      </h1>
      <p>
        {current
          ? 'Reload to continue as that account.'
          : 'It was signed out in another tab, or the sign-in ended. Reload to sign in again.'}
      </p>
      <p>
        This tab was working as <strong>{previous}</strong>. It has stopped and sends nothing more,
        so no review, ticket or correction from here can be recorded under the wrong account.
      </p>
      {unresolved > 0 && (
        <p className="account-switched-pending">
          An attendance save made as {previous} on this tab is still unconfirmed. It is kept, not
          cancelled, and stays blocked until {previous} signs in again on this tab and settles it.
          Keep this tab open.
        </p>
      )}
      <button
        onClick={() => {
          reloading.current = true;
          window.location.reload();
        }}
      >
        Reload
      </button>
    </section>
  );
}

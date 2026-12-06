'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describeChange, invitationText, type TeamChange } from '@/lib/live/invites';
import { guardOf } from '@/lib/live/session-guard';

type Member = { user_id: string; email: string; manager: boolean; joined_at: string | null };
type Invite = {
  id: string;
  email: string;
  manager: boolean;
  expires_at: string;
  expired: boolean;
  invited_by: string | null;
  emailed_at: string | null;
};
type Team = {
  manager: boolean;
  members: Member[];
  invites: Invite[];
  history: (TeamChange & { recorded_at: string })[];
};
type InviteAttempt = { email: string; manager: boolean; request: string };
type EmailAttempt = { invite: Invite; request: string };
const day = (value: string) =>
  new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * Who organizes a school or group. Managers invite, remove and promote; everyone can leave. The
 * database keeps at least one manager and checks every change; this view only explains refusals.
 */
export default function Organizers({
  db,
  organizationId,
  organizationName,
  userId,
  onLeft,
  onLockChange,
  onChanged,
}: {
  db: SupabaseClient;
  organizationId: string;
  organizationName: string;
  userId: string;
  onLeft: () => void;
  onLockChange: (locked: boolean) => void;
  /** Called after a membership change so views that depend on the team can reload. */
  onChanged?: () => void;
}) {
  const [team, setTeam] = useState<Team | null>(null),
    [failed, setFailed] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [email, setEmail] = useState(''),
    [asManager, setAsManager] = useState(false),
    [pendingInvite, setPendingInvite] = useState<InviteAttempt | null>(null),
    [pendingEmail, setPendingEmail] = useState<EmailAttempt | null>(null),
    [emailAvailable, setEmailAvailable] = useState(false),
    [confirming, setConfirming] = useState<string | null>(null);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const { data, error } = await db.rpc('organization_team', { p_org: organizationId });
    const team = data as Team | null;
    if (
      error ||
      !team ||
      !Array.isArray(team.members) ||
      !Array.isArray(team.invites) ||
      !Array.isArray(team.history)
    )
      throw new Error('unavailable');
    return team;
  }, [db, organizationId]);
  const refresh = useCallback(async () => {
    try {
      const next = await load();
      if (alive.current) {
        setTeam(next);
        setFailed(false);
      }
    } catch {
      if (alive.current) setFailed(true);
    }
  }, [load]);
  useEffect(() => {
    alive.current = true;
    load()
      .then((next) => alive.current && setTeam(next))
      .catch(() => alive.current && setFailed(true));
    fetch('/api/organizers/invite-email')
      .then((r) => r.json())
      .then((r) => alive.current && setEmailAvailable(r.available === true))
      .catch(() => undefined);
    return () => {
      alive.current = false;
    };
  }, [load]);
  const locked = busy || !!pendingInvite || !!pendingEmail;
  useEffect(() => onLockChange(locked), [locked, onLockChange]);
  useEffect(() => () => onLockChange(false), [onLockChange]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    if (!navigator.onLine) {
      setNotice('Offline. Reconnect before changing your team.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      await work();
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  function message(invite: Invite) {
    return invitationText({
      organization: organizationName,
      inviter: invite.invited_by ?? 'Your organizer',
      email: invite.email,
      expiresAt: invite.expires_at,
      origin: window.location.origin,
    });
  }
  async function copy(invite: Invite) {
    const { subject, text } = message(invite);
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${text}`);
      setNotice(`Invitation message for ${invite.email} copied. Paste it into an email or text.`);
    } catch {
      setNotice('Copying is blocked in this browser. Select the message below and copy it.');
      setConfirming(`message:${invite.id}`);
    }
  }

  async function sendEmail(attempt: EmailAttempt) {
    setPendingEmail(null);
    try {
      const { data } = await db.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setNotice('Sign in again to email this invitation.');
        return;
      }
      // Throws, sending nothing, if another tab has signed this browser into another account.
      guardOf(db)?.check('/api/organizers/invite-email', `Bearer ${token}`);
      const response = await fetch('/api/organizers/invite-email', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          inviteId: attempt.invite.id,
          requestId: attempt.request,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!alive.current) return;
      if (response.ok)
        setNotice(
          `Invitation emailed to ${attempt.invite.email}. The provider accepted it; inbox delivery is not confirmed.`,
        );
      else if (result.uncertain || response.status >= 500) {
        setPendingEmail(attempt);
        setNotice('Email not confirmed. Retry this same email so it is not sent twice.');
      } else
        setNotice(
          typeof result.message === 'string'
            ? result.message
            : 'The email was not sent. Copy the invitation message instead.',
        );
    } catch {
      if (!alive.current) return;
      setPendingEmail(attempt);
      setNotice('Email not confirmed. Retry this same email so it is not sent twice.');
    }
    await refresh();
  }

  async function invite(attempt: InviteAttempt) {
    setPendingInvite(null);
    const { data, error } = await db
      .rpc('invite_organizer', {
        p_org: organizationId,
        p_email: attempt.email,
        p_manager: attempt.manager,
        p_request: attempt.request,
      })
      .then(
        (r) => r,
        () => ({ data: null, error: { code: 'network' } }),
      );
    if (!alive.current) return;
    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') setNotice('Only managers can invite organizers.');
      else if (code === '22023') setNotice('Enter one valid email address.');
      else if (code === '23505') setNotice(`${attempt.email} is already an organizer here.`);
      else if (code === '23514')
        setNotice('This team already has 25 organizers. Remove someone before inviting more.');
      else if (code === '54000')
        setNotice(
          'Invitation limit reached: up to 20 open invitations and 30 a day. Try again later.',
        );
      else {
        setPendingInvite(attempt);
        setNotice('Invitation not confirmed. Retry this same invitation.');
      }
      return;
    }
    const saved = data.invite as Invite;
    setEmail('');
    setAsManager(false);
    if (data.outcome === 'already_invited') {
      setNotice(
        `${saved.email} already has an open invitation until ${day(saved.expires_at)}. Email or copy it below.`,
      );
      await refresh();
      return;
    }
    if (emailAvailable) await sendEmail({ invite: saved, request: crypto.randomUUID() });
    else {
      setNotice(
        `Invitation saved for ${saved.email}. Email is not set up here: copy the message below and send it yourself.`,
      );
      await refresh();
    }
  }

  function submitInvite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const address = email.trim();
    if (!address) return;
    void run(() => invite({ email: address, manager: asManager, request: crypto.randomUUID() }));
  }

  async function change(
    call: () => PromiseLike<{ data: unknown; error: { code?: string } | null }>,
    done: string,
    after?: () => void,
  ) {
    setConfirming(null);
    const { data, error } = await Promise.resolve(call()).then(
      (r) => r,
      () => ({ data: null, error: { code: 'network' } }),
    );
    if (!alive.current) return;
    if (error) {
      if (error.code === '55000')
        setNotice('An organization must keep a manager. Make someone else a manager first.');
      else if (error.code === '42501')
        setNotice('Only managers can change other organizers. Reload to see the current team.');
      else setNotice('Change not confirmed. The team has been reloaded so you can check it.');
    } else if ((data as { outcome?: string })?.outcome === 'answered')
      setNotice('That invitation was already answered.');
    else {
      setNotice(done);
      after?.();
    }
    await refresh();
    onChanged?.();
  }

  if (failed && !team)
    return (
      <section className="organizer-space-card" aria-label="Organizers">
        <h2>Organizers</h2>
        <p role="status">Organizers unavailable. Check your connection and reload.</p>
      </section>
    );
  if (!team)
    return (
      <section className="organizer-space-card" aria-label="Organizers">
        <h2>Organizers</h2>
        <p role="status">Loading organizers…</p>
      </section>
    );
  const managers = team.members.filter((m) => m.manager).length;
  return (
    <section className="organizer-space-card" aria-label="Organizers">
      <h2>Organizers for {organizationName}</h2>
      <p>
        Organizers can open every event here, manage attendees, tickets and volunteer links.
        Managers also invite and remove organizers.
      </p>
      <ul className="team-list" aria-label="Current organizers">
        {team.members.map((m) => {
          const self = m.user_id === userId;
          return (
            <li key={m.user_id}>
              <div>
                <strong>{m.email}</strong>
                <span>
                  {m.manager ? 'Manager' : 'Organizer'}
                  {self && ' · You'}
                  {m.joined_at && ` · Joined ${day(m.joined_at)}`}
                </span>
              </div>
              {confirming === `remove:${m.user_id}` ? (
                <div className="team-confirm" role="group" aria-label={`Confirm ${m.email}`}>
                  <p>
                    {self
                      ? `Leave ${organizationName}? You lose access to its events right away and need a new invitation to come back.`
                      : `Remove ${m.email}? They lose access to ${organizationName}'s events right away. Volunteer links they made keep working until they expire or are turned off.`}
                  </p>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        change(
                          () =>
                            db.rpc('remove_organizer', {
                              p_org: organizationId,
                              p_user: m.user_id,
                            }),
                          self ? `You left ${organizationName}.` : `${m.email} was removed.`,
                          self ? onLeft : undefined,
                        ),
                      )
                    }
                  >
                    {self ? 'Leave organization' : 'Remove organizer'}
                  </button>{' '}
                  <button
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                  >
                    Keep
                  </button>
                </div>
              ) : (
                <div className="team-actions">
                  {team.manager && !self && (
                    <button
                      className="text-button"
                      disabled={locked || (m.manager && managers < 2)}
                      onClick={() =>
                        void run(() =>
                          change(
                            () =>
                              db.rpc('set_organizer_manager', {
                                p_org: organizationId,
                                p_user: m.user_id,
                                p_manager: !m.manager,
                              }),
                            m.manager
                              ? `${m.email} is no longer a manager.`
                              : `${m.email} is now a manager.`,
                          ),
                        )
                      }
                    >
                      {m.manager ? 'Remove manager role' : 'Make manager'}
                    </button>
                  )}
                  {(self || team.manager) && (
                    <button
                      className="text-button"
                      disabled={locked || (m.manager && managers < 2)}
                      onClick={() => setConfirming(`remove:${m.user_id}`)}
                    >
                      {self ? 'Leave' : 'Remove'}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {team.manager && managers < 2 && team.members.length > 1 && (
        <p className="scanner-help">
          You are the only manager. Make someone else a manager before you leave.
        </p>
      )}

      {team.invites.length > 0 && (
        <>
          <h3>Invitations</h3>
          <ul className="team-list" aria-label="Open invitations">
            {team.invites.map((i) => (
              <li key={i.id}>
                <div>
                  <strong>{i.email}</strong>
                  <span>
                    {i.manager ? 'Manager' : 'Organizer'} ·{' '}
                    {i.expired ? 'Expired' : `Expires ${day(i.expires_at)}`}
                    {i.emailed_at && ` · Emailed ${day(i.emailed_at)}`}
                  </span>
                </div>
                {team.manager && (
                  <div className="team-actions">
                    {i.expired ? (
                      <button
                        className="text-button"
                        disabled={locked}
                        onClick={() =>
                          void run(() =>
                            invite({
                              email: i.email,
                              manager: i.manager,
                              request: crypto.randomUUID(),
                            }),
                          )
                        }
                      >
                        Invite again
                      </button>
                    ) : (
                      <>
                        {emailAvailable && (
                          <button
                            className="text-button"
                            disabled={locked}
                            onClick={() =>
                              void run(() => sendEmail({ invite: i, request: crypto.randomUUID() }))
                            }
                          >
                            Email invitation
                          </button>
                        )}
                        <button
                          className="text-button"
                          disabled={locked}
                          onClick={() => void copy(i)}
                        >
                          Copy message
                        </button>
                      </>
                    )}
                    <button
                      className="text-button"
                      disabled={locked}
                      onClick={() =>
                        void run(() =>
                          change(
                            () =>
                              db.rpc('cancel_organizer_invite', {
                                p_org: organizationId,
                                p_invite: i.id,
                              }),
                            `Invitation for ${i.email} cancelled.`,
                          ),
                        )
                      }
                    >
                      Cancel invitation
                    </button>
                  </div>
                )}
                {confirming === `message:${i.id}` && (
                  <textarea
                    readOnly
                    aria-label={`Invitation message for ${i.email}`}
                    value={`${message(i).subject}\n\n${message(i).text}`}
                    rows={7}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {pendingInvite && (
        <button disabled={busy} onClick={() => void run(() => invite(pendingInvite))}>
          Retry this same invitation
        </button>
      )}
      {pendingEmail && (
        <button disabled={busy} onClick={() => void run(() => sendEmail(pendingEmail))}>
          Retry this same email
        </button>
      )}
      {team.manager && !pendingInvite && !pendingEmail && (
        <form onSubmit={submitInvite} className="team-invite">
          <h3>Invite an organizer</h3>
          <label>
            Email
            <input
              type="email"
              value={email}
              maxLength={254}
              required
              disabled={locked}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="co-organizer@example.com"
            />
          </label>
          <label className="admission-attestation">
            <input
              type="checkbox"
              checked={asManager}
              disabled={locked}
              onChange={(e) => setAsManager(e.target.checked)}
            />
            Can also invite and remove organizers (manager)
          </label>
          <p className="scanner-help">
            They join by signing in, or creating an account, with this exact email. The invitation
            expires after 14 days.
          </p>
          <button disabled={locked || !email.trim()}>
            {busy ? 'Saving…' : emailAvailable ? 'Invite and email' : 'Invite'}
          </button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}

      {team.history.length > 0 && (
        <details>
          <summary>Team history</summary>
          <ul className="history-list">
            {team.history.map((h, n) => (
              <li key={n}>
                {describeChange(h)} · {day(h.recorded_at)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

type MyInvite = {
  id: string;
  organization_id: string;
  organization_name: string;
  invited_by: string | null;
  manager: boolean;
  expires_at: string;
};
const unavailable: Record<string, string> = {
  cancelled: 'That invitation was cancelled.',
  expired: 'That invitation has expired. Ask for a new one.',
  answered: 'That invitation was already answered.',
};

/** Invitations for the signed-in organizer's confirmed email address. */
export function MyInvitations({
  db,
  onJoined,
}: {
  db: SupabaseClient;
  onJoined: (organization: { id: string; name: string }) => void;
}) {
  const [invites, setInvites] = useState<MyInvite[]>([]),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await db.rpc('my_organizer_invites');
    if (error || !Array.isArray(data)) throw new Error('unavailable');
    return data as MyInvite[];
  }, [db]);
  useEffect(() => {
    let alive = true;
    load()
      .then((next) => alive && setInvites(next))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [load]);

  async function answer(invite: MyInvite, accept: boolean) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      const { data, error } = await db.rpc('answer_organizer_invite', {
        p_invite: invite.id,
        p_accept: accept,
      });
      if (error) {
        setNotice(
          error.code === '23514'
            ? `${invite.organization_name} already has 25 organizers. Ask a manager to make room.`
            : error.code === '42501'
              ? 'This invitation is for a different email address.'
              : 'Not confirmed. Try again; answering twice is safe.',
        );
        return;
      }
      if (data.outcome === 'unavailable')
        setNotice(unavailable[data.reason] ?? unavailable.answered);
      else if (accept)
        onJoined(
          data.organization ?? { id: invite.organization_id, name: invite.organization_name },
        );
      else setNotice(`Invitation from ${invite.organization_name} declined.`);
      setInvites(await load().catch(() => invites.filter((i) => i.id !== invite.id)));
    } catch {
      setNotice('Not confirmed. Try again; answering twice is safe.');
    } finally {
      setBusy(false);
    }
  }

  if (!invites.length && !notice) return null;
  return (
    <section className="organizer-space-card" aria-label="Your invitations">
      <h2>Your invitations</h2>
      <ul className="team-list">
        {invites.map((i) => (
          <li key={i.id}>
            <div>
              <strong>{i.organization_name}</strong>
              <span>
                {i.invited_by ?? 'An organizer'} invited you{i.manager ? ' as a manager' : ''} ·
                Expires {day(i.expires_at)}
              </span>
            </div>
            <div className="team-actions">
              <button disabled={busy} onClick={() => void answer(i, true)}>
                Join {i.organization_name}
              </button>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => void answer(i, false)}
              >
                Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

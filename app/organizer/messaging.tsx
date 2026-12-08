'use client';
import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { noticeBody, type NoticeKind, type Facts } from '@/lib/server/sms/policy';
type Contact = {
  id: string;
  attendee_id: string;
  display_name: string;
  suffix: string;
  verified: boolean;
  revoked: boolean;
  eligible: boolean;
  consent: string;
};
type Delivery = Facts & {
  id: string;
  attendee_id: string;
  kind: NoticeKind;
  state: string;
  reason: string | null;
  deadline: string;
  suffix: string;
  student_name: string;
  event_name: string;
  timezone: string;
  approval_request: string | null;
};
type Snapshot = {
  settings: {
    mode: string;
    timezone: string;
    starts_at: string;
    ends_at: string;
    display_name: string;
    support_contact: string;
    closed_at: string | null;
  } | null;
  can_review: boolean;
  contacts: Contact[];
  deliveries: Delivery[];
  intents: { id: string; disposition: string }[];
};
export default function Messaging({
  db,
  eventId,
  operatorId,
  roster,
}: {
  db: SupabaseClient;
  eventId: string;
  operatorId: string;
  roster: { id: string; name: string }[];
}) {
  const [health, setHealth] = useState<{
    last_worker_sweep: string | null;
    pending: number;
    acceptance_unknown: number;
    segments_authorized: number;
    segment_budget: number;
  } | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [invitation, setInvitation] = useState('');
  const [attendee, setAttendee] = useState(roster[0]?.id || ''),
    [phone, setPhone] = useState(''),
    [name, setName] = useState(''),
    [reference, setReference] = useState(''),
    [approved, setApproved] = useState(false);
  const [timezone, setTimezone] = useState('America/Phoenix'),
    [starts, setStarts] = useState(''),
    [ends, setEnds] = useState(''),
    [eventName, setEventName] = useState(''),
    [support, setSupport] = useState('');
  const [recovery, setRecovery] = useState(false);
  const pending = useRef<{ deliveryId: string; requestId: string; approve: boolean } | null>(null);
  async function request(action: string, extra: Record<string, unknown> = {}) {
    const { data } = await db.auth.getSession();
    if (!data.session) throw new Error('Sign in again.');
    const response = await fetch('/api/sms/organizer', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify({ action, eventId, ...extra }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    return result;
  }
  async function refresh() {
    try {
      const result = await request('snapshot');
      setSnapshot(result.snapshot);
      setHealth(result.health || null);
      return result.snapshot as Snapshot;
    } catch (error) {
      setSnapshot(null);
      setHealth(null);
      throw error;
    }
  }
  useEffect(() => {
    try {
      setRecovery(!!sessionStorage.getItem(`schoolstub:sms-review:${eventId}:${operatorId}`));
    } catch {
      setRecovery(true);
      setNotice('Review storage unavailable; approvals are blocked.');
    }
    let live = true;
    void request('snapshot')
      .then((result) => {
        if (live) {
          setSnapshot(result.snapshot);
          setHealth(result.health || null);
        }
      })
      .catch((error) => {
        if (live) setNotice(error.message);
      });
    return () => {
      live = false;
    };
  }, [eventId]); // component is keyed by event
  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const result = await request(action, extra);
      setNotice(result.message);
      if (result.invitation) {
        setInvitation(result.invitation);
        setPhone('');
        setReference('');
        setApproved(false);
      }
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Request unavailable.');
    } finally {
      setBusy(false);
    }
  }
  async function review(delivery: Delivery, approve: boolean) {
    const key = `schoolstub:sms-review:${eventId}:${operatorId}`;
    try {
      const existing = sessionStorage.getItem(key);
      const marker = existing
        ? JSON.parse(existing)
        : { deliveryId: delivery.id, requestId: crypto.randomUUID(), approve };
      if (marker.deliveryId !== delivery.id || marker.approve !== approve) {
        setNotice('Resolve the saved notice review first. Refresh status before another decision.');
        return;
      }
      sessionStorage.setItem(key, JSON.stringify(marker));
      pending.current = marker;
      setRecovery(true);
      setBusy(true);
      await request('review', marker);
      await refresh();
      sessionStorage.removeItem(key);
      pending.current = null;
      setRecovery(false);
      setNotice('Review saved.');
    } catch {
      setNotice(
        'Review unresolved. Keep the same decision and retry; the saved request prevents a duplicate approval.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function recover() {
    setBusy(true);
    try {
      const key = `schoolstub:sms-review:${eventId}:${operatorId}`,
        raw = sessionStorage.getItem(key);
      if (!raw) throw new Error();
      const marker = JSON.parse(raw);
      const result = await request('recover_review', marker);
      sessionStorage.removeItem(key);
      setRecovery(false);
      setNotice(result.message);
      await refresh();
    } catch {
      setNotice('Review recovery unavailable. Keep this request and contact the event lead.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="organizer-space-card">
      <h2>Parent texts</h2>
      <p>
        Attendance saves independently. Provider acceptance is not delivery or proof of reading. SMS
        is optional and never changes admission clearance.
      </p>
      <p role="status">{notice}</p>
      {recovery && (
        <button disabled={busy} onClick={recover}>
          Resolve interrupted notice review
        </button>
      )}
      <button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void refresh()
            .catch((e) => setNotice(e.message))
            .finally(() => setBusy(false));
        }}
      >
        Refresh messaging status
      </button>
      {health && (
        <p role="status">
          Worker last checked: {health.last_worker_sweep || 'never'}. Pending: {health.pending}.
          Acceptance unknown: {health.acceptance_unknown}. Authorized segments:{' '}
          {health.segments_authorized}/{health.segment_budget}.
          {health.acceptance_unknown > 0 ? ' Event lead review required.' : ''}
        </p>
      )}
      {snapshot && !snapshot.settings && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act('configure', {
              timezone,
              startsAt: starts,
              endsAt: ends,
              displayName: eventName,
              support,
              mode: 'shadow',
            });
          }}
        >
          <h3>Prepare event messaging</h3>
          <p>
            Use explicit UTC offsets for overnight events. Preparation captures notices without
            sending.
          </p>
          <label>
            Short event name
            <input
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              maxLength={80}
              required
            />
          </label>
          <label>
            IANA timezone
            <input value={timezone} onChange={(e) => setTimezone(e.target.value)} required />
          </label>
          <label>
            Starts at (ISO timestamp with offset)
            <input
              placeholder="2027-04-24T22:00:00-07:00"
              value={starts}
              onChange={(e) => setStarts(e.target.value)}
              required
            />
          </label>
          <label>
            Ends at (ISO timestamp with offset)
            <input
              placeholder="2027-04-25T03:00:00-07:00"
              value={ends}
              onChange={(e) => setEnds(e.target.value)}
              required
            />
          </label>
          <label>
            Support contact
            <input
              value={support}
              onChange={(e) => setSupport(e.target.value)}
              maxLength={160}
              required
            />
          </label>
          <button disabled={busy}>Prepare without sending</button>
        </form>
      )}
      {snapshot?.settings && (
        <>
          <p>
            Mode: <strong>{snapshot.settings.mode}</strong>. Ordinary notice freshness: 10 minutes.
            Two distinct recipients per attendee.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              act('configure', { mode: 'disabled', timezone: snapshot.settings!.timezone })
            }
          >
            Pause messaging
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act('invite', {
                attendeeId: attendee,
                phone,
                displayName: name,
                reference,
                approved,
              });
            }}
          >
            <h3>Approve a recipient and create invitation</h3>
            <label>
              Attendee
              <select value={attendee} onChange={(e) => setAttendee(e.target.value)} required>
                {roster.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Student name for texts
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
              />
            </label>
            <label>
              Approved US mobile number
              <input
                type="tel"
                autoComplete="off"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </label>
            <label>
              External relationship review reference
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={200}
                required
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={approved}
                onChange={(e) => setApproved(e.target.checked)}
              />{' '}
              I reviewed authorization for this student and this exact phone. OTP alone does not
              establish guardianship.
            </label>
            <button disabled={busy || !approved || !!invitation}>Create private invitation</button>
          </form>
          {invitation && (
            <div>
              <p>Shown once. Share privately using the approved contact process.</p>
              <textarea
                readOnly
                value={invitation}
                aria-label="Private guardian invitation"
                style={{ width: '100%', wordBreak: 'break-all' }}
              />
              <button onClick={() => setInvitation('')}>I saved the invitation</button>
            </div>
          )}
          <h3>Contact coverage</h3>
          {snapshot.contacts.length === 0 && <p>No approved contacts yet.</p>}
          {snapshot.contacts.map((c) => (
            <article key={c.id}>
              <strong>
                {c.display_name} · phone ending {c.suffix}
              </strong>
              <p>
                {c.revoked
                  ? 'Revoked'
                  : `Relationship approved · phone ${c.verified ? 'verified' : 'not verified'} · consent ${c.consent} · ${c.eligible ? 'eligible' : 'not eligible'}`}
              </p>
              <button
                disabled={busy || c.revoked}
                onClick={() => act('revoke', { associationId: c.id })}
              >
                Withdraw or replace this phone
              </button>
              <button
                disabled={busy || c.revoked}
                onClick={() => act('wrong_number', { associationId: c.id })}
              >
                Report wrong number and stop this sender
              </button>
            </article>
          ))}
          <h3>Notices and exceptions</h3>
          <p>
            {snapshot.intents.length} captured attendance sources. {snapshot.deliveries.length}{' '}
            recipient notices. Disabled/no-recipient sources are retained without claiming anyone
            was notified.
          </p>
          {snapshot.deliveries.map((d) => (
            <article key={d.id} style={{ borderTop: '1px solid #ddd', paddingBlock: 12 }}>
              <strong>
                {d.student_name} · {d.kind} · phone ending {d.suffix}
              </strong>
              <p>
                {d.state.replaceAll('_', ' ')}
                {d.reason ? ` · ${d.reason.replaceAll('_', ' ')}` : ''}
              </p>
              {d.state === 'review' && (
                <>
                  <p>
                    {(() => {
                      try {
                        return noticeBody(d.kind, d.student_name, d.event_name, d, d.timezone);
                      } catch {
                        return 'Display names need review before a notice can be rendered.';
                      }
                    })()}
                  </p>
                  <p>
                    Expires: {d.deadline}. Prior acceptance may be uncertain; this is a separate
                    reviewed notice.
                  </p>
                  {snapshot.can_review && (
                    <>
                      <button disabled={busy || recovery} onClick={() => review(d, true)}>
                        Approve this notice
                      </button>
                      <button disabled={busy || recovery} onClick={() => review(d, false)}>
                        Decline this notice
                      </button>
                    </>
                  )}
                </>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}

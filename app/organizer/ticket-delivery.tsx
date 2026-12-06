'use client';
import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ticketEmail, ticketLink } from '@/lib/live/distribution';
import { postServer, serverAvailable } from '@/lib/live/server-api';
import { skipLabels } from '@/lib/live/bulk-email';

const refusals: Record<string, string> = {
  ticket_revoked: 'This ticket was replaced or revoked. Nothing was sent.',
  withdrawn: 'This attendee was withdrawn. Nothing was sent.',
  departed: 'This attendee has checked out. Nothing was sent.',
  archived: 'This event is archived. Nothing was sent.',
  retry_window_expired:
    'This email stayed unconfirmed for over 23 hours and cannot be retried safely. Check with the family before sending again.',
  access: 'You no longer have access to this event.',
};

/**
 * Sends one attendee's ticket through the server delivery pipeline. With a credential (a ticket
 * just issued here) it also shows the private link; without one it emails the attendee's current
 * recoverable ticket, which the server re-derives.
 */
export default function TicketDelivery({
  db,
  eventId,
  attendeeId,
  ticketId,
  credential,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  attendeeId: string;
  ticketId: string;
  credential?: string;
  onLockChange?: (locked: boolean) => void;
}) {
  const [link, setLink] = useState(''),
    [available, setAvailable] = useState(false),
    [recipient, setRecipient] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [attempt, setAttempt] = useState<{ recipient: string; idempotencyKey: string } | null>(null),
    [accepted, setAccepted] = useState(false),
    // The organizer-entered contact email, if any. It only prefills; sending still needs the tick.
    [savedEmail, setSavedEmail] = useState<string | null>(null);
  const working = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    if (credential) setLink(ticketLink(window.location.origin, credential));
    void serverAvailable('/api/tickets/email').then((v) => {
      if (alive.current) setAvailable(v);
    });
    return () => {
      alive.current = false;
    };
  }, [credential]);
  useEffect(() => {
    let current = true;
    void Promise.resolve(
      db
        .from('attendees')
        .select('email')
        .eq('id', attendeeId)
        .eq('event_id', eventId)
        .maybeSingle(),
    )
      .then(({ data, error }) => {
        const saved = !error && typeof data?.email === 'string' ? data.email : null;
        if (!current || !saved) return;
        setSavedEmail(saved);
        // Never replace something the organizer already typed.
        setRecipient((typed) => typed || saved);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [db, attendeeId, eventId]);
  useEffect(() => {
    onLockChange?.(busy || !!attempt);
  }, [busy, attempt, onLockChange]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (attempt || busy) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [attempt, busy]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNotice('Private ticket link copied. Share only with this attendee.');
    } catch {
      setNotice('Copy unavailable. Select and copy the private link below.');
    }
  }
  async function send() {
    if (working.current || !available || accepted) return;
    let next = attempt;
    try {
      if (!next) {
        if (!confirmed) return;
        next = { recipient: ticketEmail(recipient), idempotencyKey: crypto.randomUUID() };
      }
    } catch (error) {
      setNotice((error as Error).message);
      return;
    }
    working.current = true;
    setBusy(true);
    setAttempt(next);
    setNotice('Sending ticket email…');
    try {
      const response = await postServer(
        db,
        '/api/tickets/email',
        {
          action: 'deliver',
          eventId,
          confirmed: true,
          item: { attendeeId, ticketId, ...next },
        },
        25000,
      );
      if (!alive.current) return;
      const result = response.body.result as
        { outcome: string; reason?: string; status?: string } | undefined;
      const stop = (message: string) => {
        // Definitely not sent: the organizer may change the address and try again.
        setAttempt(null);
        setNotice(message);
      };
      if (!response.ok || !result) {
        if (response.body.code === 'uncertain' || response.status >= 500)
          setNotice(response.body.message ?? 'Email not confirmed. Retry the same email.');
        else stop(response.body.message ?? 'Email not sent.');
      } else if (result.outcome === 'skipped')
        stop(`Email not sent: ${skipLabels[result.reason ?? ''] ?? 'refused'}.`);
      else if (result.status === 'accepted') {
        setAccepted(true);
        setAttempt(null);
        setNotice('Email accepted by the email service. Inbox delivery is not confirmed.');
      } else if (result.status === 'failed')
        stop('The email service refused this email, so it was not sent. Check the address.');
      else if (result.status === 'refused')
        stop(refusals[result.reason ?? ''] ?? 'Email not sent.');
      else if (result.status === 'paused')
        setNotice(
          'The email service’s sending limit was reached. Nothing was sent. Retry this same email later.',
        );
      else if (result.status === 'in_progress')
        setNotice('This email is still being sent. Retry the same email in two minutes.');
      else setNotice('Email not confirmed. Keep this ticket open and retry the same email.');
    } catch {
      if (alive.current)
        setNotice('Email not confirmed. Keep this ticket open and retry the same email.');
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="ticket-delivery" aria-label="Share ticket">
      <h4>{credential ? 'Send to their phone' : 'Email this ticket'}</h4>
      {credential ? (
        <>
          <p>
            Share the private mobile ticket link, or email it to an address you have checked with
            the attendee. Anyone with the link can view this ticket.
          </p>
          <button disabled={!link} onClick={() => void copy()}>
            Copy private ticket link
          </button>
          <label>
            Private mobile ticket link
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
        </>
      ) : (
        <p>
          Email the attendee’s current ticket again. The QR code stays the same; anyone with the
          emailed link can view this ticket.
        </p>
      )}
      {available ? (
        <>
          <label>
            Ticket recipient email
            <input
              type="email"
              autoComplete="off"
              value={recipient}
              disabled={busy || !!attempt || accepted}
              onChange={(e) => {
                setRecipient(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>
          {savedEmail && (
            <p className="live-note">
              {recipient.trim().toLowerCase() === savedEmail
                ? 'Filled in from the contact email saved for this attendee. It was entered by an organizer and is not verified; check it before sending.'
                : `The saved contact email is ${savedEmail}. You are sending to a different address.`}
            </p>
          )}
          <label className="ticket-consent">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy || !!attempt || accepted}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I checked this address and have permission to send this attendee’s ticket.
          </label>
          <button
            disabled={busy || accepted || (!attempt && (!confirmed || !recipient.trim()))}
            onClick={() => void send()}
          >
            {busy
              ? 'Sending…'
              : attempt
                ? 'Retry same email'
                : accepted
                  ? 'Email accepted'
                  : 'Email ticket'}
          </button>
          {attempt && !busy && (
            <>
              <p>
                Email remains unconfirmed. Keep the same request when retrying. If the recipient is
                wrong, stop here and replace the ticket from attendee details to invalidate the
                shared link.
              </p>
              <button
                className="secondary-button"
                onClick={() => {
                  setAttempt(null);
                  setAccepted(true);
                  setNotice(
                    'Stopped retrying. The email may have been sent. Replace this ticket if its recipient was wrong.',
                  );
                }}
              >
                Stop retrying and review ticket
              </button>
            </>
          )}
        </>
      ) : (
        <p>
          Email delivery is not set up on this server.{' '}
          {credential
            ? 'Copy the link or print the ticket.'
            : 'Print or replace the ticket instead.'}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

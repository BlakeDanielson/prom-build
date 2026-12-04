'use client';
import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ticketEmail, ticketLink } from '@/lib/live/distribution';
export default function TicketDelivery({
  db,
  eventId,
  attendeeId,
  credential,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  attendeeId: string;
  credential: string;
  onLockChange?: (locked: boolean) => void;
}) {
  const [link, setLink] = useState(''),
    [available, setAvailable] = useState(false),
    [recipient, setRecipient] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [attempt, setAttempt] = useState<{ recipient: string; requestId: string } | null>(null),
    [accepted, setAccepted] = useState(false);
  const working = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    setLink(ticketLink(window.location.origin, credential));
    void fetch('/api/tickets/email', { cache: 'no-store' })
      .then((r) => r.json())
      .then((v) => {
        if (alive.current) setAvailable(v.available === true);
      })
      .catch(() => {});
    return () => {
      alive.current = false;
    };
  }, [credential]);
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
        next = { recipient: ticketEmail(recipient), requestId: crypto.randomUUID() };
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
      const { data, error } = await db.auth.getSession();
      if (error || !data.session) throw new Error();
      const response = await fetch('/api/tickets/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({
          eventId,
          attendeeId,
          credential,
          recipient: next.recipient,
          requestId: next.requestId,
          confirmed: true,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json();
      if (!alive.current) return;
      if (response.ok && result.accepted === true) {
        setAccepted(true);
        setAttempt(null);
        setNotice('Email accepted by the provider. Inbox delivery is not confirmed.');
      } else {
        setNotice(result.message ?? 'Email not confirmed. Retry the same request.');
      }
    } catch {
      if (alive.current)
        setNotice('Email not confirmed. Keep this ticket open and retry the same request.');
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="ticket-delivery" aria-label="Share ticket">
      <h4>Send to their phone</h4>
      <p>
        Share the private mobile ticket link, or email it to an address you have checked with the
        attendee. Anyone with the link can view this ticket.
      </p>
      <button disabled={!link} onClick={() => void copy()}>
        Copy private ticket link
      </button>
      <label>
        Private mobile ticket link
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
      </label>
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
        <p>Email delivery is not configured. Copy the link or print the ticket.</p>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

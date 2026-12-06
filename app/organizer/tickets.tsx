'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import TicketDelivery from './ticket-delivery';
import TicketEmailHistory from './ticket-email-history';
import { postServer, serverAvailable } from '@/lib/live/server-api';
import type { SupabaseClient } from '@supabase/supabase-js';
type Person = { id: string; name: string; external_id: string };
export default function Tickets({
  db,
  eventId,
  eventName,
  roster,
  attendeeId,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  eventName: string;
  roster: Person[];
  attendeeId?: string;
  onLockChange?: (locked: boolean) => void;
}) {
  const [selected, setSelected] = useState(attendeeId ?? ''),
    // Active tickets by attendee; recoverable ones can be re-derived and emailed by the server.
    [active, setActive] = useState<Map<string, { id: string; recoverable: boolean }>>(new Map()),
    [issuing, setIssuing] = useState<boolean | null>(null),
    // Kept while a request is unconfirmed, so a retry asks for the same ticket id.
    [pending, setPending] = useState<{
      attendeeId: string;
      ticketId: string;
      replace: boolean;
    } | null>(null),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const [issued, setIssued] = useState<{
      person: Person;
      credential: string;
      ticketId: string;
    } | null>(null),
    [replace, setReplace] = useState(false),
    [confirmRevoke, setConfirmRevoke] = useState(false),
    [departed, setDeparted] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [deliveryLocked, setDeliveryLocked] = useState(false);
  useEffect(() => {
    onLockChange?.(busy || deliveryLocked || !!pending);
  }, [busy, deliveryLocked, pending, onLockChange]);
  useEffect(() => {
    let current = true;
    void serverAvailable('/api/tickets/issue').then((v) => {
      if (current) setIssuing(v);
    });
    return () => {
      current = false;
    };
  }, []);
  const load = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('tickets')
        .select('attendee_id,id,key_version')
        .eq('event_id', eventId)
        .is('revoked_at', null);
      if (error) throw error;
      if (attendeeId) {
        const result = await db.rpc('door_snapshot', { p_event: eventId });
        if (result.error || !Array.isArray(result.data?.attendees))
          throw result.error ?? new Error('Attendance unavailable');
        const person = result.data.attendees.find((p: { id: string }) => p.id === attendeeId);
        if (!person) throw new Error('Attendee unavailable');
        setDeparted(person.status === 'departed');
      }
      setActive(
        new Map(
          data.map((row) => [
            row.attendee_id,
            { id: row.id as string, recoverable: row.key_version != null },
          ]),
        ),
      );
      setReady(true);
    } catch {
      setReady(false);
      setNotice('Could not load ticket status. Refresh before issuing.');
    }
  }, [db, eventId, attendeeId]);
  useEffect(() => {
    void load();
  }, [load]);
  const person = roster.find((row) => row.id === selected);
  const activeTicket = person ? active.get(person.id) : undefined;
  async function issue(replaceTicket: boolean) {
    if (!person || busy || !ready || departed || !issuing) return;
    const request =
      pending && pending.attendeeId === person.id
        ? pending
        : { attendeeId: person.id, ticketId: crypto.randomUUID(), replace: replaceTicket };
    setBusy(true);
    setIssued(null);
    setNotice('');
    setPending(request);
    try {
      const { ok, status, body } = await postServer(db, '/api/tickets/issue', {
        action: 'single',
        eventId,
        ...request,
      });
      if (ok && typeof body.credential === 'string') {
        setPending(null);
        setIssued({ person, credential: body.credential, ticketId: body.ticketId });
        setNotice(
          'Ticket issued. Download, print or email it now. The server can email this ticket again later.',
        );
      } else if (status >= 500 && body.code !== 'unavailable') {
        setNotice(
          'Ticket not confirmed. Retry this same request; it will not create a second ticket.',
        );
      } else {
        setPending(null);
        setNotice(
          body.code === 'withdrawn'
            ? 'This attendee was withdrawn. Restore them before issuing a ticket.'
            : body.code === 'unavailable'
              ? 'Ticket issuing is not set up on this server yet.'
              : body.code === 'active_ticket'
                ? 'Another ticket was issued meanwhile. Refresh status before replacing it.'
                : 'Ticket not issued. Departed attendees cannot receive a new ticket. Refresh status before retrying.',
        );
      }
      await load();
    } catch {
      setNotice(
        'Ticket not confirmed. Retry this same request; it will not create a second ticket.',
      );
    } finally {
      setReplace(false);
      setBusy(false);
    }
  }
  async function revoke() {
    if (!person || busy) return;
    setBusy(true);
    try {
      const { error } = await db.rpc('revoke_ticket', { p_event: eventId, p_attendee: person.id });
      if (error)
        setNotice('Revocation not confirmed. Retry before assuming the ticket is invalid.');
      else {
        setIssued(null);
        setReplace(false);
        setNotice('QR ticket revoked. Roster lookup remains available to authorized door staff.');
        await load();
      }
    } catch {
      setNotice('Revocation not confirmed. Check your connection and retry.');
    } finally {
      setBusy(false);
      setConfirmRevoke(false);
    }
  }
  function download() {
    if (!canvas.current || !issued) return;
    const link = document.createElement('a');
    link.download = `schoolstub-ticket-${issued.person.external_id.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    link.href = canvas.current.toDataURL('image/png');
    link.click();
  }
  return (
    <section aria-label="QR tickets">
      <h3>QR tickets</h3>
      <p>
        New tickets can be emailed again later. Replace a lost or misdirected ticket to invalidate
        the original. Share only with this attendee.
      </p>
      {!attendeeId && (
        <label>
          Ticket attendee
          <select
            disabled={busy || deliveryLocked || !!pending}
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              setIssued(null);
              setReplace(false);
              setNotice('');
            }}
          >
            <option value="">Choose attendee</option>
            {roster.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.external_id}
              </option>
            ))}
          </select>
        </label>
      )}
      <button className="text-button" disabled={busy || deliveryLocked} onClick={() => void load()}>
        Refresh ticket status
      </button>
      {issuing === false && (
        <p className="live-note">
          Ticket issuing is not set up on this server yet. Existing tickets keep working.
        </p>
      )}
      {pending && !busy && (
        <div className="organizer-space-banner">
          <p>The last ticket request was not confirmed.</p>
          <button onClick={() => void issue(pending.replace)}>Retry this same request</button>
        </div>
      )}
      {person && ready && (
        <>
          <p>
            {!activeTicket
              ? 'No active QR ticket.'
              : activeTicket.recoverable
                ? 'An active QR ticket exists. It can be emailed again below; replace it if it was lost or sent to the wrong person.'
                : 'An active older QR ticket exists. Tickets issued before December 2026 cannot be shown or emailed again; replace it to email a new one.'}
          </p>
          {activeTicket ? (
            <>
              <button
                disabled={busy || deliveryLocked || departed || !issuing || !!pending}
                onClick={() => {
                  setReplace(true);
                  setConfirmRevoke(false);
                }}
              >
                Replace QR ticket
              </button>{' '}
              <button
                className="secondary-button"
                disabled={busy || deliveryLocked}
                onClick={() => {
                  setConfirmRevoke(true);
                  setReplace(false);
                }}
              >
                Revoke QR ticket
              </button>
            </>
          ) : (
            <button
              disabled={busy || deliveryLocked || departed || !issuing || !!pending}
              onClick={() => void issue(false)}
            >
              Issue QR ticket
            </button>
          )}
        </>
      )}
      {departed && <p>This attendee has departed. A new ticket cannot be issued.</p>}
      {confirmRevoke && (
        <div className="live-note">
          <p>
            Revoke this QR ticket? The code will stop working. Authorized staff can still use roster
            lookup.
          </p>
          <button disabled={busy || deliveryLocked} onClick={() => void revoke()}>
            Confirm revocation
          </button>
          <button
            className="secondary-button"
            disabled={busy || deliveryLocked}
            onClick={() => setConfirmRevoke(false)}
          >
            Cancel revocation
          </button>
        </div>
      )}
      {replace && (
        <div className="organizer-space-banner">
          <p>
            The previous code will stop working immediately. Attendance history will stay unchanged.
          </p>
          <button disabled={busy || deliveryLocked} onClick={() => void issue(true)}>
            Confirm replacement
          </button>{' '}
          <button disabled={busy || deliveryLocked} onClick={() => setReplace(false)}>
            Cancel replacement
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {issued && (
        <>
          <div className="ticket-card">
            <h4>{eventName}</h4>
            <strong>{issued.person.name}</strong>
            <p>{issued.person.external_id}</p>
            <QRCodeCanvas
              ref={canvas}
              value={issued.credential}
              size={320}
              marginSize={4}
              level="M"
              title="Private Schoolstub ticket"
            />
            <p>Present this code to event staff. Keep it private.</p>
          </div>
          <button onClick={download}>Download QR image</button>{' '}
          <button onClick={() => window.print()}>Print ticket</button>
          <label>
            Ticket code
            <input readOnly value={issued.credential} onFocus={(e) => e.target.select()} />
          </label>
          <TicketDelivery
            key={issued.credential}
            db={db}
            eventId={eventId}
            attendeeId={issued.person.id}
            ticketId={issued.ticketId}
            credential={issued.credential}
            onLockChange={setDeliveryLocked}
          />
        </>
      )}
      {person && ready && !issued && !replace && activeTicket?.recoverable && !departed && (
        <TicketDelivery
          key={activeTicket.id}
          db={db}
          eventId={eventId}
          attendeeId={person.id}
          ticketId={activeTicket.id}
          onLockChange={setDeliveryLocked}
        />
      )}
      <p className="live-note">A QR ticket does not verify payment, agreements, or identity.</p>
      {attendeeId && <TicketEmailHistory db={db} eventId={eventId} attendeeId={attendeeId} />}
    </section>
  );
}

'use client';
import { useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseTicketBatch, type DistributedTicket } from '@/lib/live/distribution';
import TicketDelivery from './ticket-delivery';
type Person = { id: string; name: string; external_id: string };
export default function TicketBatch({
  db,
  eventId,
  eventName,
  eventDate,
  venue,
  roster,
  onLockChange,
}: {
  db: SupabaseClient;
  eventId: string;
  eventName: string;
  eventDate: string;
  venue: string;
  roster: Person[];
  onLockChange: (locked: boolean) => void;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [issued, setIssued] = useState<DistributedTicket[]>([]),
    [notice, setNotice] = useState(''),
    [ack, setAck] = useState(false),
    [sharing, setSharing] = useState<string | null>(null),
    [emailLocked, setEmailLocked] = useState(false);
  const working = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    onLockChange(busy || issued.length > 0);
  }, [busy, issued.length, onLockChange]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (busy || issued.length) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy, issued.length]);
  async function generate() {
    if (working.current || issued.length || !roster.length) return;
    working.current = true;
    setBusy(true);
    setNotice('Preparing tickets…');
    try {
      const { data, error } = await db.rpc('issue_ticket_batch', {
        p_event: eventId,
        p_attendees: roster.map((p) => p.id),
      });
      if (error) throw error;
      const result = parseTicketBatch(
        data,
        roster.map((p) => p.id),
      );
      if (!alive.current) return;
      setIssued(result.issued);
      setNotice(
        `${result.issued.length} new tickets ready. ${result.skipped.length} skipped because a ticket already exists or the attendee has departed. Existing tickets were not replaced.`,
      );
    } catch {
      if (alive.current)
        setNotice(
          'Batch not confirmed. Some tickets may have been issued. Retry to create only missing tickets; use attendee details to replace any ticket whose code was lost.',
        );
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="organizer-space-card" aria-label="Ticket distribution">
      <h2>Ticket distribution</h2>
      <p>
        Prepare printable tickets and private mobile links together. Existing active tickets stay
        valid; departed attendees are skipped.
      </p>
      {!open ? (
        <button disabled={!roster.length} onClick={() => setOpen(true)}>
          Prepare ticket batch
        </button>
      ) : (
        <>
          <p>
            Generate missing tickets for this event’s {roster.length} attendees. Ticket codes are
            available only in this view. Print or save as PDF before closing. Ticket issuance does
            not grant admission.
          </p>
          {!issued.length && (
            <button disabled={busy || !roster.length} onClick={() => void generate()}>
              {busy ? 'Preparing…' : 'Generate missing tickets'}
            </button>
          )}
          {notice && <p role="status">{notice}</p>}
          {issued.length > 0 && (
            <>
              <button disabled={emailLocked} onClick={() => window.print()}>
                Print ticket batch / Save PDF
              </button>
              <div className="ticket-batch">
                {issued.map((ticket) => (
                  <section key={ticket.id}>
                    <div className="ticket-card">
                      <h4>{eventName}</h4>
                      <p>
                        {eventDate} · {venue}
                      </p>
                      <strong>{ticket.name}</strong>
                      <p>{ticket.external_id}</p>
                      <QRCodeCanvas
                        value={ticket.credential}
                        size={320}
                        marginSize={4}
                        level="M"
                        title={`Private ticket for ${ticket.name}`}
                      />
                      <p>Present to event staff. Keep this ticket private.</p>
                      <p>Admission requires organizer clearance and an identity check.</p>
                    </div>
                    <button
                      disabled={emailLocked}
                      onClick={() => setSharing(sharing === ticket.id ? null : ticket.id)}
                    >
                      Share ticket for {ticket.name}
                    </button>
                    {sharing === ticket.id && (
                      <TicketDelivery
                        key={ticket.id}
                        db={db}
                        eventId={eventId}
                        attendeeId={ticket.id}
                        credential={ticket.credential}
                        onLockChange={setEmailLocked}
                      />
                    )}
                  </section>
                ))}
              </div>
              <label className="ticket-consent">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I
                saved or distributed these tickets, or understand that lost codes must be replaced.
              </label>
            </>
          )}
          <button
            className="secondary-button"
            disabled={busy || emailLocked || (issued.length > 0 && !ack)}
            onClick={() => {
              setIssued([]);
              setOpen(false);
              setAck(false);
              setNotice('');
              setSharing(null);
            }}
          >
            Close ticket batch
          </button>
        </>
      )}
    </section>
  );
}

'use client';
import { useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseTicketBatch, type DistributedTicket } from '@/lib/live/distribution';
import TicketDelivery from './ticket-delivery';
import { postServer, serverAvailable } from '@/lib/live/server-api';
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
    [issued, setIssued] = useState<(DistributedTicket & { ticket: string })[]>([]),
    [issuing, setIssuing] = useState<boolean | null>(null),
    [notice, setNotice] = useState(''),
    [ack, setAck] = useState(false),
    [sharing, setSharing] = useState<string | null>(null),
    [emailLocked, setEmailLocked] = useState(false);
  const working = useRef(false),
    alive = useRef(true),
    // New ticket ids per attendee, kept until the batch is confirmed so a retry replays it.
    requested = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    alive.current = true;
    void serverAvailable('/api/tickets/issue').then((v) => {
      if (alive.current) setIssuing(v);
    });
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
      if (!requested.current || roster.some((p) => !requested.current!.has(p.id)))
        requested.current = new Map(roster.map((p) => [p.id, crypto.randomUUID()]));
      const ids = roster.map((p) => p.id);
      const { ok, body } = await postServer(db, '/api/tickets/issue', {
        action: 'batch',
        eventId,
        items: ids.map((id) => ({ attendeeId: id, ticketId: requested.current!.get(id) })),
      });
      if (!ok) throw new Error(body.code ?? 'error');
      const result = parseTicketBatch(body, ids) as {
        issued: (DistributedTicket & { ticket: string })[];
        skipped: { id: string; reason: string }[];
      };
      requested.current = null;
      if (!alive.current) return;
      setIssued(result.issued);
      setNotice(
        `${result.issued.length} new tickets ready. ${result.skipped.length} skipped because a ticket already exists, the attendee was withdrawn or has departed. Existing tickets were not replaced.`,
      );
    } catch (error) {
      if (!alive.current) return;
      const code = (error as Error).message;
      if (code === 'unavailable') setIssuing(false);
      setNotice(
        code === 'unavailable'
          ? 'Ticket issuing is not set up on this server yet.'
          : code === 'archived' || code === 'access' || code === 'invalid'
            ? 'Batch not created. Refresh the workspace and try again.'
            : 'Batch not confirmed. Retry: the same request returns the same tickets and creates only missing ones.',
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
            Generate missing tickets for this event’s {roster.length} attendees. Print or save as
            PDF before closing; new tickets can also be emailed later from “Email tickets”. Ticket
            issuance does not grant admission.
          </p>
          {!issued.length && (
            <button disabled={busy || !roster.length || !issuing} onClick={() => void generate()}>
              {busy ? 'Preparing…' : 'Generate missing tickets'}
            </button>
          )}
          {issuing === false && !issued.length && (
            <p className="live-note">Ticket issuing is not set up on this server yet.</p>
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
                        ticketId={ticket.ticket}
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

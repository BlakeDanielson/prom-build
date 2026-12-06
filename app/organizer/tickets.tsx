'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import TicketDelivery from './ticket-delivery';
import TicketEmailHistory from './ticket-email-history';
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
    [active, setActive] = useState<string[]>([]),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const [issued, setIssued] = useState<{ person: Person; credential: string } | null>(null),
    [replace, setReplace] = useState(false),
    [confirmRevoke, setConfirmRevoke] = useState(false),
    [departed, setDeparted] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [deliveryLocked, setDeliveryLocked] = useState(false);
  useEffect(() => {
    onLockChange?.(busy || deliveryLocked);
  }, [busy, deliveryLocked, onLockChange]);
  const load = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('tickets')
        .select('attendee_id')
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
      setActive(data.map((row) => row.attendee_id));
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
  async function issue() {
    if (!person || busy || !ready || departed) return;
    setBusy(true);
    setIssued(null);
    setNotice('');
    try {
      const { data, error } = await db.rpc('issue_ticket', {
        p_event: eventId,
        p_attendee: person.id,
      });
      if (error)
        setNotice(
          error.code === 'P0003'
            ? 'This attendee was withdrawn. Restore them before issuing a ticket.'
            : 'Ticket not confirmed. Departed attendees cannot receive a new ticket. Refresh status before retrying.',
        );
      else {
        setIssued({ person, credential: data.credential });
        setNotice(
          'Ticket issued. Download or print it now; the private code cannot be retrieved later.',
        );
      }
      await load();
    } catch {
      setReady(false);
      setNotice(
        'Connection interrupted. Refresh status; replace the ticket if its code was not received.',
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
        Ticket codes are shown once. Replace a lost code to invalidate the original. Share only with
        this attendee.
      </p>
      {!attendeeId && (
        <label>
          Ticket attendee
          <select
            disabled={busy || deliveryLocked}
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
      {person && ready && (
        <>
          <p>
            {active.includes(person.id)
              ? 'An active QR ticket exists. Its original code cannot be retrieved; replace it if it has been lost.'
              : 'No active QR ticket.'}
          </p>
          {active.includes(person.id) ? (
            <>
              <button
                disabled={busy || deliveryLocked || departed}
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
            <button disabled={busy || deliveryLocked || departed} onClick={() => void issue()}>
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
          <button disabled={busy || deliveryLocked} onClick={() => void issue()}>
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
            credential={issued.credential}
            onLockChange={setDeliveryLocked}
          />
        </>
      )}
      <p className="live-note">A QR ticket does not verify payment, agreements, or identity.</p>
      {attendeeId && <TicketEmailHistory db={db} eventId={eventId} attendeeId={attendeeId} />}
    </section>
  );
}

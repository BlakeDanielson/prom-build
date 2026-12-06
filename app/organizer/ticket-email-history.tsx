'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorLabels, statusLabels } from '@/lib/live/bulk-email';

type Row = {
  id: string;
  recipient: string;
  created_at: string;
  label: string;
};

/** Ticket emails for one attendee: pipeline deliveries plus receipts from before December 2026. */
export default function TicketEmailHistory({
  db,
  eventId,
  attendeeId,
}: {
  db: SupabaseClient;
  eventId: string;
  attendeeId: string;
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const rev = ++revision.current;
    setBusy(true);
    setRows([]);
    setNotice('Loading email attempts…');
    try {
      const [deliveries, older] = await Promise.all([
        db
          .from('ticket_deliveries')
          .select('id,recipient,created_at,accepted_at,status,last_attempt_at,last_error,source')
          .eq('event_id', eventId)
          .eq('attendee_id', attendeeId)
          .order('created_at', { ascending: false })
          .limit(20),
        db
          .from('ticket_emails')
          .select('id,recipient,created_at,accepted_at')
          .eq('event_id', eventId)
          .eq('attendee_id', attendeeId)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);
      if (rev !== revision.current) return;
      if (deliveries.error || older.error) throw deliveries.error ?? older.error;
      const stale = (d: { status: string; last_attempt_at: string | null }) =>
        d.status === 'sending' &&
        !!d.last_attempt_at &&
        Date.now() - new Date(d.last_attempt_at).getTime() > 120000;
      const list: Row[] = [
        ...(deliveries.data ?? []).map((d) => {
          const status = stale(d) ? 'uncertain' : d.status;
          const why = status !== 'accepted' && d.last_error ? errorLabels[d.last_error] : '';
          return {
            id: d.id,
            recipient: d.recipient,
            created_at: d.created_at,
            label: `${statusLabels[status] ?? status}${why ? ` (${why})` : ''}${d.source === 'organizer_bulk' ? ' · bulk send' : ''}`,
          };
        }),
        ...(older.data ?? []).map((d) => ({
          id: d.id,
          recipient: d.recipient,
          created_at: d.created_at,
          label: d.accepted_at ? 'Provider accepted' : 'Acceptance unconfirmed',
        })),
      ]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 20);
      setRows(list);
      setNotice(list.length ? '' : 'No email attempts recorded.');
    } catch {
      if (rev === revision.current)
        setNotice('Email history unavailable. Refresh before deciding whether to send again.');
    } finally {
      if (rev === revision.current) setBusy(false);
    }
  }, [db, eventId, attendeeId]);
  useEffect(() => {
    void refresh();
    return () => {
      revision.current++;
    };
  }, [refresh]);
  return (
    <details className="ticket-email-history">
      <summary>Email attempts</summary>
      <p>
        Latest 20 attempts. “Accepted by the email service” does not confirm inbox delivery. An
        unconfirmed email may still have been sent; check before sending again.
      </p>
      <button className="text-button" disabled={busy} onClick={() => void refresh()}>
        Refresh email history
      </button>
      {notice && <p>{notice}</p>}
      <ul className="roster-list">
        {rows.map((row) => (
          <li key={row.id}>
            <strong>{row.recipient}</strong>
            <p>
              {row.label} · {new Date(row.created_at).toLocaleString()}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

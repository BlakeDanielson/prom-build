'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
type Receipt = { id: string; recipient: string; created_at: string; accepted_at: string | null };
export default function TicketEmailHistory({
  db,
  eventId,
  attendeeId,
}: {
  db: SupabaseClient;
  eventId: string;
  attendeeId: string;
}) {
  const [rows, setRows] = useState<Receipt[]>([]),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const rev = ++revision.current;
    setBusy(true);
    setRows([]);
    setNotice('Loading email attempts…');
    try {
      const { data, error } = await db
        .from('ticket_emails')
        .select('id,recipient,created_at,accepted_at')
        .eq('event_id', eventId)
        .eq('attendee_id', attendeeId)
        .order('created_at', { ascending: false })
        .limit(20);
      if (rev !== revision.current) return;
      if (error) throw error;
      setRows(data);
      setNotice(data.length ? '' : 'No email attempts recorded.');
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
        Latest 20 attempts. Provider acceptance does not confirm inbox delivery. An unconfirmed
        request may still have been sent; check before sending again.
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
              {row.accepted_at ? 'Provider accepted' : 'Acceptance unconfirmed'} ·{' '}
              {new Date(row.created_at).toLocaleString()}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

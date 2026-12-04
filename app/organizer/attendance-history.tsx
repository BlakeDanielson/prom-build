'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
type Entry = {
  id: string;
  attendee_id: string;
  action: string;
  actor_label: string;
  recorded_at: string;
  ticket_id: string | null;
  source?: string;
  reference?: string;
  reason?: string;
};
export default function AttendanceHistory({
  db,
  eventId,
  roster,
  expanded = false,
  limit,
  attendeeId,
}: {
  db: SupabaseClient;
  eventId: string;
  roster: { id: string; name: string; external_id: string }[];
  expanded?: boolean;
  limit?: number;
  attendeeId?: string;
}) {
  const [entries, setEntries] = useState<Entry[]>([]),
    [notice, setNotice] = useState('Loading history…'),
    [tick, setTick] = useState(0),
    [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setEntries([]);
    setStatus(null);
    setNotice('Loading history…');
    let scans = db
      .from('attendance_log')
      .select('id,attendee_id,action,actor_label,recorded_at,ticket_id')
      .eq('event_id', eventId)
      .order('recorded_at', { ascending: false });
    let adjustments = db
      .from('attendance_adjustments')
      .select('id,attendee_id,source,reference,reason,recorded_at')
      .eq('event_id', eventId)
      .order('recorded_at', { ascending: false });
    if (attendeeId) {
      scans = scans.eq('attendee_id', attendeeId);
      adjustments = adjustments.eq('attendee_id', attendeeId);
    }
    if (limit) {
      scans = scans.limit(limit);
      adjustments = adjustments.limit(limit);
    }
    Promise.all([scans, adjustments, db.rpc('door_snapshot', { p_event: eventId })])
      .then(([logs, changes, snapshot]) => {
        if (!alive) return;
        if (logs.error || changes.error) {
          setEntries([]);
          setNotice('History unavailable. Check access and retry.');
          return;
        }
        const all = [
          ...(logs.data ?? []),
          ...(changes.data ?? []).map((a) => ({
            ...a,
            action: 'adjustment',
            actor_label: 'Event lead',
            ticket_id: null,
          })),
        ].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));
        setEntries(limit ? all.slice(0, limit) : all);
        setNotice('');
        const current = snapshot.data?.attendees?.find((p: { id: string }) => p.id === attendeeId);
        if (!snapshot.error && current)
          setStatus(
            (
              { not_arrived: 'Not arrived', inside: 'Inside', departed: 'Departed' } as Record<
                string,
                string
              >
            )[current.status] ?? null,
          );
      })
      .catch(() => {
        if (alive) {
          setEntries([]);
          setNotice('History unavailable. Check access and retry.');
        }
      });
    return () => {
      alive = false;
    };
  }, [db, eventId, tick, attendeeId, limit]);
  const content = (
    <>
      <h2>{limit ? 'Recent attendance' : 'Attendance history'}</h2>
      {attendeeId && status && !notice && (
        <p>
          <span className="live-pill">{status}</span>
        </p>
      )}
      {!limit && (
        <p>
          Original scans and later adjustments are preserved. Current attendance reflects audited
          corrections.
        </p>
      )}
      <button className="text-button" onClick={() => setTick((value) => value + 1)}>
        Refresh history
      </button>
      {notice && <p role="status">{notice}</p>}
      <ul className="roster-list">
        {entries.map((entry) => {
          const person = roster.find((p) => p.id === entry.attendee_id);
          return (
            <li key={entry.id}>
              <strong>
                {person?.name ?? 'Attendee'} ·{' '}
                {entry.action === 'adjustment'
                  ? entry.source === 'paper'
                    ? 'Backup roster entry'
                    : 'Correction'
                  : entry.action === 'check_in'
                    ? 'Checked in'
                    : 'Checked out'}
              </strong>
              <span>
                {person?.external_id} · Recorded {new Date(entry.recorded_at).toLocaleString()} ·{' '}
                {entry.actor_label} ·{' '}
                {entry.action === 'adjustment'
                  ? entry.reference
                  : entry.ticket_id
                    ? 'QR ticket'
                    : 'Roster lookup'}
              </span>
              {entry.reason && <span>{entry.reason}</span>}
            </li>
          );
        })}
      </ul>
      {!notice && !entries.length && <p>No attendance recorded yet.</p>}
    </>
  );
  return expanded ? (
    <section>{content}</section>
  ) : (
    <details>
      <summary>Attendance history</summary>
      {content}
    </details>
  );
}

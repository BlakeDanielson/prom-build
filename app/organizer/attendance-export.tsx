'use client';
import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { attendanceCsv, paperRosterCsv, parseAttendanceExport } from '@/lib/live/attendance-export';
export default function AttendanceExport({ db, eventId }: { db: SupabaseClient; eventId: string }) {
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const alive = useRef(true),
    working = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function download(paper = false) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    try {
      const { data, error } = await db.rpc('export_attendance', { p_event: eventId });
      if (!alive.current) return;
      if (error) throw error;
      const report = parseAttendanceExport(data, eventId),
        csv = paper ? paperRosterCsv(report) : attendanceCsv(report);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `schoolstub-${paper ? 'paper-roster' : 'attendance'}-${eventId}-${report.exported_at.slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const inside = report.attendees.filter((p) => p.status === 'inside').length;
      setNotice(
        `Exported ${report.attendees.length} attendees, including ${inside} still inside, as of ${new Date(report.exported_at).toLocaleString()}.`,
      );
    } catch {
      if (alive.current)
        setNotice(
          'Export unavailable. No file was downloaded. Check access, connection and database setup, then retry.',
        );
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="organizer-space-card" aria-label="Attendance export">
      <h2>Attendance export</h2>
      <p>
        Download the full roster, readiness status, arrivals and departures. Times are in UTC; this
        is a snapshot, not a live headcount.
      </p>
      <button disabled={busy} onClick={() => void download()}>
        {busy ? 'Preparing export…' : 'Download attendance CSV'}
      </button>
      <button className="secondary-button" disabled={busy} onClick={() => void download(true)}>
        Download backup attendance roster CSV
      </button>
      <p>
        Print this backup attendance roster before the event. During an outage, record actual times,
        timezone and volunteer initials; afterward, the event lead enters each numbered row into
        Schoolstub. Printed readiness is a snapshot—confirm clearance changes with the lead.
      </p>
      {notice && <p role="status">{notice}</p>}
      <p className="scanner-help">
        Contains attendee names. Keep the file with your event’s authorized records. Private review
        notes and ticket codes are excluded.
      </p>
    </section>
  );
}

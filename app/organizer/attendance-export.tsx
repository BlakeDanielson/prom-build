'use client';
import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  attendanceCsv,
  paperRosterCsv,
  parseAttendanceExport,
  type AttendanceExport as Report,
} from '@/lib/live/attendance-export';
import { paperRosterRows, sameNameNote } from '@/lib/live/paper-roster';
export default function AttendanceExport({ db, eventId }: { db: SupabaseClient; eventId: string }) {
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [printable, setPrintable] = useState<Report | null>(null);
  const alive = useRef(true),
    working = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // A fresh snapshot every time: a printed roster never reuses an earlier download.
  async function preparePrint() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    setPrintable(null);
    try {
      const { data, error } = await db.rpc('export_attendance', { p_event: eventId });
      if (!alive.current) return;
      if (error) throw error;
      setPrintable(parseAttendanceExport(data, eventId));
    } catch {
      if (alive.current)
        setNotice(
          'Paper roster unavailable. Nothing was prepared. Check access, connection and database setup, then retry.',
        );
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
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
      <button className="secondary-button" disabled={busy} onClick={() => void preparePrint()}>
        Prepare printable paper roster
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
      {printable && <PaperRoster report={printable} onClose={() => setPrintable(null)} />}
      <p className="scanner-help">
        Contains attendee names. Keep the file with your event’s authorized records. Private review
        notes and ticket codes are excluded.
      </p>
    </section>
  );
}

function PaperRoster({ report, onClose }: { report: Report; onClose: () => void }) {
  const rows = paperRosterRows(report),
    printed = new Date(report.exported_at),
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
    repeated = rows.filter((row) => row.sameNameRows.length).length;
  return (
    <section className="paper-roster" aria-label="Printable paper roster">
      <div className="paper-roster-actions">
        <p role="status">
          Paper roster ready: {rows.length} attendees
          {repeated ? `, ${repeated} sharing a name with someone else` : ''}. Print it before the
          event and keep it at the door.
        </p>
        <button onClick={() => window.print()}>Print paper roster</button>
        <button className="secondary-button" onClick={onClose}>
          Close paper roster
        </button>
      </div>
      <header>
        <h3>{report.event.name}: backup door roster</h3>
        <p>
          {report.event.event_date} · {report.event.venue}
        </p>
        <p>
          Printed from Schoolstub {printed.toLocaleString()} ({zone}). Readiness and attendance are
          as of then; confirm clearance changes with the event lead.
        </p>
        <p>
          If Schoolstub is unavailable, write each arrival and departure time with your initials.
          Afterward the event lead enters each row with the reference “{report.exported_at} / row
          N”.
        </p>
      </header>
      <table>
        <thead>
          <tr>
            <th scope="col">Row</th>
            <th scope="col">Name</th>
            <th scope="col">Roster ID</th>
            <th scope="col">Readiness</th>
            <th scope="col">At print</th>
            <th scope="col">Arrived (time, initials)</th>
            <th scope="col">Left (time, initials)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.row} className={row.sameNameRows.length ? 'same-name' : undefined}>
              <td>{row.row}</td>
              <td>
                {row.name}
                {row.sameNameRows.length > 0 && (
                  <span className="same-name-note">{sameNameNote(row.sameNameRows)}</span>
                )}
              </td>
              <td>{row.external_id}</td>
              <td>{row.readiness}</td>
              <td>{row.attendance}</td>
              <td />
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="paper-roster-footer">
        Contains attendee names. Keep it with the event’s authorized records and return it to the
        event lead after the event.
      </p>
    </section>
  );
}

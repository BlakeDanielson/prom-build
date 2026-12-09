import { admissionLabel, type AdmissionStatus } from './admission';
import { attendanceLabels as statusLabels, paperRosterRows, sameNameNote } from './paper-roster';
type AttendanceStatus = 'not_arrived' | 'inside' | 'departed';
export type ExportAttendee = {
  attendee_id: string;
  external_id: string;
  name: string;
  admission_status: AdmissionStatus;
  status: AttendanceStatus;
  checked_in_at: string | null;
  checked_in_by: string | null;
  checked_out_at: string | null;
  checked_out_by: string | null;
  adjustment_count?: number;
  last_adjusted_at?: string | null;
};
export type AttendanceExport = {
  event: { id: string; name: string; event_date: string; venue: string };
  exported_at: string;
  attendees: ExportAttendee[];
};
function csvCell(value: string | null): string {
  let text = value ?? '';
  // Quote delimiters AND neutralize spreadsheet formulas, including whitespace-prefixed input.
  if (/^[\s\u0000-\u001f]*[=+\-@]/u.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function parseAttendanceExport(value: unknown, eventId: string): AttendanceExport {
  const data = value as AttendanceExport;
  if (
    !data ||
    data.event?.id !== eventId ||
    !['name', 'event_date', 'venue'].every(
      (k) => typeof data.event[k as keyof typeof data.event] === 'string',
    ) ||
    typeof data.exported_at !== 'string' ||
    !Number.isFinite(Date.parse(data.exported_at)) ||
    !Array.isArray(data.attendees)
  )
    throw new Error('Export unavailable');
  const ids = new Set<string>();
  for (const row of data.attendees) {
    if (
      !row ||
      !['attendee_id', 'external_id', 'name'].every(
        (k) => typeof row[k as keyof ExportAttendee] === 'string',
      ) ||
      !Object.hasOwn(statusLabels, row.status) ||
      !Object.hasOwn(admissionLabel, row.admission_status) ||
      ids.has(row.attendee_id)
    )
      throw new Error('Incomplete export');
    ids.add(row.attendee_id);
    for (const k of ['checked_in_at', 'checked_out_at', 'checked_in_by', 'checked_out_by'] as const)
      if (row[k] !== null && typeof row[k] !== 'string') throw new Error('Incomplete export');
  }
  return data;
}
export function attendanceCsv(data: AttendanceExport): string {
  const headers = [
    'Event',
    'Event date',
    'Venue',
    'Exported at (UTC)',
    'Attendee ID',
    'Roster ID',
    'Name',
    'Attendance',
    'Admission readiness',
    'Checked in at (UTC)',
    'Check-in operator',
    'Checked out at (UTC)',
    'Checkout operator',
    'Adjustment count',
    'Last adjusted at (UTC)',
  ];
  const rows = data.attendees.map((p) => [
    data.event.name,
    data.event.event_date,
    data.event.venue,
    new Date(data.exported_at).toISOString(),
    p.attendee_id,
    p.external_id,
    p.name,
    statusLabels[p.status],
    admissionLabel[p.admission_status],
    p.checked_in_at ? new Date(p.checked_in_at).toISOString() : null,
    p.checked_in_by,
    p.checked_out_at ? new Date(p.checked_out_at).toISOString() : null,
    p.checked_out_by,
    String(p.adjustment_count ?? 0),
    p.last_adjusted_at ? new Date(p.last_adjusted_at).toISOString() : null,
  ]);
  return (
    '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  );
}

export function paperRosterCsv(data: AttendanceExport): string {
  const headers = [
    'Event',
    'Event date',
    'Roster ID',
    'Name',
    'Name check',
    'Readiness at export',
    'Attendance at export',
    'Paper record reference',
    'Actual arrival',
    'Actual departure',
    'Timezone / UTC offset',
    'Volunteer initials',
    'Reconciled by',
  ];
  const rows = paperRosterRows(data).map((p) => [
    data.event.name,
    data.event.event_date,
    p.external_id,
    p.name,
    sameNameNote(p.sameNameRows),
    p.readiness,
    p.attendance,
    data.exported_at + ' / row ' + p.row,
    '',
    '',
    '',
    '',
    '',
  ]);
  return (
    '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  );
}

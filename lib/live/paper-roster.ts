import { admissionLabel } from './admission';
import type { AttendanceExport } from './attendance-export';

export const attendanceLabels = {
  not_arrived: 'Not arrived',
  inside: 'Inside',
  departed: 'Departed',
};

// The printed backup roster. Row numbers follow the export order, so they match the paper record
// references in the backup roster CSV ("<snapshot time> / row N") that the event lead enters later.
export type PaperRosterRow = {
  row: number;
  name: string;
  external_id: string;
  readiness: string;
  attendance: string;
  /** Other rows with the same name, so a volunteer checks the roster ID before marking one. */
  sameNameRows: number[];
};

/** Names that read the same on paper: case, accents, spacing and punctuation are ignored. */
export function paperNameKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function paperRosterRows(data: AttendanceExport): PaperRosterRow[] {
  const rows = new Map<string, number[]>();
  data.attendees.forEach((person, i) => {
    const key = paperNameKey(person.name);
    rows.set(key, [...(rows.get(key) ?? []), i + 1]);
  });
  return data.attendees.map((person, i) => ({
    row: i + 1,
    name: person.name,
    external_id: person.external_id,
    readiness: admissionLabel[person.admission_status],
    attendance: attendanceLabels[person.status],
    sameNameRows: (rows.get(paperNameKey(person.name)) ?? []).filter((row) => row !== i + 1),
  }));
}

export function sameNameNote(rows: number[]): string {
  if (!rows.length) return '';
  return `Same name as row${rows.length > 1 ? 's' : ''} ${rows.join(', ')}. Check the roster ID.`;
}

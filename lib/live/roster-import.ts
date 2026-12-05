/**
 * Roster CSV import: read any spreadsheet export, map its columns, then plan the import.
 * Every value stays plain text. Nothing is evaluated as a formula or HTML; values that start
 * with =, +, -, @ are stored as typed and escaped by every CSV export.
 */
export type RosterEntry = { external_id: string; name: string; email?: string | null };

export const MAX_CSV_CHARACTERS = 500_000;
export const MAX_ROSTER_ROWS = 200;
export const MAX_COLUMNS = 100;

export type Delimiter = ',' | ';' | '\t';
export type CsvRow = { row: number; values: string[] };
/** `row` is the spreadsheet row number: the header is row 1 and blank rows still count. */
export type CsvTable = { headers: string[]; rows: CsvRow[]; delimiter: Delimiter };

/** One address, trimmed and lower-cased, or null when blank. ASCII only, matching the database. */
export function attendeeEmail(value: string | null | undefined): string | null {
  const email = (value ?? '').trim();
  if (!email) return null;
  if (
    email.length > 254 ||
    email.split('@')[0].length > 64 ||
    !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/.test(
      email,
    )
  )
    throw new Error(
      /[,;\s]/.test(email) && email.split('@').length > 2
        ? 'Enter only one email address.'
        : 'Enter one valid email address, or leave it blank.',
    );
  return email.toLowerCase();
}

export const MAX_FILE_BYTES = 2_000_000;

/**
 * Turns a chosen file into text. Handles UTF-8 (with or without BOM), the UTF-16 "Unicode text"
 * that Excel can save, and older Windows exports; refuses workbooks with a plain explanation.
 */
export function decodeCsvBytes(bytes: Uint8Array): string {
  if (bytes.length > MAX_FILE_BYTES)
    throw new Error('This file is too large for a roster of up to 200 attendees.');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)
    throw new Error(
      'This looks like an Excel or Numbers workbook. In your spreadsheet, save or download it as CSV, then choose that file.',
    );
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Not valid UTF-8: most likely an older Windows spreadsheet export.
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Picks the separator used most in the header line (outside quotes). Commas win ties. */
function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && c in counts) counts[c as Delimiter]++;
  }
  return (Object.keys(counts) as Delimiter[]).reduce((best, next) =>
    counts[next] > counts[best] ? next : best,
  );
}

/** Splits CSV text into a header row and numbered data rows. Throws a plain-language error. */
export function readCsv(source: string): CsvTable {
  if (source.length > MAX_CSV_CHARACTERS)
    throw new Error(
      `This file is too large. Use a CSV of at most ${MAX_CSV_CHARACTERS.toLocaleString('en-US')} characters.`,
    );
  if (source.includes('\u0000'))
    throw new Error('This does not look like a CSV file. Save the spreadsheet as CSV and retry.');
  const text = source.replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const records: string[][] = [];
  let record: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  const cell = () => {
    record.push(field);
    field = '';
    closed = false;
  };
  const line = () => {
    cell();
    records.push(record);
    record = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += c;
    } else if (c === delimiter) cell();
    else if (c === '\n' || c === '\r') {
      line();
      if (c === '\r' && text[i + 1] === '\n') i++;
    } else if (closed) {
      // Spaces after a closing quote are harmless; anything else means the quoting is broken.
      if (c !== ' ')
        throw new Error(
          `Row ${records.length + 1}: unexpected text after a closing quote. Check the CSV format.`,
        );
    } else if (c === '"') {
      if (field.trim())
        throw new Error(
          `Row ${records.length + 1}: quotes must surround the entire value. Check the CSV format.`,
        );
      field = '';
      quoted = true;
    } else field += c;
  }
  if (quoted)
    throw new Error(
      `Row ${records.length + 1}: a quoted value is missing its closing quote. Check the CSV format.`,
    );
  // A final line break should not create an extra row.
  if (field || record.length) line();
  const blank = (values: string[]) => values.every((value) => !value.trim());
  const headerIndex = records.findIndex((values) => !blank(values));
  if (headerIndex < 0) throw new Error('The CSV is empty. Include a header row and attendees.');
  const raw = records[headerIndex].map((value) => value.trim());
  // Spreadsheets often add empty trailing columns; ignore them.
  while (raw.length > 1 && !raw[raw.length - 1]) raw.pop();
  if (raw.length > MAX_COLUMNS) throw new Error(`Use a CSV with at most ${MAX_COLUMNS} columns.`);
  const rows = records
    .map((values, i) => ({ row: i + 1, values }))
    .slice(headerIndex + 1)
    .filter(({ values }) => !blank(values));
  if (!rows.length) throw new Error('The CSV has a header row but no attendees.');
  if (rows.length > MAX_ROSTER_ROWS)
    throw new Error(
      `This CSV has ${rows.length} attendees. Include between 1 and ${MAX_ROSTER_ROWS}.`,
    );
  return { headers: raw, rows, delimiter };
}

export type ColumnMapping = {
  externalId: number | null;
  name: number | null;
  firstName: number | null;
  lastName: number | null;
  email: number | null;
};
export type MappingField = keyof ColumnMapping;
export const emptyMapping: ColumnMapping = {
  externalId: null,
  name: null,
  firstName: null,
  lastName: null,
  email: null,
};

const simplify = (header: string) =>
  header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
// Ordered from most to least specific; a header matches the first list that contains it.
const known: Record<MappingField, string[]> = {
  externalId: [
    'external id',
    'roster id',
    'student id',
    'student number',
    'student no',
    'id number',
    'id no',
    'id',
    'school id',
    'local id',
    'sis id',
    'person id',
    'ticket id',
    'attendee id',
    'registration id',
  ],
  name: [
    'name',
    'full name',
    'student name',
    'attendee name',
    'guest name',
    'preferred name',
    'display name',
  ],
  firstName: [
    'first name',
    'first',
    'firstname',
    'given name',
    'forename',
    'student first name',
    'legal first name',
    'preferred first name',
  ],
  lastName: [
    'last name',
    'last',
    'lastname',
    'surname',
    'family name',
    'student last name',
    'legal last name',
  ],
  email: [
    'email',
    'e mail',
    'email address',
    'e mail address',
    'parent email',
    'parent e mail',
    'guardian email',
    'parent guardian email',
    'family email',
    'contact email',
    'student email',
    'attendee email',
    'mail',
  ],
};

export function isLegacyFormat(headers: string[]) {
  return headers.length === 2 && headers.includes('external_id') && headers.includes('name');
}

/**
 * Suggests a column for each field from common header names. A field is left unmapped when two
 * columns match equally, so the organizer chooses rather than the app guessing.
 */
export function suggestMapping(headers: string[]): {
  mapping: ColumnMapping;
  ambiguous: MappingField[];
} {
  const simple = headers.map(simplify);
  const mapping = { ...emptyMapping };
  const ambiguous: MappingField[] = [];
  const used = new Set<number>();
  for (const field of Object.keys(known) as MappingField[]) {
    for (const candidate of known[field]) {
      const matches = simple
        .map((header, index) => (header === candidate && !used.has(index) ? index : -1))
        .filter((index) => index >= 0);
      if (matches.length === 1) {
        mapping[field] = matches[0];
        used.add(matches[0]);
        break;
      }
      if (matches.length > 1) {
        ambiguous.push(field);
        break;
      }
    }
  }
  // A full name column is enough; do not also combine first and last names.
  if (mapping.name !== null) {
    mapping.firstName = null;
    mapping.lastName = null;
  }
  return { mapping, ambiguous };
}

/** Plain-language problems with the mapping itself, before any row is read. */
export function mappingProblems(mapping: ColumnMapping): string[] {
  const problems: string[] = [];
  if (mapping.externalId === null) problems.push('Choose the column that holds the roster ID.');
  if (mapping.name === null && mapping.firstName === null && mapping.lastName === null)
    problems.push('Choose a full name column, or first name and last name columns.');
  if (mapping.name !== null && (mapping.firstName !== null || mapping.lastName !== null))
    problems.push('Use either a full name column or first and last name columns, not both.');
  const chosen = Object.values(mapping).filter((index): index is number => index !== null);
  if (new Set(chosen).size !== chosen.length)
    problems.push('Each column can be used for only one field.');
  return problems;
}

export type RowProblem = { row: number; message: string };
export type MappedRoster = { entries: (RosterEntry & { row: number })[]; problems: RowProblem[] };

/** Applies a confirmed mapping. Problems are collected (with row numbers) rather than thrown. */
export function mapRoster(table: CsvTable, mapping: ColumnMapping): MappedRoster {
  const issues = mappingProblems(mapping);
  if (issues.length) throw new Error(issues.join(' '));
  const entries: MappedRoster['entries'] = [];
  const problems: RowProblem[] = [];
  const firstRow = new Map<string, number>();
  const value = (values: string[], index: number | null) =>
    index === null ? '' : (values[index] ?? '').trim();
  for (const { row, values } of table.rows) {
    const extra = values.slice(table.headers.length);
    if (extra.some((cell) => cell.trim())) {
      problems.push({
        row,
        message:
          'has more values than there are column headers. A value containing a comma or semicolon may need quotes.',
      });
      continue;
    }
    const external_id = value(values, mapping.externalId);
    const name =
      mapping.name !== null
        ? value(values, mapping.name)
        : [value(values, mapping.firstName), value(values, mapping.lastName)]
            .filter(Boolean)
            .join(' ');
    const rowProblems: string[] = [];
    if (!external_id) rowProblems.push('the roster ID is blank');
    else if (external_id.length > 80)
      rowProblems.push('the roster ID is longer than 80 characters');
    if (!name) rowProblems.push('the name is blank');
    else if (name.length > 120) rowProblems.push('the name is longer than 120 characters');
    let email: string | null = null;
    try {
      email = attendeeEmail(value(values, mapping.email));
    } catch {
      rowProblems.push(
        `"${value(values, mapping.email).slice(0, 80)}" is not one valid email address (fix it or leave it blank)`,
      );
    }
    if (external_id && firstRow.has(external_id))
      rowProblems.push(
        `roster ID "${external_id}" is also used on row ${firstRow.get(external_id)}`,
      );
    if (rowProblems.length) {
      problems.push({ row, message: `${rowProblems.join('; ')}.` });
      if (external_id && !firstRow.has(external_id)) firstRow.set(external_id, row);
      continue;
    }
    firstRow.set(external_id, row);
    entries.push({ row, external_id, name, email });
  }
  return { entries, problems };
}

/** The original strict format: exactly `external_id,name`. Throws the first problem. */
export function parseRosterCsv(source: string): RosterEntry[] {
  const table = readCsv(source);
  if (!isLegacyFormat(table.headers))
    throw new Error('Use exactly two column headers: external_id,name.');
  const { entries, problems } = mapRoster(table, {
    ...emptyMapping,
    externalId: table.headers.indexOf('external_id'),
    name: table.headers.indexOf('name'),
  });
  if (problems.length) throw new Error(`Row ${problems[0].row}: ${problems[0].message}`);
  return entries.map(({ external_id, name }) => ({ external_id, name }));
}

export type SavedAttendee = RosterEntry & { withdrawn_at?: string | null };
export type PlannedRow = RosterEntry & {
  row?: number;
  status: 'new' | 'saved' | 'saved_email_differs' | 'withdrawn' | 'name_conflict';
  saved_email?: string | null;
};
export type ImportPlan = {
  rows: PlannedRow[];
  additions: RosterEntry[];
  skipped: number;
  /** Saved attendees whose email in the file differs; their saved details are never changed. */
  emailDifferences: number;
  problems: string[];
};

/**
 * Compares mapped rows with the saved roster. Saved attendees are never changed by an import:
 * matching rows are skipped and a different email is only reported.
 */
export function planRosterImport(
  entries: (RosterEntry & { row?: number })[],
  existing: SavedAttendee[],
  capacity: number,
): ImportPlan {
  const saved = new Map(existing.map((person) => [person.external_id, person]));
  const rows: PlannedRow[] = [];
  const additions: RosterEntry[] = [];
  const problems: string[] = [];
  let skipped = 0,
    emailDifferences = 0;
  const where = (entry: { row?: number }) => (entry.row ? `Row ${entry.row}: r` : 'R');
  for (const entry of entries) {
    const match = saved.get(entry.external_id);
    const email = entry.email ?? null;
    if (!match) {
      additions.push({ external_id: entry.external_id, name: entry.name, email });
      rows.push({ ...entry, email, status: 'new' });
    } else if (match.withdrawn_at) {
      rows.push({ ...entry, email, status: 'withdrawn' });
      problems.push(
        `${where(entry)}oster ID "${entry.external_id}" belongs to ${match.name}, who was withdrawn. Restore them from their attendee page, or remove this row from the CSV.`,
      );
    } else if (match.name !== entry.name) {
      rows.push({ ...entry, email, status: 'name_conflict' });
      problems.push(
        `${where(entry)}oster ID "${entry.external_id}" is already saved as "${match.name}", not "${entry.name}". Correct the CSV, or edit the saved attendee first.`,
      );
    } else {
      skipped++;
      const savedEmail = match.email ?? null;
      const differs = email !== null && email !== savedEmail;
      if (differs) emailDifferences++;
      rows.push({
        ...entry,
        email,
        status: differs ? 'saved_email_differs' : 'saved',
        saved_email: savedEmail,
      });
    }
  }
  // Withdrawn attendees keep their roster ID but no longer use a place.
  const used = existing.filter((person) => !person.withdrawn_at).length;
  if (used + additions.length > capacity)
    problems.push(
      `This import adds ${additions.length} attendees, but the event limit of ${capacity} leaves ${Math.max(0, capacity - used)} places. Remove rows or raise the limit in Settings.`,
    );
  return { rows, additions, skipped, emailDifferences, problems };
}

/** Throwing form used where the first problem is enough. */
export function previewRosterImport(
  entries: RosterEntry[],
  existing: SavedAttendee[],
  capacity: number,
) {
  const plan = planRosterImport(entries, existing, capacity);
  if (plan.problems.length) throw new Error(plan.problems[0]);
  return { additions: plan.additions, skipped: plan.skipped };
}

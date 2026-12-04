export type RosterEntry = { external_id: string; name: string };

/** Strict two-column CSV; never evaluates spreadsheet formulas or HTML. */
export function parseRosterCsv(source: string): RosterEntry[] {
  if (source.length > 100_000) throw new Error('Use a CSV of at most 100,000 characters.');
  const text = source.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  const cell = () => {
    row.push(field);
    field = '';
    closed = false;
  };
  const line = () => {
    cell();
    if (row.length > 1 || row.some((value) => value.trim())) rows.push(row);
    row = [];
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
    } else if (c === ',') cell();
    else if (c === '\n' || c === '\r') {
      line();
      if (c === '\r' && text[i + 1] === '\n') i++;
    } else if (closed)
      throw new Error('Unexpected text after a closing quote. Check the CSV format.');
    else if (c === '"') {
      if (field) throw new Error('Quotes must surround the entire field.');
      quoted = true;
    } else field += c;
  }
  if (quoted) throw new Error('A quoted CSV field is missing its closing quote.');
  line();
  const headers = rows.shift()?.map((value) => value.trim());
  if (
    !headers ||
    headers.length !== 2 ||
    !headers.includes('external_id') ||
    !headers.includes('name')
  )
    throw new Error('Use exactly two column headers: external_id,name.');
  if (!rows.length || rows.length > 200) throw new Error('Include between 1 and 200 attendees.');
  const seen = new Set<string>();
  return rows.map((values, i) => {
    if (values.length !== 2) throw new Error(`Record ${i + 1} must have exactly two fields.`);
    const external_id = values[headers.indexOf('external_id')].trim();
    const name = values[headers.indexOf('name')].trim();
    if (!external_id || external_id.length > 80 || !name || name.length > 120)
      throw new Error(
        `Record ${i + 1}: use a roster ID of 1–80 characters and name of 1–120 characters.`,
      );
    if (seen.has(external_id))
      throw new Error(
        `Record ${i + 1}: roster ID "${external_id}" appears more than once in this CSV.`,
      );
    seen.add(external_id);
    return { external_id, name };
  });
}

export function previewRosterImport(
  entries: RosterEntry[],
  existing: (RosterEntry & { withdrawn_at?: string | null })[],
  capacity: number,
) {
  const saved = new Map(existing.map((person) => [person.external_id, person]));
  const additions: RosterEntry[] = [];
  let skipped = 0;
  for (const entry of entries) {
    const match = saved.get(entry.external_id);
    if (!match) additions.push(entry);
    else if (match.withdrawn_at)
      throw new Error(
        `Roster ID "${entry.external_id}" belongs to ${match.name}, who was withdrawn. Restore them from their attendee page, or remove this row from the CSV.`,
      );
    else if (match.name === entry.name) skipped++;
    else
      throw new Error(
        `Roster ID "${entry.external_id}" already belongs to a different name. Correct the CSV before importing.`,
      );
  }
  // Withdrawn attendees keep their roster ID but no longer use a place.
  const used = existing.filter((person) => !person.withdrawn_at).length;
  if (used + additions.length > capacity)
    throw new Error(
      `This import exceeds the event limit of ${capacity}. There are ${Math.max(0, capacity - used)} spaces remaining.`,
    );
  return { additions, skipped };
}

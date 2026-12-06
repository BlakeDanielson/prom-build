import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attendeeEmail,
  emptyMapping,
  isLegacyFormat,
  mapRoster,
  mappingProblems,
  parseRosterCsv,
  planRosterImport,
  previewRosterImport,
  readCsv,
  suggestMapping,
} from '../lib/live/roster-import';
import { attendanceCsv } from '../lib/live/attendance-export';

test('CSV handles BOM, reversed headers, CRLF, commas, escaped quotes and quoted newlines', () => {
  assert.deepEqual(
    parseRosterCsv('﻿name,external_id\r\n"Smith, Jane",001\r\n"Alex ""AJ""\nJones",002\r\n'),
    [
      { external_id: '001', name: 'Smith, Jane' },
      { external_id: '002', name: 'Alex "AJ"\nJones' },
    ],
  );
});
test('CSV rejects malformed, oversized, ambiguous and incomplete records', () => {
  for (const source of [
    '',
    'name,id\na,b',
    'external_id,name\na,"open',
    'external_id,name\na,"closed"x',
    'external_id,name\na,ba"d',
    'external_id,name\na,b,c',
    'external_id,name\na,',
    'external_id,name\n,',
    'external_id,name\na,b\na,c',
    'external_id,name\n' + 'x'.repeat(81) + ',name',
    'external_id,name\n1,' + 'x'.repeat(500_001),
    'external_id,name\n' + Array.from({ length: 201 }, (_, i) => `${i},Name`).join('\n'),
  ])
    assert.throws(() => parseRosterCsv(source));
});
test('preview skips repeats without modifying names, blocks conflicts and respects remaining capacity', () => {
  const existing = [{ external_id: '001', name: 'Jane' }];
  const entries = parseRosterCsv('external_id,name\n001,Jane\n002,Sam');
  assert.deepEqual(previewRosterImport(entries, existing, 2), {
    additions: [{ external_id: '002', name: 'Sam', email: null }],
    skipped: 1,
  });
  assert.throws(() => previewRosterImport(entries, existing, 1), /limit/);
  assert.throws(
    () => previewRosterImport([{ external_id: '001', name: 'Other' }], existing, 2),
    /already saved as "Jane"/,
  );
  assert.deepEqual(previewRosterImport(existing, existing, 1), { additions: [], skipped: 1 });
});
test('withdrawn attendees free their place but keep their roster ID', () => {
  const existing = [
    { external_id: '001', name: 'Jane', withdrawn_at: '2027-04-01T00:00:00Z' },
    { external_id: '002', name: 'Sam', withdrawn_at: null },
  ];
  assert.deepEqual(previewRosterImport([{ external_id: '003', name: 'Ana' }], existing, 2), {
    additions: [{ external_id: '003', name: 'Ana', email: null }],
    skipped: 0,
  });
  assert.throws(
    () => previewRosterImport([{ external_id: '001', name: 'Jane' }], existing, 5),
    /withdrawn. Restore them/,
  );
});

test('reads semicolon and tab exports, blank rows, trailing empty columns and keeps spreadsheet row numbers', () => {
  const semicolon = readCsv(
    '﻿Student ID;Last;First;\r\n\r\n1001;Rivera;Ana;\r\n;;;\r\n1002;"Lee; Jr";Bo;\r\n',
  );
  assert.equal(semicolon.delimiter, ';');
  assert.deepEqual(semicolon.headers, ['Student ID', 'Last', 'First']);
  assert.deepEqual(
    semicolon.rows.map((r) => r.row),
    [3, 5],
  );
  assert.deepEqual(semicolon.rows[1].values.slice(0, 3), ['1002', 'Lee; Jr', 'Bo']);
  const tab = readCsv('ID\tName\tEmail\n7\tFictional, Person\tPERSON@Example.TEST \n');
  assert.equal(tab.delimiter, '\t');
  assert.deepEqual(tab.rows[0].values, ['7', 'Fictional, Person', 'PERSON@Example.TEST ']);
  // Leading blank lines before the header are ignored; the header keeps its real row number.
  assert.deepEqual(readCsv('\n\nexternal_id,name\nA,B').rows[0].row, 4);
  // Spaces around a quoted value are tolerated.
  assert.deepEqual(readCsv('a,b\n "x" , "y"').rows[0].values, ['x', 'y']);
});

test('suggests mappings from common school and spreadsheet headers and leaves ties unmapped', () => {
  const headers = ['Student ID', 'First Name', 'Last', 'Grade', 'Parent Email', 'Notes'];
  assert.deepEqual(suggestMapping(headers), {
    mapping: { externalId: 0, name: null, firstName: 1, lastName: 2, email: 4 },
    ambiguous: [],
  });
  assert.deepEqual(suggestMapping(['ID', 'Full Name', 'E-mail']).mapping, {
    externalId: 0,
    name: 1,
    firstName: null,
    lastName: null,
    email: 2,
  });
  // A full name wins over first/last; two "Email" columns are left for the organizer to choose.
  const tie = suggestMapping(['Name', 'First Name', 'Email', 'email', 'Roster ID']);
  assert.deepEqual(tie.mapping, {
    externalId: 4,
    name: 0,
    firstName: null,
    lastName: null,
    email: null,
  });
  assert.deepEqual(tie.ambiguous, ['email']);
  assert.deepEqual(suggestMapping(['Grade', 'Homeroom']).mapping, emptyMapping);
  assert.equal(isLegacyFormat(['name', 'external_id']), true);
  assert.equal(isLegacyFormat(['external_id', 'name', 'email']), false);
});

test('mapping requires a roster ID and a name source, and one field per column', () => {
  assert.equal(mappingProblems(emptyMapping).length, 2);
  assert.match(
    mappingProblems({ ...emptyMapping, externalId: 0, name: 1, firstName: 2 }).join(),
    /not both/,
  );
  assert.match(
    mappingProblems({ ...emptyMapping, externalId: 0, name: 0 }).join(),
    /only one field/,
  );
  assert.deepEqual(mappingProblems({ ...emptyMapping, externalId: 0, lastName: 1 }), []);
  assert.throws(() => mapRoster(readCsv('a,b\n1,2'), emptyMapping), /roster ID/);
});

test('maps first and last names, normalizes email and reports every row problem with its row number', () => {
  const table = readCsv(
    [
      'Grade,Student ID,First Name,Last Name,Parent Email,Extra',
      '12,S-1, Ana , Rivera ,  Parent.One@Example.TEST ,x',
      '12,S-2,Bo,,,',
      '',
      '11,,Cy,Dee,,',
      '11,S-4,,,,',
      '11,S-1,Dup,Row,,',
      '11,S-6,Eve,Fay,one@example.test; two@example.test,',
      '11,S-7,Gus,Hal,not-an-email,',
      '11,S-8,Ivy,Jo,,,surplus',
      '11,S-9,' + 'x'.repeat(121) + ',,,',
    ].join('\n'),
  );
  const { entries, problems } = mapRoster(table, {
    externalId: 1,
    name: null,
    firstName: 2,
    lastName: 3,
    email: 4,
  });
  assert.deepEqual(entries, [
    { row: 2, external_id: 'S-1', name: 'Ana Rivera', email: 'parent.one@example.test' },
    { row: 3, external_id: 'S-2', name: 'Bo', email: null },
  ]);
  assert.deepEqual(
    problems.map((p) => p.row),
    [5, 6, 7, 8, 9, 10, 11],
  );
  assert.match(problems[0].message, /roster ID is blank/);
  assert.match(problems[1].message, /name is blank/);
  assert.match(problems[2].message, /also used on row 2/);
  assert.match(problems[3].message, /not one valid email/);
  assert.match(problems[4].message, /not-an-email/);
  assert.match(problems[5].message, /more values than there are column headers/);
  assert.match(problems[6].message, /longer than 120/);
});

test('formula prefixes and markup stay inert text and are escaped again on export', () => {
  const source =
    'id,name\n' +
    '"=1+1","=HYPERLINK(""https://example.test"",""Click"")"\n' +
    '+2,-cmd|calc\n' +
    '@SUM(A1),<img src=x onerror=alert(1)>\n';
  const entries = parseRosterCsv(source.replace('id,name', 'external_id,name'));
  assert.deepEqual(
    entries.map((e) => e.name),
    ['=HYPERLINK("https://example.test","Click")', '-cmd|calc', '<img src=x onerror=alert(1)>'],
  );
  assert.deepEqual(
    entries.map((e) => e.external_id),
    ['=1+1', '+2', '@SUM(A1)'],
  );
  const csv = attendanceCsv({
    event: { id: 'e', name: '=Event', event_date: '2027-04-30', venue: 'Hall' },
    exported_at: '2027-04-30T00:00:00Z',
    attendees: entries.map((e, i) => ({
      attendee_id: String(i),
      external_id: e.external_id,
      name: e.name,
      admission_status: 'pending',
      status: 'not_arrived',
      checked_in_at: null,
      checked_in_by: null,
      checked_out_at: null,
      checked_out_by: null,
    })),
  });
  for (const value of ['=1+1', '+2', '@SUM(A1)', '-cmd|calc', '=HYPERLINK', '=Event'])
    assert.ok(csv.includes(`"'${value}`), value);
  assert.ok(!/(^|,)"[=+\-@]/m.test(csv));
});

test('odd and hostile files fail with plain messages instead of hanging or guessing', () => {
  assert.throws(() => readCsv('\u0000\u0001binary'), /does not look like a CSV/);
  assert.throws(() => readCsv('a,b\n1,"never closed'), /Row 2: a quoted value is missing/);
  assert.throws(() => readCsv('a,b\n1,x"y'), /Row 2: quotes must surround/);
  assert.throws(() => readCsv('\n\n,,,\n'), /empty/);
  assert.throws(() => readCsv('Student ID,Name\n'), /no attendees/);
  assert.throws(
    () => readCsv(Array.from({ length: 101 }, (_, i) => `c${i}`).join(',') + '\n1'),
    /100 columns/,
  );
  assert.throws(() => readCsv('x'.repeat(500_001)), /too large/);
  // 200 attendees with many extra columns still fits.
  const wide =
    'ID,Name,' +
    Array.from({ length: 20 }, (_, i) => `Col ${i}`).join(',') +
    '\n' +
    Array.from(
      { length: 200 },
      (_, i) => `${i},Person ${i},` + Array.from({ length: 20 }, () => 'value').join(','),
    ).join('\n');
  assert.equal(readCsv(wide).rows.length, 200);
  // Deeply repeated quotes are linear, not catastrophic.
  const started = Date.now();
  readCsv('a,b\n1,"' + '""'.repeat(200_000) + '"');
  assert.ok(Date.now() - started < 1000);
});

test('email normalization accepts one plain address and refuses lists, display names and look-alikes', () => {
  assert.equal(attendeeEmail('  Parent+Prom@Example.TEST '), 'parent+prom@example.test');
  assert.equal(attendeeEmail(''), null);
  assert.equal(attendeeEmail('   '), null);
  assert.equal(attendeeEmail(null), null);
  for (const bad of [
    'a@b.c',
    'a@b',
    'a@@b.test',
    'a b@c.test',
    '"Parent" <p@example.test>',
    'one@example.test,two@example.test',
    'one@example.test; two@example.test',
    '.a@example.test',
    'a..b@example.test',
    'a@-.test',
    'a@example..test',
    'pаrent@example.test', // Cyrillic "а"
    'Kim@example.test', // Kelvin sign lower-cases to "k"
    'x'.repeat(65) + '@example.test',
    'a@' + 'b'.repeat(250) + '.test',
  ])
    assert.throws(() => attendeeEmail(bad), /email/, bad);
  assert.throws(() => attendeeEmail('one@example.test, two@example.test'), /only one/);
});

test('import plan keeps saved attendees unchanged and reports a different email', () => {
  const existing = [
    { external_id: 'S-1', name: 'Ana Rivera', email: 'old@example.test' },
    { external_id: 'S-2', name: 'Bo Lee', email: null },
    { external_id: 'S-3', name: 'Cy Dee', email: 'cy@example.test' },
    { external_id: 'S-4', name: 'Di Ek', withdrawn_at: '2027-04-01T00:00:00Z' },
  ];
  const plan = planRosterImport(
    [
      { row: 2, external_id: 'S-1', name: 'Ana Rivera', email: 'new@example.test' },
      { row: 3, external_id: 'S-2', name: 'Bo Lee', email: 'bo@example.test' },
      { row: 4, external_id: 'S-3', name: 'Cy Dee', email: null },
      { row: 5, external_id: 'S-5', name: 'Eve Fay', email: 'eve@example.test' },
    ],
    existing,
    10,
  );
  assert.deepEqual(
    plan.rows.map((r) => r.status),
    ['saved_email_differs', 'saved_email_differs', 'saved', 'new'],
  );
  assert.equal(plan.rows[0].saved_email, 'old@example.test');
  assert.deepEqual(plan.additions, [
    { external_id: 'S-5', name: 'Eve Fay', email: 'eve@example.test' },
  ]);
  assert.equal(plan.skipped, 3);
  assert.equal(plan.emailDifferences, 2);
  assert.deepEqual(plan.problems, []);
  const blocked = planRosterImport(
    [
      { row: 2, external_id: 'S-4', name: 'Di Ek' },
      { row: 3, external_id: 'S-1', name: 'Someone Else' },
      { row: 4, external_id: 'S-6', name: 'New' },
    ],
    existing,
    3,
  );
  assert.equal(blocked.problems.length, 3);
  assert.match(blocked.problems[0], /^Row 2: roster ID "S-4" belongs to Di Ek, who was withdrawn/);
  assert.match(blocked.problems[1], /^Row 3: .*already saved as "Ana Rivera"/);
  assert.match(blocked.problems[2], /event limit of 3 leaves 0 places/);
});

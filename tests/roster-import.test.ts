import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRosterCsv, previewRosterImport } from '../lib/live/roster-import';

test('CSV handles BOM, reversed headers, CRLF, commas, escaped quotes and quoted newlines', () => {
  assert.deepEqual(
    parseRosterCsv('\uFEFFname,external_id\r\n"Smith, Jane",001\r\n"Alex ""AJ""\nJones",002\r\n'),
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
    'x'.repeat(100001),
    'external_id,name\n' + Array.from({ length: 201 }, (_, i) => `${i},Name`).join('\n'),
  ])
    assert.throws(() => parseRosterCsv(source));
});
test('preview skips repeats without modifying names, blocks conflicts and respects remaining capacity', () => {
  const existing = [{ external_id: '001', name: 'Jane' }];
  const entries = parseRosterCsv('external_id,name\n001,Jane\n002,Sam');
  assert.deepEqual(previewRosterImport(entries, existing, 2), {
    additions: [{ external_id: '002', name: 'Sam' }],
    skipped: 1,
  });
  assert.throws(() => previewRosterImport(entries, existing, 1), /limit/);
  assert.throws(
    () => previewRosterImport([{ external_id: '001', name: 'Other' }], existing, 2),
    /different name/,
  );
  assert.deepEqual(previewRosterImport(existing, existing, 1), { additions: [], skipped: 1 });
});
test('withdrawn attendees free their place but keep their roster ID', () => {
  const existing = [
    { external_id: '001', name: 'Jane', withdrawn_at: '2027-04-01T00:00:00Z' },
    { external_id: '002', name: 'Sam', withdrawn_at: null },
  ];
  assert.deepEqual(previewRosterImport([{ external_id: '003', name: 'Ana' }], existing, 2), {
    additions: [{ external_id: '003', name: 'Ana' }],
    skipped: 0,
  });
  assert.throws(
    () => previewRosterImport([{ external_id: '001', name: 'Jane' }], existing, 5),
    /withdrawn. Restore them/,
  );
});

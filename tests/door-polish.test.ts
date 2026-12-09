import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  admissionRejection,
  parseTicketRefusal,
  statusRejection,
  ticketRejection,
} from '../lib/live/door-messages';
import { paperNameKey, paperRosterRows, sameNameNote } from '../lib/live/paper-roster';
import { paperRosterCsv, type AttendanceExport } from '../lib/live/attendance-export';

const person = {
  name: 'Fictional Guest',
  external_id: 'TEST-001',
  checked_in_at: '2027-05-01T02:05:00Z',
  checked_out_at: '2027-05-01T04:30:00Z',
};

test('every door refusal names the person and says no attendance changed', () => {
  const inside = statusRejection({ ...person, status: 'inside' }, 'check_in')!;
  assert.equal(inside.title, 'Already inside');
  assert.match(inside.detail, /^Fictional Guest checked in at .+\. No attendance changed\.$/);
  assert.deepEqual(inside.person, { name: 'Fictional Guest', external_id: 'TEST-001' });

  const left = statusRejection({ ...person, status: 'departed' }, 'check_in')!;
  assert.equal(left.title, 'Already left');
  assert.match(left.detail, /Re-entry is disabled\. No attendance changed\./);
  assert.equal(
    statusRejection({ ...person, status: 'departed' }, 'check_out')!.title,
    'Already left',
  );

  const early = statusRejection({ ...person, status: 'not_arrived' }, 'check_out')!;
  assert.equal(early.title, 'Not checked in');
  assert.match(early.detail, /Switch to Check in/);

  // The directions that can proceed open the confirmation card instead.
  assert.equal(statusRejection({ ...person, status: 'not_arrived' }, 'check_in'), null);
  assert.equal(statusRejection({ ...person, status: 'inside' }, 'check_out'), null);

  // A missing or unreadable time is left out rather than shown as "Invalid Date".
  assert.equal(
    statusRejection({ ...person, status: 'inside', checked_in_at: 'nope' }, 'check_in')!.detail,
    'Fictional Guest checked in. No attendance changed.',
  );

  const blocked = admissionRejection(person);
  assert.equal(blocked.title, 'Not cleared to enter');
  assert.match(blocked.detail, /^Do not admit Fictional Guest yet\./);
});

test('refused tickets say whose ticket it was only when this event issued it', () => {
  const named = { name: 'Fictional Guest', external_id: 'TEST-001' };
  assert.equal(
    ticketRejection(parseTicketRefusal({ reason: 'replaced', ...named })).title,
    'Old ticket',
  );
  assert.match(
    ticketRejection(parseTicketRefusal({ reason: 'replaced', ...named })).detail,
    /old ticket for Fictional Guest/,
  );
  assert.equal(
    ticketRejection(parseTicketRefusal({ reason: 'revoked', ...named })).title,
    'Ticket cancelled',
  );
  assert.equal(
    ticketRejection(parseTicketRefusal({ reason: 'withdrawn', ...named })).title,
    'Withdrawn',
  );

  const unknown = ticketRejection(parseTicketRefusal({ reason: 'unknown', ...named }));
  assert.equal(unknown.title, 'Ticket not recognized');
  assert.equal(unknown.person, undefined);
  assert.doesNotMatch(unknown.detail, /Fictional/);

  // An older database without the lookup, a failed lookup or a malformed answer: generic wording.
  for (const value of [null, {}, { reason: 'replaced' }, { reason: 'other', ...named }, 'x'])
    assert.equal(ticketRejection(parseTicketRefusal(value)).title, 'Ticket not accepted');
  assert.equal(
    ticketRejection(parseTicketRefusal({ reason: 'active' })).title,
    'Ticket not accepted',
  );
});

const report = (names: string[]): AttendanceExport => ({
  event: { id: 'event', name: 'Fictional prom', event_date: '2027-05-01', venue: 'Hall' },
  exported_at: '2027-04-30T18:00:00.000Z',
  attendees: names.map((name, i) => ({
    attendee_id: `id-${i}`,
    external_id: `TEST-00${i + 1}`,
    name,
    admission_status: 'cleared',
    status: 'not_arrived',
    checked_in_at: null,
    checked_in_by: null,
    checked_out_at: null,
    checked_out_by: null,
  })),
});

test('the paper roster flags people who share a name so the roster ID is checked', () => {
  assert.equal(paperNameKey('  José  Álvarez-Ruiz '), paperNameKey('jose alvarez ruiz'));
  const rows = paperRosterRows(
    report(['Jordan Lee', 'Avery Kim', 'jordan  lee', 'Sam Ortiz', 'Jordan Lee']),
  );
  assert.deepEqual(
    rows.map((row) => [row.row, row.sameNameRows]),
    [
      [1, [3, 5]],
      [2, []],
      [3, [1, 5]],
      [4, []],
      [5, [1, 3]],
    ],
  );
  assert.equal(rows[0].attendance, 'Not arrived');
  assert.equal(sameNameNote([]), '');
  assert.equal(sameNameNote([3]), 'Same name as row 3. Check the roster ID.');
  assert.equal(sameNameNote([3, 5]), 'Same name as rows 3, 5. Check the roster ID.');

  const csv = paperRosterCsv(report(['Jordan Lee', 'Avery Kim', 'Jordan Lee']));
  const [header, first, second] = csv.trim().split(/\r?\n/);
  assert.match(header, /"Name","Name check"/);
  assert.match(first, /"Jordan Lee","Same name as row 3\. Check the roster ID\."/);
  assert.match(second, /"Avery Kim",""/);
  assert.ok(first.includes('2027-04-30T18:00:00.000Z / row 1'));
});

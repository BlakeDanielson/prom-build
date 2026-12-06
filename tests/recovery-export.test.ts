import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {
  attendanceRecoveryKey,
  parsePendingAttendance,
  persistPendingAttendance,
  readPendingAttendance,
  clearPendingAttendance,
  type PendingAttendance,
} from '../lib/live/recovery';
import {
  attendanceCsv,
  parseAttendanceExport,
  type AttendanceExport,
} from '../lib/live/attendance-export';
const org = '10000000-0000-0000-0000-000000000001',
  otherOrg = '10000000-0000-0000-0000-000000000002';
const user = '00000000-0000-0000-0000-000000000001',
  otherUser = '00000000-0000-0000-0000-000000000002';
const event = '20000000-0000-0000-0000-000000000001',
  otherEvent = '20000000-0000-0000-0000-000000000002';
const person = '30000000-0000-0000-0000-000000000001',
  second = '30000000-0000-0000-0000-000000000002',
  third = '30000000-0000-0000-0000-000000000003';
test('recovery confirms exact actor writes, cancels delayed requests, and exports an isolated full roster', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) => {
    const result = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
      args,
    );
    return result.rows[0].result;
  };
  const organizer = async (id = user) =>
    db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${id}'`);
  const volunteer = async () => db.exec("reset role;set role anon;set request.jwt.claim.sub=''");
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${user}'),('${otherUser}');`,
    );
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    for (const file of readdirSync(migrations)
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
    await db.exec(
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${person}','${event}','TEST-001','Fictional One'),('${second}','${event}','TEST-002','Fictional Two'),('${third}','${event}','TEST-003','Fictional Three');`,
    );
    await organizer();
    for (const id of [person, second])
      await rpc('set_admission_review', [
        event,
        id,
        'cleared',
        'PRIVATE external review reference',
        0,
        crypto.randomUUID(),
      ]);
    const pass = await rpc('create_volunteer_pass', [event, 'Door A', 1]),
      otherPass = await rpc('create_volunteer_pass', [event, 'Door B', 1]);
    const ticket = await rpc('issue_ticket', [event, person]);
    const savedRequest = crypto.randomUUID();
    await volunteer();
    await rpc('record_ticket_attendance', [
      event,
      ticket.credential,
      'check_in',
      0,
      savedRequest,
      pass.token,
    ]);
    await organizer();
    await rpc('revoke_ticket', [event, person]);
    await volunteer();
    const recovered = await rpc('recover_attendance', [
      event,
      person,
      'check_in',
      savedRequest,
      pass.token,
    ]);
    assert.equal(recovered.outcome, 'saved');
    assert.ok(recovered.recorded_at);
    assert.deepEqual(
      await rpc('recover_attendance', [event, person, 'check_in', savedRequest, pass.token]),
      recovered,
    );
    await assert.rejects(
      rpc('recover_attendance', [event, person, 'check_in', savedRequest, otherPass.token]),
      { code: '42501' },
    );
    await assert.rejects(
      rpc('recover_attendance', [event, person, 'check_out', savedRequest, pass.token]),
      { code: '42501' },
    );
    await assert.rejects(
      rpc('recover_attendance', [otherEvent, person, 'check_in', savedRequest, pass.token]),
      { code: '42501' },
    );
    await assert.rejects(
      rpc('recover_attendance', [event, person, 'check_in', savedRequest, null]),
      { code: '42501' },
    );
    // Settle an absent save; both delayed roster and QR writes must remain cancelled.
    await organizer();
    const secondTicket = await rpc('issue_ticket', [event, second]);
    await volunteer();
    const cancelledRequest = crypto.randomUUID();
    assert.equal(
      (await rpc('recover_attendance', [event, second, 'check_in', cancelledRequest, pass.token]))
        .outcome,
      'cancelled',
    );
    assert.equal(
      (await rpc('recover_attendance', [event, second, 'check_in', cancelledRequest, pass.token]))
        .outcome,
      'cancelled',
    );
    await assert.rejects(
      rpc('recover_attendance', [event, second, 'check_in', cancelledRequest, otherPass.token]),
      { code: '42501' },
    );
    await assert.rejects(
      rpc('record_attendance', [event, second, 'check_in', 0, cancelledRequest, pass.token]),
      { code: 'P0002' },
    );
    await assert.rejects(
      rpc('record_ticket_attendance', [
        event,
        secondTicket.credential,
        'check_in',
        0,
        cancelledRequest,
        pass.token,
      ]),
      { code: 'P0002' },
    );
    // Request identity is event-wide, not just attendee-scoped.
    await assert.rejects(
      rpc('record_attendance', [event, person, 'check_out', 1, cancelledRequest, pass.token]),
      { code: 'P0002' },
    );
    await rpc('record_attendance', [event, second, 'check_in', 0, crypto.randomUUID(), pass.token]);
    await rpc('record_attendance', [
      event,
      person,
      'check_out',
      1,
      crypto.randomUUID(),
      pass.token,
    ]);
    await assert.rejects(db.query('select * from attendance_cancellations'), { code: '42501' });
    await assert.rejects(rpc('export_attendance', [event]), { code: '42501' });
    await organizer(otherUser);
    await assert.rejects(rpc('export_attendance', [event]), { code: '42501' });
    assert.equal((await rpc('export_attendance', [otherEvent])).attendees.length, 0);
    await organizer();
    await assert.rejects(db.exec('delete from attendance_cancellations'), { code: '42501' });
    const exported = parseAttendanceExport(await rpc('export_attendance', [event]), event);
    assert.equal(exported.attendees.length, 3);
    assert.equal(exported.attendees.find((p) => p.attendee_id === person)?.status, 'departed');
    assert.equal(exported.attendees.find((p) => p.attendee_id === second)?.status, 'inside');
    assert.equal(exported.attendees.find((p) => p.attendee_id === third)?.status, 'not_arrived');
    assert.equal(exported.attendees.find((p) => p.attendee_id === third)?.checked_in_at, null);
    assert.equal(exported.attendees.find((p) => p.attendee_id === person)?.checked_in_by, 'Door A');
    for (const text of [JSON.stringify(exported), attendanceCsv(exported)]) {
      assert.ok(!text.includes('PRIVATE'));
      assert.ok(!text.includes(ticket.credential));
      assert.ok(!text.includes(pass.token));
      assert.ok(!text.includes('token_hash'));
    }
    assert.equal((await db.query('select * from attendance_log')).rows.length, 3);
    await rpc('revoke_volunteer_pass', [pass.id]);
    await volunteer();
    await assert.rejects(
      rpc('recover_attendance', [event, person, 'check_in', savedRequest, pass.token]),
      { code: '42501' },
    );
    await db.exec(`reset role;update memberships set active=false where user_id='${user}'`);
    await organizer();
    await assert.rejects(rpc('export_attendance', [event]), { code: '42501' });
  } finally {
    await db.close();
  }
});

test('recovery storage is minimal, actor-scoped, and refuses corruption or overwriting another request', async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  } as Storage;
  const marker: PendingAttendance = {
    version: 1,
    eventId: event,
    attendeeId: person,
    action: 'check_in',
    requestId: crypto.randomUUID(),
  };
  const key = await attendanceRecoveryKey(event, 'a'.repeat(64));
  assert.ok(!key.includes('a'.repeat(64)));
  assert.notEqual(key, await attendanceRecoveryKey(event, 'b'.repeat(64)));
  assert.notEqual(
    await attendanceRecoveryKey(event, null, user),
    await attendanceRecoveryKey(event, null, otherUser),
  );
  persistPendingAttendance(storage, key, marker);
  assert.deepEqual(readPendingAttendance(storage, key, event), marker);
  persistPendingAttendance(storage, key, marker);
  assert.throws(() =>
    persistPendingAttendance(storage, key, { ...marker, requestId: crypto.randomUUID() }),
  );
  assert.throws(() =>
    parsePendingAttendance(JSON.stringify({ ...marker, credential: 'secret' }), event),
  );
  assert.throws(() => parsePendingAttendance(JSON.stringify(marker), otherEvent));
  assert.throws(() => parsePendingAttendance('{bad', event));
  assert.throws(() =>
    persistPendingAttendance(
      {
        ...storage,
        setItem() {
          throw new Error('Blocked');
        },
      } as Storage,
      key,
      marker,
    ),
  );
  // Another tab's finished request leaves this marker; its own request, or no request, clears it.
  clearPendingAttendance(storage, key, '50000000-0000-0000-0000-000000000009');
  assert.deepEqual(readPendingAttendance(storage, key, event), marker);
  clearPendingAttendance(storage, key, marker.requestId);
  assert.equal(readPendingAttendance(storage, key, event), null);
  persistPendingAttendance(storage, key, marker);
  clearPendingAttendance(storage, key);
  assert.equal(readPendingAttendance(storage, key, event), null);
});

test('attendance CSV includes no-shows and neutralizes spreadsheet formulas and quoted text', () => {
  const report: AttendanceExport = {
    event: { id: event, name: '=event()', venue: 'Hall, "North"', event_date: '2027-04-30' },
    exported_at: '2027-05-01T01:00:00Z',
    attendees: [
      {
        attendee_id: person,
        external_id: '\t=cmd()',
        name: '  +formula(), "Quoted"\nName',
        admission_status: 'pending',
        status: 'not_arrived',
        checked_in_at: null,
        checked_in_by: null,
        checked_out_at: null,
        checked_out_by: null,
      },
    ],
  };
  const csv = attendanceCsv(parseAttendanceExport(report, event));
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=event()"'));
  assert.ok(csv.includes('"\'\t=cmd()"'));
  assert.ok(csv.includes('"\'  +formula(), ""Quoted""\nName"'));
  assert.ok(csv.includes('"Not arrived","Needs review"'));
  assert.ok(csv.includes('2027-05-01T01:00:00.000Z'));
  assert.throws(() => parseAttendanceExport(report, otherEvent));
  assert.throws(() =>
    parseAttendanceExport(
      { ...report, attendees: [...report.attendees, ...report.attendees] },
      event,
    ),
  );
  assert.throws(() =>
    parseAttendanceExport(
      { ...report, attendees: [{ ...report.attendees[0], status: 'unknown' }] },
      event,
    ),
  );
});

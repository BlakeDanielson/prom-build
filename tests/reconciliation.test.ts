import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {
  paperRosterCsv,
  parseAttendanceExport,
  attendanceCsv,
} from '../lib/live/attendance-export';
const u = '00000000-0000-0000-0000-000000000001',
  v = '00000000-0000-0000-0000-000000000002';
const o = '10000000-0000-0000-0000-000000000001',
  e = '20000000-0000-0000-0000-000000000001';
const a = '30000000-0000-0000-0000-000000000001',
  b = '30000000-0000-0000-0000-000000000002',
  c = '30000000-0000-0000-0000-000000000003';
const start = '2026-01-01T01:00:00Z',
  end = '2026-01-01T02:00:00Z';
async function setup(upgrade = false) {
  const db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${u}'),('${v}');`,
  );
  const dir = new URL('../supabase/migrations/', import.meta.url),
    files = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
  // An upgrade starts from the schema as it was before reconciliation, then applies the rest in order.
  const reconciliation = files.find((f) => f.includes('reconciliation'))!;
  for (const f of files.filter((f) => !upgrade || f < reconciliation))
    await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  await db.exec(
    `insert into organizations values('${o}','Fictional');insert into memberships values('${o}','${u}','organizer',true),('${o}','${v}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${e}','${o}','Fictional rehearsal','Hall','2026-01-01',20);insert into attendees(id,event_id,external_id,name) values('${a}','${e}','A','Fictional A'),('${b}','${e}','B','Fictional B'),('${c}','${e}','C','Fictional C');`,
  );
  const rpc = async (name: string, args: unknown[]) => {
    const r = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) result`,
      args,
    );
    return r.rows[0].result;
  };
  const as = async (id = u) =>
    db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${id}'`);
  return { db, rpc, as, dir, files };
}
test('event leads reconcile effective attendance without rewriting scans; replay, privacy, paper identity and recovery stay safe', async () => {
  const { db, rpc, as } = await setup();
  const adjust = (
    id: string,
    cin: string | null,
    cout: string | null,
    version: number,
    request = crypto.randomUUID(),
    source = 'correction',
    reference: string | null = null,
  ) =>
    rpc('reconcile_attendance', [
      e,
      id,
      cin,
      cout,
      source,
      reference,
      'PRIVATE correction evidence',
      version,
      request,
    ]);
  try {
    const otherOrg = '10000000-0000-0000-0000-000000000099',
      otherEvent = '20000000-0000-0000-0000-000000000099',
      otherAttendee = '30000000-0000-0000-0000-000000000099';
    await db.exec(
      `insert into organizations values('${otherOrg}','Other fictional organization');insert into events(id,organization_id,name,venue,event_date,capacity) values('${otherEvent}','${otherOrg}','Other fictional event','Hall','2026-01-01',20);insert into attendees(id,event_id,external_id,name) values('${otherAttendee}','${otherEvent}','OTHER','Other fictional attendee');insert into event_leads values('${otherEvent}','${u}');`,
    );
    await as();
    await assert.rejects(rpc('attendance_review', [otherEvent, otherAttendee]), { code: '42501' });
    await assert.rejects(
      rpc('reconcile_attendance', [
        otherEvent,
        otherAttendee,
        start,
        null,
        'correction',
        null,
        'Cross-organization attempt',
        0,
        crypto.randomUUID(),
      ]),
      { code: '42501' },
    );
    await assert.rejects(
      rpc('recover_reconciliation', [otherEvent, otherAttendee, crypto.randomUUID()]),
      { code: '42501' },
    );
    for (const id of [a, b, c])
      await rpc('set_admission_review', [
        e,
        id,
        'cleared',
        'Reviewed external requirements',
        0,
        crypto.randomUUID(),
      ]);
    const ticket = await rpc('issue_ticket', [e, a]),
      pass = await rpc('create_volunteer_pass', [e, 'Door A', 1]);
    await assert.rejects(adjust(a, start, null, 0), { code: '42501' });
    await assert.rejects(db.exec(`insert into event_leads values('${e}','${u}')`), {
      code: '42501',
    });
    await db.exec(`reset role;insert into event_leads values('${e}','${u}');`);
    await as();
    const arrival = crypto.randomUUID(),
      departure = crypto.randomUUID();
    await rpc('record_ticket_attendance', [e, ticket.credential, 'check_in', 0, arrival, null]);
    await rpc('record_ticket_attendance', [e, ticket.credential, 'check_out', 1, departure, null]);
    const original = (await db.query('select * from attendance_log order by recorded_at')).rows;
    const originalIn = (original[0] as any).recorded_at;
    const request = crypto.randomUUID();
    const fixed = await adjust(a, originalIn, null, 2, request);
    assert.equal(fixed.state.status, 'inside');
    assert.equal(fixed.state.version, 3);
    assert.equal((await adjust(a, originalIn, null, 2, request)).outcome, 'replayed');
    await assert.rejects(adjust(a, start, null, 2, request), { code: '22023' });
    await assert.rejects(adjust(a, null, null, 2), { code: '40001' });
    assert.equal(
      (await rpc('record_attendance', [e, a, 'check_out', 1, departure, null])).outcome,
      'replayed',
    );
    assert.equal((await rpc('resolve_ticket', [e, ticket.credential, null])).status, 'inside');
    assert.equal((await rpc('resolve_ticket', [e, ticket.credential, null])).version, 3);
    await assert.rejects(
      rpc('record_attendance', [e, a, 'check_out', 2, crypto.randomUUID(), null]),
      { code: '40001' },
    );
    await rpc('record_attendance', [e, a, 'check_out', 3, crypto.randomUUID(), null]);
    assert.equal((await db.query('select * from attendance_log')).rows.length, 3);
    assert.deepEqual(
      (await db.query('select * from attendance_log order by recorded_at limit 2')).rows,
      original,
    );
    await adjust(a, null, null, 4);
    await rpc('set_admission_review', [e, a, 'hold', 'Review required', 1, crypto.randomUUID()]);
    await assert.rejects(adjust(a, start, null, 5), { code: 'P0001' });
    await rpc('set_admission_review', [e, a, 'cleared', 'Reviewed again', 2, crypto.randomUUID()]);
    await adjust(a, start, null, 5, crypto.randomUUID(), 'paper', 'Sheet 1 Row 1');
    assert.equal((await rpc('issue_ticket', [e, a])).credential.startsWith('nightlight:v1:'), true);
    await rpc('record_attendance', [e, a, 'check_out', 6, crypto.randomUUID(), null]);
    await assert.rejects(
      rpc('record_attendance', [e, a, 'check_in', 7, crypto.randomUUID(), null]),
      { code: '22023' },
    );
    await adjust(b, start, end, 0, crypto.randomUUID(), 'paper', 'Sheet 1 Row 2');
    await assert.rejects(
      adjust(c, start, end, 0, crypto.randomUUID(), 'paper', ' sheet 1 row 2 '),
      { code: '23505' },
    );
    assert.equal((await rpc('attendance_review', [e, c])).state.version, 0);
    await assert.rejects(adjust(c, end, start, 0), { code: '22023' });
    await assert.rejects(adjust(c, 'infinity', null, 0), { code: '22023' });
    await assert.rejects(adjust(c, '2999-01-01T00:00:00Z', null, 0), { code: '22023' });
    await assert.rejects(adjust(b, start, null, 1, crypto.randomUUID(), 'paper', 'Sheet 2 Row 1'), {
      code: '22023',
    });
    const cancelled = crypto.randomUUID();
    assert.equal((await rpc('recover_reconciliation', [e, c, cancelled])).outcome, 'cancelled');
    await assert.rejects(adjust(c, start, null, 0, cancelled), { code: 'P0002' });
    await assert.rejects(rpc('record_attendance', [e, c, 'check_in', 0, cancelled, null]), {
      code: '22023',
    });
    assert.equal((await rpc('recover_reconciliation', [e, a, request])).outcome, 'saved');
    await as(v);
    await assert.rejects(adjust(a, null, null, 7), { code: '42501' });
    await assert.rejects(rpc('recover_reconciliation', [e, a, request]), { code: '42501' });
    await db.exec("reset role;set role anon;set request.jwt.claim.sub=''");
    await assert.rejects(adjust(c, start, null, 0), { code: '42501' });
    const snapshot = await rpc('door_snapshot', [e, pass.token]);
    assert.ok(!JSON.stringify(snapshot).includes('PRIVATE'));
    assert.equal(snapshot.attendees.find((p: any) => p.id === b).status, 'departed');
    await as();
    const exported = parseAttendanceExport(await rpc('export_attendance', [e]), e);
    assert.equal(
      exported.attendees.find((p) => p.attendee_id === b)?.checked_out_at?.slice(0, 19),
      '2026-01-01T02:00:00',
    );
    assert.equal(exported.attendees.find((p) => p.attendee_id === a)?.adjustment_count, 3);
    assert.ok(!attendanceCsv(exported).includes('PRIVATE'));
    assert.ok(paperRosterCsv(exported).includes('Volunteer initials'));
    assert.ok(paperRosterCsv(exported).includes('row 1'));
    await assert.rejects(db.exec("update attendance_adjustments set reason='hidden'"), {
      code: '42501',
    });
    await assert.rejects(db.exec('delete from attendance_log'), { code: '42501' });
    await assert.rejects(db.exec('select * from attendance_current'), { code: '42501' });
    await db.exec(`reset role;delete from event_leads where user_id='${u}'`);
    await as();
    assert.equal((await rpc('recover_reconciliation', [e, a, request])).outcome, 'saved');
    await assert.rejects(adjust(c, start, null, 0), { code: '42501' });
    await db.exec(`reset role;update memberships set active=false where user_id='${u}'`);
    await as();
    await assert.rejects(rpc('recover_reconciliation', [e, a, request]), { code: '42501' });
  } finally {
    await db.close();
  }
});
test('migration backfills existing scans without changing original timestamps or granting lead authority', async () => {
  const { db, rpc, as, dir, files } = await setup(true);
  try {
    await as();
    await rpc('set_admission_review', [e, a, 'cleared', 'Existing record', 0, crypto.randomUUID()]);
    await rpc('record_attendance', [e, a, 'check_in', 0, crypto.randomUUID(), null]);
    const before = await rpc('door_snapshot', [e, null]);
    await db.exec('reset role');
    for (const f of files.filter((f) => f >= files.find((f) => f.includes('reconciliation'))!))
      await db.exec(readFileSync(new URL(f, dir), 'utf8'));
    // Texting capture is additive: upgrading never backfills historical attendance into messages.
    assert.equal((await db.query('select * from attendance_notice_intents')).rows.length, 0);
    await as();
    const after = await rpc('door_snapshot', [e, null]);
    assert.deepEqual(after.attendees, before.attendees);
    assert.equal((await rpc('attendance_review', [e, a])).can_correct, false);
  } finally {
    await db.close();
  }
});

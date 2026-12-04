import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const org = '10000000-0000-0000-0000-000000000001',
  otherOrg = '10000000-0000-0000-0000-000000000002';
const user = '00000000-0000-0000-0000-000000000001',
  otherUser = '00000000-0000-0000-0000-000000000002';
const event = '20000000-0000-0000-0000-000000000001',
  otherEvent = '20000000-0000-0000-0000-000000000002';
const person = '30000000-0000-0000-0000-000000000001',
  second = '30000000-0000-0000-0000-000000000002';
test('admission reviews default closed, isolate organizers, retain history and gate every new check-in', async () => {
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
  const review = (
    id: string,
    status: string,
    version: number,
    request = crypto.randomUUID(),
    note = 'External process reference: fixture',
  ) => rpc('set_admission_review', [event, id, status, note, version, request]);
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
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${person}','${event}','TEST-001','Fictional One'),('${second}','${event}','TEST-002','Fictional Two');`,
    );
    await organizer();
    assert.deepEqual(await rpc('admission_review', [event, person]), {
      status: 'pending',
      version: 0,
      history: [],
    });
    const pass = await rpc('create_volunteer_pass', [event, 'Door', 1]);
    const ticket = await rpc('issue_ticket', [event, person]); // Ticket creation must not grant clearance.
    assert.equal(
      (await rpc('resolve_ticket', [event, ticket.credential, null])).admission_status,
      'pending',
    );
    await assert.rejects(
      rpc('record_attendance', [event, person, 'check_in', 0, crypto.randomUUID(), null]),
      { code: 'P0001' },
    );
    await volunteer();
    await assert.rejects(rpc('admission_review', [event, person]), { code: '42501' });
    await assert.rejects(review(person, 'cleared', 0), { code: '42501' });
    await assert.rejects(db.query('select * from admission_reviews'), { code: '42501' });
    await assert.rejects(
      rpc('record_ticket_attendance', [
        event,
        ticket.credential,
        'check_in',
        0,
        crypto.randomUUID(),
        pass.token,
      ]),
      { code: 'P0001' },
    );
    const snapshot = await rpc('door_snapshot', [event, pass.token]);
    assert.equal(snapshot.attendees[0].admission_status, 'pending');
    assert.ok(!JSON.stringify(snapshot).includes('note'));
    await organizer(otherUser);
    await assert.rejects(review(person, 'cleared', 0), { code: '42501' });
    await assert.rejects(rpc('admission_review', [event, person]), { code: '42501' });
    assert.equal((await db.query('select * from admission_reviews')).rows.length, 0);
    await organizer();
    await assert.rejects(
      rpc('set_admission_review', [
        otherEvent,
        person,
        'cleared',
        'Reference',
        0,
        crypto.randomUUID(),
      ]),
      { code: '42501' },
    );
    await assert.rejects(review(person, 'invalid', 0), { code: '22023' });
    await assert.rejects(review(person, 'cleared', 0, crypto.randomUUID(), ' '), { code: '22023' });
    await assert.rejects(review(person, 'cleared', 0, crypto.randomUUID(), 'a'.repeat(301)), {
      code: '22023',
    });
    const request = crypto.randomUUID();
    assert.equal((await review(person, 'cleared', 0, request)).outcome, 'saved');
    assert.equal((await review(person, 'cleared', 0, request)).outcome, 'replayed');
    await assert.rejects(review(second, 'cleared', 0, request), { code: '22023' });
    await assert.rejects(review(person, 'hold', 1, request), { code: '22023' });
    await assert.rejects(review(person, 'hold', 0), { code: '40001' });
    await assert.rejects(db.exec("update admission_reviews set status='cleared'"), {
      code: '42501',
    });
    await assert.rejects(db.exec('delete from admission_reviews'), { code: '42501' });
    await assert.rejects(
      db.exec(
        `insert into admission_reviews(event_id,attendee_id,status,note,version,request_id,actor_user_id) values('${event}','${second}','cleared','Forged',1,'${crypto.randomUUID()}','${user}')`,
      ),
      { code: '42501' },
    );
    // A previously resolved cleared QR must not authorize a later check-in after a hold.
    await organizer(otherUser);
    assert.equal((await db.query('select * from admission_reviews')).rows.length, 0);
    await volunteer();
    const resolved = await rpc('resolve_ticket', [event, ticket.credential, pass.token]);
    assert.equal(resolved.admission_status, 'cleared');
    const door = await rpc('door_snapshot', [event, pass.token]);
    for (const payload of [resolved, door]) {
      assert.ok(!JSON.stringify(payload).includes('External process'));
      assert.ok(!JSON.stringify(payload).includes('actor_user_id'));
      assert.ok(!JSON.stringify(payload).includes('note'));
    }
    await organizer();
    await review(person, 'hold', 1);
    await volunteer();
    await assert.rejects(
      rpc('record_ticket_attendance', [
        event,
        ticket.credential,
        'check_in',
        0,
        crypto.randomUUID(),
        pass.token,
      ]),
      { code: 'P0001' },
    );
    await assert.rejects(
      rpc('record_attendance', [event, person, 'check_in', 0, crypto.randomUUID(), pass.token]),
      { code: 'P0001' },
    );
    await organizer();
    await review(person, 'cleared', 2);
    const history = await rpc('admission_review', [event, person]);
    assert.equal(history.version, 3);
    assert.equal(history.history.length, 3);
    assert.equal(history.history[0].actor_user_id, user);
    await volunteer();
    const scanRequest = crypto.randomUUID();
    assert.equal(
      (
        await rpc('record_ticket_attendance', [
          event,
          ticket.credential,
          'check_in',
          0,
          scanRequest,
          pass.token,
        ])
      ).outcome,
      'saved',
    );
    // Later clearance changes do not erase a committed result or block departure.
    await organizer();
    await review(person, 'hold', 3);
    await volunteer();
    assert.equal(
      (
        await rpc('record_ticket_attendance', [
          event,
          ticket.credential,
          'check_in',
          0,
          scanRequest,
          pass.token,
        ])
      ).outcome,
      'replayed',
    );
    assert.equal(
      (
        await rpc('record_attendance', [
          event,
          person,
          'check_out',
          1,
          crypto.randomUUID(),
          pass.token,
        ])
      ).outcome,
      'saved',
    );
    await organizer();
    const manualRequest = crypto.randomUUID();
    await review(second, 'cleared', 0);
    await rpc('record_attendance', [event, second, 'check_in', 0, manualRequest, null]);
    await review(second, 'pending', 1);
    assert.equal(
      (await rpc('record_attendance', [event, second, 'check_in', 0, manualRequest, null])).outcome,
      'replayed',
    );
    const final = await rpc('admission_review', [event, second]);
    assert.equal(final.status, 'pending');
    assert.equal(final.history.length, 2);
    await db.exec(`reset role;update memberships set active=false where user_id='${user}'`);
    await organizer();
    await assert.rejects(review(second, 'cleared', 2), { code: '42501' });
    await assert.rejects(rpc('admission_review', [event, second]), { code: '42501' });
    assert.equal((await db.query('select * from admission_reviews')).rows.length, 0);
  } finally {
    await db.close();
  }
});

test('upgrade preserves existing attendance and requires review for existing unarrived attendees', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) => {
    const result = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
      args,
    );
    return result.rows[0].result;
  };
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${user}');`,
    );
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    for (const file of [
      '20261130035635_organizer_workspace.sql',
      '20261201044636_volunteer_attendance.sql',
      '20261201050657_qr_tickets.sql',
    ])
      await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
    await db.exec(
      `insert into organizations values('${org}','A');insert into memberships values('${org}','${user}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${person}','${event}','TEST-001','Fictional One'),('${second}','${event}','TEST-002','Fictional Two');set role authenticated;set request.jwt.claim.sub='${user}';`,
    );
    const request = crypto.randomUUID();
    await rpc('record_attendance', [event, person, 'check_in', 0, request, null]);
    await db.exec('reset role');
    await db.exec(
      readFileSync(new URL('20261202230000_admission_readiness.sql', migrations), 'utf8'),
    );
    await db.exec('set role authenticated');
    assert.equal(
      (await rpc('record_attendance', [event, person, 'check_in', 0, request, null])).outcome,
      'replayed',
    );
    await rpc('record_attendance', [event, person, 'check_out', 1, crypto.randomUUID(), null]);
    await assert.rejects(
      rpc('record_attendance', [event, second, 'check_in', 0, crypto.randomUUID(), null]),
      { code: 'P0001' },
    );
    const state = await rpc('door_snapshot', [event, null]);
    assert.equal(state.attendees[0].status, 'departed');
    assert.equal(state.attendees[1].admission_status, 'pending');
    assert.equal((await db.query('select * from attendance_log')).rows.length, 2);
  } finally {
    await db.close();
  }
});

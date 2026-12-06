import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const org = '10000000-0000-0000-0000-000000000001',
  otherOrg = '10000000-0000-0000-0000-000000000002';
const user = '00000000-0000-0000-0000-000000000001',
  otherUser = '00000000-0000-0000-0000-000000000002';
const event = '20000000-0000-0000-0000-000000000001',
  otherEvent = '20000000-0000-0000-0000-000000000002';
const attendee = '30000000-0000-0000-0000-000000000001',
  second = '30000000-0000-0000-0000-000000000002';
const req = '40000000-0000-0000-0000-000000000001';
test('event passes and attendance enforce scope, revocation, transitions, replay and append-only history', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) => {
    const result = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
      args,
    );
    return result.rows[0].result;
  };
  const asOrganizer = async () =>
    db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${user}';`);
  const asVolunteer = async () => db.exec(`reset role;set role anon;set request.jwt.claim.sub='';`);
  try {
    await db.exec(
      `create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${user}'),('${otherUser}');`,
    );
    for (const file of [
      '20261130035635_organizer_workspace.sql',
      '20261201044636_volunteer_attendance.sql',
      '20261201050657_qr_tickets.sql',
      '20261202230000_admission_readiness.sql',
      '20261203000000_recovery_export.sql',
    ])
      await db.exec(
        readFileSync(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'),
      );
    await db.exec(
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${attendee}','${event}','TEST-001','Fictional One'),('${second}','${event}','TEST-002','Fictional Two');`,
    );
    await asOrganizer();
    for (const id of [attendee, second])
      await rpc('set_admission_review', [
        event,
        id,
        'cleared',
        'Verified external permissions',
        0,
        crypto.randomUUID(),
      ]);
    await assert.rejects(rpc('create_volunteer_pass', [otherEvent, 'Wrong event', 1]));
    await assert.rejects(rpc('create_volunteer_pass', [event, 'Too long', 25]));
    const pass = await rpc('create_volunteer_pass', [event, 'Fictional door volunteer', 1]);
    assert.match(pass.token, /^[a-f0-9]{64}$/);
    await assert.rejects(db.query('select token_hash from volunteer_passes'));
    assert.equal((await db.query('select label from volunteer_passes')).rows.length, 1);
    await asVolunteer();
    await assert.rejects(db.query('select * from attendees'));
    await assert.rejects(db.query('select * from attendance_log'));
    await assert.rejects(rpc('create_volunteer_pass', [event, 'Escalation', 1]));
    await assert.rejects(rpc('door_snapshot', [event, null]));
    await assert.rejects(rpc('door_snapshot', [otherEvent, pass.token]));
    await assert.rejects(rpc('door_snapshot', [event, '0'.repeat(64)]));
    let snapshot = await rpc('door_snapshot', [event, pass.token]);
    assert.equal(snapshot.attendees.length, 2);
    assert.equal(snapshot.attendees[0].status, 'not_arrived');
    await assert.rejects(
      rpc('record_attendance', [event, attendee, 'check_out', 0, req, pass.token]),
    );
    const saved = await rpc('record_attendance', [event, attendee, 'check_in', 0, req, pass.token]);
    assert.equal(saved.outcome, 'saved');
    const replay = await rpc('record_attendance', [
      event,
      attendee,
      'check_in',
      0,
      req,
      pass.token,
    ]);
    assert.equal(replay.outcome, 'replayed');
    assert.equal(replay.recorded_at, saved.recorded_at);
    await assert.rejects(rpc('record_attendance', [event, second, 'check_in', 0, req, pass.token]));
    await assert.rejects(
      rpc('record_attendance', [event, attendee, 'check_in', 0, crypto.randomUUID(), pass.token]),
    );
    await assert.rejects(
      rpc('record_attendance', [event, attendee, 'check_out', 0, crypto.randomUUID(), pass.token]),
    );
    assert.equal(
      (
        await rpc('record_attendance', [
          event,
          attendee,
          'check_out',
          1,
          crypto.randomUUID(),
          pass.token,
        ])
      ).outcome,
      'saved',
    );
    await assert.rejects(
      rpc('record_attendance', [event, attendee, 'check_in', 2, crypto.randomUUID(), pass.token]),
    );
    snapshot = await rpc('door_snapshot', [event, pass.token]);
    assert.equal(snapshot.attendees[0].status, 'departed');
    assert.ok(snapshot.attendees[0].checked_out_at);
    await asOrganizer();
    const logs = await db.query<{ actor_label: string }>('select * from attendance_log');
    assert.equal(logs.rows.length, 2);
    assert.equal(logs.rows[0].actor_label, 'Fictional door volunteer');
    await assert.rejects(db.exec("update attendance_log set action='check_out'"));
    await assert.rejects(db.exec('delete from attendance_log'));
    await assert.rejects(
      db.exec(
        `insert into attendance_log(event_id,attendee_id,action,request_id,actor_label,actor_user_id) values('${event}','${second}','check_in','${req}','Forged','${user}')`,
      ),
    );
    await rpc('revoke_volunteer_pass', [pass.id]);
    await asVolunteer();
    await assert.rejects(rpc('door_snapshot', [event, pass.token]));
    await assert.rejects(
      rpc('record_attendance', [event, attendee, 'check_in', 0, req, pass.token]),
    );
    await asOrganizer();
    const expired = await rpc('create_volunteer_pass', [event, 'Expired', 1]);
    await db.exec(
      `reset role;update volunteer_passes set created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where id='${expired.id}'`,
    );
    await asVolunteer();
    await assert.rejects(rpc('door_snapshot', [event, expired.token]));
    await asOrganizer();
    await assert.rejects(rpc('issue_ticket', [otherEvent, second]));
    const ticket = await rpc('issue_ticket', [event, second]);
    assert.match(ticket.credential, /^nightlight:v1:[a-f0-9]{64}$/);
    await assert.rejects(db.query('select token_hash from tickets'));
    const qrPass = await rpc('create_volunteer_pass', [event, 'QR volunteer', 1]);
    await asVolunteer();
    await assert.rejects(rpc('issue_ticket', [event, second]));
    await assert.rejects(db.query('select * from tickets'));
    await assert.rejects(rpc('resolve_ticket', [event, ticket.credential, null]));
    await assert.rejects(rpc('resolve_ticket', [otherEvent, ticket.credential, qrPass.token]));
    await assert.rejects(
      rpc('resolve_ticket', [event, 'nightlight:v1:' + '0'.repeat(64), qrPass.token]),
    );
    assert.equal(
      (await rpc('resolve_ticket', [event, ticket.credential, qrPass.token])).id,
      second,
    );
    // Revocation after lookup must also block confirmation.
    await asOrganizer();
    await rpc('revoke_ticket', [event, second]);
    await asVolunteer();
    await assert.rejects(
      rpc('record_ticket_attendance', [
        event,
        ticket.credential,
        'check_in',
        0,
        crypto.randomUUID(),
        qrPass.token,
      ]),
    );
    await asOrganizer();
    const replacement = await rpc('issue_ticket', [event, second]);
    await asVolunteer();
    await assert.rejects(rpc('resolve_ticket', [event, ticket.credential, qrPass.token]));
    const qrRequest = crypto.randomUUID();
    assert.equal(
      (
        await rpc('record_ticket_attendance', [
          event,
          replacement.credential,
          'check_in',
          0,
          qrRequest,
          qrPass.token,
        ])
      ).outcome,
      'saved',
    );
    assert.equal(
      (
        await rpc('record_ticket_attendance', [
          event,
          replacement.credential,
          'check_in',
          0,
          qrRequest,
          qrPass.token,
        ])
      ).outcome,
      'replayed',
    );
    await assert.rejects(
      rpc('record_ticket_attendance', [
        event,
        replacement.credential,
        'check_in',
        0,
        crypto.randomUUID(),
        qrPass.token,
      ]),
    );
    await asOrganizer();
    const newer = await rpc('issue_ticket', [event, second]);
    await asVolunteer();
    await assert.rejects(rpc('resolve_ticket', [event, replacement.credential, qrPass.token]));
    assert.equal((await rpc('resolve_ticket', [event, newer.credential, qrPass.token])).version, 1);
    await rpc('record_ticket_attendance', [
      event,
      newer.credential,
      'check_out',
      1,
      crypto.randomUUID(),
      qrPass.token,
    ]);
    await asOrganizer();
    await assert.rejects(rpc('issue_ticket', [event, second]));
    assert.equal(
      (await db.query('select * from attendance_log where ticket_id is not null')).rows.length,
      2,
    );
    await asOrganizer();
    const revokedIssuer = await rpc('create_volunteer_pass', [event, 'Revoked issuer', 1]);
    await db.exec(`reset role;update memberships set active=false where user_id='${user}'`);
    await asVolunteer();
    await assert.rejects(rpc('door_snapshot', [event, revokedIssuer.token]));
    await asOrganizer();
    await assert.rejects(rpc('door_snapshot', [event, null]));
    await db.exec(`set request.jwt.claim.sub='${otherUser}'`);
    assert.equal((await db.query('select * from attendance_log')).rows.length, 0);
    assert.equal((await db.query('select label from volunteer_passes')).rows.length, 0);
  } finally {
    await db.close();
  }
});

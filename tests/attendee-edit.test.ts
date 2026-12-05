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
test('organizers correct attendee details with audit, replay safety and conflict detection', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) => {
    const result = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
      args,
    );
    return result.rows[0].result;
  };
  const as = async (id: string | null) =>
    id
      ? db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${id}'`)
      : db.exec("reset role;set role anon;set request.jwt.claim.sub=''");
  const edit = (
    name: string,
    externalId: string,
    version: number,
    request: string = crypto.randomUUID(),
    attendee = person,
    reason: string | null = null,
  ) => rpc('edit_attendee', [event, attendee, name, externalId, version, request, reason]);
  const changes = async () =>
    (await db.query('select version from public.attendee_changes where attendee_id=$1', [person]))
      .rows.length;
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
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${person}','${event}','TEST-001','Fictinal One'),('${second}','${event}','TEST-002','Fictional Two');`,
    );
    await as(user);
    // Linked records must survive a correction.
    await rpc('set_admission_review', [
      event,
      person,
      'cleared',
      'Fixture',
      0,
      crypto.randomUUID(),
    ]);
    const ticket = await rpc('issue_ticket', [event, person]);
    await rpc('record_attendance', [event, person, 'check_in', 0, crypto.randomUUID(), null]);

    const request = crypto.randomUUID();
    assert.deepEqual(await edit('  Fictional One ', 'TEST-001', 0, request, person, ' Typo '), {
      outcome: 'saved',
      version: 1,
      name: 'Fictional One',
      external_id: 'TEST-001',
      email: null,
    });
    const [change] = (await db.query<any>('select * from public.attendee_changes')).rows;
    assert.equal(change.previous_name, 'Fictinal One');
    assert.equal(change.name, 'Fictional One');
    assert.equal(change.reason, 'Typo');
    assert.equal(change.actor_user_id, user);
    // A lost response is retried with the same request: no second change.
    assert.equal(
      (await edit('Fictional One', 'TEST-001', 0, request, person, 'Typo')).outcome,
      'replayed',
    );
    assert.equal(await changes(), 1);
    // Reusing a request ID for different values is refused.
    await assert.rejects(edit('Someone Else', 'TEST-001', 0, request), { code: '22023' });
    // Another device's change wins; a stale form must not overwrite it.
    await assert.rejects(edit('Fictional Uno', 'TEST-001', 0), { code: '40001' });
    // Saving with nothing changed writes nothing.
    assert.equal((await edit('Fictional One', 'TEST-001', 1)).outcome, 'unchanged');
    assert.equal(await changes(), 1);
    // Roster IDs stay unique within the event.
    await assert.rejects(edit('Fictional One', 'TEST-002', 1), { code: '23505' });
    for (const [name, id] of [
      ['', 'TEST-001'],
      ['   ', 'TEST-001'],
      ['Fictional One', ''],
      ['x'.repeat(121), 'TEST-001'],
      ['Fictional One', 'x'.repeat(81)],
    ])
      await assert.rejects(edit(name, id, 1), { code: '22023' });
    await assert.rejects(
      edit('Fictional One', 'TEST-001', 1, crypto.randomUUID(), person, 'x'.repeat(301)),
      { code: '22023' },
    );
    assert.equal((await edit('Fictional One', 'TEST-101', 1)).external_id, 'TEST-101');
    // The same ticket, review and attendance now show the corrected details.
    const resolved = await rpc('resolve_ticket', [event, ticket.credential, null]);
    assert.equal(resolved.name, 'Fictional One');
    assert.equal(resolved.external_id, 'TEST-101');
    assert.equal(resolved.status, 'inside');
    assert.equal(resolved.admission_status, 'cleared');
    const snapshot = await rpc('door_snapshot', [event, null]);
    assert.deepEqual(
      snapshot.attendees.map((a: any) => [a.name, a.external_id]),
      [
        ['Fictional One', 'TEST-101'],
        ['Fictional Two', 'TEST-002'],
      ],
    );
    // A released roster ID can be reused.
    assert.equal(
      (await edit('Fictional Two', 'TEST-001', 0, crypto.randomUUID(), second)).outcome,
      'saved',
    );
    // History cannot be rewritten, and attendees cannot be changed outside the audited function.
    await assert.rejects(db.exec(`update public.attendee_changes set name='x'`), { code: '42501' });
    await assert.rejects(db.exec('delete from public.attendee_changes'), { code: '42501' });
    await assert.rejects(db.exec(`update public.attendees set name='x' where id='${person}'`), {
      code: '42501',
    });
    await db.exec('reset role');
    await assert.rejects(db.exec('delete from public.attendee_changes'), /append-only/);
    await assert.rejects(db.exec(`update public.attendee_changes set reason='x'`), /append-only/);

    // Other organizations and volunteers can neither edit nor read the history.
    await as(otherUser);
    await assert.rejects(edit('Taken Over', 'TEST-001', 2), { code: '42501' });
    assert.equal((await db.query('select * from public.attendee_changes')).rows.length, 0);
    await as(null);
    await assert.rejects(edit('Taken Over', 'TEST-001', 2), { code: '42501' });
    await assert.rejects(db.query('select * from public.attendee_changes'), { code: '42501' });
    // Departed attendees can still be corrected; checkout stays final.
    await as(user);
    await rpc('record_attendance', [event, person, 'check_out', 1, crypto.randomUUID(), null]);
    assert.equal((await edit('Fictional One-Two', 'TEST-101', 2)).outcome, 'saved');
    assert.equal(
      (await rpc('resolve_ticket', [event, ticket.credential, null])).status,
      'departed',
    );
  } finally {
    await db.close();
  }
});

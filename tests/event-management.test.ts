import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const org = '10000000-0000-0000-0000-000000000001',
  otherOrg = '10000000-0000-0000-0000-000000000002';
const user = '00000000-0000-0000-0000-000000000001',
  otherUser = '00000000-0000-0000-0000-000000000002';
const event = '20000000-0000-0000-0000-000000000001';
const person = '30000000-0000-0000-0000-000000000001',
  second = '30000000-0000-0000-0000-000000000002';
test('organizers create, edit and archive events with audit, replay safety and read-only archives', async () => {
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
    details: { name?: string; venue?: string; date?: string; capacity?: number },
    version: number,
    request: string = crypto.randomUUID(),
    reason: string | null = null,
  ) =>
    rpc('update_event', [
      event,
      details.name ?? 'Rehearsal',
      details.venue ?? 'Hall',
      details.date ?? '2027-04-30',
      details.capacity ?? 10,
      version,
      request,
      reason,
    ]);
  const archive = (
    archived = true,
    request: string = crypto.randomUUID(),
    reason: string | null = null,
  ) => rpc('set_event_archived', [event, archived, request, reason]);
  const changes = async () =>
    (await db.query<any>('select * from public.event_changes order by version')).rows;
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
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${person}','${event}','TEST-001','Fictional One'),('${second}','${event}','TEST-002','Fictional Two');`,
    );
    await as(user);

    // Creating: a retried request returns the same event instead of a duplicate.
    const createRequest = crypto.randomUUID();
    const created = await rpc('create_event', [
      org,
      ' Spring After-Prom ',
      'Gym',
      '2027-05-01',
      150,
      createRequest,
    ]);
    assert.equal(created.outcome, 'saved');
    assert.equal(created.event.name, 'Spring After-Prom');
    assert.equal(created.event.version, 0);
    const again = await rpc('create_event', [
      org,
      'Spring After-Prom',
      'Gym',
      '2027-05-01',
      150,
      createRequest,
    ]);
    assert.deepEqual(again, { ...created, outcome: 'replayed' });
    await assert.rejects(
      rpc('create_event', [org, 'Different', 'Gym', '2027-05-01', 150, createRequest]),
      { code: '22023' },
    );
    for (const [name, venue, capacity] of [
      ['', 'Gym', 10],
      ['x'.repeat(121), 'Gym', 10],
      ['Ok', '', 10],
      ['Ok', 'Gym', 0],
      ['Ok', 'Gym', 201],
    ] as const)
      await assert.rejects(
        rpc('create_event', [org, name, venue, '2027-05-01', capacity, crypto.randomUUID()]),
        { code: '22023' },
      );
    await assert.rejects(
      rpc('create_event', [otherOrg, 'Taken', 'Gym', '2027-05-01', 10, crypto.randomUUID()]),
      { code: '42501' },
    );
    assert.equal(
      (await db.query(`select id from public.events where organization_id='${org}'`)).rows.length,
      2,
    );

    // Editing: audited, replay-safe, conflict-checked, and never below the current roster.
    const request = crypto.randomUUID();
    const saved = await edit(
      { name: ' After-Prom 2027 ', venue: 'North Gym', capacity: 5 },
      0,
      request,
      ' Venue moved ',
    );
    assert.equal(saved.outcome, 'saved');
    assert.deepEqual(
      [saved.event.name, saved.event.venue, saved.event.capacity, saved.event.version],
      ['After-Prom 2027', 'North Gym', 5, 1],
    );
    const [change] = await changes();
    assert.equal(change.previous.venue, 'Hall');
    assert.equal(change.current.venue, 'North Gym');
    assert.equal(change.reason, 'Venue moved');
    assert.equal(change.actor_user_id, user);
    assert.equal(
      (
        await edit(
          { name: 'After-Prom 2027', venue: 'North Gym', capacity: 5 },
          0,
          request,
          'Venue moved',
        )
      ).outcome,
      'replayed',
    );
    await assert.rejects(edit({ name: 'Other' }, 0, request, 'Venue moved'), { code: '22023' });
    await assert.rejects(edit({ name: 'Stale form' }, 0), { code: '40001' });
    assert.equal(
      (await edit({ name: 'After-Prom 2027', venue: 'North Gym', capacity: 5 }, 1)).outcome,
      'unchanged',
    );
    assert.equal((await changes()).length, 1);
    await assert.rejects(edit({ name: 'After-Prom 2027', venue: 'North Gym', capacity: 1 }, 1), {
      code: '23514',
    });
    // Withdrawn attendees do not count toward the lower limit.
    await rpc('set_attendee_withdrawn', [event, second, true, crypto.randomUUID(), null]);
    assert.equal(
      (await edit({ name: 'After-Prom 2027', venue: 'North Gym', capacity: 1 }, 1)).event.capacity,
      1,
    );
    await assert.rejects(
      db.exec(
        `insert into public.attendees(event_id,external_id,name) values('${event}','TEST-003','Fictional Three')`,
      ),
      { code: '23514' },
    );
    const details = { name: 'After-Prom 2027', venue: 'North Gym', capacity: 5 };
    assert.equal((await edit(details, 2)).event.version, 3);
    // The scanner shows the corrected details.
    assert.equal((await rpc('door_snapshot', [event, null])).event.venue, 'North Gym');
    // Direct updates bypassing the audit are refused, even for the granted column.
    await assert.rejects(db.exec(`update public.events set name='Direct' where id='${event}'`), {
      code: '42501',
    });

    // Archiving: blocked while the public page invites families.
    await rpc('set_admission_review', [
      event,
      person,
      'cleared',
      'Fixture',
      0,
      crypto.randomUUID(),
    ]);
    const ticket = await rpc('issue_ticket', [event, person]);
    const pass = await rpc('create_volunteer_pass', [event, 'Door 1', 4]);
    await db.exec('reset role');
    await db.exec(
      `insert into public.public_sites(id,organization_id,name) values('40000000-0000-0000-0000-000000000001','${org}','School');insert into public.public_events(event_id,site_id,slug,title,status) values('${event}','40000000-0000-0000-0000-000000000001','after-prom','After-Prom','published');`,
    );
    await as(user);
    await assert.rejects(archive(), { code: '55000' });
    await db.exec('reset role');
    await db.exec(`update public.public_events set status='cancelled' where event_id='${event}'`);
    await as(user);
    const archiveRequest = crypto.randomUUID();
    const archived = await archive(true, archiveRequest, 'Event finished');
    assert.equal(archived.outcome, 'saved');
    assert.equal(archived.revoked_passes, 1);
    assert.ok(archived.event.archived_at);
    assert.equal((await archive(true, archiveRequest, 'Event finished')).outcome, 'replayed');
    assert.equal((await archive()).outcome, 'unchanged');

    // Archived events are read-only, but records, export and the organizer's view remain.
    await assert.rejects(rpc('door_snapshot', [event, pass.token]), { code: '42501' });
    assert.equal((await rpc('door_snapshot', [event, null])).attendees.length, 1);
    assert.equal((await rpc('export_attendance', [event])).attendees.length, 1);
    for (const write of [
      () => rpc('record_attendance', [event, person, 'check_in', 0, crypto.randomUUID(), null]),
      () => rpc('issue_ticket', [event, person]),
      () => rpc('create_volunteer_pass', [event, 'Door 2', 4]),
      () => rpc('set_admission_review', [event, person, 'hold', 'Late', 1, crypto.randomUUID()]),
      () =>
        rpc('edit_attendee', [event, person, 'Renamed', 'TEST-001', 0, crypto.randomUUID(), null]),
      () => rpc('set_attendee_withdrawn', [event, second, false, crypto.randomUUID(), null]),
      () =>
        db.exec(
          `insert into public.attendees(event_id,external_id,name) values('${event}','TEST-009','Fictional Nine')`,
        ),
    ])
      await assert.rejects(write(), { code: 'P0004' });
    await assert.rejects(edit(details, 4), { code: 'P0004' });
    // Revoking stays possible so a lost code can still be stopped.
    await rpc('revoke_ticket', [event, person]);
    await assert.rejects(rpc('resolve_ticket', [event, ticket.credential, null]), {
      code: '22023',
    });

    // Restoring reopens the event; the old volunteer link stays revoked.
    assert.equal((await archive(false)).event.archived_at, null);
    await assert.rejects(rpc('door_snapshot', [event, pass.token]), { code: '42501' });
    assert.equal(
      (await rpc('record_attendance', [event, person, 'check_in', 0, crypto.randomUUID(), null]))
        .outcome,
      'saved',
    );
    assert.deepEqual(
      (await changes()).map((c) => c.action),
      ['edit', 'edit', 'edit', 'archive', 'restore'],
    );

    // History is append-only and private to the organization.
    await assert.rejects(db.exec(`update public.event_changes set reason='x'`), { code: '42501' });
    await db.exec('reset role');
    await assert.rejects(db.exec('delete from public.event_changes'), /append-only/);
    await as(otherUser);
    await assert.rejects(edit(details, 5), { code: '42501' });
    await assert.rejects(archive(), { code: '42501' });
    assert.equal((await db.query('select * from public.event_changes')).rows.length, 0);
    await as(null);
    await assert.rejects(archive(), { code: '42501' });
    await assert.rejects(db.query('select * from public.event_changes'), { code: '42501' });
  } finally {
    await db.close();
  }
});

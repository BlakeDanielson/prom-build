import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const confirmed = '00000000-0000-0000-0000-000000000001',
  unconfirmed = '00000000-0000-0000-0000-000000000002',
  outsider = '00000000-0000-0000-0000-000000000003',
  existing = '00000000-0000-0000-0000-000000000004',
  former = '00000000-0000-0000-0000-000000000005';
const legacyOrg = '10000000-0000-0000-0000-000000000009';
test('confirmed organizers create their own organization and become its manager', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) =>
    (
      await db.query<{ result: any }>(
        `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
        args,
      )
    ).rows[0].result;
  const as = async (who: string | null) =>
    who
      ? db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${who}'`)
      : db.exec("reset role;set role anon;set request.jwt.claim.sub=''");
  const create = (name: string, request: string = crypto.randomUUID()) =>
    rpc('create_organization', [name, request]);
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${confirmed}','a@example.test',now()),('${unconfirmed}','b@example.test',null),('${outsider}','c@example.test',now()),('${existing}','d@example.test',now()),('${former}','e@example.test',now());`,
    );
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    const files = readdirSync(migrations)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const signup = files.findIndex((f) => f.includes('organization_signup'));
    for (const file of files.slice(0, signup))
      await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
    // An administrator-provisioned organization from before self-service sign-up.
    await db.exec(
      `insert into organizations values('${legacyOrg}','Legacy PTSA');insert into memberships values('${legacyOrg}','${existing}','organizer',true),('${legacyOrg}','${former}','organizer',false);`,
    );
    for (const file of files.slice(signup))
      await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
    const legacy = (
      await db.query<any>(`select user_id,manager,joined_at from memberships order by user_id`)
    ).rows;
    assert.deepEqual(
      legacy.map((m) => [m.user_id, m.manager, m.joined_at]),
      [
        [existing, true, null],
        [former, false, null],
      ],
    );

    // Signed-out visitors and unconfirmed accounts cannot create one.
    await as(null);
    await assert.rejects(create('Fictional High After-Prom'), { code: '42501' });
    await as(unconfirmed);
    await assert.rejects(create('Fictional High After-Prom'), { code: '42501' });

    await as(confirmed);
    for (const name of ['   ', 'x'.repeat(121)])
      await assert.rejects(create(name), { code: '22023' });
    await assert.rejects(rpc('create_organization', ['Fictional', null]), { code: '22023' });
    const request = crypto.randomUUID();
    const made = await create('  Fictional High After-Prom ', request);
    assert.equal(made.outcome, 'saved');
    assert.equal(made.organization.name, 'Fictional High After-Prom');
    const org = made.organization.id;
    // A lost response is retried with the same request and returns the same organization.
    assert.deepEqual(await create('Fictional High After-Prom', request), {
      ...made,
      outcome: 'replayed',
    });
    await assert.rejects(create('Another name', request), { code: '22023' });
    assert.deepEqual((await db.query<any>('select id,name from organizations')).rows, [
      { id: org, name: 'Fictional High After-Prom' },
    ]);
    const [membership] = (await db.query<any>('select * from memberships')).rows;
    assert.equal(membership.user_id, confirmed);
    assert.equal(membership.manager, true);
    assert.equal(membership.active, true);
    assert.ok(membership.joined_at);
    const history = (
      await db.query<any>('select action,subject_user_id,actor_user_id from organization_changes')
    ).rows;
    assert.deepEqual(history, [
      { action: 'create', subject_user_id: confirmed, actor_user_id: confirmed },
    ]);

    // The new organizer can work in it straight away.
    const event = await rpc('create_event', [
      org,
      'Spring After-Prom',
      'Gym',
      '2027-04-30',
      50,
      crypto.randomUUID(),
    ]);
    assert.equal(event.outcome, 'saved');

    // Three organizations per person.
    await create('Second fictional group');
    await create('Third fictional group');
    await assert.rejects(create('Fourth fictional group'), { code: '23514' });

    // Other people see none of it, and nobody writes organizations or history directly.
    await as(outsider);
    assert.equal((await db.query('select id from organizations')).rows.length, 0);
    assert.equal((await db.query('select id from organization_changes')).rows.length, 0);
    await assert.rejects(
      rpc('create_event', [org, 'Intrusion', 'Gym', '2027-04-30', 5, crypto.randomUUID()]),
      { code: '42501' },
    );
    await assert.rejects(db.exec(`insert into organizations(name) values('Direct')`), {
      code: '42501',
    });
    await assert.rejects(
      db.exec(`insert into memberships values('${org}','${outsider}','organizer',true)`),
      { code: '42501' },
    );
    await as(confirmed);
    await assert.rejects(
      db.exec(
        `insert into organization_changes(organization_id,action,actor_user_id) values('${org}','create','${confirmed}')`,
      ),
      { code: '42501' },
    );
    await db.exec('reset role');
    await assert.rejects(db.exec('delete from organization_changes'), /append-only/);

    // Ticket email is limited per organization as well as per event.
    const eventId = event.event.id;
    await db.exec(
      `insert into attendees(id,event_id,external_id,name) values('30000000-0000-0000-0000-000000000001','${eventId}','A-1','Fictional Person');insert into tickets(id,event_id,attendee_id,token_hash,issued_by) values('40000000-0000-0000-0000-000000000001','${eventId}','30000000-0000-0000-0000-000000000001','\\x01','${confirmed}');`,
    );
    // The per-event hourly limit is checked by the send function; the trigger counts the organization.
    await db.exec(
      `insert into ticket_emails(id,event_id,attendee_id,ticket_id,requested_by,recipient,event_name,attendee_name,payload_hash) select gen_random_uuid(),'${eventId}','30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','${confirmed}','x@example.test','E','A','\\x01' from generate_series(1,1000);`,
    );
    await assert.rejects(
      db.exec(
        `insert into ticket_emails(id,event_id,attendee_id,ticket_id,requested_by,recipient,event_name,attendee_name,payload_hash) values(gen_random_uuid(),'${eventId}','30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','${confirmed}','x@example.test','E','A','\\x01')`,
      ),
      { code: '54000' },
    );
    await db.exec(`update ticket_emails set created_at=now()-interval '25 hours'`);
    await db.exec(
      `insert into ticket_emails(id,event_id,attendee_id,ticket_id,requested_by,recipient,event_name,attendee_name,payload_hash) values(gen_random_uuid(),'${eventId}','30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','${confirmed}','x@example.test','E','A','\\x01')`,
    );
  } finally {
    await db.close();
  }
});

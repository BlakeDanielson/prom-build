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
  second = '30000000-0000-0000-0000-000000000002',
  imported = '30000000-0000-0000-0000-000000000003',
  outsider = '30000000-0000-0000-0000-000000000009';
const contact = 'parent.one@example.test';

test('attendee email is organizer-only, validated, audited and never sent to the door or ticket page', async () => {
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
  // Calls with named arguments, as PostgREST does, so defaults apply to omitted ones.
  const edit = async (args: Record<string, unknown>) => {
    const names = Object.keys(args);
    const result = await db.query<{ result: any }>(
      `select public.edit_attendee(${names.map((n, i) => `${n}=>$${i + 1}`).join(',')}) result`,
      Object.values(args),
    );
    return result.rows[0].result;
  };
  const base = (version: number, extra: Record<string, unknown> = {}) => ({
    p_event: event,
    p_attendee: person,
    p_name: 'Fictional One',
    p_external_id: 'TEST-001',
    p_expected_version: version,
    p_request: crypto.randomUUID(),
    ...extra,
  });
  const savedEmail = async (id = person) =>
    (
      await db.query<{ email: string | null }>('select email from public.attendees where id=$1', [
        id,
      ])
    ).rows[0]?.email;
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
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${person}','${event}','TEST-001','Fictional One'),('${second}','${event}','TEST-002','Fictional Two'),('${outsider}','${otherEvent}','OTHER-001','Other Person');`,
    );
    await as(user);

    // Import inserts may carry a normalized email; anything else is refused by the database.
    await db.query(
      `insert into public.attendees(id,event_id,external_id,name,email) values($1,$2,'TEST-003','Fictional Three','three@example.test')`,
      [imported, event],
    );
    for (const bad of [
      'Three@Example.test',
      ' three@example.test',
      'one@example.test,two@example.test',
      'not-an-email',
      '',
      'a@-.test',
    ])
      await assert.rejects(
        db.query(
          `insert into public.attendees(event_id,external_id,name,email) values($1,'BAD','Bad',$2)`,
          [event, bad],
        ),
        { code: '23514' },
        bad,
      );
    // There is still no direct update path; email changes go through the audited function.
    await assert.rejects(db.exec(`update public.attendees set email='x@example.test'`), {
      code: '42501',
    });

    // An older client that sends only name and roster ID never touches the email.
    const first = await edit(base(0, { p_email: 'ignored@example.test' }));
    assert.equal(first.outcome, 'unchanged');
    assert.equal(await savedEmail(), null);

    // Setting an email trims, lower-cases and records before/after in the history.
    const request = crypto.randomUUID();
    const set = base(0, {
      p_request: request,
      p_email: '  Parent.One@Example.TEST ',
      p_set_email: true,
      p_reason: 'Added from family form',
    });
    assert.deepEqual(await edit(set), {
      outcome: 'saved',
      version: 1,
      name: 'Fictional One',
      external_id: 'TEST-001',
      email: contact,
    });
    assert.equal(await savedEmail(), contact);
    const [change] = (await db.query<any>('select * from public.attendee_changes')).rows;
    assert.equal(change.previous_email, null);
    assert.equal(change.email, contact);
    assert.equal(change.actor_user_id, user);
    // A lost response is replayed, not applied twice; a different email under the same ID is refused.
    assert.equal((await edit(set)).outcome, 'replayed');
    await assert.rejects(edit({ ...set, p_email: 'other@example.test' }), { code: '22023' });
    assert.equal(
      (await db.query('select 1 from public.attendee_changes where attendee_id=$1', [person])).rows
        .length,
      1,
    );
    // A stale form is refused rather than overwriting.
    await assert.rejects(edit(base(0, { p_email: 'stale@example.test', p_set_email: true })), {
      code: '40001',
    });
    // Same address in another case is no change.
    assert.equal(
      (await edit(base(1, { p_email: 'PARENT.ONE@example.test', p_set_email: true }))).outcome,
      'unchanged',
    );
    // Invalid or multiple addresses are refused before anything is written.
    for (const bad of [
      'one@example.test; two@example.test',
      '"Parent" <p@example.test>',
      'pаrent@example.test',
      'nope',
    ])
      await assert.rejects(
        edit(base(1, { p_email: bad, p_set_email: true })),
        { code: '22023' },
        bad,
      );
    // A name-only correction keeps the email; then a blank email removes it, with history.
    const renamed = await edit(base(1, { p_name: 'Fictional Uno' }));
    assert.equal(renamed.email, contact);
    assert.equal(await savedEmail(), contact);
    const cleared = await edit(
      base(2, { p_name: 'Fictional Uno', p_email: '   ', p_set_email: true }),
    );
    assert.equal(cleared.outcome, 'saved');
    assert.equal(cleared.email, null);
    const history = (
      await db.query<any>(
        'select version,previous_email,email from public.attendee_changes where attendee_id=$1 order by version',
        [person],
      )
    ).rows;
    assert.deepEqual(history, [
      { version: 1, previous_email: null, email: contact },
      { version: 2, previous_email: contact, email: contact },
      { version: 3, previous_email: contact, email: null },
    ]);
    await assert.rejects(db.exec('update public.attendee_changes set email=null'), {
      code: '42501',
    });
    await edit(base(3, { p_name: 'Fictional Uno', p_email: contact, p_set_email: true }));

    // Organization isolation: another organizer can neither read nor change it.
    await as(otherUser);
    assert.deepEqual(
      (await db.query('select email from public.attendees where event_id=$1', [event])).rows,
      [],
    );
    assert.deepEqual(
      (await db.query('select email from public.attendee_changes where event_id=$1', [event])).rows,
      [],
    );
    await assert.rejects(
      edit(base(4, { p_name: 'Fictional Uno', p_email: 'x@example.test', p_set_email: true })),
      { code: '42501' },
    );
    await assert.rejects(
      edit({
        ...base(0, { p_email: 'x@example.test', p_set_email: true }),
        p_event: otherEvent,
      }),
      { code: '42501' },
    );
    await as(null);
    await assert.rejects(db.query('select email from public.attendees'), { code: '42501' });
    await as(user);
    assert.equal(await savedEmail(), contact);

    // The door, ticket lookup, mobile ticket, batch issue and exports never carry the email.
    await rpc('set_admission_review', [
      event,
      person,
      'cleared',
      'Fixture',
      0,
      crypto.randomUUID(),
    ]);
    const pass = await rpc('create_volunteer_pass', [event, 'Door', 1]);
    const ticket = await rpc('issue_ticket', [event, person]);
    const batch = await rpc('issue_ticket_batch', [event, [imported]]);
    const exported = await rpc('export_attendance', [event]);
    const organizerDoor = await rpc('door_snapshot', [event, null]);
    const organizerLookup = await rpc('resolve_ticket', [event, ticket.credential, null]);
    await as(null);
    const volunteerDoor = await rpc('door_snapshot', [event, pass.token]);
    const volunteerLookup = await rpc('resolve_ticket', [event, ticket.credential, pass.token]);
    const card = await rpc('mobile_ticket', [ticket.credential]);
    const batchCard = await rpc('mobile_ticket', [batch.issued[0].credential]);
    const checkIn = await rpc('record_ticket_attendance', [
      event,
      ticket.credential,
      'check_in',
      0,
      crypto.randomUUID(),
      pass.token,
    ]);
    for (const [label, response] of Object.entries({
      organizerDoor,
      organizerLookup,
      volunteerDoor,
      volunteerLookup,
      card,
      batchCard,
      batch,
      exported,
      checkIn,
    })) {
      const text = JSON.stringify(response);
      assert.ok(!text.includes('@example.test'), label);
      assert.ok(!/"email"/.test(text), label);
    }
    assert.equal(volunteerDoor.attendees.length, 3);

    // Archived events refuse email corrections like every other change.
    await as(user);
    await rpc('set_event_archived', [event, true, crypto.randomUUID(), null]);
    await assert.rejects(
      edit({
        ...base(4, { p_name: 'Fictional Uno', p_email: 'late@example.test', p_set_email: true }),
        p_attendee: second,
        p_name: 'Fictional Two',
        p_external_id: 'TEST-002',
        p_expected_version: 0,
      }),
      { code: 'P0004' },
    );
  } finally {
    await db.close();
  }
});

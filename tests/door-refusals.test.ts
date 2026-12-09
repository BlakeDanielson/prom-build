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
const replaced = '30000000-0000-0000-0000-000000000001',
  cancelled = '30000000-0000-0000-0000-000000000002',
  withdrawn = '30000000-0000-0000-0000-000000000003',
  current = '30000000-0000-0000-0000-000000000004',
  elsewhere = '30000000-0000-0000-0000-000000000005';
test('a refused ticket names its holder for this event only, and changes nothing', async () => {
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
  const counts = async () =>
    (
      await db.query<any>(
        'select (select count(*) from public.attendance_log)::int log,(select count(*) from public.tickets where revoked_at is null)::int active,(select count(*) from public.tickets)::int tickets',
      )
    ).rows[0];
  const clear = (eventId: string, person: string) =>
    rpc('set_admission_review', [eventId, person, 'cleared', 'Fixture', 0, crypto.randomUUID()]);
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
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',10),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${replaced}','${event}','TEST-001','Fictional Replaced'),('${cancelled}','${event}','TEST-002','Fictional Cancelled'),('${withdrawn}','${event}','TEST-003','Fictional Withdrawn'),('${current}','${event}','TEST-004','Fictional Current'),('${elsewhere}','${otherEvent}','OTHER-001','Fictional Elsewhere');`,
    );
    await as(user);
    for (const person of [replaced, cancelled, withdrawn, current]) await clear(event, person);
    const old = (await rpc('issue_ticket', [event, replaced])).credential;
    const newest = (await rpc('issue_ticket', [event, replaced])).credential;
    const revoked = (await rpc('issue_ticket', [event, cancelled])).credential;
    await rpc('revoke_ticket', [event, cancelled]);
    const gone = (await rpc('issue_ticket', [event, withdrawn])).credential;
    await rpc('set_attendee_withdrawn', [event, withdrawn, true, crypto.randomUUID(), null]);
    const active = (await rpc('issue_ticket', [event, current])).credential;
    await as(otherUser);
    await clear(otherEvent, elsewhere);
    const foreign = (await rpc('issue_ticket', [otherEvent, elsewhere])).credential;
    await as(user);
    const pass = (await rpc('create_volunteer_pass', [event, 'Fictional door volunteer', 1])).token;
    await db.exec('reset role');
    const before = await counts();

    // Volunteers use the same door pass as every other door call.
    await as(null);
    const explain = (credential: unknown, token: string | null = pass) =>
      rpc('explain_ticket_refusal', [event, credential, token]);
    await assert.rejects(rpc('resolve_ticket', [event, old, pass]), { code: '22023' });
    assert.deepEqual(await explain(old), {
      reason: 'replaced',
      name: 'Fictional Replaced',
      external_id: 'TEST-001',
    });
    assert.equal((await rpc('resolve_ticket', [event, newest, pass])).name, 'Fictional Replaced');
    assert.deepEqual(await explain(revoked), {
      reason: 'revoked',
      name: 'Fictional Cancelled',
      external_id: 'TEST-002',
    });
    assert.deepEqual(await explain(gone), {
      reason: 'withdrawn',
      name: 'Fictional Withdrawn',
      external_id: 'TEST-003',
    });
    assert.equal((await explain(active)).reason, 'active');

    // Nothing crosses event boundaries: another event's ticket reads as unknown, with no name.
    assert.deepEqual(await explain(foreign), { reason: 'unknown' });
    assert.deepEqual(await explain('nightlight:v1:' + 'c'.repeat(64)), { reason: 'unknown' });
    assert.deepEqual(await explain('not a ticket'), { reason: 'unknown' });
    assert.deepEqual(await explain(null), { reason: 'unknown' });

    // No door access, no answer, even for a real ticket.
    await assert.rejects(explain(old, null), { code: '42501' });
    await assert.rejects(explain(old, 'd'.repeat(64)), { code: '42501' });
    await as(otherUser);
    await assert.rejects(explain(old, null), { code: '42501' });
    await as(user);
    assert.equal((await explain(old, null)).name, 'Fictional Replaced');

    // The lookup only reads: no attendance, ticket or revocation changes.
    await db.exec('reset role');
    assert.deepEqual(await counts(), before);
  } finally {
    await db.close();
  }
});

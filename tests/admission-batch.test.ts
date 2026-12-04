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
const id = (n: number) => `30000000-0000-0000-0000-00000000000${n}`;
const [pending, second, held, cleared, withdrawn, raced] = [1, 2, 3, 4, 5, 6].map(id);
const foreign = '30000000-0000-0000-0000-000000000099';
test('organizers clear several attendees at once without overriding holds or newer reviews', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) => {
    const result = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
      args,
    );
    return result.rows[0].result;
  };
  const as = async (who: string | null) =>
    who
      ? db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${who}'`)
      : db.exec("reset role;set role anon;set request.jwt.claim.sub=''");
  const review = (attendee: string, status: string, version: number) =>
    rpc('set_admission_review', [event, attendee, status, 'Fixture', version, crypto.randomUUID()]);
  const batch = (
    attendees: string[],
    expected: number[],
    note = 'Permission slips received',
    request: string = crypto.randomUUID(),
    target = event,
  ) => rpc('clear_admission_batch', [target, attendees, expected, note, request]);
  const statusOf = async (attendee: string) =>
    (await rpc('admission_review', [event, attendee])).status;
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
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',20),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values${[
        pending,
        second,
        held,
        cleared,
        withdrawn,
        raced,
      ]
        .map((p, i) => `('${p}','${event}','B-${i}','Fictional ${i}')`)
        .join(',')},('${foreign}','${otherEvent}','X-1','Other Org Person');`,
    );
    await as(user);
    await review(held, 'hold', 0);
    await review(cleared, 'cleared', 0);
    await rpc('set_attendee_withdrawn', [event, withdrawn, true, crypto.randomUUID(), null]);
    // The organizer loaded the list, then someone else reviewed this person before the batch saved.
    await review(raced, 'hold', 0);

    const request = crypto.randomUUID();
    const result = await batch(
      [pending, second, held, cleared, withdrawn, raced],
      [0, 0, 1, 1, 0, 0],
      '  Permission slips received ',
      request,
    );
    assert.equal(result.outcome, 'saved');
    assert.deepEqual(
      result.cleared.map((c: any) => c.id),
      [pending, second],
    );
    assert.deepEqual(Object.fromEntries(result.skipped.map((s: any) => [s.id, s.reason])), {
      [held]: 'on_hold',
      [cleared]: 'already_cleared',
      [withdrawn]: 'withdrawn',
      [raced]: 'changed',
    });
    assert.equal(await statusOf(pending), 'cleared');
    assert.equal(await statusOf(held), 'hold');
    assert.equal(await statusOf(raced), 'hold');
    const [row] = (
      await db.query<any>(`select * from public.admission_reviews where attendee_id='${pending}'`)
    ).rows;
    assert.equal(row.note, 'Permission slips received');
    assert.equal(row.actor_user_id, user);
    assert.ok(row.batch_id);

    // A lost response is retried with the same request: the original result, no second review.
    const again = await batch(
      [pending, second, held, cleared, withdrawn, raced],
      [0, 0, 1, 1, 0, 0],
      'Permission slips received',
      request,
    );
    assert.deepEqual(again, { ...result, outcome: 'replayed' });
    assert.equal(
      (await db.query(`select id from public.admission_reviews where attendee_id='${pending}'`))
        .rows.length,
      1,
    );
    await assert.rejects(batch([pending], [0], 'Permission slips received', request), {
      code: '22023',
    });

    // Cleared people can check in; a single review that was loaded before the batch is now stale.
    assert.equal(
      (await rpc('record_attendance', [event, pending, 'check_in', 0, crypto.randomUUID(), null]))
        .outcome,
      'saved',
    );
    await assert.rejects(review(second, 'hold', 0), { code: '40001' });

    // Validation, other events and other organizations.
    for (const [attendees, expected, note] of [
      [[], [], 'Note'],
      [[pending], [], 'Note'],
      [[pending, pending], [1, 1], 'Note'],
      [[pending], [-1], 'Note'],
      [[pending], [1], '   '],
      [[pending], [1], 'x'.repeat(301)],
      [Array.from({ length: 201 }, () => crypto.randomUUID()), Array(201).fill(0), 'Note'],
    ] as [string[], number[], string][])
      await assert.rejects(batch(attendees, expected, note), { code: '22023' });
    await assert.rejects(batch([pending, foreign], [1, 0]), { code: '42501' });
    await as(otherUser);
    await assert.rejects(batch([second], [1]), { code: '42501' });
    assert.equal((await db.query('select id from public.admission_batches')).rows.length, 0);
    await as(null);
    await assert.rejects(batch([second], [1]), { code: '42501' });
    await assert.rejects(db.query('select id from public.admission_batches'), { code: '42501' });

    // Batches are append-only and cannot be written directly.
    await as(user);
    await assert.rejects(db.exec(`update public.admission_batches set note='x'`), {
      code: '42501',
    });
    await db.exec('reset role');
    await assert.rejects(db.exec('delete from public.admission_batches'), /append-only/);
    await as(user);

    // Archived events accept no batch.
    await rpc('set_event_archived', [event, true, crypto.randomUUID(), null]);
    await assert.rejects(batch([held], [1]), { code: 'P0004' });
  } finally {
    await db.close();
  }
});

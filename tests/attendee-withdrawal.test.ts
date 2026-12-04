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
const first = '30000000-0000-0000-0000-000000000001',
  inside = '30000000-0000-0000-0000-000000000002',
  third = '30000000-0000-0000-0000-000000000003';
test('organizers withdraw and restore attendees without losing history or exceeding capacity', async () => {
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
  const withdraw = (
    attendee: string,
    withdrawn = true,
    request: string = crypto.randomUUID(),
    reason: string | null = null,
  ) => rpc('set_attendee_withdrawn', [event, attendee, withdrawn, request, reason]);
  const history = async () =>
    (await db.query<any>('select * from public.attendee_withdrawals order by recorded_at')).rows;
  const clear = (attendee: string) =>
    rpc('set_admission_review', [event, attendee, 'cleared', 'Fixture', 0, crypto.randomUUID()]);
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
      `insert into organizations values('${org}','A'),('${otherOrg}','B');insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Rehearsal','Hall','2027-04-30',3),('${otherEvent}','${otherOrg}','Other','Hall','2027-04-30',10);insert into attendees(id,event_id,external_id,name) values('${first}','${event}','TEST-001','Fictional One'),('${inside}','${event}','TEST-002','Fictional Two'),('${third}','${event}','TEST-003','Fictional Three');`,
    );
    await as(user);
    await clear(first);
    await clear(inside);
    const ticket = await rpc('issue_ticket', [event, first]);
    await rpc('record_attendance', [event, inside, 'check_in', 0, crypto.randomUUID(), null]);

    // Anyone who has checked in keeps their attendance record, inside or departed.
    await assert.rejects(withdraw(inside), { code: '55000' });
    await rpc('record_attendance', [event, inside, 'check_out', 1, crypto.randomUUID(), null]);
    await assert.rejects(withdraw(inside), { code: '55000' });

    const request = crypto.randomUUID();
    assert.deepEqual(await withdraw(first, true, request, ' Plans changed '), {
      outcome: 'saved',
      withdrawn: true,
      revoked_tickets: 1,
    });
    const [entry] = await history();
    assert.equal(entry.action, 'withdraw');
    assert.equal(entry.reason, 'Plans changed');
    assert.equal(entry.actor_user_id, user);
    // A lost response is retried with the same request: the original result, nothing new.
    assert.deepEqual(await withdraw(first, true, request, 'Plans changed'), {
      outcome: 'replayed',
      withdrawn: true,
      revoked_tickets: 1,
    });
    await assert.rejects(withdraw(first, false, request, 'Plans changed'), { code: '22023' });
    assert.equal((await withdraw(first)).outcome, 'unchanged');
    assert.equal((await history()).length, 1);
    // Their roster ID is not released, so a later import or add cannot reuse it.
    await assert.rejects(
      db.exec(
        `insert into public.attendees(event_id,external_id,name) values('${event}','TEST-001','Someone Else')`,
      ),
      { code: '23505' },
    );

    // The ticket stops working, the door list drops them, and no writer can admit them.
    await assert.rejects(rpc('resolve_ticket', [event, ticket.credential, null]), {
      code: '22023',
    });
    const snapshot = await rpc('door_snapshot', [event, null]);
    assert.deepEqual(
      snapshot.attendees.map((a: any) => a.id),
      [third, inside],
    );
    await assert.rejects(
      rpc('record_attendance', [event, first, 'check_in', 0, crypto.randomUUID(), null]),
      { code: 'P0003' },
    );
    await assert.rejects(rpc('issue_ticket', [event, first]), { code: 'P0003' });
    // The failed issue rolled back: the old ticket was not revoked a second time.
    assert.equal(
      (await db.query(`select attendee_id from public.tickets where attendee_id='${first}'`)).rows
        .length,
      1,
    );
    const batch = await rpc('issue_ticket_batch', [event, [first, third]]);
    assert.deepEqual(batch.skipped, [{ id: first, reason: 'withdrawn' }]);
    assert.equal(batch.issued.length, 1);
    const exported = await rpc('export_attendance', [event]);
    assert.ok(!exported.attendees.some((a: any) => a.attendee_id === first));
    await db.exec('reset role');
    await assert.rejects(
      db.exec(
        `insert into public.attendance_log(event_id,attendee_id,action,request_id,actor_label) values('${event}','${first}','check_in','${crypto.randomUUID()}','Direct')`,
      ),
      /withdrawn/,
    );
    await assert.rejects(
      db.exec(
        `insert into public.attendance_adjustments(event_id,attendee_id,request_id,actor_user_id,source,reason,expected_version,before_state,after_state) values('${event}','${first}','${crypto.randomUUID()}','${user}','correction','Direct',0,'{}','{}')`,
      ),
      /withdrawn/,
    );
    await as(user);

    // The released slot can be used, after which restoring would exceed capacity.
    await db.exec(
      `insert into public.attendees(event_id,external_id,name) values('${event}','TEST-004','Fictional Four')`,
    );
    await assert.rejects(withdraw(first, false), { code: '23514' });
    await assert.rejects(
      db.exec(
        `insert into public.attendees(event_id,external_id,name) values('${event}','TEST-005','Fictional Five')`,
      ),
      { code: '23514' },
    );
    // Withdrawing someone with a ticket from the batch frees a slot again.
    assert.equal((await withdraw(third)).revoked_tickets, 1);
    assert.deepEqual(await withdraw(first, false), {
      outcome: 'saved',
      withdrawn: false,
      revoked_tickets: 0,
    });
    // Restored attendees are back on the door list but need a new ticket; the old code stays revoked.
    assert.ok(
      (await rpc('door_snapshot', [event, null])).attendees.some((a: any) => a.id === first),
    );
    await assert.rejects(rpc('resolve_ticket', [event, ticket.credential, null]), {
      code: '22023',
    });
    assert.equal(
      (await rpc('record_attendance', [event, first, 'check_in', 0, crypto.randomUUID(), null]))
        .outcome,
      'saved',
    );
    await assert.rejects(withdraw(first), { code: '55000' });
    // Withdrawal can only change through the audited function, and its history is append-only.
    await assert.rejects(
      db.exec(`update public.attendees set withdrawn_at=now() where id='${third}'`),
      { code: '42501' },
    );
    await assert.rejects(db.exec(`update public.attendee_withdrawals set reason='x'`), {
      code: '42501',
    });
    await db.exec('reset role');
    await assert.rejects(db.exec('delete from public.attendee_withdrawals'), /append-only/);
    await assert.rejects(
      db.exec(`update public.attendee_withdrawals set reason='x'`),
      /append-only/,
    );
    await as(user);
    await assert.rejects(withdraw(third, true, crypto.randomUUID(), 'x'.repeat(301)), {
      code: '22023',
    });
    await assert.rejects(withdraw(third, null as unknown as boolean), { code: '22023' });

    // Other organizations and volunteers can neither change nor read withdrawals.
    await as(otherUser);
    await assert.rejects(withdraw(third, false), { code: '42501' });
    assert.equal((await db.query('select * from public.attendee_withdrawals')).rows.length, 0);
    await as(null);
    await assert.rejects(withdraw(third, false), { code: '42501' });
    await assert.rejects(db.query('select * from public.attendee_withdrawals'), {
      code: '42501',
    });
  } finally {
    await db.close();
  }
});

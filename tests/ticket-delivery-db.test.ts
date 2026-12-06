import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { credentialKeys, ticketMaterial, deriveCredential } from '../lib/server/ticket-credentials';

// Obviously fake test secret; never a real one.
const keys = credentialKeys({
  TICKET_CREDENTIAL_SECRET: 'fictional-test-secret-'.padEnd(48, 'x'),
})!;
const org = '10000000-0000-0000-0000-000000000001',
  otherOrg = '10000000-0000-0000-0000-000000000002';
const user = '00000000-0000-0000-0000-000000000001',
  otherUser = '00000000-0000-0000-0000-000000000002';
const event = '20000000-0000-0000-0000-000000000001',
  otherEvent = '20000000-0000-0000-0000-000000000002';
const people = Array.from({ length: 7 }, (_, i) => `30000000-0000-0000-0000-00000000000${i + 1}`);
const [ana, ben, cal, dee, eli, fay, gus] = people;
const outsider = '30000000-0000-0000-0000-000000000099';
const sender = 'Schoolstub <tickets@example.test>',
  origin = 'https://app.example.test';

test('ticket deliveries are recorded before sending, idempotent, isolated and never leak to the door', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) => {
    const r = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
      args,
    );
    return r.rows[0].result;
  };
  const as = async (who: 'service' | 'anon' | string) =>
    who === 'service'
      ? db.exec("reset role;set role service_role;set request.jwt.claim.sub=''")
      : who === 'anon'
        ? db.exec("reset role;set role anon;set request.jwt.claim.sub=''")
        : db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${who}'`);
  const sql = async (text: string) => {
    await db.exec('reset role');
    return db.query<any>(text);
  };
  const item = (attendee: string, extra: Record<string, unknown> = {}) => {
    const m = ticketMaterial(keys);
    return {
      attendee,
      recipient: 'family@example.test',
      key: crypto.randomUUID(),
      ticket: null,
      new_ticket: m.ticketId,
      new_hash: m.hash,
      ...extra,
    };
  };
  const queue = (
    items: unknown[],
    resend = false,
    actor = user,
    ev = event,
    source = 'organizer_bulk',
  ) =>
    rpc('queue_ticket_deliveries', [
      actor,
      ev,
      source,
      JSON.stringify(items),
      resend,
      keys.version,
      sender,
      origin,
    ]);
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${user}'),('${otherUser}');`,
    );
    const dir = new URL('../supabase/migrations/', import.meta.url);
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(readFileSync(new URL(f, dir), 'utf8'));
    await db.exec(
      `insert into organizations values('${org}','A'),('${otherOrg}','B');
       insert into memberships values('${org}','${user}','organizer',true),('${otherOrg}','${otherUser}','organizer',true);
       insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Fictional prom','Test hall','2027-04-30',200),('${otherEvent}','${otherOrg}','Other prom','Other hall','2027-04-30',200);
       insert into attendees(id,event_id,external_id,name,email) values ${people.map((id, i) => `('${id}','${event}','T-${i}','Fictional ${i}','family@example.test')`).join(',')},('${outsider}','${otherEvent}','X-1','Outsider',null);`,
    );

    // Clients can never call the server-only functions.
    for (const who of ['anon', user]) {
      await as(who);
      await assert.rejects(queue([item(ana)]), { code: '42501' });
      await assert.rejects(rpc('begin_ticket_delivery', [user, crypto.randomUUID()]), {
        code: '42501',
      });
      await assert.rejects(
        rpc('finish_ticket_delivery', [crypto.randomUUID(), 1, 'accepted', 'x', null]),
        { code: '42501' },
      );
      const m = ticketMaterial(keys);
      await assert.rejects(
        rpc('issue_recoverable_ticket', [user, event, ana, m.ticketId, m.hash, 1, false]),
        { code: '42501' },
      );
    }
    await as('anon');
    await assert.rejects(rpc('ticket_delivery_overview', [event]), { code: '42501' });
    await assert.rejects(db.query('select * from ticket_deliveries'), { code: '42501' });

    // Recoverable single issue: hash only in the database, replay returns the same ticket.
    await as('service');
    const single = ticketMaterial(keys);
    const issued = await rpc('issue_recoverable_ticket', [
      user,
      event,
      ana,
      single.ticketId,
      single.hash,
      1,
      false,
    ]);
    assert.equal(issued.outcome, 'issued');
    const replay = await rpc('issue_recoverable_ticket', [
      user,
      event,
      ana,
      single.ticketId,
      single.hash,
      1,
      false,
    ]);
    assert.equal(replay.outcome, 'replayed');
    assert.equal(replay.hash, single.hash);
    const other = ticketMaterial(keys);
    await assert.rejects(
      rpc('issue_recoverable_ticket', [user, event, ana, other.ticketId, other.hash, 1, false]),
      { code: '55000' },
    );
    await assert.rejects(
      rpc('issue_recoverable_ticket', [otherUser, event, ana, other.ticketId, other.hash, 1, true]),
      { code: '42501' },
    );
    await assert.rejects(
      rpc('issue_recoverable_ticket', [user, event, outsider, other.ticketId, other.hash, 1, true]),
      { code: '42501' },
    );
    await assert.rejects(
      rpc('issue_recoverable_ticket', [user, event, ben, single.ticketId, single.hash, 1, false]),
      { code: '22023' },
    );
    await assert.rejects(
      rpc('issue_recoverable_ticket', [user, event, ben, other.ticketId, 'not-a-hash', 1, false]),
      { code: '22023' },
    );
    const stored = (
      await sql(
        `select encode(token_hash,'hex') h,key_version from tickets where id='${single.ticketId}'`,
      )
    ).rows[0];
    assert.equal(stored.h, single.hash);
    assert.equal(stored.key_version, 1);
    assert.equal(
      (
        await sql(
          `select count(*)::int n from tickets where token_hash=convert_to('${single.credential}','UTF8')`,
        )
      ).rows[0].n,
      0,
    );
    // The derived credential works on the unchanged mobile page and door lookup.
    await as('anon');
    assert.equal((await rpc('mobile_ticket', [single.credential])).name, 'Fictional 0');
    assert.equal(single.credential, deriveCredential(keys, single.ticketId, 1));

    // Batch: never replaces, skips withdrawn/departed/active, replays a lost response with same ids.
    await as(user);
    await rpc('set_admission_review', [event, gus, 'cleared', 'Fixture', 0, crypto.randomUUID()]);
    await rpc('record_attendance', [event, gus, 'check_in', 0, crypto.randomUUID(), null]);
    await rpc('record_attendance', [event, gus, 'check_out', 1, crypto.randomUUID(), null]);
    await rpc('set_attendee_withdrawn', [event, fay, true, crypto.randomUUID(), null]);
    await as('service');
    const batchItems = [ana, ben, fay, gus].map((a) => {
      const m = ticketMaterial(keys);
      return { attendee: a, ticket: m.ticketId, hash: m.hash };
    });
    const batch = await rpc('issue_recoverable_ticket_batch', [
      user,
      event,
      JSON.stringify(batchItems),
      1,
    ]);
    assert.deepEqual(
      batch.issued.map((t: any) => t.id),
      [ben],
    );
    assert.deepEqual(
      batch.skipped.map((s: any) => [s.id, s.reason]).sort(),
      [
        [ana, 'active_ticket'],
        [fay, 'withdrawn'],
        [gus, 'departed'],
      ].sort(),
    );
    const again = await rpc('issue_recoverable_ticket_batch', [
      user,
      event,
      JSON.stringify(batchItems),
      1,
    ]);
    assert.deepEqual(again.issued, batch.issued);
    await assert.rejects(
      rpc('issue_recoverable_ticket_batch', [
        user,
        event,
        JSON.stringify([
          ...batchItems.slice(0, 1),
          { attendee: outsider, ticket: crypto.randomUUID(), hash: 'a'.repeat(64) },
        ]),
        1,
      ]),
      { code: '42501' },
    );

    // A legacy ticket (issued by the old database function) is not recoverable.
    await as(user);
    const legacy = await rpc('issue_ticket', [event, cal]);
    assert.match(legacy.credential, /^nightlight:v1:[a-f0-9]{64}$/);
    assert.equal(
      (
        await sql(
          `select key_version from tickets where attendee_id='${cal}' and revoked_at is null`,
        )
      ).rows[0].key_version,
      null,
    );

    // Queue: decisions by reason; new tickets only for people without one.
    await as('service');
    const first = [item(ana), item(ben), item(cal), item(dee), item(fay), item(gus)];
    const queued = await queue(first);
    const outcome = Object.fromEntries(queued.results.map((r: any) => [r.attendee, r]));
    assert.equal(outcome[ana].outcome, 'queued');
    assert.equal(outcome[ana].issued, false);
    assert.equal(outcome[ben].outcome, 'queued');
    assert.equal(outcome[cal].reason, 'legacy_ticket');
    assert.equal(outcome[dee].outcome, 'queued');
    assert.equal(outcome[dee].issued, true);
    assert.equal(outcome[fay].reason, 'withdrawn');
    assert.equal(outcome[gus].reason, 'departed');
    assert.equal(outcome[dee].delivery.status, 'queued');
    // Same request keys: the same deliveries come back, nothing new is recorded.
    const replayed = await queue(first);
    assert.deepEqual(
      replayed.results
        .filter((r: any) => r.outcome === 'existing')
        .map((r: any) => r.delivery.id)
        .sort(),
      [outcome[ana], outcome[ben], outcome[dee]].map((r: any) => r.delivery.id).sort(),
    );
    assert.equal((await sql('select count(*)::int n from ticket_deliveries')).rows[0].n, 3);
    // The same key with a different recipient is refused; a foreign attendee fails the whole call.
    await assert.rejects(queue([{ ...first[0], recipient: 'other@example.test' }]), {
      code: '22023',
    });
    await assert.rejects(queue([item(ana), item(outsider)]), { code: '42501' });
    await assert.rejects(queue([item(ana)], false, otherUser), { code: '42501' });
    await assert.rejects(queue([item(ana)], false, user, event, 'checkout'), { code: '0A000' });
    // A new request while a delivery is unfinished is skipped, even when re-sending.
    assert.equal((await queue([item(ana)], true)).results[0].reason, 'unfinished');

    // Sending: begin records the attempt before the provider is called.
    const id = outcome[ana].delivery.id;
    await assert.rejects(rpc('begin_ticket_delivery', [otherUser, id]), { code: '42501' });
    const attempt = await rpc('begin_ticket_delivery', [user, id]);
    assert.equal(attempt.outcome, 'send');
    assert.equal(attempt.attempt, 1);
    assert.equal(attempt.token_hash, single.hash);
    assert.equal(attempt.event_name, 'Fictional prom');
    assert.equal(attempt.sender, sender);
    assert.equal((await rpc('begin_ticket_delivery', [user, id])).outcome, 'in_progress');
    // Provider rate limit: back to queued, nothing sent, retry window not started.
    assert.equal(
      await rpc('finish_ticket_delivery', [id, 1, 'rate_limited', null, null]),
      'queued',
    );
    const second = await rpc('begin_ticket_delivery', [user, id]);
    assert.equal(second.attempt, 2);
    // A lost provider answer leaves it uncertain; a late answer from attempt 1 changes nothing.
    assert.equal(
      await rpc('finish_ticket_delivery', [id, 2, 'uncertain', null, 'timeout']),
      'uncertain',
    );
    assert.equal(
      await rpc('finish_ticket_delivery', [id, 1, 'failed', null, 'provider_422']),
      'uncertain',
    );
    // Renaming the event later does not change what a retry sends.
    await sql(`update events set name='Renamed prom' where id='${event}'`);
    await as('service');
    const third = await rpc('begin_ticket_delivery', [user, id]);
    assert.equal(third.event_name, 'Fictional prom');
    assert.equal(
      await rpc('finish_ticket_delivery', [id, 3, 'accepted', 'provider-1', null]),
      'accepted',
    );
    assert.equal(await rpc('finish_ticket_delivery', [id, 2, 'failed', null, 'x']), 'accepted');
    assert.equal((await rpc('begin_ticket_delivery', [user, id])).outcome, 'accepted');
    // Already emailed: skipped unless re-sending.
    assert.equal((await queue([item(ana)])).results[0].reason, 'already_emailed');
    const resent = await queue([item(ana)], true);
    assert.equal(resent.results[0].outcome, 'queued');
    // Expected ticket no longer current: skipped.
    assert.equal(
      (await queue([item(ben, { ticket: single.ticketId })], true)).results[0].reason,
      'ticket_changed',
    );

    // An attempt the server never finished becomes uncertain after two minutes; after 23 hours
    // it can no longer be retried with the same provider key.
    const benId = outcome[ben].delivery.id;
    await rpc('begin_ticket_delivery', [user, benId]);
    await sql(
      `update ticket_deliveries set last_attempt_at=clock_timestamp()-interval '3 minutes' where id='${benId}'`,
    );
    await as(user);
    const view = await rpc('ticket_delivery_overview', [event]);
    const benRow = view.attendees.find((a: any) => a.id === ben);
    assert.equal(benRow.delivery.status, 'uncertain');
    await as('service');
    assert.equal((await rpc('begin_ticket_delivery', [user, benId])).attempt, 2);
    await rpc('finish_ticket_delivery', [benId, 2, 'uncertain', null, 'network']);
    await sql(
      `update ticket_deliveries set uncertain_since=clock_timestamp()-interval '24 hours' where id='${benId}'`,
    );
    await as('service');
    const expired = await rpc('begin_ticket_delivery', [user, benId]);
    assert.deepEqual([expired.outcome, expired.reason], ['refused', 'retry_window_expired']);
    assert.equal(
      (await sql(`select status from ticket_deliveries where id='${benId}'`)).rows[0].status,
      'uncertain',
    );
    await as('service');
    assert.equal((await queue([item(ben)])).results[0].reason, 'unconfirmed');
    assert.equal((await queue([item(ben)], true)).results[0].outcome, 'queued');

    // Revoking or replacing the ticket stops a queued delivery: it is marked failed, never sent.
    const deeId = outcome[dee].delivery.id;
    await as(user);
    await rpc('revoke_ticket', [event, dee]);
    await as('service');
    const revoked = await rpc('begin_ticket_delivery', [user, deeId]);
    assert.deepEqual([revoked.outcome, revoked.reason], ['refused', 'ticket_revoked']);
    assert.equal(
      (await sql(`select status,last_error from ticket_deliveries where id='${deeId}'`)).rows[0]
        .last_error,
      'ticket_revoked',
    );

    // Organizers can discard a queued delivery; not a sent or uncertain one.
    await as('service');
    const eli1 = (await queue([item(eli)])).results[0].delivery.id;
    await as(otherUser);
    await assert.rejects(rpc('cancel_ticket_delivery', [event, eli1]), { code: '42501' });
    await as(user);
    const cancelled = await rpc('cancel_ticket_delivery', [event, eli1]);
    assert.deepEqual([cancelled.status, cancelled.attempts], ['failed', 0]);
    assert.equal((await rpc('cancel_ticket_delivery', [event, id])).status, 'accepted');

    // Organizer reads: own organization only; restricted columns.
    const rows = (await db.query('select id,recipient,status from ticket_deliveries')).rows;
    assert.ok(rows.length >= 5);
    await assert.rejects(db.query('select idempotency_key from ticket_deliveries'), {
      code: '42501',
    });
    await assert.rejects(db.query('select sender from ticket_deliveries'), { code: '42501' });
    await as(otherUser);
    assert.equal((await db.query('select id from ticket_deliveries')).rows.length, 0);
    await assert.rejects(rpc('ticket_delivery_overview', [event]), { code: '42501' });
    await as(user);
    const overview = await rpc('ticket_delivery_overview', [event]);
    const anaRow = overview.attendees.find((a: any) => a.id === ana);
    assert.equal(anaRow.email, 'family@example.test');
    assert.equal(anaRow.ticket.recoverable, true);
    assert.equal(anaRow.emailed, true);
    assert.equal(overview.attendees.find((a: any) => a.id === cal).ticket.recoverable, false);
    assert.equal(overview.attendees.find((a: any) => a.id === fay).withdrawn, true);
    assert.equal(overview.attendees.find((a: any) => a.id === gus).departed, true);
    assert.ok(overview.used >= 6 && overview.limit === 1000);

    // Volunteer, door and bearer responses carry no email or delivery data.
    await rpc('set_admission_review', [event, ana, 'cleared', 'Fixture', 0, crypto.randomUUID()]);
    const pass = await rpc('create_volunteer_pass', [event, 'Door', 1]);
    await as('anon');
    const responses = {
      door: await rpc('door_snapshot', [event, pass.token]),
      lookup: await rpc('resolve_ticket', [event, single.credential, pass.token]),
      card: await rpc('mobile_ticket', [single.credential]),
      checkIn: await rpc('record_ticket_attendance', [
        event,
        single.credential,
        'check_in',
        0,
        crypto.randomUUID(),
        pass.token,
      ]),
    };
    for (const [label, response] of Object.entries(responses)) {
      const text = JSON.stringify(response);
      assert.ok(!text.includes('@example.test'), label);
      assert.ok(!/delivery|recipient|"email"/.test(text), label);
    }

    // Limits: three new deliveries per attendee per hour, 1,000 per organization per 24 hours.
    await as('service');
    assert.equal((await queue([item(ana)], true)).results[0].reason, 'unfinished');
    await sql(`update ticket_deliveries set status='accepted' where attendee_id='${ana}'`);
    await as('service');
    assert.equal((await queue([item(ana)], true)).results[0].outcome, 'queued');
    await sql(`update ticket_deliveries set status='accepted' where attendee_id='${ana}'`);
    await as('service');
    assert.equal((await queue([item(ana)], true)).results[0].reason, 'attendee_limit');
    await db.exec(
      `reset role;alter table ticket_emails disable trigger limit_organization_email;insert into ticket_emails(id,event_id,attendee_id,ticket_id,requested_by,recipient,event_name,attendee_name,payload_hash)
       select gen_random_uuid(),'${event}','${gus}','${single.ticketId}','${user}','x@example.test','E','N','\\x00'::bytea from generate_series(1,1000);alter table ticket_emails enable trigger limit_organization_email`,
    );
    await as('service');
    assert.equal((await queue([item(eli)], true)).results[0].reason, 'organization_limit');
    await sql(`delete from ticket_emails`);

    // Archived: no new deliveries or sends; discarding a queued one stays possible.
    await as('service');
    const late = (await queue([item(dee)], true)).results[0];
    assert.equal(late.outcome, 'queued');
    await as(user);
    await rpc('set_event_archived', [event, true, crypto.randomUUID(), null]);
    await as('service');
    await assert.rejects(queue([item(eli)], true), { code: 'P0004' });
    const archived = await rpc('begin_ticket_delivery', [user, late.delivery.id]);
    assert.deepEqual([archived.outcome, archived.reason], ['refused', 'archived']);
    const sm = ticketMaterial(keys);
    await assert.rejects(
      rpc('issue_recoverable_ticket', [user, event, eli, sm.ticketId, sm.hash, 1, true]),
      { code: 'P0004' },
    );
  } finally {
    await db.close();
  }
});

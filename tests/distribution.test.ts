import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { ticketLink, ticketEmail, parseTicketBatch } from '../lib/live/distribution';
import { appLinkOrigin } from '../lib/live/links';
test('Schoolstub production links preserve private fragments and local origins', () => {
  const credential = 'nightlight:v1:' + 'a'.repeat(64);
  for (const origin of [
    'https://prom-build.vercel.app',
    'https://nightlighttickets.com',
    'https://app.schoolstub.com',
  ]) {
    const link = new URL(ticketLink(origin, credential));
    assert.equal(link.origin, 'https://app.schoolstub.com');
    assert.equal(link.search, '');
    assert.equal(new URLSearchParams(link.hash.slice(1)).get('code'), credential);
    assert.equal(appLinkOrigin(origin), 'https://app.schoolstub.com');
  }
  assert.equal(appLinkOrigin('http://localhost:3200'), 'http://localhost:3200');
  assert.equal(
    appLinkOrigin('https://example-preview.vercel.app'),
    'https://example-preview.vercel.app',
  );
  assert.equal(
    appLinkOrigin('https://app.schoolstub.com.example.test'),
    'https://app.schoolstub.com.example.test',
  );
});
const user = '00000000-0000-0000-0000-000000000001',
  other = '00000000-0000-0000-0000-000000000002',
  org = '10000000-0000-0000-0000-000000000001',
  org2 = '10000000-0000-0000-0000-000000000002',
  event = '20000000-0000-0000-0000-000000000001',
  foreign = '20000000-0000-0000-0000-000000000002';
const ids = Array.from({ length: 4 }, (_, i) => `30000000-0000-0000-0000-00000000000${i + 1}`);
test('distribution preserves active tickets, isolates mobile data and reserves bounded idempotent email', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[]) => {
    const r = await db.query<{ result: any }>(
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
      args,
    );
    return r.rows[0].result;
  };
  const role = async (name: string, id = '') =>
    db.exec(`reset role;set role ${name};set request.jwt.claim.sub='${id}'`);
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${user}'),('${other}');`,
    );
    const dir = new URL('../supabase/migrations/', import.meta.url);
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(readFileSync(new URL(f, dir), 'utf8'));
    await db.exec(
      `insert into organizations values('${org}','A'),('${org2}','B');insert into memberships values('${org}','${user}','organizer',true),('${org2}','${other}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Fictional event','Test hall','2027-04-30',200),('${foreign}','${org2}','Other event','Other hall','2027-04-30',200);insert into attendees(id,event_id,external_id,name) values ${ids.map((id, i) => `('${id}','${i === 3 ? foreign : event}','TEST-${i}','Fictional ${i}')`).join(',')};`,
    );
    await role('authenticated', user);
    const first = await rpc('issue_ticket', [event, ids[0]]);
    await rpc('set_admission_review', [
      event,
      ids[2],
      'cleared',
      'Synthetic review',
      0,
      crypto.randomUUID(),
    ]);
    await rpc('record_attendance', [event, ids[2], 'check_in', 0, crypto.randomUUID(), null]);
    await rpc('record_attendance', [event, ids[2], 'check_out', 1, crypto.randomUUID(), null]);
    await assert.rejects(rpc('issue_ticket_batch', [event, [ids[1], ids[3]]]), { code: '42501' });
    assert.equal(
      (await db.query('select id from tickets where attendee_id=$1', [ids[1]])).rows.length,
      0,
    );
    for (const list of [[], [ids[1], ids[1]], [null], Array(201).fill(ids[1])])
      await assert.rejects(rpc('issue_ticket_batch', [event, list]), { code: '22023' });
    const batch = parseTicketBatch(
      await rpc('issue_ticket_batch', [event, ids.slice(0, 3)]),
      ids.slice(0, 3),
    );
    assert.equal(batch.issued.length, 1);
    assert.equal(batch.issued[0].id, ids[1]);
    assert.equal(batch.skipped.length, 2);
    assert.equal((await rpc('issue_ticket_batch', [event, ids.slice(0, 3)])).issued.length, 0);
    const credential = batch.issued[0].credential;
    await role('anon');
    await assert.rejects(rpc('issue_ticket_batch', [event, [ids[1]]]), { code: '42501' });
    const card = await rpc('mobile_ticket', [credential]);
    assert.deepEqual(Object.keys(card).sort(), [
      'event_date',
      'event_name',
      'external_id',
      'name',
      'venue',
    ]);
    assert.equal(card.name, 'Fictional 1');
    await rpc('mobile_ticket', [first.credential]);
    await assert.rejects(rpc('mobile_ticket', ['nightlight:v1:' + 'f'.repeat(64)]), {
      code: '22023',
    });
    await assert.rejects(db.query('select * from ticket_emails'), { code: '42501' });
    const request = crypto.randomUUID(),
      args = [
        user,
        event,
        ids[1],
        credential,
        'fictional@example.test',
        request,
        'Nightlight <tickets@example.test>',
        'https://example.test',
      ];
    await assert.rejects(rpc('prepare_ticket_email', args), { code: '42501' });
    await role('authenticated', user);
    await assert.rejects(rpc('prepare_ticket_email', args), { code: '42501' });
    await assert.rejects(rpc('accept_ticket_email', [request, 'forged']), { code: '42501' });
    await role('service_role');
    const job = await rpc('prepare_ticket_email', args);
    assert.equal(job.accepted, false);
    assert.deepEqual(await rpc('prepare_ticket_email', args), job);
    await assert.rejects(rpc('prepare_ticket_email', [other, ...args.slice(1)]), { code: '42501' });
    const changed = [...args];
    changed[4] = 'other@example.test';
    await assert.rejects(rpc('prepare_ticket_email', changed), { code: '22023' });
    await db.exec(
      "reset role;update events set name='Renamed fictional event' where id='" + event + "'",
    );
    await role('service_role');
    assert.equal((await rpc('prepare_ticket_email', args)).event_name, 'Fictional event');
    await rpc('accept_ticket_email', [request, 'provider-synthetic']);
    assert.equal((await rpc('prepare_ticket_email', args)).accepted, true);
    await role('authenticated', other);
    assert.equal((await db.query('select id from ticket_emails')).rows.length, 0);
    await role('authenticated', user);
    assert.equal(
      (await db.query('select recipient,accepted_at from ticket_emails')).rows.length,
      1,
    );
    await assert.rejects(db.query('select payload_hash from ticket_emails'), { code: '42501' });
    await role('service_role');
    for (let i = 0; i < 2; i++)
      await rpc('prepare_ticket_email', [
        ...args.slice(0, 5),
        crypto.randomUUID(),
        ...args.slice(6),
      ]);
    await assert.rejects(
      rpc('prepare_ticket_email', [...args.slice(0, 5), crypto.randomUUID(), ...args.slice(6)]),
      { code: '54000' },
    );
    await db.exec(
      `reset role;update ticket_emails set created_at=clock_timestamp()-interval '25 hours' where accepted_at is null`,
    );
    await role('service_role');
    const expired = (
      await db.exec('reset role;select id from ticket_emails where accepted_at is null limit 1')
    )[1].rows[0].id;
    await role('service_role');
    await assert.rejects(
      rpc('prepare_ticket_email', [...args.slice(0, 5), expired, ...args.slice(6)]),
      { code: '22023' },
    );
    await role('authenticated', user);
    const replaced = await rpc('issue_ticket', [event, ids[1]]);
    await role('anon');
    await assert.rejects(rpc('mobile_ticket', [credential]), { code: '22023' });
    await rpc('mobile_ticket', [replaced.credential]);
    await role('service_role');
    await assert.rejects(rpc('prepare_ticket_email', args), { code: '22023' });
    await role('authenticated', user);
    await rpc('revoke_ticket', [event, ids[1]]);
    await role('anon');
    await assert.rejects(rpc('mobile_ticket', [replaced.credential]), { code: '22023' });
  } finally {
    await db.close();
  }
});
test('private links keep credentials in fragments and batch parsing rejects partial/mixed responses', () => {
  const credential = 'nightlight:v1:' + 'a'.repeat(64),
    url = new URL(ticketLink('https://example.test', credential));
  assert.equal(url.pathname, '/ticket');
  assert.equal(url.search, '');
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('code'), credential);
  assert.throws(() => ticketLink('https://example.test', 'bad'));
  assert.equal(ticketEmail(' fictional@example.test '), 'fictional@example.test');
  for (const email of [
    'a@b',
    'a@example.test,b@example.test',
    'a@example.test\r\nBcc:b@example.test',
  ])
    assert.throws(() => ticketEmail(email));
  const ticket = { id: ids[0], name: 'Fictional', external_id: 'T', credential };
  assert.throws(() => parseTicketBatch({ issued: [ticket], skipped: [] }, ids));
  assert.throws(() => parseTicketBatch({ issued: [ticket, ticket], skipped: [] }, [ids[0]]));
});

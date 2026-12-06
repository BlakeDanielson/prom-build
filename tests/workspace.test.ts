import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { validateEvent } from '../lib/live/validation';

test('event validation rejects impossible dates, blank names and unsupported capacity', () => {
  const valid = {
    name: 'After prom',
    venue: 'Community center',
    event_date: '2027-04-30',
    capacity: 200,
  };
  assert.equal(validateEvent(valid), null);
  for (const invalid of [
    { name: ' ' },
    { event_date: '2027-02-30' },
    { capacity: 201 },
    { capacity: 0 },
    { capacity: 1.5 },
  ])
    assert.ok(validateEvent({ ...valid, ...invalid }));
});

test('database enforces organization isolation, revocation, capacity and duplicate roster IDs', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
 grant usage on schema auth, public to authenticated, anon;
 grant execute on function auth.uid() to authenticated, anon;
 insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');`);
    await db.exec(
      readFileSync(
        new URL('../supabase/migrations/20261130035635_organizer_workspace.sql', import.meta.url),
        'utf8',
      ),
    );
    await db.exec(`insert into organizations(id,name) values ('10000000-0000-0000-0000-000000000001','A'),('10000000-0000-0000-0000-000000000002','B');
 insert into memberships values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','organizer',true),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','organizer',true);
 set role authenticated;
 set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';`);
    assert.equal((await db.query('select * from organizations')).rows.length, 1);
    await assert.rejects(
      db.exec(
        `insert into events(organization_id,name,venue,event_date,capacity) values ('10000000-0000-0000-0000-000000000002','Intrusion','Hall','2027-04-30',2)`,
      ),
    );
    await db.exec(
      `insert into events(id,organization_id,name,venue,event_date,capacity) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Prom','Hall','2027-04-30',2)`,
    );
    const add = (id: string) =>
      db.query(
        `insert into attendees(event_id,external_id,name) values ('20000000-0000-0000-0000-000000000001',$1,'Fictional person')`,
        [id],
      );
    await add('A');
    await assert.rejects(add('A'));
    // One remaining space: a two-row statement must roll back its first row too.
    await assert.rejects(
      db.exec(`insert into attendees(event_id,external_id,name) values
 ('20000000-0000-0000-0000-000000000001','B','Batch first'),
 ('20000000-0000-0000-0000-000000000001','C','Batch second')`),
    );
    assert.equal((await db.query('select * from attendees')).rows.length, 1);
    await assert.rejects(
      db.exec(`insert into attendees(event_id,external_id,name) values
 ('20000000-0000-0000-0000-000000000001','A','Existing ID')`),
    );
    await add('B');
    await assert.rejects(add('C'));
    await assert.rejects(
      db.exec(`update events set organization_id = '10000000-0000-0000-0000-000000000002'`),
    );
    await assert.rejects(
      db.exec(
        `insert into memberships values ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','organizer',true)`,
      ),
    );
    await db.exec(`set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002'`);
    assert.equal((await db.query('select * from events')).rows.length, 0);
    assert.equal((await db.query('select * from attendees')).rows.length, 0);
    await assert.rejects(add('intruder'));
    await db.exec(
      `reset role; update memberships set active = false where user_id = '00000000-0000-0000-0000-000000000001'; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001'`,
    );
    assert.equal((await db.query('select * from attendees')).rows.length, 0);
    await assert.rejects(add('revoked'));
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from attendees'));
  } finally {
    await db.close();
  }
});

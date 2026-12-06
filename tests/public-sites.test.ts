import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {
  normalizeHost,
  isPublicHost,
  staffContext,
  staffLink,
  publicSlug,
} from '../lib/public/routing';
import { proxy } from '../proxy';
import { NextRequest } from 'next/server';
const user = '00000000-0000-0000-0000-000000000001',
  other = '00000000-0000-0000-0000-000000000002';
const org = '10000000-0000-0000-0000-000000000001',
  org2 = '10000000-0000-0000-0000-000000000002';
const event = '20000000-0000-0000-0000-000000000001',
  event2 = '20000000-0000-0000-0000-000000000002',
  event3 = '20000000-0000-0000-0000-000000000003';
const site = '30000000-0000-0000-0000-000000000001',
  site2 = '30000000-0000-0000-0000-000000000002';
test('host routing rejects private paths and spoofed internal context; staff destinations are fixed', () => {
  assert.equal(normalizeHost('MAPLE.schoolstub.com:443'), 'maple.schoolstub.com');
  for (const raw of [
    'evil.test/app.schoolstub.com',
    'app.schoolstub.com@evil.test',
    'app.schoolstub.com,evil.test',
    'app.schoolstub.com.',
    'a..com',
    'a\\b.com',
    'x.com:99999',
  ])
    assert.equal(normalizeHost(raw), null);
  for (const host of [
    'schoolstub.com',
    'app.schoolstub.com',
    'mail.schoolstub.com',
    'a.b.schoolstub.com',
    'evil.vercel.app',
  ])
    assert.equal(isPublicHost(host), false);
  assert.equal(isPublicHost('maple.schoolstub.com'), true);
  assert.equal(isPublicHost('nightlighttickets.com'), false);
  for (const path of [
    '/ticket',
    '/door',
    '/organizer',
    '/api/tickets/email',
    '/sites/x',
    '//evil.com',
    '/%2f',
  ])
    assert.equal(publicSlug(path), null);
  assert.equal(
    staffContext(new URLSearchParams('site=' + site + '&next=https://evil.test')),
    'invalid',
  );
  assert.equal(staffContext(new URLSearchParams('site=' + site + '&site=' + site2)), 'invalid');
  assert.equal(new URL(staffLink(site, event)).origin, 'https://app.schoolstub.com');
  const request = (host: string, path: string, extra: Record<string, string> = {}) =>
    new NextRequest('https://' + host + path, { headers: { host, ...extra } });
  const rewritten = proxy(
    request('maple.schoolstub.com', '/concert', {
      'x-forwarded-host': 'app.schoolstub.com',
      'x-schoolstub-host': 'other.schoolstub.com',
      cookie: 'private=test',
      authorization: 'Bearer secret',
    }),
  );
  assert.match(rewritten.headers.get('x-middleware-rewrite')!, /\/sites\/concert$/);
  assert.equal(
    rewritten.headers.get('x-middleware-request-x-schoolstub-host'),
    'maple.schoolstub.com',
  );
  assert.equal(rewritten.headers.get('x-middleware-request-authorization'), null);
  assert.equal(rewritten.headers.get('cache-control'), 'private, no-store');
  for (const path of ['/ticket', '/door', '/organizer', '/api/tickets/email', '/sites/concert'])
    assert.equal(proxy(request('maple.schoolstub.com', path)).status, 404);
  assert.equal(
    proxy(
      request('app.schoolstub.com', '/sites/concert', {
        'x-schoolstub-host': 'maple.schoolstub.com',
      }),
    ).status,
    404,
  );
  for (const host of ['app.schoolstub.com', 'prom-build.vercel.app']) {
    for (const path of ['/organizer', '/door', '/ticket'])
      assert.equal(proxy(request(host, path)).headers.get('x-middleware-next'), '1');
  }
});
test('public publication is isolated, published-only, immutable across renames and membership checked', async () => {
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
  const save = (id = event, s = site, slug = 'concert', status = 'published', version = 0) =>
    rpc('save_public_event', [
      id,
      s,
      slug,
      'Fictional concert',
      'Public details',
      '',
      status,
      version,
    ]);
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
      `insert into organizations values('${org}','A'),('${org2}','B');insert into memberships values('${org}','${user}','organizer',true),('${org2}','${other}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Private name A','A hall','2027-04-30',200),('${event2}','${org2}','Private name B','B hall','2027-04-30',200),('${event3}','${org}','Draft name','Hall','2027-04-30',200);insert into public_sites(id,organization_id,name,active) values('${site}','${org}','Maple fictional',true),('${site2}','${org2}','Birch fictional',true);insert into public_domains values('maple.schoolstub.com','${site}',now(),true,true),('birch.schoolstub.com','${site2}',now(),true,true),('old-maple.schoolstub.com','${site}',now(),true,false);`,
    );
    await assert.rejects(
      db.exec(`insert into public_domains values('app.schoolstub.com','${site}',now(),true,false)`),
    );
    await role('authenticated', user);
    await assert.rejects(
      rpc('save_public_event', [
        event,
        site,
        'concert',
        'Fictional concert',
        'Public details',
        '',
        'published',
        null,
      ]),
      { code: '22023' },
    );
    await save();
    await save(event3, site, 'draft', 'draft');
    await assert.rejects(save(event2, site2), { code: '42501' });
    await assert.rejects(save(event2, site), { code: '42501' });
    assert.equal((await db.query('select * from public_sites')).rows.length, 1);
    await assert.rejects(db.exec(`update public_sites set name='Hijacked'`), { code: '42501' });
    await role('authenticated', other);
    await save(event2, site2);
    await role('anon');
    const a = await rpc('public_site_page', ['maple.schoolstub.com', null]),
      b = await rpc('public_site_page', ['birch.schoolstub.com', 'concert']);
    assert.equal(a.events.length, 1);
    assert.equal(a.events[0].venue, 'A hall');
    assert.equal(b.events[0].venue, 'B hall');
    assert.equal(JSON.stringify(a).includes('Private name'), false);
    assert.equal(JSON.stringify(a).includes('organization_id'), false);
    assert.equal(await rpc('public_site_page', ['maple.schoolstub.com', 'draft']), null);
    assert.equal(await rpc('public_site_page', ['unknown.schoolstub.com', null]), null);
    await assert.rejects(db.query('select * from public_events'), { code: '42501' });
    await assert.rejects(rpc('staff_site_context', [site, event]), { code: '42501' });
    await role('authenticated', user);
    assert.equal((await rpc('staff_site_context', [site, event])).organization_id, org);
    await assert.rejects(rpc('staff_site_context', [site2, null]), { code: '42501' });
    await assert.rejects(rpc('staff_site_context', [site, event2]), { code: '42501' });
    await save(event, site, 'renamed', 'published', 1);
    await assert.rejects(save(event, site, 'lost', 'draft', 1), { code: '40001' });
    await assert.rejects(save(event3, site, 'concert', 'published', 1), { code: '23505' });
    await role('anon');
    assert.equal(
      (await rpc('public_site_page', ['old-maple.schoolstub.com', 'concert'])).events[0].slug,
      'renamed',
    );
    await role('authenticated', user);
    await save(event, site, 'renamed', 'sold_out', 2);
    await role('anon');
    assert.equal(
      (await rpc('public_site_page', ['maple.schoolstub.com', 'concert'])).events[0].status,
      'sold_out',
    );
    await role('authenticated', user);
    await save(event, site, 'renamed', 'cancelled', 3);
    await role('anon');
    assert.equal(
      (await rpc('public_site_page', ['maple.schoolstub.com', 'concert'])).events[0].status,
      'cancelled',
    );
    await role('authenticated', user);
    await save(event, site, 'renamed', 'archived', 4);
    await role('anon');
    assert.equal(await rpc('public_site_page', ['maple.schoolstub.com', 'concert']), null);
    await db.exec(
      `reset role;update public_domains set is_primary=false where hostname='maple.schoolstub.com';update public_domains set is_primary=true where hostname='old-maple.schoolstub.com';`,
    );
    await assert.rejects(
      db.exec(`update public_domains set site_id='${site2}' where hostname='maple.schoolstub.com'`),
    );
    await assert.rejects(db.exec(`delete from public_event_paths`));
    await assert.rejects(
      db.exec(`update public_sites set organization_id='${org2}' where id='${site}'`),
    );
    await db.exec(`insert into memberships values('${org2}','${user}','organizer',true);`);
    await role('authenticated', user);
    assert.equal((await rpc('staff_site_context', [site2, event2])).organization_id, org2);
    await db.exec(`reset role;update memberships set active=false where user_id='${user}';`);
    await role('authenticated', user);
    await assert.rejects(save(event, site, 'renamed', 'published', 3), { code: '42501' });
    await assert.rejects(rpc('staff_site_context', [site, null]), { code: '42501' });
    await db.exec(
      `reset role;update public_domains set active=false where hostname='birch.schoolstub.com'`,
    );
    await role('anon');
    assert.equal(await rpc('public_site_page', ['birch.schoolstub.com', null]), null);
    await db.exec(
      `reset role;update public_domains set verified_at=null where hostname='birch.schoolstub.com'`,
    );
    await assert.rejects(
      db.exec(`update public_domains set active=true where hostname='birch.schoolstub.com'`),
    );
    await db.exec(`reset role;update public_sites set active=false where id='${site2}'`);
    await role('anon');
    assert.equal(await rpc('public_site_page', ['birch.schoolstub.com', null]), null);
  } finally {
    await db.close();
  }
});

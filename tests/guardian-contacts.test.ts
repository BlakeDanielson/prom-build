import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {
  encryptPhone,
  decryptPhone,
  phoneDigest,
  tokenHash,
  normalizePhone,
} from '../lib/server/sms/crypto';
import {
  sourceValid,
  validitySeconds,
  reduceReceipt,
  smsSegments,
  noticeBody,
  retryAt,
} from '../lib/server/sms/policy';

test('endpoint encryption binds immutable versions; no plaintext or enumerable phone hash', () => {
  const key = Buffer.alloc(32, 1),
    other = Buffer.alloc(32, 2),
    phone = '+12025550123';
  const encrypted = encryptPhone(phone, key, 'endpoint-a');
  assert.ok(!encrypted.includes(phone));
  assert.equal(decryptPhone(encrypted, key, 'endpoint-a'), phone);
  assert.throws(() => decryptPhone(encrypted, key, 'endpoint-b'));
  assert.throws(() => decryptPhone(encrypted, other, 'endpoint-a'));
  assert.notEqual(phoneDigest(phone, key), phoneDigest(phone, other));
  assert.equal(normalizePhone('(202) 555-0123'), phone);
  assert.throws(() => normalizePhone('+442071234567'));
  assert.throws(() => normalizePhone('+14165550123'));
});
test('source fact validation, conservative callbacks, deadlines and templates', () => {
  const arrival = { checked_in_at: '2026-04-25T06:00:00Z', checked_out_at: null };
  const departed = { ...arrival, checked_out_at: '2026-04-25T08:00:00Z' };
  assert.equal(sourceValid('arrival', arrival, departed), true);
  assert.equal(
    sourceValid('arrival', arrival, { ...departed, checked_out_at: '2026-04-25T09:00:00Z' }),
    true,
  );
  assert.equal(sourceValid('arrival', arrival, { ...departed, checked_in_at: null }), false);
  assert.equal(sourceValid('departure', departed, { ...departed, checked_out_at: null }), false);
  assert.equal(validitySeconds(1999, 1000), null);
  assert.equal(validitySeconds(2000, 1000), 1);
  assert.deepEqual(reduceReceipt('delivered', 'sent'), { status: 'delivered', conflict: false });
  assert.deepEqual(reduceReceipt('delivered', 'failed'), { status: 'delivered', conflict: true });
  assert.equal(retryAt(1, 0, 5500), null);
  assert.equal(retryAt(5, 0, 600000), null);
  assert.equal(smsSegments('a'.repeat(161)).segments, 2);
  assert.equal(smsSegments('🙂'.repeat(36)).segments, 2);
  assert.equal(smsSegments('^'.repeat(81)).segments, 2);
  assert.match(
    noticeBody('departure', 'Fictional A.', 'Fictional Night', departed, 'America/Phoenix'),
    /does not confirm pickup or arrival home/,
  );
  assert.throws(() => noticeBody('arrival', 'Bad\nName', 'Night', arrival, 'UTC'));
});

test('guardian endpoint approval, consent, suppression and client privacy are enforced by database', async () => {
  const db = new PGlite();
  const user = '00000000-0000-0000-0000-000000000001',
    outsider = '00000000-0000-0000-0000-000000000002';
  const org = '10000000-0000-0000-0000-000000000001',
    event = '20000000-0000-0000-0000-000000000001',
    event2 = '20000000-0000-0000-0000-000000000002',
    attendee = '30000000-0000-0000-0000-000000000001';
  const scope = crypto.randomUUID(),
    endpoint = crypto.randomUUID(),
    digest = 'a'.repeat(64),
    invite = tokenHash('fictional-invite'),
    session = tokenHash('fictional-session');
  const rpc = async (name: string, args: unknown[]) =>
    (
      await db.query<{ r: any }>(
        `select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) r`,
        args,
      )
    ).rows[0].r;
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated,service_role;insert into auth.users values('${user}'),('${outsider}');`,
    );
    const dir = new URL('../supabase/migrations/', import.meta.url);
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(readFileSync(new URL(file, dir), 'utf8'));
    await db.exec(
      `insert into organizations values('${org}','Fictional');insert into memberships values('${org}','${user}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Fictional event','Hall','2026-04-25',20),('${event2}','${org}','Fictional second event','Hall','2026-04-25',20);insert into attendees(id,event_id,external_id,name) values('${attendee}','${event}','A','Fictional student');insert into sms_sender_scopes(id,account_sid,service_sid) values('${scope}','ACfictional','MGfictional');insert into event_messaging_settings(event_id,organization_id,sender_scope,timezone,starts_at,ends_at,display_name,support_contact) values('${event}','${org}','${scope}','America/Phoenix',now()-interval '1 hour',now()+interval '1 hour','Fictional night','Organizer'),('${event2}','${org}','${scope}','America/Phoenix',now()-interval '1 hour',now()+interval '1 hour','Fictional second','Organizer');`,
    );
    const args = [
      user,
      event,
      attendee,
      endpoint,
      'v1.' + 'x'.repeat(40),
      digest,
      '0123',
      'Fictional A.',
      'Reviewed external source',
      invite,
    ];
    await db.exec('set role service_role');
    await assert.rejects(rpc('sms_create_invitation', [outsider, ...args.slice(1)]), {
      code: '42501',
    });
    const association = await rpc('sms_create_invitation', args);
    await assert.rejects(
      rpc('sms_create_invitation', [user, event2, attendee, crypto.randomUUID(), ...args.slice(4)]),
      { code: '42501' },
    );
    await rpc('sms_exchange_invitation', [invite, session]);
    await assert.rejects(rpc('sms_exchange_invitation', [invite, tokenHash('replay')]), {
      code: '42501',
    });
    await assert.rejects(rpc('sms_guardian_context', [session]), { code: '42501' });
    const verification = await rpc('sms_begin_verification', [session, 'b'.repeat(64)]);
    assert.equal(verification.endpoint_id, endpoint);
    await assert.rejects(rpc('sms_begin_verification', [session, 'b'.repeat(64)]), {
      code: '54000',
    });
    const sid = 'VE' + 'c'.repeat(32);
    await rpc('sms_set_challenge', [session, sid]);
    assert.equal(await rpc('sms_check_challenge', [session]), sid);
    for (let i = 0; i < 4; i++) assert.equal(await rpc('sms_check_challenge', [session]), sid);
    await assert.rejects(rpc('sms_check_challenge', [session]), { code: '42501' });
    await assert.rejects(rpc('sms_verify_session', [session, 'VE' + 'd'.repeat(32)]), {
      code: '42501',
    });
    await rpc('sms_verify_session', [session, sid]);
    const context = await rpc('sms_guardian_context', [session]);
    assert.equal(context.student, 'Fictional A.');
    assert.ok(!JSON.stringify(context).includes(digest));
    await rpc('sms_record_consent', [
      session,
      'opt_in',
      'Fictional event SMS disclosure; affirmative consent.',
    ]);
    const eligible = async () =>
      (
        await db.query<{ ok: boolean }>('select nightlight_private.sms_eligible($1) ok', [
          association,
        ])
      ).rows[0].ok;
    assert.equal(await eligible(), true);
    await rpc('sms_inbound', [scope, 'SM' + '1'.repeat(32), digest, 'STOP']);
    assert.equal(await eligible(), false);
    await rpc('sms_inbound', [scope, 'SM' + '2'.repeat(32), digest, 'START']);
    assert.equal(await eligible(), false);
    await rpc('sms_record_consent', [
      session,
      'opt_in',
      'Renewed consent cannot override provider suppression.',
    ]);
    assert.equal(await eligible(), false);
    await db.exec('reset role');
    // Sender scope spans events; a fresh event's independent consent cannot bypass STOP.
    const second = crypto.randomUUID(),
      ep2 = crypto.randomUUID(),
      person2 = crypto.randomUUID();
    await db.exec(
      `insert into attendees(id,event_id,external_id,name) values('${person2}','${event2}','B','Fictional second');insert into guardian_endpoints(id,organization_id,phone_ciphertext,phone_digest,suffix) values('${ep2}','${org}','${'x'.repeat(40)}','${digest}','0123');insert into attendee_guardians(id,organization_id,event_id,attendee_id,endpoint_id,display_name,approved_by,relationship_reference,verified_at) values('${second}','${org}','${event2}','${person2}','${ep2}','Fictional B.','${user}','Reviewed',now());insert into sms_consents(association_id,event_id,endpoint_id,action,disclosure,disclosure_version) values('${second}','${event2}','${ep2}','opt_in','Fictional consent','v1');`,
    );
    assert.equal(
      (await db.query<{ ok: boolean }>('select nightlight_private.sms_eligible($1) ok', [second]))
        .rows[0].ok,
      false,
    );
    await db.exec(
      `update event_messaging_settings set ends_at=now()-interval '1 minute' where event_id='${event}';set role service_role`,
    );
    await assert.rejects(
      rpc('sms_record_consent', [session, 'opt_in', 'Enrollment is closed for this event now.']),
      { code: '22023' },
    );
    await rpc('sms_record_consent', [
      session,
      'withdraw',
      'Withdrawal remains available after event close.',
    ]);
    await rpc('sms_revoke_association', [user, association]);
    await assert.rejects(rpc('sms_guardian_context', [session]), { code: '42501' });
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`reset role;set role ${role};set request.jwt.claim.sub='${user}'`);
      for (const table of [
        'guardian_endpoints',
        'attendee_guardians',
        'sms_consents',
        'guardian_sessions',
        'sms_suppressions',
      ])
        await assert.rejects(db.query(`select * from ${table}`), { code: '42501' });
      await assert.rejects(rpc('sms_verify_session', [session, sid]), { code: '42501' });
    }
  } finally {
    await db.close();
  }
});

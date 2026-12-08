import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smsDb } from './helpers/sms-db';
import { tokenHash } from '../lib/server/sms/crypto';
test('atomic capture follows committed reconciliation facts, never replay, cancellation or rejected attendance', async () => {
  const { db, rpc, as, enroll, event, attendee, user } = await smsDb();
  try {
    await enroll();
    await enroll('b'.repeat(64));
    await as();
    const ticket = await rpc('issue_ticket', [event, attendee]);
    const request = crypto.randomUUID();
    await rpc('record_ticket_attendance', [event, ticket.credential, 'check_in', 0, request, null]);
    await rpc('record_ticket_attendance', [event, ticket.credential, 'check_in', 0, request, null]);
    await rpc('recover_attendance', [event, attendee, 'check_in', request, null]);
    await db.exec('reset role');
    assert.equal((await db.query('select * from attendance_notice_intents')).rows.length, 1);
    assert.equal((await db.query('select * from sms_deliveries')).rows.length, 2);
    const arrival = (await db.query<any>('select * from sms_deliveries order by id')).rows;
    await as('service_role');
    const attempt = crypto.randomUUID();
    const reservation = await rpc('sms_reserve', [
      arrival[0].id,
      attempt,
      'Fictional immutable arrival',
      tokenHash('Fictional immutable arrival'),
    ]);
    assert.ok(reservation);
    assert.equal(
      await rpc('sms_reserve', [arrival[0].id, crypto.randomUUID(), 'Again', tokenHash('Again')]),
      null,
    );
    // Callback can precede POST acknowledgement. A late ACK must not downgrade delivery.
    const sid = 'SM' + 'c'.repeat(32);
    await rpc('sms_status', [
      attempt,
      'AC' + 'a'.repeat(32),
      sid,
      'delivered',
      null,
      'c'.repeat(64),
    ]);
    await rpc('sms_finish', [attempt, 'provider_accepted', sid]);
    await as();
    await rpc('record_attendance', [event, attendee, 'check_out', 1, crypto.randomUUID(), null]);
    await db.exec('reset role');
    const rows = (await db.query<any>('select * from sms_deliveries')).rows;
    assert.equal(rows.find((d) => d.id === arrival[0].id).state, 'delivered');
    assert.equal(rows.find((d) => d.id === arrival[1].id).reason, 'combined_update_required');
    assert.equal(
      (
        await db.query<{ ok: boolean }>('select nightlight_private.sms_source_valid($1) ok', [
          arrival[0].id,
        ])
      ).rows[0].ok,
      true,
    );
    const state = (await db.query<any>('select * from attendance_current')).rows[0];
    // Change only departure; arrival remains a valid fact even after two revision increments.
    await as();
    await rpc('reconcile_attendance', [
      event,
      attendee,
      state.checked_in_at,
      null,
      'correction',
      null,
      'Fictional correction',
      2,
      crypto.randomUUID(),
    ]);
    await db.exec('reset role');
    assert.equal(
      (
        await db.query<{ ok: boolean }>('select nightlight_private.sms_source_valid($1) ok', [
          arrival[0].id,
        ])
      ).rows[0].ok,
      true,
    );
    // Now invalidate the accepted arrival; one review for that recipient, not a historical send to everyone.
    await as();
    await rpc('reconcile_attendance', [
      event,
      attendee,
      null,
      null,
      'correction',
      null,
      'Fictional correction',
      3,
      crypto.randomUUID(),
    ]);
    await db.exec('reset role');
    const corrections = (
      await db.query<any>("select * from sms_deliveries where kind='correction'")
    ).rows;
    assert.equal(corrections.length, 1);
    assert.equal(corrections[0].state, 'review');
    await as('service_role');
    const review = crypto.randomUUID();
    await rpc('sms_review_delivery', [user, corrections[0].id, review, true]);
    await rpc('sms_review_delivery', [user, corrections[0].id, review, true]);
    await assert.rejects(rpc('sms_review_delivery', [user, corrections[0].id, review, false]), {
      code: '22023',
    });
    await as();
    const cancelled = crypto.randomUUID();
    await rpc('recover_attendance', [event, attendee, 'check_in', cancelled, null]);
    await assert.rejects(
      rpc('record_attendance', [event, attendee, 'check_in', 4, cancelled, null]),
      { code: 'P0002' },
    );
    await rpc('set_admission_review', [
      event,
      attendee,
      'hold',
      'Held externally',
      1,
      crypto.randomUUID(),
    ]);
    await assert.rejects(
      rpc('record_attendance', [event, attendee, 'check_in', 4, crypto.randomUUID(), null]),
      { code: 'P0001' },
    );
    await db.exec('reset role');
    assert.equal((await db.query('select * from attendance_notice_intents')).rows.length, 4);
    // Membership/client grant boundaries include all new queue and receipt tables.
    await as();
    for (const table of [
      'attendance_notice_intents',
      'sms_deliveries',
      'sms_attempts',
      'sms_callback_events',
    ])
      await assert.rejects(db.query(`select * from ${table}`), { code: '42501' });
  } finally {
    await db.close();
  }
});
test('STOP wins dispatch authorization; unknown attempts are quarantined and deadlines never extend', async () => {
  const { db, rpc, as, enroll, event, attendee, scope } = await smsDb();
  try {
    await enroll();
    await as();
    await rpc('record_attendance', [event, attendee, 'check_in', 0, crypto.randomUUID(), null]);
    await db.exec('reset role');
    const delivery = (await db.query<any>('select * from sms_deliveries')).rows[0];
    await as('service_role');
    const attempt = crypto.randomUUID();
    await rpc('sms_reserve', [
      delivery.id,
      attempt,
      'Fictional arrival',
      tokenHash('Fictional arrival'),
    ]);
    await rpc('sms_receive_inbound', [
      'AC' + 'a'.repeat(32),
      'MG' + 'b'.repeat(32),
      'SM' + 'd'.repeat(32),
      'a'.repeat(64),
      'STOP',
    ]);
    assert.equal(await rpc('sms_dispatch_check', [attempt]), false);
    await db.exec(
      `reset role;update sms_attempts set authorized_at=now()-interval '2 minutes';set role service_role`,
    );
    await rpc('sms_sweep');
    assert.equal(
      await rpc('sms_reserve', [delivery.id, crypto.randomUUID(), 'Again', tokenHash('Again')]),
      null,
    );
    await db.exec('reset role');
    assert.equal(
      (await db.query<any>('select state from sms_deliveries')).rows[0].state,
      'acceptance_unknown',
    );
    assert.equal((await db.query('select * from sms_attempts')).rows.length, 1);
    await rpc('sms_inbound', [scope, 'SM' + 'e'.repeat(32), 'a'.repeat(64), 'START']);
    assert.equal((await db.query('select * from sms_suppressions')).rows.length, 1);
    // Invalid callback account cannot attach a provider SID.
    await assert.rejects(
      rpc('sms_status', [
        attempt,
        'ACwrong',
        'SM' + 'f'.repeat(32),
        'delivered',
        null,
        'e'.repeat(64),
      ]),
      { code: '42501' },
    );
    await rpc('sms_status', [
      attempt,
      'AC' + 'a'.repeat(32),
      'SM' + 'f'.repeat(32),
      'delivered',
      null,
      'e'.repeat(64),
    ]);
    await rpc('sms_status', [
      attempt,
      'AC' + 'a'.repeat(32),
      'SM' + 'f'.repeat(32),
      'sent',
      null,
      'f'.repeat(64),
    ]);
    assert.equal(
      (await db.query<any>('select state from sms_deliveries')).rows[0].state,
      'delivered',
    );
  } finally {
    await db.close();
  }
});
test('disabled capture has no recipients; retention closes dispatch and preserves replay/suppression evidence', async () => {
  const { db, rpc, as, enroll, event, attendee, scope } = await smsDb();
  try {
    await enroll();
    await db.exec(`update event_messaging_settings set mode='disabled'`);
    await as();
    const request = crypto.randomUUID();
    await rpc('record_attendance', [event, attendee, 'check_in', 0, request, null]);
    await db.exec('reset role');
    assert.equal(
      (await db.query<any>('select disposition from attendance_notice_intents')).rows[0]
        .disposition,
      'disabled',
    );
    assert.equal((await db.query('select * from sms_deliveries')).rows.length, 0);
    await rpc('sms_inbound', [scope, 'SM' + '1'.repeat(32), 'a'.repeat(64), 'STOP']);
    await db.exec(
      `update event_messaging_settings set starts_at=now()-interval '40 days',ends_at=now()-interval '31 days'`,
    );
    const preview = await rpc('sms_retention', [event, false]);
    assert.equal(preview.endpoints, 1);
    assert.equal(
      (await db.query<any>('select closed_at from event_messaging_settings')).rows[0].closed_at,
      null,
    );
    await rpc('sms_retention', [event, true]);
    assert.equal((await rpc('sms_retention', [event, true])).endpoints, 0);
    assert.equal((await db.query('select * from sms_suppressions')).rows.length, 1);
    assert.equal((await db.query('select * from attendance_notice_intents')).rows.length, 1);
    await as();
    assert.equal(
      (await rpc('record_attendance', [event, attendee, 'check_in', 0, request, null])).outcome,
      'replayed',
    );
  } finally {
    await db.close();
  }
});
test('review recovery cancels absent requests; new consent cannot revive an old recipient snapshot', async () => {
  const { db, rpc, as, enroll, event, attendee, user } = await smsDb();
  try {
    const contact = await enroll();
    await as();
    await rpc('reconcile_attendance', [
      event,
      attendee,
      new Date(Date.now() - 60000).toISOString(),
      null,
      'paper',
      'Fictional sheet 1',
      'Fictional paper entry',
      0,
      crypto.randomUUID(),
    ]);
    await db.exec('reset role');
    const delivery = (await db.query<any>('select * from sms_deliveries')).rows[0];
    assert.equal(delivery.state, 'review');
    await as('service_role');
    const cancelled = crypto.randomUUID();
    assert.equal(await rpc('sms_recover_review', [user, delivery.id, cancelled]), 'cancelled');
    await assert.rejects(rpc('sms_review_delivery', [user, delivery.id, cancelled, true]), {
      code: 'P0002',
    });
    const saved = crypto.randomUUID();
    await rpc('sms_review_delivery', [user, delivery.id, saved, true]);
    assert.equal(await rpc('sms_recover_review', [user, delivery.id, saved]), 'saved');
    await db.exec('reset role');
    await db.query(
      `insert into sms_consents(association_id,event_id,endpoint_id,action,disclosure,disclosure_version) values($1,$2,$3,'withdraw','Fictional withdrawal','v1'),($1,$2,$3,'opt_in','Fictional renewed consent','v1')`,
      [contact.association, event, contact.endpoint],
    );
    await as('service_role');
    assert.equal(
      await rpc('sms_reserve', [
        delivery.id,
        crypto.randomUUID(),
        'Old notice',
        tokenHash('Old notice'),
      ]),
      null,
    );
    await db.exec('reset role');
    assert.equal(
      (await db.query<any>('select state from sms_deliveries')).rows[0].state,
      'suppressed',
    );
  } finally {
    await db.close();
  }
});
test('known throttling retry is bounded and late old-attempt acknowledgements cannot release a newer submission', async () => {
  const { db, rpc, as, enroll, event, attendee } = await smsDb();
  try {
    await enroll();
    await as();
    await rpc('record_attendance', [event, attendee, 'check_in', 0, crypto.randomUUID(), null]);
    await db.exec('reset role');
    const delivery = (await db.query<any>('select * from sms_deliveries')).rows[0],
      first = crypto.randomUUID(),
      body = 'Fictional arrival';
    await as('service_role');
    await rpc('sms_reserve', [delivery.id, first, body, tokenHash(body), 1]);
    await rpc('sms_finish', [first, 'retry_due', null, 30]);
    await db.exec('reset role');
    let row = (await db.query<any>('select * from sms_deliveries')).rows[0];
    assert.equal(row.state, 'retry_due');
    assert.ok(new Date(row.retry_at).getTime() > Date.now() + 25000);
    await db.exec(
      "update sms_deliveries set retry_at=now()-interval '1 second';update sms_sender_scopes set next_authorization_at=now()-interval '1 second'",
    );
    await as('service_role');
    const second = crypto.randomUUID();
    assert.ok(await rpc('sms_reserve', [delivery.id, second, body, tokenHash(body), 1]));
    await rpc('sms_finish', [first, 'retry_due', null, 30]);
    await db.exec('reset role');
    row = (await db.query<any>('select * from sms_deliveries')).rows[0];
    assert.equal(row.state, 'dispatching');
    await rpc('sms_finish', [second, 'acceptance_unknown', null]);
    assert.equal(
      (await db.query<any>('select state from sms_deliveries')).rows[0].state,
      'acceptance_unknown',
    );
    assert.equal((await db.query('select * from sms_attempts')).rows.length, 2);
    assert.ok((await db.query('select * from sms_attempt_facts')).rows.length >= 4);
  } finally {
    await db.close();
  }
});
test('enrollment consent is idempotent, captures its own source, and withdrawal cancels it', async () => {
  const { db, rpc, as, enroll, event } = await smsDb();
  try {
    const contact = await enroll();
    await db.exec('reset role');
    const session = 'c'.repeat(64);
    await db.query(
      `insert into guardian_sessions(token_hash,association_id,expires_at,verified_at) values($1,$2,now()+interval '20 minutes',now())`,
      [session, contact.association],
    );
    await as('service_role');
    await rpc('sms_record_consent', [
      session,
      'withdraw',
      'Fictional withdrawal before reenrollment',
    ]);
    await rpc('sms_record_consent', [
      session,
      'opt_in',
      'Fictional event scope and disclosure accepted',
    ]);
    await rpc('sms_record_consent', [
      session,
      'opt_in',
      'Fictional event scope and disclosure accepted',
    ]);
    await db.exec('reset role');
    assert.equal(
      (await db.query("select * from attendance_notice_intents where source_kind='enrollment'"))
        .rows.length,
      1,
    );
    assert.equal(
      (await db.query("select * from sms_deliveries where kind='enrollment'")).rows.length,
      1,
    );
    await rpc('sms_record_consent', [session, 'withdraw', 'Fictional withdrawal after enrollment']);
    assert.equal(
      (await db.query<any>("select state from sms_deliveries where kind='enrollment'")).rows[0]
        .state,
      'suppressed',
    );
    assert.equal((await db.query('select * from attendance_log')).rows.length, 0);
  } finally {
    await db.close();
  }
});

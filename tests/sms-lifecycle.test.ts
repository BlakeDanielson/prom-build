import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smsDb } from './helpers/sms-db';

test('withdrawn attendees and archived events get no new guardian links or notices', async () => {
  const { db, org, event, attendee, user, enroll } = await smsDb();
  try {
    const { association } = await enroll();
    const eligible = async () =>
      (
        await db.query<{ ok: boolean }>('select nightlight_private.sms_eligible($1) ok', [
          association,
        ])
      ).rows[0].ok;
    await db.exec('reset role');
    assert.equal(await eligible(), true);

    // Withdrawal can be undone, so eligibility follows the attendee's current state.
    await db.query('update attendees set withdrawn_at=now() where id=$1', [attendee]);
    assert.equal(await eligible(), false);
    const second = crypto.randomUUID();
    await db.query(
      `insert into guardian_endpoints(id,organization_id,phone_ciphertext,phone_digest,suffix) values($1,$2,$3,$4,'0456')`,
      [second, org, 'v1.' + 'y'.repeat(40), 'b'.repeat(64)],
    );
    await assert.rejects(
      db.query(
        `insert into attendee_guardians(organization_id,event_id,attendee_id,endpoint_id,display_name,approved_by,relationship_reference) values($1,$2,$3,$4,'Fictional B.',$5,'Reviewed')`,
        [org, event, attendee, second, user],
      ),
      /withdrawn/,
    );
    await db.query('update attendees set withdrawn_at=null where id=$1', [attendee]);
    assert.equal(await eligible(), true);

    // Archived events are read-only for messaging: no capture, no reactivation, but pausing stays possible.
    await db.query('update events set archived_at=now() where id=$1', [event]);
    assert.equal(await eligible(), false);
    await db.query(`update event_messaging_settings set mode='disabled' where event_id=$1`, [
      event,
    ]);
    await assert.rejects(
      db.query(`update event_messaging_settings set mode='shadow' where event_id=$1`, [event]),
      /archived/,
    );
    // Revocation stays available after archiving.
    await db.query('update attendee_guardians set revoked_at=now() where id=$1', [association]);
  } finally {
    await db.close();
  }
});

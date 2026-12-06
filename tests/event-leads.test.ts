import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const [ann, ben, cal, dee] = [1, 2, 3, 4].map(id);
test('managers assign event leads, who can then correct attendance; removal ends lead rights', async () => {
  const db = new PGlite();
  const rpc = async (name: string, args: unknown[] = []) =>
    (
      await db.query<{ result: any }>(
        `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`,
        args,
      )
    ).rows[0].result;
  const as = async (who: string) =>
    db.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${who}'`);
  const lead = (event: string, user: string, on: boolean) =>
    rpc('set_event_lead', [event, user, on]);
  const leads = (event: string) => rpc('event_leads', [event]);
  const leadEmails = async (event: string) =>
    (await leads(event)).organizers.filter((o: any) => o.lead).map((o: any) => o.email);
  const joinAs = async (org: string, manager: string, who: string, email: string) => {
    await as(manager);
    const sent = await rpc('invite_organizer', [org, email, false, crypto.randomUUID()]);
    await as(who);
    assert.equal((await rpc('answer_organizer_invite', [sent.invite.id, true])).outcome, 'saved');
  };
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${ann}','ann@example.test',now()),('${ben}','ben@example.test',now()),('${cal}','cal@example.test',now()),('${dee}','dee@example.test',now());`,
    );
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    for (const file of readdirSync(migrations)
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(readFileSync(new URL(file, migrations), 'utf8'));

    // Ann manages one organization; Dee runs another.
    await as(ann);
    const org = (await rpc('create_organization', ['Fictional PTSA', crypto.randomUUID()]))
      .organization.id;
    const event = (
      await rpc('create_event', [org, 'After-Prom', 'Gym', '2027-04-30', 50, crypto.randomUUID()])
    ).event.id;
    const second = (
      await rpc('create_event', [
        org,
        'Spring Social',
        'Hall',
        '2027-05-14',
        50,
        crypto.randomUUID(),
      ])
    ).event.id;
    await joinAs(org, ann, ben, 'ben@example.test');
    await as(dee);
    const otherOrg = (
      await rpc('create_organization', ['Other Fictional Club', crypto.randomUUID()])
    ).organization.id;
    const otherEvent = (
      await rpc('create_event', [
        otherOrg,
        'Other Night',
        'Hall',
        '2027-04-30',
        20,
        crypto.randomUUID(),
      ])
    ).event.id;

    // Everyone on the team sees the leads; nobody is a lead yet.
    await as(ben);
    let view = await leads(event);
    assert.equal(view.manager, false);
    assert.equal(view.archived, false);
    assert.deepEqual(
      view.organizers.map((o: any) => [o.email, o.manager, o.lead]),
      [
        ['ann@example.test', true, false],
        ['ben@example.test', false, false],
      ],
    );
    assert.deepEqual(view.history, []);

    // Only managers of the event's organization assign; outsiders and unknown events read as unavailable.
    await assert.rejects(lead(event, ben, true), { code: '42501' });
    await assert.rejects(lead(event, ann, true), { code: '42501' });
    await as(dee);
    await assert.rejects(leads(event), { code: '42501' });
    await assert.rejects(lead(event, dee, true), { code: '42501' });
    await assert.rejects(lead(crypto.randomUUID(), dee, true), { code: '42501' });
    await as(ann);
    await assert.rejects(leads(otherEvent), { code: '42501' });
    await assert.rejects(lead(otherEvent, ann, true), { code: '42501' });
    // Only active organizers of this organization can be leads.
    await assert.rejects(lead(event, dee, true), { code: '42501' });
    await assert.rejects(lead(event, cal, true), { code: '42501' });
    await assert.rejects(lead(event, null as unknown as string, true), { code: '22023' });

    // Assigning and removing are naturally idempotent.
    assert.deepEqual(await lead(event, ben, true), { outcome: 'saved', lead: true });
    assert.deepEqual(await lead(event, ben, true), { outcome: 'unchanged', lead: true });
    assert.deepEqual(await lead(event, cal, false), { outcome: 'unchanged', lead: false });
    assert.deepEqual(await leadEmails(event), ['ben@example.test']);
    assert.deepEqual(await leadEmails(second), []);
    assert.equal((await leads(event)).manager, true);

    // A lead can now correct attendance; a non-lead cannot.
    const attendee = id(9);
    await db.exec(
      `reset role;insert into attendees(id,event_id,external_id,name) values('${attendee}','${event}','S-1','Fictional Student')`,
    );
    await as(ann);
    await rpc('set_admission_review', [
      event,
      attendee,
      'cleared',
      'Fictional forms on file',
      0,
      crypto.randomUUID(),
    ]);
    const correct = (expected: number, arrived: string | null = null) =>
      rpc('reconcile_attendance', [
        event,
        attendee,
        arrived,
        null,
        'correction',
        null,
        'Fictional correction',
        expected,
        crypto.randomUUID(),
      ]);
    await as(ben);
    assert.equal((await rpc('attendance_review', [event, attendee])).can_correct, true);
    const fixed = await correct(0, '2026-01-01T21:00:00Z');
    assert.equal(fixed.outcome, 'saved');
    assert.equal(fixed.state.status, 'inside');
    await as(ann);
    assert.equal((await rpc('attendance_review', [event, attendee])).can_correct, false);
    await assert.rejects(correct(1), { code: '42501' });
    assert.deepEqual(await lead(event, ann, true), { outcome: 'saved', lead: true });
    assert.equal((await rpc('attendance_review', [event, attendee])).can_correct, true);
    assert.deepEqual(await lead(event, ann, false), { outcome: 'saved', lead: false });
    assert.equal((await rpc('attendance_review', [event, attendee])).can_correct, false);

    // Archived events take no new leads; removing one stays possible and corrections stay refused.
    assert.deepEqual(await lead(second, ben, true), { outcome: 'saved', lead: true });
    assert.equal(
      (await rpc('set_event_archived', [second, true, crypto.randomUUID(), null])).outcome,
      'saved',
    );
    await assert.rejects(lead(second, ann, true), { code: 'P0004' });
    assert.equal((await leads(second)).archived, true);
    assert.deepEqual(await lead(second, ben, true), { outcome: 'unchanged', lead: true });
    assert.deepEqual(await lead(second, ben, false), { outcome: 'saved', lead: false });
    await assert.rejects(lead(second, ben, true), { code: 'P0004' });
    await rpc('set_event_archived', [second, false, crypto.randomUUID(), null]);
    assert.deepEqual(await lead(second, ben, true), { outcome: 'saved', lead: true });

    // Removing an organizer ends their lead rights on every event; re-joining restores none.
    assert.equal((await rpc('remove_organizer', [org, ben])).outcome, 'saved');
    assert.deepEqual(await leadEmails(event), []);
    assert.deepEqual(await leadEmails(second), []);
    await as(ben);
    await assert.rejects(rpc('attendance_review', [event, attendee]), { code: '42501' });
    await assert.rejects(correct(1), { code: '42501' });
    await joinAs(org, ann, ben, 'ben@example.test');
    assert.equal((await rpc('attendance_review', [event, attendee])).can_correct, false);
    await assert.rejects(correct(1), { code: '42501' });
    await as(ann);
    assert.deepEqual(await leadEmails(event), []);
    // Leaving works the same way.
    await lead(event, ben, true);
    await as(ben);
    assert.equal((await rpc('remove_organizer', [org, ben])).outcome, 'saved');
    await as(ann);
    assert.deepEqual(await leadEmails(event), []);
    // A membership ended outside the app (administrator SQL) also ends lead rights.
    await joinAs(org, ann, ben, 'ben@example.test');
    await as(ann);
    await lead(event, ben, true);
    await db.exec(
      `reset role;set request.jwt.claim.sub='';update memberships set active=false where organization_id='${org}' and user_id='${ben}'`,
    );
    assert.equal(
      (await db.query(`select 1 from event_leads where user_id='${ben}'`)).rows.length,
      0,
    );

    // History names who changed whom and why, newest first, and is append-only.
    await as(ann);
    view = await leads(event);
    assert.deepEqual(
      view.history.map((h: any) => [h.action, h.reason, h.subject, h.actor]).reverse(),
      [
        ['assign', 'manager', 'ben@example.test', 'ann@example.test'],
        ['assign', 'manager', 'ann@example.test', 'ann@example.test'],
        ['unassign', 'manager', 'ann@example.test', 'ann@example.test'],
        ['unassign', 'membership_ended', 'ben@example.test', 'ann@example.test'],
        ['assign', 'manager', 'ben@example.test', 'ann@example.test'],
        ['unassign', 'membership_ended', 'ben@example.test', 'ben@example.test'],
        ['assign', 'manager', 'ben@example.test', 'ann@example.test'],
        ['unassign', 'membership_ended', 'ben@example.test', null],
      ],
    );
    assert.ok(view.history.every((h: any) => typeof h.recorded_at === 'string'));
    assert.deepEqual((await leads(second)).history.map((h: any) => h.action).reverse(), [
      'assign',
      'unassign',
      'assign',
      'unassign',
    ]);
    // Nobody reads or writes lead rows or history directly.
    await assert.rejects(db.query('select * from event_leads'), { code: '42501' });
    await assert.rejects(db.query('select * from event_lead_changes'), { code: '42501' });
    await assert.rejects(db.exec(`insert into event_leads values('${event}','${ann}')`), {
      code: '42501',
    });
    await db.exec('reset role');
    await assert.rejects(db.exec('update event_lead_changes set reason=reason'), /append-only/);
    await assert.rejects(db.exec('delete from event_lead_changes'), /append-only/);
  } finally {
    await db.close();
  }
});

test('event lead history reads as plain sentences', async () => {
  const { describeLeadChange } = await import('../lib/live/event-leads');
  const a = 'ann@example.test',
    b = 'ben@example.test';
  assert.equal(
    describeLeadChange({ action: 'assign', reason: 'manager', subject: b, actor: a }),
    `${a} made ${b} an event lead`,
  );
  assert.equal(
    describeLeadChange({ action: 'unassign', reason: 'manager', subject: b, actor: a }),
    `${a} removed ${b} as an event lead`,
  );
  assert.equal(
    describeLeadChange({ action: 'unassign', reason: 'membership_ended', subject: b, actor: b }),
    `${b} stopped being an event lead when they left the organization`,
  );
  assert.equal(
    describeLeadChange({ action: 'unassign', reason: 'membership_ended', subject: b, actor: a }),
    `${b} stopped being an event lead when ${a} removed them from the organization`,
  );
  assert.equal(
    describeLeadChange({ action: 'unassign', reason: 'membership_ended', subject: b, actor: null }),
    `${b} stopped being an event lead when their organizer access ended`,
  );
});

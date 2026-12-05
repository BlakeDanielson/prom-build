import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const [ann, ben, cal, dee, eve] = [1, 2, 3, 4, 5].map(id);
test('managers invite co-organizers who join by signing in with the invited email', async () => {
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
  const invite = (org: string, email: string, manager = false, request = crypto.randomUUID()) =>
    rpc('invite_organizer', [org, email, manager, request]);
  const team = (org: string) => rpc('organization_team', [org]);
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${ann}','ann@example.test',now()),('${ben}','Ben@Example.test',now()),('${cal}','cal@example.test',null),('${dee}','dee@example.test',now()),('${eve}','eve@example.test',now());`,
    );
    const migrations = new URL('../supabase/migrations/', import.meta.url);
    for (const file of readdirSync(migrations)
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(readFileSync(new URL(file, migrations), 'utf8'));

    await as(ann);
    const org = (await rpc('create_organization', ['Fictional PTSA', crypto.randomUUID()]))
      .organization.id;
    const event = (
      await rpc('create_event', [org, 'After-Prom', 'Gym', '2027-04-30', 50, crypto.randomUUID()])
    ).event.id;

    // Outsiders cannot invite or read the team.
    await as(dee);
    await assert.rejects(invite(org, 'dee@example.test'), { code: '42501' });
    await assert.rejects(team(org), { code: '42501' });

    await as(ann);
    for (const bad of [
      '',
      'not-an-email',
      'two@@example.test',
      'a b@example.test',
      `${'x'.repeat(250)}@e.co`,
    ])
      await assert.rejects(invite(org, bad), { code: '22023' });
    await assert.rejects(invite(org, 'ANN@example.test'), { code: '23505' });
    const request = crypto.randomUUID();
    const sent = await invite(org, '  BEN@example.TEST ', false, request);
    assert.equal(sent.outcome, 'saved');
    assert.equal(sent.invite.email, 'ben@example.test');
    assert.equal(sent.invite.invited_by, 'ann@example.test');
    assert.equal((await invite(org, 'ben@example.test', false, request)).outcome, 'replayed');
    await assert.rejects(invite(org, 'ben@example.test', true, request), { code: '22023' });
    const again = await invite(org, 'ben@example.test');
    assert.equal(again.outcome, 'already_invited');
    assert.equal(again.invite.id, sent.invite.id);
    await invite(org, 'cal@example.test');

    // Only the confirmed owner of the address sees and answers the invitation.
    await as(dee);
    assert.deepEqual(await rpc('my_organizer_invites'), []);
    await assert.rejects(rpc('answer_organizer_invite', [sent.invite.id, true]), { code: '42501' });
    await as(cal);
    assert.deepEqual(await rpc('my_organizer_invites'), []);
    await as(ben);
    const mine = await rpc('my_organizer_invites');
    assert.equal(mine.length, 1);
    assert.equal(mine[0].organization_name, 'Fictional PTSA');
    assert.equal((await db.query('select id from organizations')).rows.length, 0);
    const joined = await rpc('answer_organizer_invite', [sent.invite.id, true]);
    assert.deepEqual(joined, {
      outcome: 'saved',
      organization: { id: org, name: 'Fictional PTSA' },
    });
    assert.equal(
      (await rpc('answer_organizer_invite', [sent.invite.id, true])).outcome,
      'replayed',
    );
    assert.equal(
      (await rpc('answer_organizer_invite', [sent.invite.id, false])).outcome,
      'unavailable',
    );
    assert.deepEqual(await rpc('my_organizer_invites'), []);
    // A joined organizer works in the organization's events straight away, without managing it.
    assert.equal((await db.query('select id from events')).rows.length, 1);
    assert.ok((await rpc('create_volunteer_pass', [event, 'Door 1', 4])).token);
    let view = await team(org);
    assert.equal(view.manager, false);
    assert.deepEqual(
      view.members.map((m: any) => [m.email, m.manager]),
      [
        ['ann@example.test', true],
        ['Ben@Example.test', false],
      ],
    );
    assert.deepEqual(
      view.invites.map((i: any) => i.email),
      ['cal@example.test'],
    );
    await assert.rejects(invite(org, 'eve@example.test'), { code: '42501' });
    await assert.rejects(rpc('remove_organizer', [org, ann]), { code: '42501' });
    await assert.rejects(rpc('set_organizer_manager', [org, ben, true]), { code: '42501' });

    // Managers change who manages; an organization always keeps a manager.
    await as(ann);
    await assert.rejects(rpc('set_organizer_manager', [org, ann, false]), { code: '55000' });
    await assert.rejects(rpc('remove_organizer', [org, ann]), { code: '55000' });
    assert.equal((await rpc('set_organizer_manager', [org, ben, true])).outcome, 'saved');
    assert.equal((await rpc('set_organizer_manager', [org, ben, true])).outcome, 'unchanged');
    assert.equal((await rpc('remove_organizer', [org, ann])).outcome, 'saved');
    await assert.rejects(team(org), { code: '42501' });
    await assert.rejects(
      rpc('create_event', [org, 'Intrusion', 'Gym', '2027-04-30', 5, crypto.randomUUID()]),
      { code: '42501' },
    );
    assert.equal((await db.query('select id from organizations')).rows.length, 0);

    // A former organizer comes back through a new invitation.
    await as(ben);
    await assert.rejects(rpc('set_organizer_manager', [org, ben, false]), { code: '55000' });
    await assert.rejects(rpc('remove_organizer', [org, ben]), { code: '55000' });
    assert.equal((await rpc('remove_organizer', [org, ann])).outcome, 'unchanged');
    const back = await invite(org, 'ann@example.test', true);
    await as(ann);
    assert.equal((await rpc('answer_organizer_invite', [back.invite.id, true])).outcome, 'saved');
    assert.equal((await team(org)).manager, true);
    // A manager who is not the last one may leave.
    assert.equal((await rpc('remove_organizer', [org, ann])).outcome, 'saved');

    // Cancelled, expired and declined invitations.
    await as(ben);
    const forEve = await invite(org, 'eve@example.test');
    assert.equal((await rpc('cancel_organizer_invite', [org, forEve.invite.id])).outcome, 'saved');
    assert.equal(
      (await rpc('cancel_organizer_invite', [org, forEve.invite.id])).outcome,
      'unchanged',
    );
    await as(eve);
    assert.deepEqual(await rpc('my_organizer_invites'), []);
    assert.deepEqual(await rpc('answer_organizer_invite', [forEve.invite.id, true]), {
      outcome: 'unavailable',
      reason: 'cancelled',
    });
    await as(ben);
    const late = await invite(org, 'eve@example.test');
    await db.exec(
      `reset role;update organizer_invites set expires_at=now()-interval '1 minute' where id='${late.invite.id}'`,
    );
    await as(eve);
    assert.deepEqual(await rpc('my_organizer_invites'), []);
    assert.deepEqual(await rpc('answer_organizer_invite', [late.invite.id, true]), {
      outcome: 'unavailable',
      reason: 'expired',
    });
    await as(ben);
    assert.ok((await team(org)).invites.find((i: any) => i.id === late.invite.id).expired);
    const fresh = await invite(org, 'eve@example.test');
    assert.equal(fresh.outcome, 'saved');
    assert.notEqual(fresh.invite.id, late.invite.id);

    // Invitation email: reserved with the manager's own sign-in, replayed, limited.
    const r1 = crypto.randomUUID();
    const job = await rpc('prepare_organizer_invite_email', [org, fresh.invite.id, r1]);
    assert.equal(job.email, 'eve@example.test');
    assert.equal(job.organization_name, 'Fictional PTSA');
    assert.equal(job.inviter_email, 'Ben@Example.test');
    assert.equal(job.accepted, false);
    await rpc('accept_organizer_invite_email', [r1, 'provider-1']);
    assert.equal(
      (await rpc('prepare_organizer_invite_email', [org, fresh.invite.id, r1])).accepted,
      true,
    );
    assert.ok((await team(org)).invites.find((i: any) => i.id === fresh.invite.id).emailed_at);
    await rpc('prepare_organizer_invite_email', [org, fresh.invite.id, crypto.randomUUID()]);
    await rpc('prepare_organizer_invite_email', [org, fresh.invite.id, crypto.randomUUID()]);
    await assert.rejects(
      rpc('prepare_organizer_invite_email', [org, fresh.invite.id, crypto.randomUUID()]),
      { code: '54000' },
    );
    await as(eve);
    await assert.rejects(rpc('accept_organizer_invite_email', [r1, 'x']), { code: '42501' });
    await assert.rejects(
      rpc('prepare_organizer_invite_email', [org, fresh.invite.id, crypto.randomUUID()]),
      { code: '42501' },
    );
    assert.equal((await rpc('answer_organizer_invite', [fresh.invite.id, false])).outcome, 'saved');
    assert.equal(
      (await rpc('answer_organizer_invite', [fresh.invite.id, false])).outcome,
      'replayed',
    );
    assert.equal(
      (await rpc('answer_organizer_invite', [fresh.invite.id, true])).outcome,
      'unavailable',
    );
    await as(ben);
    await assert.rejects(
      rpc('prepare_organizer_invite_email', [org, fresh.invite.id, crypto.randomUUID()]),
      { code: '55000' },
    );
    assert.equal(
      (await rpc('cancel_organizer_invite', [org, fresh.invite.id])).outcome,
      'answered',
    );

    // History names each change; nobody reads or writes invitations directly.
    view = await team(org);
    assert.deepEqual(view.history.map((h: any) => h.action).reverse(), [
      'create',
      'invite',
      'invite',
      'join',
      'grant_manager',
      'leave',
      'invite',
      'join',
      'leave',
      'invite',
      'cancel_invite',
      'invite',
      'invite',
      'decline',
    ]);
    await assert.rejects(db.query('select id from organizer_invites'), { code: '42501' });
    await assert.rejects(db.query('select id from organizer_invite_emails'), { code: '42501' });
    await assert.rejects(db.exec(`update memberships set manager=true`), { code: '42501' });

    // Open invitations are limited per organization.
    let refused = 0;
    for (let n = 0; n < 25; n++)
      await invite(org, `fictional${n}@example.test`).catch((e) => {
        assert.equal(e.code, '54000');
        refused++;
      });
    assert.ok(refused > 0);
    assert.ok((await team(org)).invites.filter((i: any) => !i.expired).length <= 20);
  } finally {
    await db.close();
  }
});

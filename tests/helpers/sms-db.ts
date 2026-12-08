import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
export async function smsDb() {
  const db = new PGlite();
  const user = crypto.randomUUID(),
    org = crypto.randomUUID(),
    event = crypto.randomUUID(),
    attendee = crypto.randomUUID(),
    scope = crypto.randomUUID();
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated,service_role;insert into auth.users values('${user}');`,
  );
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(new URL(file, dir), 'utf8'));
  await db.exec(
    `insert into organizations values('${org}','Fictional');insert into memberships values('${org}','${user}','organizer',true);insert into events(id,organization_id,name,venue,event_date,capacity) values('${event}','${org}','Fictional rehearsal','Hall','2027-04-25',20);insert into attendees(id,event_id,external_id,name) values('${attendee}','${event}','A','Fictional student');insert into event_leads values('${event}','${user}');insert into sms_sender_scopes(id,account_sid,service_sid,enabled) values('${scope}','AC${'a'.repeat(32)}','MG${'b'.repeat(32)}',true);insert into event_messaging_settings(event_id,organization_id,sender_scope,timezone,starts_at,ends_at,display_name,support_contact,mode,activated_at) values('${event}','${org}','${scope}','America/Phoenix',now()-interval '1 hour',now()+interval '1 hour','Fictional night','Organizer','live',now()-interval '1 hour');`,
  );
  const rpc = async <T = any>(name: string, args: unknown[] = []) =>
    (
      await db.query<{ r: T }>(
        `select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) r`,
        args,
      )
    ).rows[0].r;
  const as = async (role = 'authenticated') =>
    db.exec(`reset role;set role ${role};set request.jwt.claim.sub='${user}'`);
  const enroll = async (digest = 'a'.repeat(64), person = attendee) => {
    await db.exec('reset role');
    const endpoint = crypto.randomUUID(),
      association = crypto.randomUUID();
    await db.query(
      `insert into guardian_endpoints(id,organization_id,phone_ciphertext,phone_digest,suffix) values($1,$2,$3,$4,'0123')`,
      [endpoint, org, 'v1.' + 'x'.repeat(40), digest],
    );
    await db.query(
      `insert into attendee_guardians(id,organization_id,event_id,attendee_id,endpoint_id,display_name,approved_by,relationship_reference,verified_at) values($1,$2,$3,$4,$5,'Fictional A.',$6,'Reviewed',now())`,
      [association, org, event, person, endpoint, user],
    );
    await db.exec(`update event_messaging_settings set mode='disabled' where event_id='${event}'`);
    await db.query(
      `insert into sms_consents(association_id,event_id,endpoint_id,action,disclosure,disclosure_version) values($1,$2,$3,'opt_in','Fictional disclosure','v1')`,
      [association, event, endpoint],
    );
    await db.exec(`update event_messaging_settings set mode='live' where event_id='${event}'`);
    return { association, endpoint };
  };
  await as();
  await rpc('set_admission_review', [
    event,
    attendee,
    'cleared',
    'External review',
    0,
    crypto.randomUUID(),
  ]);
  return { db, user, org, event, attendee, scope, rpc, as, enroll };
}

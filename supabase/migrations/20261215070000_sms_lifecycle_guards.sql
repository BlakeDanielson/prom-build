-- Align parent texting with attendee withdrawal (20261207) and event archiving (20261208),
-- which landed on main after the texting candidate was written.
-- Withdrawn attendees and archived events get no new guardian links, settings or notices.
-- Withdrawal can be undone, so eligibility is checked live rather than by revoking links.
create or replace function nightlight_private.sms_eligible(p_association uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.attendee_guardians g join public.guardian_endpoints ep on ep.id=g.endpoint_id
 join public.event_messaging_settings s on s.event_id=g.event_id
 join public.attendees a on a.id=g.attendee_id and a.event_id=g.event_id
 join public.events e on e.id=g.event_id
 where g.id=p_association and g.revoked_at is null and ep.revoked_at is null and g.verified_at is not null
 and a.withdrawn_at is null and e.archived_at is null
 and (select action from public.sms_consents where association_id=g.id order by created_at desc,id desc limit 1)='opt_in'
 and not exists(select 1 from public.sms_suppressions x where x.sender_scope=s.sender_scope and x.phone_digest=ep.phone_digest))
$$;
-- New guardian links only for active attendees of events that are not archived.
-- Revocation and retention redaction (updates) stay available after withdrawal or archiving.
create function nightlight_private.sms_guard_association() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.attendees where id=new.attendee_id and withdrawn_at is not null) then
 raise exception 'Attendee is withdrawn' using errcode='22023';end if;
 if exists(select 1 from public.events where id=new.event_id and archived_at is not null) then
 raise exception 'Event is archived' using errcode='22023';end if;
 return new;
end $$;
create trigger sms_guard_association before insert on public.attendee_guardians
for each row execute function nightlight_private.sms_guard_association();
-- Archived events are read-only: no new messaging settings and no switch back to capture.
-- Pausing (mode disabled), closing and retention holds stay available.
create function nightlight_private.sms_guard_settings() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.events where id=new.event_id and archived_at is not null)
 and (tg_op='INSERT' or (new.mode<>'disabled' and new.mode is distinct from old.mode)) then
 raise exception 'Event is archived' using errcode='22023';end if;
 return new;
end $$;
create trigger sms_guard_settings before insert or update on public.event_messaging_settings
for each row execute function nightlight_private.sms_guard_settings();
-- Each scan's capture looks up this attendee's deliveries.
create index sms_deliveries_attendee on public.sms_deliveries(attendee_id);
revoke all on function nightlight_private.sms_eligible(uuid),nightlight_private.sms_guard_association(),nightlight_private.sms_guard_settings() from public,anon,authenticated;
grant execute on function nightlight_private.sms_eligible(uuid) to service_role;

create function public.sms_receive_inbound(p_account text,p_service text,p_sid text,p_digest text,p_keyword text) returns void
language plpgsql security definer set search_path='' as $$
declare scope uuid;
begin
 select id into scope from public.sms_sender_scopes where account_sid=p_account and service_sid=p_service;
 if scope is null then raise exception 'Sender unavailable' using errcode='42501';end if;
 perform public.sms_inbound(scope,p_sid,p_digest,p_keyword);
 if p_keyword='STOP' then update public.sms_deliveries set state='suppressed',reason='provider_stop' where sender_scope=scope and phone_digest=p_digest and state in ('pending','review');end if;
end $$;
create function public.sms_render_failed(p_delivery uuid) returns void language sql security definer set search_path='' as $$
 update public.sms_deliveries set state='review',reason='template_review_required' where id=p_delivery and state='pending'
$$;
create function public.sms_organizer_snapshot(p_actor uuid,p_event uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform nightlight_private.sms_member(p_actor,p_event);
 return jsonb_build_object('settings',(select jsonb_build_object('mode',mode,'timezone',timezone,'starts_at',starts_at,'ends_at',ends_at,'display_name',display_name,'support_contact',support_contact,'freshness_seconds',freshness_seconds,'closed_at',closed_at) from public.event_messaging_settings where event_id=p_event),
 'can_review',exists(select 1 from public.event_leads where event_id=p_event and user_id=p_actor),
 'contacts',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'attendee_id',g.attendee_id,'display_name',g.display_name,'suffix',ep.suffix,'verified',g.verified_at is not null,'revoked',g.revoked_at is not null,'eligible',nightlight_private.sms_eligible(g.id),'consent',coalesce((select action from public.sms_consents where association_id=g.id order by created_at desc,id desc limit 1),'none'))) from public.attendee_guardians g join public.guardian_endpoints ep on ep.id=g.endpoint_id where g.event_id=p_event),'[]'::jsonb),
 'deliveries',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'attendee_id',d.attendee_id,'kind',d.kind,'state',d.state,'reason',d.reason,'deadline',d.deadline,'suffix',ep.suffix,'student_name',d.student_name,'event_name',d.event_name,'timezone',d.timezone,'checked_in_at',i.checked_in_at,'checked_out_at',i.checked_out_at,'approval_request',d.approval_request)) from public.sms_deliveries d join public.guardian_endpoints ep on ep.id=d.endpoint_id join public.attendance_notice_intents i on i.id=d.intent_id where d.event_id=p_event),'[]'::jsonb),
 'intents',coalesce((select jsonb_agg(jsonb_build_object('id',id,'disposition',disposition,'recorded_at',recorded_at)) from public.attendance_notice_intents where event_id=p_event),'[]'::jsonb));
end $$;
create function public.sms_configure_event(p_actor uuid,p_event uuid,p_scope uuid,p_timezone text,p_start timestamptz,p_end timestamptz,p_name text,p_support text,p_freshness integer,p_mode text) returns void
language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 perform nightlight_private.sms_member(p_actor,p_event);
 -- Deployment/administrator controls live activation. The organizer can only pause or prepare shadow capture.
 if p_mode is null or p_mode not in ('disabled','shadow') or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone) then raise exception 'Invalid settings' using errcode='22023';end if;
 select organization_id into org from public.events where id=p_event;
 if exists(select 1 from public.event_messaging_settings where event_id=p_event) then
 -- Once enrolled, changing disclosed windows/sender/policy requires new consents, not an in-place edit.
 update public.event_messaging_settings set mode=p_mode where event_id=p_event;
 else
 insert into public.event_messaging_settings(event_id,organization_id,sender_scope,timezone,starts_at,ends_at,display_name,support_contact,freshness_seconds,mode,activated_at)
 values(p_event,org,p_scope,p_timezone,p_start,p_end,p_name,p_support,p_freshness,p_mode,clock_timestamp());
 end if;
end $$;
-- Retention is scoped, idempotent, dry-run first, and preserves source/attempt/suppression tombstones.
create table public.sms_retention_runs (
 event_id uuid primary key references public.events, applied_at timestamptz not null default clock_timestamp(),
 endpoints_redacted integer not null,bodies_redacted integer not null
);
create function public.sms_retention(p_event uuid,p_apply boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare settings public.event_messaging_settings; endpoints integer; bodies integer;
begin
 perform 1 from public.attendees where event_id=p_event order by id for update;
 select * into settings from public.event_messaging_settings where event_id=p_event for update;
 if not found or settings.retention_hold or settings.ends_at>clock_timestamp()-interval '30 days' then raise exception 'Retention not eligible' using errcode='22023';end if;
 select count(*) into endpoints from public.guardian_endpoints ep where exists(select 1 from public.attendee_guardians g where g.endpoint_id=ep.id and g.event_id=p_event) and ep.phone_ciphertext<>'redacted-endpoint-no-longer-recoverable';
 select count(*) into bodies from public.sms_deliveries where event_id=p_event and body is not null;
 if p_apply then
 update public.event_messaging_settings set mode='disabled',closed_at=coalesce(closed_at,clock_timestamp()) where event_id=p_event;
 update public.sms_deliveries set state='suppressed',reason='retention_closed' where event_id=p_event and state in ('pending','review');
 update public.sms_deliveries set body=null,student_name='Redacted',event_name='Redacted' where event_id=p_event;
 update public.guardian_endpoints ep set phone_ciphertext='redacted-endpoint-no-longer-recoverable',suffix='0000',revoked_at=coalesce(revoked_at,clock_timestamp()) where exists(select 1 from public.attendee_guardians g where g.endpoint_id=ep.id and g.event_id=p_event);
 update public.attendee_guardians set display_name='Redacted',relationship_reference='Redacted',revoked_at=coalesce(revoked_at,clock_timestamp()) where event_id=p_event;
 delete from public.guardian_sessions where association_id in(select id from public.attendee_guardians where event_id=p_event);
 delete from public.guardian_invitations where association_id in(select id from public.attendee_guardians where event_id=p_event);
 delete from public.guardian_verification_requests where association_id in(select id from public.attendee_guardians where event_id=p_event);
 insert into public.sms_retention_runs(event_id,endpoints_redacted,bodies_redacted) values(p_event,endpoints,bodies) on conflict do nothing;
 end if;
 return jsonb_build_object('event_id',p_event,'apply',p_apply,'endpoints',endpoints,'bodies',bodies);
end $$;
alter table public.sms_retention_runs enable row level security;
revoke all on public.sms_retention_runs from public,anon,authenticated,service_role;
do $$declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','nightlight_private') and p.proname like 'sms_%' loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);execute format('grant execute on function %s to service_role',f.signature);end loop;
end $$;

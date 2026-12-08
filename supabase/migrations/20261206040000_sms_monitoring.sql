-- Provider status reads never create another submission. Only known SIDs are polled.
create function public.sms_unsettled() returns jsonb language sql security definer set search_path='' as $$
 with candidates as (
 select a.id from public.sms_attempts a join public.sms_deliveries d on d.id=a.delivery_id
 where a.provider_sid is not null and d.state in ('provider_accepted','sent','acceptance_unknown','delivery_unknown')
 and a.authorized_at<clock_timestamp()-interval '1 minute' and a.authorized_at>clock_timestamp()-interval '7 days'
 and (a.last_polled_at is null or a.last_polled_at<clock_timestamp()-interval '1 minute')
 order by a.last_polled_at nulls first,a.authorized_at limit 25 for update of a skip locked
 ), claimed as (
 update public.sms_attempts a set last_polled_at=clock_timestamp() from candidates c where a.id=c.id returning a.id,a.provider_sid,a.account_sid
 ) select coalesce(jsonb_agg(claimed),'[]'::jsonb) from claimed
$$;
create table public.sms_worker_health(id boolean primary key default true check(id),last_sweep_at timestamptz not null);
alter table public.sms_worker_health enable row level security;
revoke all on public.sms_worker_health from public,anon,authenticated,service_role;
create table public.sms_attempt_facts (
 id bigint generated always as identity primary key,attempt_id uuid not null references public.sms_attempts,
 outcome text not null,provider_sid text,recorded_at timestamptz not null default clock_timestamp()
);
alter table public.sms_attempt_facts enable row level security;
revoke all on public.sms_attempt_facts from public,anon,authenticated,service_role;
create function nightlight_private.sms_attempt_fact() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.sms_attempt_facts(attempt_id,outcome,provider_sid) values(new.id,new.outcome,new.provider_sid);return new;
end $$;
create trigger sms_attempt_fact after insert or update on public.sms_attempts for each row execute function nightlight_private.sms_attempt_fact();
create function public.sms_health(p_actor uuid,p_event uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform nightlight_private.sms_member(p_actor,p_event);
 return jsonb_build_object('last_worker_sweep',(select last_sweep_at from public.sms_worker_health),
 'pending',(select count(*) from public.sms_deliveries where event_id=p_event and state in ('pending','retry_due')),
 'oldest_pending',(select min(created_at) from public.sms_deliveries where event_id=p_event and state in ('pending','retry_due')),
 'acceptance_unknown',(select count(*) from public.sms_deliveries where event_id=p_event and state='acceptance_unknown'),
 'segments_authorized',(select coalesce(sum(a.segments),0) from public.sms_attempts a join public.sms_deliveries d on d.id=a.delivery_id where d.event_id=p_event),
 'segment_budget',(select max_segments from public.event_messaging_settings where event_id=p_event),
 'attempts',(select count(*) from public.sms_attempts a join public.sms_deliveries d on d.id=a.delivery_id where d.event_id=p_event));
end $$;
revoke all on function public.sms_unsettled(),public.sms_health(uuid,uuid),nightlight_private.sms_attempt_fact() from public,anon,authenticated;
grant execute on function public.sms_unsettled(),public.sms_health(uuid,uuid) to service_role;

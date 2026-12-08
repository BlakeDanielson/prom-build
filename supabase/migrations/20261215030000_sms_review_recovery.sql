create table public.sms_review_requests (
 request_id uuid primary key,delivery_id uuid not null references public.sms_deliveries,
 actor_id uuid not null references auth.users,approved boolean, outcome text not null check(outcome in ('saved','cancelled')),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table public.sms_review_requests enable row level security;
revoke all on public.sms_review_requests from public,anon,authenticated,service_role;
create or replace function public.sms_review_delivery(p_actor uuid,p_delivery uuid,p_request uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare delivery public.sms_deliveries; previous public.sms_review_requests;
begin
 select * into delivery from public.sms_deliveries where id=p_delivery;
 perform nightlight_private.sms_member(p_actor,delivery.event_id);
 if not exists(select 1 from public.event_leads where event_id=delivery.event_id and user_id=p_actor) then raise exception 'Event lead required' using errcode='42501';end if;
 if p_request is null or p_approve is null then raise exception 'Review required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-review:'||p_request::text,0));
 perform 1 from public.attendees where id=delivery.attendee_id for update;
 select * into previous from public.sms_review_requests where request_id=p_request;
 if found then
 if previous.actor_id<>p_actor or previous.delivery_id<>p_delivery or (previous.outcome='saved' and previous.approved<>p_approve) then raise exception 'Request already used' using errcode='22023';end if;
 if previous.outcome='cancelled' then raise exception 'Review cancelled' using errcode='P0002';end if;
 return;
 end if;
 select * into delivery from public.sms_deliveries where id=p_delivery for update;
 if delivery.state<>'review' or delivery.approval_request is not null then raise exception 'Review unavailable' using errcode='40001';end if;
 if not nightlight_private.sms_source_valid(delivery.id) or not nightlight_private.sms_eligible(delivery.association_id) or delivery.deadline<=clock_timestamp() then raise exception 'Notice no longer eligible' using errcode='22023';end if;
 update public.sms_deliveries set state=case when p_approve then 'pending' else 'suppressed' end,reason=case when p_approve then 'lead_approved' else 'lead_declined' end,approved_by=p_actor,approval_request=p_request where id=p_delivery;
 insert into public.sms_review_requests(request_id,delivery_id,actor_id,approved,outcome) values(p_request,p_delivery,p_actor,p_approve,'saved');
end $$;
create function public.sms_recover_review(p_actor uuid,p_delivery uuid,p_request uuid) returns text
language plpgsql security definer set search_path='' as $$
declare delivery public.sms_deliveries; previous public.sms_review_requests;
begin
 select * into delivery from public.sms_deliveries where id=p_delivery;
 perform nightlight_private.sms_member(p_actor,delivery.event_id);
 if p_request is null then raise exception 'Request required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-review:'||p_request::text,0));
 perform 1 from public.attendees where id=delivery.attendee_id for update;
 select * into previous from public.sms_review_requests where request_id=p_request;
 if found then
 if previous.actor_id<>p_actor or previous.delivery_id<>p_delivery then raise exception 'Request unavailable' using errcode='42501';end if;
 return previous.outcome;
 end if;
 insert into public.sms_review_requests(request_id,delivery_id,actor_id,outcome) values(p_request,p_delivery,p_actor,'cancelled');
 return 'cancelled';
end $$;
create function nightlight_private.sms_delivery_eligible(p_delivery uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select nightlight_private.sms_eligible(d.association_id) and d.consent_id=(select id from public.sms_consents where association_id=d.association_id order by created_at desc,id desc limit 1)
 from public.sms_deliveries d where d.id=p_delivery
$$;
revoke all on function public.sms_recover_review(uuid,uuid,uuid),nightlight_private.sms_delivery_eligible(uuid) from public,anon,authenticated;
grant execute on function public.sms_recover_review(uuid,uuid,uuid),nightlight_private.sms_delivery_eligible(uuid) to service_role;

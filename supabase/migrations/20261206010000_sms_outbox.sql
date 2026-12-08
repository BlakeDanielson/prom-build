-- Additive atomic capture: never backfill historical attendance into messages.
create table public.attendance_notice_intents (
 id uuid primary key default gen_random_uuid(), event_id uuid not null, attendee_id uuid not null,
 source_kind text not null check(source_kind in ('scan','correction','paper','enrollment')), source_id uuid not null,
 revision integer not null, kind text not null check(kind in ('arrival','departure','correction','late','enrollment')),
 checked_in_at timestamptz, checked_out_at timestamptz,
 recorded_at timestamptz not null default clock_timestamp(), disposition text not null,
 unique(source_kind,source_id), unique(id,event_id,attendee_id),
 foreign key(attendee_id,event_id) references public.attendees(id,event_id)
);
create table public.sms_deliveries (
 id uuid primary key default gen_random_uuid(), intent_id uuid not null,event_id uuid not null,attendee_id uuid not null,
 association_id uuid not null,endpoint_id uuid not null,consent_id uuid not null references public.sms_consents,
 sender_scope uuid not null references public.sms_sender_scopes,phone_digest text not null,
 kind text not null check(kind in ('arrival','departure','correction','late','enrollment')),
 student_name text not null,event_name text not null,timezone text not null,
 deadline timestamptz not null, state text not null default 'pending'
 check(state in ('pending','retry_due','review','suppressed','expired','dispatching','provider_accepted','sent','delivered','undelivered','definitive_failure','acceptance_unknown','delivery_unknown')),
 retry_at timestamptz, reason text, created_at timestamptz not null default clock_timestamp(),body text,body_hash text,
 approved_by uuid references auth.users,approval_request uuid unique,
 foreign key(intent_id,event_id,attendee_id) references public.attendance_notice_intents(id,event_id,attendee_id),
 foreign key(association_id,event_id,endpoint_id) references public.attendee_guardians(id,event_id,endpoint_id),
 unique(intent_id,phone_digest,kind)
);
create index sms_deliveries_due on public.sms_deliveries(state,deadline);
create table public.sms_attempts (
 id uuid primary key, delivery_id uuid not null references public.sms_deliveries,
 authorized_at timestamptz not null default clock_timestamp(), account_sid text not null,
 last_polled_at timestamptz, provider_sid text, outcome text not null default 'dispatching',completed_at timestamptz,
 sequence integer not null, segments integer not null check(segments between 1 and 4), unique(account_sid,provider_sid),unique(delivery_id,sequence)
);
create table public.sms_callback_events (
 receipt_hash text primary key,attempt_id uuid not null references public.sms_attempts,
 provider_sid text not null,status text not null,error_code text,received_at timestamptz not null default clock_timestamp()
);
create function nightlight_private.sms_source_valid(p_delivery uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select case when d.kind='enrollment' then true when d.kind='arrival' then i.checked_in_at is not null and i.checked_in_at is not distinct from c.checked_in_at
 when d.kind='departure' then i.checked_out_at is not null and i.checked_out_at is not distinct from c.checked_out_at
 else i.checked_in_at is not distinct from c.checked_in_at and i.checked_out_at is not distinct from c.checked_out_at end
 from public.sms_deliveries d join public.attendance_notice_intents i on i.id=d.intent_id
 left join public.attendance_current c on c.attendee_id=d.attendee_id where d.id=p_delivery
$$;
create function nightlight_private.sms_capture(p_event uuid,p_attendee uuid,p_source text,p_source_id uuid,p_kind text) returns void
language plpgsql security definer set search_path='' as $$
declare settings public.event_messaging_settings; current_state public.attendance_current; intent uuid; disposition text; recipient record;
begin
 select * into settings from public.event_messaging_settings where event_id=p_event;
 select * into current_state from public.attendance_current where attendee_id=p_attendee;
 disposition:=case when settings.event_id is null or settings.mode='disabled' or settings.closed_at is not null then 'disabled'
 when settings.activated_at is null or clock_timestamp()<settings.activated_at then 'not_activated'
 when clock_timestamp()<settings.starts_at or clock_timestamp()>=settings.ends_at+interval '30 minutes' then 'outside_window'
 when p_source<>'scan' then 'review' else 'no_eligible_recipient' end;
 insert into public.attendance_notice_intents(event_id,attendee_id,source_kind,source_id,revision,kind,checked_in_at,checked_out_at,disposition)
 values(p_event,p_attendee,p_source,p_source_id,current_state.version,p_kind,current_state.checked_in_at,current_state.checked_out_at,disposition) returning id into intent;
 -- Invalidate only changed facts. An unrelated correction/revision does not retract an arrival.
 update public.sms_deliveries d set state='suppressed',reason='source_changed'
 where d.attendee_id=p_attendee and d.state in ('pending','retry_due','review') and not nightlight_private.sms_source_valid(d.id);
 update public.sms_deliveries d set reason='source_changed_after_dispatch'
 where d.attendee_id=p_attendee and d.state in ('dispatching','acceptance_unknown','provider_accepted','sent','delivered','delivery_unknown') and not nightlight_private.sms_source_valid(d.id);
 if disposition in ('disabled','not_activated','outside_window') then return;end if;
 for recipient in select g.*,ep.phone_digest,(select id from public.sms_consents where association_id=g.id order by created_at desc,id desc limit 1) consent
 from public.attendee_guardians g join public.guardian_endpoints ep on ep.id=g.endpoint_id
 where g.attendee_id=p_attendee and nightlight_private.sms_eligible(g.id)
 and (p_source<>'correction' or exists(select 1 from public.sms_deliveries prior where prior.attendee_id=p_attendee and prior.endpoint_id=g.endpoint_id and prior.state in ('dispatching','acceptance_unknown','provider_accepted','sent','delivered','delivery_unknown') and not nightlight_private.sms_source_valid(prior.id)))
 order by g.id limit 2 loop
 insert into public.sms_deliveries(intent_id,event_id,attendee_id,association_id,endpoint_id,consent_id,sender_scope,phone_digest,kind,student_name,event_name,timezone,deadline,state,reason)
 values(intent,p_event,p_attendee,recipient.id,recipient.endpoint_id,recipient.consent,settings.sender_scope,recipient.phone_digest,p_kind,recipient.display_name,settings.display_name,settings.timezone,
 least(clock_timestamp()+make_interval(secs=>settings.freshness_seconds),settings.ends_at+interval '30 minutes'),case when p_source='scan' then 'pending' else 'review' end,case when p_source='scan' then null else 'lead_review_required' end)
 on conflict(intent_id,phone_digest,kind) do nothing;
 end loop;
 if exists(select 1 from public.sms_deliveries where intent_id=intent) then update public.attendance_notice_intents set disposition=case when p_source='scan' then 'captured' else 'review' end where id=intent;end if;
 -- Do not send a stale-looking arrival after a departure. Review the latest full facts instead.
 if p_kind='departure' then
 update public.sms_deliveries set state='suppressed',reason='combined_update_required' where attendee_id=p_attendee and kind='arrival' and state='pending';
 if found then update public.sms_deliveries set state='review',kind='late',reason='combined_update_required' where intent_id=intent;end if;
 end if;
end $$;
create function nightlight_private.sms_capture_adjustment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform nightlight_private.sms_capture(new.event_id,new.attendee_id,new.source,new.id,case when new.source='paper' then 'late' else 'correction' end);
 return new;
end $$;
create trigger sms_capture_adjustment after insert on public.attendance_adjustments for each row execute function nightlight_private.sms_capture_adjustment();
-- Replaces only the projection helper, preserving the existing reconciliation guard and revision update.
create or replace function nightlight_private.project_attendance() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.attendance_adjustments where event_id=new.event_id and request_id=new.request_id)
 or exists(select 1 from public.reconciliation_cancellations where event_id=new.event_id and request_id=new.request_id) then
 raise exception 'Request already used for reconciliation' using errcode='22023';end if;
 insert into public.attendance_current(attendee_id) values(new.attendee_id) on conflict do nothing;
 update public.attendance_current set version=version+1,
 checked_in_at=case when new.action='check_in' then new.recorded_at else checked_in_at end,
 checked_out_at=case when new.action='check_out' then new.recorded_at else null end,
 checked_in_by=case when new.action='check_in' then new.actor_label else checked_in_by end,
 checked_out_by=case when new.action='check_out' then new.actor_label else null end where attendee_id=new.attendee_id;
 perform nightlight_private.sms_capture(new.event_id,new.attendee_id,'scan',new.id,case when new.action='check_in' then 'arrival' else 'departure' end);
 return new;
end $$;
create function public.sms_review_delivery(p_actor uuid,p_delivery uuid,p_request uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare delivery public.sms_deliveries;
begin
 select * into delivery from public.sms_deliveries where id=p_delivery;
 perform nightlight_private.sms_member(p_actor,delivery.event_id);
 if not exists(select 1 from public.event_leads where event_id=delivery.event_id and user_id=p_actor) then raise exception 'Event lead required' using errcode='42501';end if;
 if p_request is null or p_approve is null then raise exception 'Review required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-review:'||p_request::text,0));
 perform 1 from public.attendees where id=delivery.attendee_id for update;
 select * into delivery from public.sms_deliveries where id=p_delivery for update;
 if delivery.approval_request=p_request and delivery.approved_by=p_actor and (delivery.reason='lead_approved')=p_approve then return;end if;
 if delivery.state<>'review' or delivery.approval_request is not null then raise exception 'Review unavailable' using errcode='40001';end if;
 if not nightlight_private.sms_source_valid(delivery.id) or not nightlight_private.sms_delivery_eligible(delivery.id) or delivery.deadline<=clock_timestamp() then raise exception 'Notice no longer eligible' using errcode='22023';end if;
 update public.sms_deliveries set state=case when p_approve then 'pending' else 'suppressed' end,reason=case when p_approve then 'lead_approved' else 'lead_declined' end,approved_by=p_actor,approval_request=p_request where id=p_delivery;
end $$;
-- A reservation is already dispatching. It is NEVER reclaimed/reposted after a worker crash.
-- Deliberately conservative first implementation: no automatic provider POST retries.
create function public.sms_reserve(p_delivery uuid,p_attempt uuid,p_body text,p_hash text,p_segments integer default 4) returns jsonb
language plpgsql security definer set search_path='' as $$
declare delivery public.sms_deliveries; settings public.event_messaging_settings; sender public.sms_sender_scopes; endpoint public.guardian_endpoints;
begin
 select * into delivery from public.sms_deliveries where id=p_delivery;
 if not found then return null;end if;
 perform 1 from public.attendees where id=delivery.attendee_id for update;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-suppression:'||delivery.sender_scope::text||':'||delivery.phone_digest,0));
 select * into delivery from public.sms_deliveries where id=p_delivery for update;
 if delivery.state not in ('pending','retry_due') or delivery.retry_at>clock_timestamp() then return null;end if;
 select * into settings from public.event_messaging_settings where event_id=delivery.event_id for share;
 select * into sender from public.sms_sender_scopes where id=delivery.sender_scope for update;
 if sender.next_authorization_at>clock_timestamp() then return null;end if;
 if settings.mode<>'live' or not sender.enabled or settings.closed_at is not null then return null;end if;
 if delivery.deadline-clock_timestamp()<interval '1 second' or clock_timestamp()>=settings.ends_at+interval '30 minutes' then insert into public.sms_worker_health(id,last_sweep_at) values(true,clock_timestamp()) on conflict(id) do update set last_sweep_at=excluded.last_sweep_at;
 delete from public.guardian_verification_requests where created_at<clock_timestamp()-interval '7 days';
 delete from public.guardian_sessions where expires_at<clock_timestamp()-interval '7 days';
 delete from public.guardian_invitations where expires_at<clock_timestamp()-interval '7 days';
 update public.sms_deliveries set state='expired',reason='deadline' where id=p_delivery;return null;end if;
 if delivery.kind<>'enrollment' and clock_timestamp()<settings.starts_at then return null;end if;
 if not nightlight_private.sms_source_valid(p_delivery) or not nightlight_private.sms_delivery_eligible(delivery.id) then update public.sms_deliveries set state='suppressed',reason='eligibility_changed' where id=p_delivery;return null;end if;
 if exists(select 1 from public.sms_deliveries where attendee_id=delivery.attendee_id and phone_digest=delivery.phone_digest and id<>delivery.id and state='dispatching') then return null;end if;
 if p_segments is null or p_segments not between 1 and 4 or p_attempt is null or length(p_body) not between 1 and 1600 or p_hash is null or p_hash<>encode(sha256(convert_to(p_body,'UTF8')),'hex') then raise exception 'Invalid dispatch body' using errcode='22023';end if;
 if coalesce((select sum(a.segments) from public.sms_attempts a join public.sms_deliveries d on d.id=a.delivery_id where d.event_id=delivery.event_id),0)+p_segments>settings.max_segments then update public.sms_deliveries set state='definitive_failure',reason='segment_budget_exhausted' where id=p_delivery;return null;end if;
 if delivery.body_hash is not null and delivery.body_hash<>p_hash then raise exception 'Immutable body changed' using errcode='22023';end if;
 select * into endpoint from public.guardian_endpoints where id=delivery.endpoint_id;
 update public.sms_sender_scopes set next_authorization_at=clock_timestamp()+make_interval(secs=>(p_segments/sender.segments_per_second)::double precision) where id=sender.id;
 insert into public.sms_attempts(id,delivery_id,account_sid,sequence,segments) values(p_attempt,p_delivery,sender.account_sid,(select count(*)+1 from public.sms_attempts where delivery_id=p_delivery),p_segments);
 update public.sms_deliveries set state='dispatching',body=p_body,body_hash=p_hash where id=p_delivery;
 return jsonb_build_object('attempt_id',p_attempt,'endpoint_id',endpoint.id,'ciphertext',endpoint.phone_ciphertext,'account_sid',sender.account_sid,'service_sid',sender.service_sid,'deadline',delivery.deadline);
end $$;
create function public.sms_dispatch_check(p_attempt uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare delivery public.sms_deliveries;
begin
 select d.* into delivery from public.sms_attempts a join public.sms_deliveries d on d.id=a.delivery_id where a.id=p_attempt;
 perform 1 from public.attendees where id=delivery.attendee_id for update;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-suppression:'||delivery.sender_scope::text||':'||delivery.phone_digest,0));
 return coalesce(delivery.state='dispatching' and delivery.deadline-clock_timestamp()>=interval '1 second' and nightlight_private.sms_source_valid(delivery.id) and nightlight_private.sms_delivery_eligible(delivery.id)
 and exists(select 1 from public.event_messaging_settings s join public.sms_sender_scopes x on x.id=s.sender_scope where s.event_id=delivery.event_id and s.mode='live' and x.enabled and s.closed_at is null),false);
end $$;
create function public.sms_finish(p_attempt uuid,p_outcome text,p_sid text,p_retry_after integer default 0) returns void
language plpgsql security definer set search_path='' as $$
declare attempt public.sms_attempts; next_try timestamptz; target text:=p_outcome;
begin
 select * into attempt from public.sms_attempts where id=p_attempt for update;
 if not found or p_outcome not in ('provider_accepted','acceptance_unknown','definitive_failure','suppressed','expired','retry_due') then raise exception 'Attempt unavailable' using errcode='22023';end if;
 if p_outcome='provider_accepted' and (p_sid is null or p_sid !~ '^SM[a-fA-F0-9]{32}$') then raise exception 'Invalid provider SID' using errcode='22023';end if;
 if attempt.provider_sid is not null and p_sid is not null and attempt.provider_sid<>p_sid then raise exception 'Conflicting SID' using errcode='22023';end if;
 update public.sms_attempts set provider_sid=coalesce(provider_sid,p_sid),outcome=case when provider_sid is not null then outcome else p_outcome end,completed_at=coalesce(completed_at,clock_timestamp()) where id=p_attempt;
 if p_outcome='retry_due' then
 next_try:=clock_timestamp()+make_interval(secs=>greatest(coalesce(p_retry_after,0),(array[5,30,120,300])[least(attempt.sequence,4)]));
 if attempt.sequence>=5 then target:='definitive_failure';
 elsif next_try>(select deadline-interval '1 second' from public.sms_deliveries where id=attempt.delivery_id) then target:='expired';end if;
 end if;
 update public.sms_deliveries set state=target,retry_at=next_try where id=attempt.delivery_id and state in ('dispatching','acceptance_unknown') and attempt.sequence=(select max(sequence) from public.sms_attempts where delivery_id=attempt.delivery_id);
end $$;
create function public.sms_status(p_attempt uuid,p_account text,p_sid text,p_status text,p_error text,p_receipt text) returns void
language plpgsql security definer set search_path='' as $$
declare attempt public.sms_attempts; prior text; incoming text;
begin
 select * into attempt from public.sms_attempts where id=p_attempt for update;
 if not found or attempt.account_sid<>p_account or p_sid !~ '^SM[a-fA-F0-9]{32}$' or (attempt.provider_sid is not null and attempt.provider_sid<>p_sid)
 or p_status not in ('accepted','queued','sending','sent','delivered','undelivered','failed') then raise exception 'Receipt unavailable' using errcode='42501';end if;
 insert into public.sms_callback_events values(p_receipt,p_attempt,p_sid,p_status,p_error,clock_timestamp()) on conflict do nothing;
 update public.sms_attempts set provider_sid=p_sid,outcome='provider_accepted',completed_at=coalesce(completed_at,clock_timestamp()) where id=p_attempt;
 select state into prior from public.sms_deliveries where id=attempt.delivery_id for update;
 incoming:=case when p_status in ('accepted','queued','sending') then 'provider_accepted' when p_status='failed' then 'definitive_failure' else p_status end;
 if prior in ('delivered','undelivered','definitive_failure') then
 if incoming in ('delivered','undelivered','definitive_failure') and prior<>incoming then update public.sms_deliveries set reason='conflicting_provider_receipts' where id=attempt.delivery_id;end if;
 elsif not (prior='sent' and incoming='provider_accepted') then update public.sms_deliveries set state=incoming where id=attempt.delivery_id;
 end if;
end $$;
create function public.sms_sweep() returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.sms_deliveries set state='expired',reason='deadline' where state in ('pending','retry_due','review') and deadline-clock_timestamp()<interval '1 second';
 update public.sms_deliveries d set state='acceptance_unknown',reason='worker_acknowledgement_missing' from public.sms_attempts a where a.delivery_id=d.id and d.state='dispatching' and a.authorized_at<clock_timestamp()-interval '1 minute';
 update public.sms_deliveries set state='delivery_unknown',reason='delivery_receipt_missing' where state in ('provider_accepted','sent') and deadline<clock_timestamp()-interval '1 hour';
 update public.sms_deliveries set state='suppressed',reason='consent_or_suppression_changed' where state in ('pending','retry_due','review') and not nightlight_private.sms_delivery_eligible(id);
end $$;
create function public.sms_due() returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(x),'[]'::jsonb) from (select d.id,d.kind,d.student_name,d.event_name,d.timezone,i.checked_in_at,i.checked_out_at from public.sms_deliveries d join public.attendance_notice_intents i on i.id=d.intent_id
 join public.event_messaging_settings s on s.event_id=d.event_id join public.sms_sender_scopes scope on scope.id=d.sender_scope
 where d.state in ('pending','retry_due') and (d.retry_at is null or d.retry_at<=clock_timestamp()) and s.mode='live' and scope.enabled and s.closed_at is null and d.deadline>clock_timestamp() order by d.created_at,d.id limit 25) x
$$;
do $$declare t text; f record;begin
 foreach t in array array['attendance_notice_intents','sms_deliveries','sms_attempts','sms_callback_events'] loop
 execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);end loop;
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','nightlight_private') and p.proname like 'sms_%' loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);execute format('grant execute on function %s to service_role',f.signature);end loop;
end $$;

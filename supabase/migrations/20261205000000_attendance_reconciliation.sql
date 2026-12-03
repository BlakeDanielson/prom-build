-- Append-only adjustments plus a private projection shared by every attendance reader/writer.
-- Keep backfill and trigger installation atomic with respect to in-flight scans.
lock table public.attendance_log in access exclusive mode;
create table public.event_leads (
 event_id uuid not null references public.events, user_id uuid not null references auth.users,
 primary key(event_id,user_id)
);
create index event_leads_user on public.event_leads(user_id);
alter table public.event_leads enable row level security;
revoke all on public.event_leads from public,anon,authenticated;
create table public.attendance_current (
 attendee_id uuid primary key references public.attendees,
 version integer not null default 0,
 checked_in_at timestamptz, checked_out_at timestamptz,
 checked_in_by text, checked_out_by text,
 check(checked_out_at is null or (checked_in_at is not null and checked_out_at>=checked_in_at))
);
alter table public.attendance_current enable row level security;
revoke all on public.attendance_current from public,anon,authenticated;
insert into public.attendance_current
select a.id,count(l.id)::integer,min(l.recorded_at) filter(where action='check_in'),
 min(l.recorded_at) filter(where action='check_out'),min(l.actor_label) filter(where action='check_in'),
 min(l.actor_label) filter(where action='check_out')
from public.attendees a left join public.attendance_log l on l.attendee_id=a.id group by a.id;

create table public.attendance_adjustments (
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events,
 attendee_id uuid not null references public.attendees, request_id uuid not null,
 actor_user_id uuid not null references auth.users, recorded_at timestamptz not null default clock_timestamp(),
 source text not null check(source in ('correction','paper')),
 reference text, reason text not null check(length(btrim(reason)) between 1 and 300),
 expected_version integer not null, before_state jsonb not null, after_state jsonb not null,
 unique(event_id,request_id), unique(attendee_id,expected_version),
 check((source='paper' and length(btrim(reference)) between 1 and 100) or (source='correction' and reference is null))
);
create unique index attendance_paper_reference on public.attendance_adjustments(event_id,lower(btrim(reference))) where source='paper';
create index attendance_adjustments_actor on public.attendance_adjustments(actor_user_id);
alter table public.attendance_adjustments enable row level security;
revoke all on public.attendance_adjustments from public,anon,authenticated;
grant select on public.attendance_adjustments to authenticated;
create policy organizer_adjustments on public.attendance_adjustments for select to authenticated
 using(exists(select 1 from public.events e where e.id=attendance_adjustments.event_id));
create table public.reconciliation_cancellations (
 event_id uuid not null references public.events, request_id uuid not null,
 attendee_id uuid not null references public.attendees, actor_user_id uuid not null references auth.users,
 primary key(event_id,request_id)
);
create index reconciliation_cancellations_attendee on public.reconciliation_cancellations(attendee_id);
create index reconciliation_cancellations_actor on public.reconciliation_cancellations(actor_user_id);
alter table public.reconciliation_cancellations enable row level security;
revoke all on public.reconciliation_cancellations from public,anon,authenticated;

create function nightlight_private.attendance_state(p_attendee uuid) returns jsonb
language sql security definer stable set search_path='' as $$
 select jsonb_build_object('version',coalesce(s.version,0),
 'status',case when s.checked_out_at is not null then 'departed' when s.checked_in_at is not null then 'inside' else 'not_arrived' end,
 'checked_in_at',s.checked_in_at,'checked_out_at',s.checked_out_at,
 'checked_in_by',s.checked_in_by,'checked_out_by',s.checked_out_by)
 from public.attendees a left join public.attendance_current s on s.attendee_id=a.id where a.id=p_attendee
$$;
-- Original rows remain intact. Repaired mistakes can create a later legitimate scan of the same direction.
alter table public.attendance_log drop constraint attendance_log_attendee_id_action_key;
create function nightlight_private.project_attendance() returns trigger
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
 return new;
end $$;
create trigger project_attendance after insert on public.attendance_log for each row execute function nightlight_private.project_attendance();
create function nightlight_private.keep_adjustment() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Adjustment history is append-only';end $$;
create trigger keep_adjustment before update or delete on public.attendance_adjustments for each row execute function nightlight_private.keep_adjustment();

create function nightlight_private.attendance_review(p_event uuid,p_attendee uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform nightlight_private.organizer(p_event);
 if not exists(select 1 from public.attendees where id=p_attendee and event_id=p_event) then raise exception 'Attendee unavailable' using errcode='42501';end if;
 return jsonb_build_object('state',nightlight_private.attendance_state(p_attendee),
 'can_correct',exists(select 1 from public.event_leads where event_id=p_event and user_id=auth.uid()),
 'adjustments',coalesce((select jsonb_agg(to_jsonb(r) order by r.expected_version desc) from public.attendance_adjustments r where r.attendee_id=p_attendee),'[]'::jsonb));
end $$;

create function nightlight_private.reconcile_attendance(p_event uuid,p_attendee uuid,p_in timestamptz,p_out timestamptz,p_source text,p_reference text,p_reason text,p_expected_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid; previous public.attendance_adjustments; state jsonb; result jsonb;
begin
 actor:=nightlight_private.organizer(p_event);
 perform 1 from public.event_leads where event_id=p_event and user_id=actor for share;
 if not found then raise exception 'Designated event lead required' using errcode='42501';end if;
 if p_request is null or p_expected_version is null or p_source is null or p_source not in ('correction','paper')
 or p_reason is null or length(btrim(p_reason)) not between 1 and 300
 or (p_source='paper' and (p_reference is null or length(btrim(p_reference)) not between 1 and 100))
 or (p_source='correction' and p_reference is not null)
 or (p_source='paper' and p_in is null)
 or (p_out is not null and (p_in is null or p_out<p_in))
 or not coalesce(isfinite(p_in),true) or not coalesce(isfinite(p_out),true)
 or p_in>clock_timestamp() or p_out>clock_timestamp() then raise exception 'Invalid reconciliation details' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text||':'||p_request::text,0));
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501';end if;
 select * into previous from public.attendance_adjustments where event_id=p_event and request_id=p_request;
 if found then
 if previous.attendee_id<>p_attendee or previous.actor_user_id<>actor or previous.expected_version<>p_expected_version
 or previous.source<>p_source or previous.reference is distinct from nullif(btrim(p_reference),'')
 or previous.reason<>btrim(p_reason) or (previous.after_state->>'checked_in_at')::timestamptz is distinct from p_in
 or (previous.after_state->>'checked_out_at')::timestamptz is distinct from p_out then raise exception 'Request ID already used' using errcode='22023';end if;
 return jsonb_build_object('outcome','replayed','state',previous.after_state);
 end if;
 if exists(select 1 from public.reconciliation_cancellations where event_id=p_event and request_id=p_request) then raise exception 'Reconciliation cancelled' using errcode='P0002';end if;
 if exists(select 1 from public.attendance_log where event_id=p_event and request_id=p_request)
 or exists(select 1 from public.attendance_cancellations where event_id=p_event and request_id=p_request) then raise exception 'Request ID already used' using errcode='22023';end if;
 state:=nightlight_private.attendance_state(p_attendee);
 if (state->>'version')::integer<>p_expected_version then raise exception 'Attendance changed; reload and review' using errcode='40001';end if;
 if state->>'checked_in_at' is null and p_in is not null and coalesce((select status from public.admission_reviews where attendee_id=p_attendee order by version desc limit 1),'pending')<>'cleared' then
 raise exception 'Admission is not cleared' using errcode='P0001';end if;
 -- Paper entry adds missing facts only. Changing existing facts requires an explicit correction.
 if p_source='paper' and ((state->>'checked_in_at' is not null and (state->>'checked_in_at')::timestamptz is distinct from p_in)
 or (state->>'checked_out_at' is not null and (state->>'checked_out_at')::timestamptz is distinct from p_out)) then raise exception 'Use correction to change existing attendance' using errcode='22023';end if;
 if (state->>'checked_in_at')::timestamptz is not distinct from p_in and (state->>'checked_out_at')::timestamptz is not distinct from p_out then raise exception 'No attendance change' using errcode='22023';end if;
 insert into public.attendance_current(attendee_id) values(p_attendee) on conflict do nothing;
 update public.attendance_current set version=version+1,checked_in_at=p_in,checked_out_at=p_out,
 checked_in_by=case when p_in is null then null when p_in is not distinct from (state->>'checked_in_at')::timestamptz then checked_in_by else 'Event lead ('||p_source||')' end,
 checked_out_by=case when p_out is null then null when p_out is not distinct from (state->>'checked_out_at')::timestamptz then checked_out_by else 'Event lead ('||p_source||')' end where attendee_id=p_attendee;
 result:=nightlight_private.attendance_state(p_attendee);
 insert into public.attendance_adjustments(event_id,attendee_id,request_id,actor_user_id,source,reference,reason,expected_version,before_state,after_state)
 values(p_event,p_attendee,p_request,actor,p_source,nullif(btrim(p_reference),''),btrim(p_reason),p_expected_version,state,result);
 return jsonb_build_object('outcome','saved','state',result);
end $$;

create function nightlight_private.recover_reconciliation(p_event uuid,p_attendee uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid; entry public.attendance_adjustments; cancelled public.reconciliation_cancellations;
begin
 actor:=nightlight_private.organizer(p_event);
 if p_request is null then raise exception 'Request required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text||':'||p_request::text,0));
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501';end if;
 select * into entry from public.attendance_adjustments where event_id=p_event and request_id=p_request;
 if found then
 if entry.attendee_id<>p_attendee or entry.actor_user_id<>actor then raise exception 'Request unavailable' using errcode='42501';end if;
 return jsonb_build_object('outcome','saved','state',entry.after_state);
 end if;
 if exists(select 1 from public.attendance_log where event_id=p_event and request_id=p_request)
 or exists(select 1 from public.attendance_cancellations where event_id=p_event and request_id=p_request) then raise exception 'Wrong recovery type' using errcode='22023';end if;
 select * into cancelled from public.reconciliation_cancellations where event_id=p_event and request_id=p_request;
 if found then
 if cancelled.attendee_id<>p_attendee or cancelled.actor_user_id<>actor then raise exception 'Request unavailable' using errcode='42501';end if;
 else
 insert into public.reconciliation_cancellations values(p_event,p_request,p_attendee,actor);
 end if;
 return jsonb_build_object('outcome','cancelled');
end $$;
create or replace function nightlight_private.record_attendance(p_event uuid,p_attendee uuid,p_action text,p_expected_version integer,p_request uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor jsonb; previous public.attendance_log; version integer; entry public.attendance_log; state jsonb;
begin
 actor := nightlight_private.door_actor(p_event,p_token);
 if p_action is null or p_action not in ('check_in','check_out') or p_request is null or p_expected_version is null then
  raise exception 'Invalid attendance request' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text||':'||p_request::text,0));
 -- All transitions for an attendee serialize on this row. No direct client log writes are granted.
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 select * into previous from public.attendance_log where event_id=p_event and request_id=p_request;
 if found then
  if previous.attendee_id<>p_attendee or previous.action<>p_action
   or previous.actor_user_id is distinct from (actor->>'user_id')::uuid
   or previous.volunteer_pass_id is distinct from (actor->>'pass_id')::uuid then
   raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','action',previous.action,'recorded_at',previous.recorded_at);
 end if;
 if exists(select 1 from public.attendance_cancellations where event_id=p_event and request_id=p_request) then
  raise exception 'Interrupted request cancelled. Refresh and confirm a new action.' using errcode='P0002'; end if;
 state:=nightlight_private.attendance_state(p_attendee);
 version:=(state->>'version')::integer;
 if version<>p_expected_version then raise exception 'Attendance changed. Refresh before trying again.' using errcode='40001'; end if;
 if not ((p_action='check_in' and state->>'status'='not_arrived') or (p_action='check_out' and state->>'status'='inside')) then
  raise exception 'Transition not allowed. Checkout is final; re-entry is disabled.' using errcode='22023'; end if;
 -- Replay has already returned above: a later hold must not hide a previously committed result.
 -- Checkout remains possible regardless of clearance; holds never trap someone inside.
 if p_action='check_in' and coalesce((select r.status from public.admission_reviews r
  where r.attendee_id=p_attendee order by r.version desc limit 1),'pending')<>'cleared' then
  raise exception 'Admission is not cleared. Ask the organizer to review this attendee.' using errcode='P0001'; end if;
 insert into public.attendance_log(event_id,attendee_id,action,request_id,actor_user_id,volunteer_pass_id,actor_label)
 values(p_event,p_attendee,p_action,p_request,(actor->>'user_id')::uuid,(actor->>'pass_id')::uuid,actor->>'label') returning * into entry;
 return jsonb_build_object('outcome','saved','action',entry.action,'recorded_at',entry.recorded_at);
end $$;

create or replace function nightlight_private.door_snapshot(p_event uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor jsonb; result jsonb;
begin
 actor := nightlight_private.door_actor(p_event,p_token);
 select jsonb_build_object('event',jsonb_build_object('id',e.id,'name',e.name,'venue',e.venue,'event_date',e.event_date),
 'operator',actor->>'label','attendees',coalesce((
 select jsonb_agg(jsonb_build_object('id',a.id,'external_id',a.external_id,'name',a.name,
 'admission_status',coalesce((select status from public.admission_reviews where attendee_id=a.id order by version desc limit 1),'pending'),
 'version',s.version,'status',s.status,
 'checked_in_at',s.checked_in_at,'checked_out_at',s.checked_out_at) order by a.name,a.id)
 from public.attendees a cross join lateral (select (j->>'version')::integer version,j->>'status' status,(j->>'checked_in_at')::timestamptz checked_in_at,(j->>'checked_out_at')::timestamptz checked_out_at from (select nightlight_private.attendance_state(a.id) j) x) s where a.event_id=e.id),'[]'::jsonb),'as_of',clock_timestamp()) into result from public.events e where e.id=p_event;
 return result;
end $$;
create or replace function nightlight_private.resolve_ticket(p_event uuid,p_credential text,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare person uuid; result jsonb;
begin
 perform nightlight_private.door_actor(p_event,p_token);
 if p_credential is null or p_credential !~ '^nightlight:v1:[a-f0-9]{64}$' then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select attendee_id into person from public.tickets where event_id=p_event and revoked_at is null and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if person is null then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select jsonb_build_object('id',a.id,'name',a.name,'external_id',a.external_id,'admission_status',coalesce((select status from public.admission_reviews where attendee_id=a.id order by version desc limit 1),'pending'),'version',s.version,
 'status',s.status,
 'checked_in_at',s.checked_in_at,'checked_out_at',s.checked_out_at) into result
 from public.attendees a cross join lateral (select (j->>'version')::integer version,j->>'status' status,(j->>'checked_in_at')::timestamptz checked_in_at,(j->>'checked_out_at')::timestamptz checked_out_at from (select nightlight_private.attendance_state(a.id) j) x) s where a.id=person;
 return result;
end $$;
create or replace function nightlight_private.issue_ticket(p_event uuid,p_attendee uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; token text; ticket uuid;
begin
 actor:=nightlight_private.organizer(p_event);
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 if nightlight_private.attendance_state(p_attendee)->>'status'='departed' then
  raise exception 'Attendee has departed; re-entry is disabled' using errcode='22023'; end if;
 update public.tickets set revoked_at=clock_timestamp() where attendee_id=p_attendee and revoked_at is null;
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 insert into public.tickets(event_id,attendee_id,token_hash,issued_by) values(p_event,p_attendee,sha256(convert_to(token,'UTF8')),actor) returning id into ticket;
 return jsonb_build_object('id',ticket,'credential','nightlight:v1:'||token);
end $$;
create or replace function nightlight_private.issue_ticket_batch(p_event uuid,p_attendees uuid[]) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare person public.attendees; issued jsonb:='[]'; skipped jsonb:='[]'; ticket jsonb;
begin
 perform nightlight_private.organizer(p_event);
 if p_attendees is null or cardinality(p_attendees)<1 or cardinality(p_attendees)>200
 or exists(select 1 from unnest(p_attendees) x where x is null)
 or (select count(distinct x) from unnest(p_attendees) x)<>cardinality(p_attendees) then
 raise exception 'Choose 1–200 distinct attendees' using errcode='22023';end if;
 if (select count(*) from public.attendees where event_id=p_event and id=any(p_attendees))<>cardinality(p_attendees) then
 raise exception 'Attendee unavailable' using errcode='42501';end if;
 for person in select * from public.attendees where event_id=p_event and id=any(p_attendees) order by id for update loop
 if nightlight_private.attendance_state(person.id)->>'status'='departed' then
 skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','departed'));
 elsif exists(select 1 from public.tickets where attendee_id=person.id and revoked_at is null) then
 skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','active_ticket'));
 else
 ticket:=nightlight_private.issue_ticket(p_event,person.id);
 issued:=issued||jsonb_build_array(jsonb_build_object('id',person.id,'name',person.name,'external_id',person.external_id,'credential',ticket->>'credential'));
 end if;
 end loop;
 return jsonb_build_object('issued',issued,'skipped',skipped);
end $$;

create or replace function nightlight_private.export_attendance(p_event uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform nightlight_private.organizer(p_event);
 select jsonb_build_object('event',jsonb_build_object('id',e.id,'name',e.name,'event_date',e.event_date,'venue',e.venue),
 'exported_at',statement_timestamp(),'attendees',coalesce((select jsonb_agg(
 nightlight_private.attendance_state(a.id)||jsonb_build_object('attendee_id',a.id,'external_id',a.external_id,'name',a.name,
 'admission_status',coalesce((select status from public.admission_reviews where attendee_id=a.id order by version desc limit 1),'pending'),
 'adjustment_count',(select count(*) from public.attendance_adjustments where attendee_id=a.id),
 'last_adjusted_at',(select max(recorded_at) from public.attendance_adjustments where attendee_id=a.id))
 order by a.name,a.id) from public.attendees a where a.event_id=e.id),'[]'::jsonb)) into result from public.events e where e.id=p_event;
 return result;
end $$;
create function public.attendance_review(p_event uuid,p_attendee uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.attendance_review(p_event,p_attendee)$$;
revoke all on function public.attendance_review(uuid,uuid),nightlight_private.attendance_review(uuid,uuid) from public,anon,authenticated;
grant execute on function public.attendance_review(uuid,uuid),nightlight_private.attendance_review(uuid,uuid) to authenticated;
create function public.reconcile_attendance(p_event uuid,p_attendee uuid,p_in timestamptz,p_out timestamptz,p_source text,p_reference text,p_reason text,p_expected_version integer,p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.reconcile_attendance(p_event,p_attendee,p_in,p_out,p_source,p_reference,p_reason,p_expected_version,p_request)$$;
revoke all on function public.reconcile_attendance(uuid,uuid,timestamptz,timestamptz,text,text,text,integer,uuid),nightlight_private.reconcile_attendance(uuid,uuid,timestamptz,timestamptz,text,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.reconcile_attendance(uuid,uuid,timestamptz,timestamptz,text,text,text,integer,uuid),nightlight_private.reconcile_attendance(uuid,uuid,timestamptz,timestamptz,text,text,text,integer,uuid) to authenticated;
create function public.recover_reconciliation(p_event uuid,p_attendee uuid,p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.recover_reconciliation(p_event,p_attendee,p_request)$$;
revoke all on function public.recover_reconciliation(uuid,uuid,uuid),nightlight_private.recover_reconciliation(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.recover_reconciliation(uuid,uuid,uuid),nightlight_private.recover_reconciliation(uuid,uuid,uuid) to authenticated;
revoke all on function nightlight_private.attendance_state(uuid),nightlight_private.project_attendance(),nightlight_private.keep_adjustment() from public,anon,authenticated;

create or replace function nightlight_private.recover_attendance(p_event uuid,p_attendee uuid,p_action text,p_request uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor jsonb; entry public.attendance_log; cancelled public.attendance_cancellations;
begin
 actor:=nightlight_private.door_actor(p_event,p_token);
 if p_attendee is null or p_request is null or p_action is null or p_action not in ('check_in','check_out') then
  raise exception 'Invalid recovery request' using errcode='22023'; end if;
 -- Shared lock order for both QR and roster writes: request, then attendee.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text||':'||p_request::text,0));
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 if exists(select 1 from public.attendance_adjustments where event_id=p_event and request_id=p_request) or exists(select 1 from public.reconciliation_cancellations where event_id=p_event and request_id=p_request) then raise exception 'Use adjustment recovery' using errcode='22023';end if;
 select * into entry from public.attendance_log where event_id=p_event and request_id=p_request;
 if found then
  if entry.attendee_id<>p_attendee or entry.action<>p_action
   or entry.actor_user_id is distinct from (actor->>'user_id')::uuid
   or entry.volunteer_pass_id is distinct from (actor->>'pass_id')::uuid then
   raise exception 'Request unavailable to this operator' using errcode='42501'; end if;
  return jsonb_build_object('outcome','saved','action',entry.action,'recorded_at',entry.recorded_at);
 end if;
 select * into cancelled from public.attendance_cancellations where event_id=p_event and request_id=p_request;
 if found then
  if cancelled.attendee_id<>p_attendee or cancelled.action<>p_action
   or cancelled.actor_user_id is distinct from (actor->>'user_id')::uuid
   or cancelled.volunteer_pass_id is distinct from (actor->>'pass_id')::uuid then
   raise exception 'Request unavailable to this operator' using errcode='42501'; end if;
 else
  insert into public.attendance_cancellations(event_id,request_id,attendee_id,action,actor_user_id,volunteer_pass_id)
  values(p_event,p_request,p_attendee,p_action,(actor->>'user_id')::uuid,(actor->>'pass_id')::uuid);
 end if;
 return jsonb_build_object('outcome','cancelled','action',p_action);
end $$;

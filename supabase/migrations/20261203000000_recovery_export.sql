-- Interrupted requests can be settled without retaining ticket credentials in browser storage.
-- Recovery serializes with writes and cancels an absent request so delayed traffic cannot commit it later.
create table public.attendance_cancellations (
 event_id uuid not null references public.events(id),
 request_id uuid not null,
 attendee_id uuid not null references public.attendees(id),
 action text not null check(action in ('check_in','check_out')),
 actor_user_id uuid references auth.users(id),
 volunteer_pass_id uuid references public.volunteer_passes(id),
 cancelled_at timestamptz not null default clock_timestamp(),
 primary key(event_id,request_id),
 check((actor_user_id is not null)::integer + (volunteer_pass_id is not null)::integer = 1)
);
create index attendance_cancellations_attendee_idx on public.attendance_cancellations(attendee_id);
create index attendance_cancellations_actor_idx on public.attendance_cancellations(actor_user_id);
create index attendance_cancellations_pass_idx on public.attendance_cancellations(volunteer_pass_id);
alter table public.attendance_cancellations enable row level security;
revoke all on public.attendance_cancellations from public,anon,authenticated;

create function nightlight_private.recover_attendance(p_event uuid,p_attendee uuid,p_action text,p_request uuid,p_token text) returns jsonb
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
create function public.recover_attendance(p_event uuid,p_attendee uuid,p_action text,p_request uuid,p_token text default null) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.recover_attendance(p_event,p_attendee,p_action,p_request,p_token)$$;
revoke all on function nightlight_private.recover_attendance(uuid,uuid,text,uuid,text),public.recover_attendance(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function nightlight_private.recover_attendance(uuid,uuid,text,uuid,text),public.recover_attendance(uuid,uuid,text,uuid,text) to anon,authenticated;

create or replace function nightlight_private.record_attendance(p_event uuid,p_attendee uuid,p_action text,p_expected_version integer,p_request uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor jsonb; previous public.attendance_log; version integer; entry public.attendance_log;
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
 select count(*) into version from public.attendance_log where attendee_id=p_attendee;
 if version<>p_expected_version then raise exception 'Attendance changed. Refresh before trying again.' using errcode='40001'; end if;
 if not ((p_action='check_in' and version=0) or (p_action='check_out' and version=1)) then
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

create or replace function nightlight_private.record_ticket_attendance(p_event uuid,p_credential text,p_action text,p_expected_version integer,p_request uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare person uuid; ticket uuid; result jsonb; prior_ticket uuid;
begin
 perform nightlight_private.door_actor(p_event,p_token);
 if p_credential is null or p_credential !~ '^nightlight:v1:[a-f0-9]{64}$' then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select attendee_id into person from public.tickets where event_id=p_event and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if person is null then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text||':'||p_request::text,0));
 -- After the request lock, serialize ticket validation with issue/revoke on the attendee row.
 perform 1 from public.attendees where id=person and event_id=p_event for update;
 select id into ticket from public.tickets where event_id=p_event and attendee_id=person and revoked_at is null and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if ticket is null then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select ticket_id into prior_ticket from public.attendance_log where event_id=p_event and request_id=p_request;
 if found and prior_ticket is distinct from ticket then raise exception 'Request ID already used' using errcode='22023'; end if;
 result:=nightlight_private.record_attendance(p_event,person,p_action,p_expected_version,p_request,p_token);
 if result->>'outcome'='saved' then update public.attendance_log set ticket_id=ticket where event_id=p_event and request_id=p_request; end if;
 return result;
end $$;

-- One statement snapshot, including attendees with no attendance logs. Organizer only.
create function nightlight_private.export_attendance(p_event uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform nightlight_private.organizer(p_event);
 select jsonb_build_object('event',jsonb_build_object('id',e.id,'name',e.name,'event_date',e.event_date,'venue',e.venue),
 'exported_at',statement_timestamp(),
 'attendees',coalesce((select jsonb_agg(jsonb_build_object(
  'attendee_id',a.id,'external_id',a.external_id,'name',a.name,
  'admission_status',coalesce((select status from public.admission_reviews r where r.attendee_id=a.id order by r.version desc limit 1),'pending'),
  'status',case when cout.id is not null then 'departed' when cin.id is not null then 'inside' else 'not_arrived' end,
  'checked_in_at',cin.recorded_at,'checked_in_by',cin.actor_label,
  'checked_out_at',cout.recorded_at,'checked_out_by',cout.actor_label)
  order by a.name,a.id) from public.attendees a
  left join public.attendance_log cin on cin.attendee_id=a.id and cin.action='check_in'
  left join public.attendance_log cout on cout.attendee_id=a.id and cout.action='check_out'
  where a.event_id=e.id),'[]'::jsonb)) into result from public.events e where e.id=p_event;
 return result;
end $$;
create function public.export_attendance(p_event uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.export_attendance(p_event)$$;
revoke all on function nightlight_private.export_attendance(uuid),public.export_attendance(uuid) from public,anon,authenticated;
grant execute on function nightlight_private.export_attendance(uuid),public.export_attendance(uuid) to authenticated;

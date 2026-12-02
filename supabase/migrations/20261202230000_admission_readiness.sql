-- Organizer-recorded admission readiness; not a signature, payment or automated eligibility decision.
-- Existing and new attendees start pending. Only an authenticated organizer can clear them.
create table public.admission_reviews (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 attendee_id uuid not null references public.attendees(id),
 status text not null check(status in ('pending','cleared','hold')),
 note text not null check(length(btrim(note)) between 1 and 300),
 version integer not null check(version > 0),
 request_id uuid not null,
 actor_user_id uuid not null references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(attendee_id,version), unique(event_id,request_id)
);
create index admission_reviews_actor_idx on public.admission_reviews(actor_user_id);
alter table public.admission_reviews enable row level security;
revoke all on public.admission_reviews from public,anon,authenticated;
grant select on public.admission_reviews to authenticated;
create policy organizer_admission_reviews on public.admission_reviews for select to authenticated
 using(exists(select 1 from public.events e where e.id=admission_reviews.event_id));

create function nightlight_private.admission_review(p_event uuid,p_attendee uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform nightlight_private.organizer(p_event);
 perform 1 from public.attendees where id=p_attendee and event_id=p_event;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 select jsonb_build_object(
  'status',coalesce((jsonb_agg(r.status order by r.version desc))->>0,'pending'),
  'version',coalesce(max(r.version),0),
  'history',coalesce(jsonb_agg(jsonb_build_object('status',r.status,'note',r.note,'version',r.version,
   'actor_user_id',r.actor_user_id,'recorded_at',r.recorded_at) order by r.version desc),'[]'::jsonb))
 into result from public.admission_reviews r where r.attendee_id=p_attendee;
 return result;
end $$;

create function nightlight_private.set_admission_review(p_event uuid,p_attendee uuid,p_status text,p_note text,p_expected_version integer,p_request uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; previous public.admission_reviews; current_version integer; entry public.admission_reviews;
begin
 actor:=nightlight_private.organizer(p_event);
 if p_status is null or p_status not in ('pending','cleared','hold') or p_note is null
  or length(btrim(p_note)) not between 1 and 300 or p_expected_version is null or p_expected_version<0 or p_request is null then
  raise exception 'Choose a status and give a short review reason' using errcode='22023'; end if;
 -- Same lock as attendance: clearance cannot change between validation and a new check-in.
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 select * into previous from public.admission_reviews where event_id=p_event and request_id=p_request;
 if found then
  if previous.attendee_id<>p_attendee or previous.status<>p_status or previous.note<>btrim(p_note)
   or previous.actor_user_id<>actor then raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','version',previous.version);
 end if;
 select coalesce(max(version),0) into current_version from public.admission_reviews where attendee_id=p_attendee;
 if current_version<>p_expected_version then raise exception 'Review changed. Refresh before trying again.' using errcode='40001'; end if;
 insert into public.admission_reviews(event_id,attendee_id,status,note,version,request_id,actor_user_id)
 values(p_event,p_attendee,p_status,btrim(p_note),current_version+1,p_request,actor) returning * into entry;
 return jsonb_build_object('outcome','saved','version',entry.version);
end $$;
create function public.admission_review(p_event uuid,p_attendee uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.admission_review(p_event,p_attendee)$$;
create function public.set_admission_review(p_event uuid,p_attendee uuid,p_status text,p_note text,p_expected_version integer,p_request uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.set_admission_review(p_event,p_attendee,p_status,p_note,p_expected_version,p_request)$$;
revoke all on function nightlight_private.admission_review(uuid,uuid),nightlight_private.set_admission_review(uuid,uuid,text,text,integer,uuid),public.admission_review(uuid,uuid),public.set_admission_review(uuid,uuid,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function nightlight_private.admission_review(uuid,uuid),nightlight_private.set_admission_review(uuid,uuid,text,text,integer,uuid),public.admission_review(uuid,uuid),public.set_admission_review(uuid,uuid,text,text,integer,uuid) to authenticated;

create or replace function nightlight_private.record_attendance(p_event uuid,p_attendee uuid,p_action text,p_expected_version integer,p_request uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor jsonb; previous public.attendance_log; version integer; entry public.attendance_log;
begin
 actor := nightlight_private.door_actor(p_event,p_token);
 if p_action is null or p_action not in ('check_in','check_out') or p_request is null or p_expected_version is null then
  raise exception 'Invalid attendance request' using errcode='22023'; end if;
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

create or replace function nightlight_private.door_snapshot(p_event uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor jsonb; result jsonb;
begin
 actor := nightlight_private.door_actor(p_event,p_token);
 select jsonb_build_object('event',jsonb_build_object('id',e.id,'name',e.name,'venue',e.venue,'event_date',e.event_date),
 'operator',actor->>'label','attendees',coalesce((
 select jsonb_agg(jsonb_build_object('id',a.id,'external_id',a.external_id,'name',a.name,
 'admission_status',coalesce((select status from public.admission_reviews where attendee_id=a.id order by version desc limit 1),'pending'),
 'version',s.version,'status',case s.version when 0 then 'not_arrived' when 1 then 'inside' else 'departed' end,
 'checked_in_at',s.checked_in_at,'checked_out_at',s.checked_out_at) order by a.name,a.id)
 from public.attendees a cross join lateral (
 select count(*)::integer version,min(recorded_at) filter(where action='check_in') checked_in_at,
 min(recorded_at) filter(where action='check_out') checked_out_at from public.attendance_log l where l.attendee_id=a.id
 ) s where a.event_id=e.id),'[]'::jsonb),'as_of',clock_timestamp()) into result from public.events e where e.id=p_event;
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
 'status',case s.version when 0 then 'not_arrived' when 1 then 'inside' else 'departed' end,
 'checked_in_at',s.checked_in_at,'checked_out_at',s.checked_out_at) into result
 from public.attendees a cross join lateral(select count(*)::integer version,
 min(recorded_at) filter(where action='check_in') checked_in_at,min(recorded_at) filter(where action='check_out') checked_out_at
 from public.attendance_log where attendee_id=a.id) s where a.id=person;
 return result;
end $$;

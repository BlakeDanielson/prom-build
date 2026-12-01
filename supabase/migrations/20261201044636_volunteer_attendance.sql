-- Bearer passes grant only door operations for one event, for at most 24 hours.
-- Privileged code is private; public RPCs are invoker wrappers with explicit grants.
create schema if not exists nightlight_private;
revoke all on schema nightlight_private from public, anon, authenticated;
grant usage on schema nightlight_private to anon, authenticated;
create table public.volunteer_passes (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 label text not null check(length(btrim(label)) between 1 and 80),
 token_hash bytea not null unique,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 check(expires_at > created_at and expires_at <= created_at + interval '24 hours')
);
create index volunteer_passes_event_idx on public.volunteer_passes(event_id);
create index volunteer_passes_creator_idx on public.volunteer_passes(created_by);
create table public.attendance_log (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 attendee_id uuid not null references public.attendees(id),
 action text not null check(action in ('check_in','check_out')),
 request_id uuid not null,
 actor_user_id uuid references auth.users(id),
 volunteer_pass_id uuid references public.volunteer_passes(id),
 actor_label text not null,
 recorded_at timestamptz not null default clock_timestamp(),
 unique(event_id,request_id), unique(attendee_id,action),
 check((actor_user_id is not null)::integer + (volunteer_pass_id is not null)::integer = 1)
);
create index attendance_log_actor_idx on public.attendance_log(actor_user_id);
create index attendance_log_pass_idx on public.attendance_log(volunteer_pass_id);
alter table public.volunteer_passes enable row level security;
alter table public.attendance_log enable row level security;
revoke all on public.volunteer_passes, public.attendance_log from public, anon, authenticated;
grant select(id,event_id,label,created_by,created_at,expires_at,revoked_at) on public.volunteer_passes to authenticated;
grant select on public.attendance_log to authenticated;
create policy organizer_passes on public.volunteer_passes for select to authenticated
 using(exists(select 1 from public.events e where e.id=volunteer_passes.event_id));
create policy organizer_attendance on public.attendance_log for select to authenticated
 using(exists(select 1 from public.events e where e.id=attendance_log.event_id));

-- Locks membership so revocation cannot finish while an authorized operation is still committing.
create function nightlight_private.organizer(p_event uuid) returns uuid
 language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null then raise exception 'Access unavailable' using errcode='42501'; end if;
 perform 1 from public.memberships m join public.events e on e.organization_id=m.organization_id
 where e.id=p_event and m.user_id=actor and m.active and m.role='organizer' for share of m;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 return actor;
end $$;
create function nightlight_private.door_actor(p_event uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare pass public.volunteer_passes; actor uuid;
begin
 if p_token is null then
  actor := nightlight_private.organizer(p_event);
  return jsonb_build_object('user_id',actor,'pass_id',null,'label','Organizer');
 end if;
 if length(p_token) <> 64 then raise exception 'Access unavailable' using errcode='42501'; end if;
 select * into pass from public.volunteer_passes v where v.event_id=p_event
 and v.token_hash=sha256(convert_to(p_token,'UTF8')) and v.revoked_at is null and v.expires_at>clock_timestamp() for share;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 perform 1 from public.memberships m join public.events e on e.organization_id=m.organization_id
 where e.id=p_event and m.user_id=pass.created_by and m.active and m.role='organizer' for share of m;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 return jsonb_build_object('user_id',null,'pass_id',pass.id,'label',pass.label);
end $$;
create function nightlight_private.create_pass(p_event uuid,p_label text,p_hours integer) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; token text; pass public.volunteer_passes;
begin
 actor := nightlight_private.organizer(p_event);
 if p_hours is null or p_hours not between 1 and 24 or p_label is null or length(btrim(p_label)) not between 1 and 80 then
  raise exception 'Use a name and a duration of 1–24 hours' using errcode='22023'; end if;
 perform 1 from public.events where id=p_event for update;
 if (select count(*) from public.volunteer_passes where event_id=p_event and revoked_at is null and expires_at>now())>=50 then
  raise exception 'Revoke an unused pass before creating another' using errcode='22023'; end if;
 token := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
 insert into public.volunteer_passes(event_id,label,token_hash,created_by,expires_at)
 values(p_event,btrim(p_label),sha256(convert_to(token,'UTF8')),actor,now()+make_interval(hours=>p_hours)) returning * into pass;
 return jsonb_build_object('id',pass.id,'token',token,'expires_at',pass.expires_at);
end $$;
create function nightlight_private.revoke_pass(p_pass uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare event uuid;
begin
 select event_id into event from public.volunteer_passes where id=p_pass;
 perform nightlight_private.organizer(event);
 update public.volunteer_passes set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=p_pass;
end $$;
create function nightlight_private.door_snapshot(p_event uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor jsonb; result jsonb;
begin
 actor := nightlight_private.door_actor(p_event,p_token);
 select jsonb_build_object('event',jsonb_build_object('id',e.id,'name',e.name,'venue',e.venue,'event_date',e.event_date),
 'operator',actor->>'label','attendees',coalesce((
 select jsonb_agg(jsonb_build_object('id',a.id,'external_id',a.external_id,'name',a.name,
 'version',s.version,'status',case s.version when 0 then 'not_arrived' when 1 then 'inside' else 'departed' end,
 'checked_in_at',s.checked_in_at,'checked_out_at',s.checked_out_at) order by a.name,a.id)
 from public.attendees a cross join lateral (
 select count(*)::integer version,min(recorded_at) filter(where action='check_in') checked_in_at,
 min(recorded_at) filter(where action='check_out') checked_out_at from public.attendance_log l where l.attendee_id=a.id
 ) s where a.event_id=e.id),'[]'::jsonb),'as_of',clock_timestamp()) into result from public.events e where e.id=p_event;
 return result;
end $$;
create function nightlight_private.record_attendance(p_event uuid,p_attendee uuid,p_action text,p_expected_version integer,p_request uuid,p_token text) returns jsonb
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
 insert into public.attendance_log(event_id,attendee_id,action,request_id,actor_user_id,volunteer_pass_id,actor_label)
 values(p_event,p_attendee,p_action,p_request,(actor->>'user_id')::uuid,(actor->>'pass_id')::uuid,actor->>'label') returning * into entry;
 return jsonb_build_object('outcome','saved','action',entry.action,'recorded_at',entry.recorded_at);
end $$;

create function public.create_volunteer_pass(p_event uuid,p_label text,p_hours integer) returns jsonb
 language sql security invoker set search_path='' as $$ select nightlight_private.create_pass(p_event,p_label,p_hours) $$;
create function public.revoke_volunteer_pass(p_pass uuid) returns void
 language sql security invoker set search_path='' as $$ select nightlight_private.revoke_pass(p_pass) $$;
create function public.door_snapshot(p_event uuid,p_token text default null) returns jsonb
 language sql security invoker set search_path='' as $$ select nightlight_private.door_snapshot(p_event,p_token) $$;
create function public.record_attendance(p_event uuid,p_attendee uuid,p_action text,p_expected_version integer,p_request uuid,p_token text default null) returns jsonb
 language sql security invoker set search_path='' as $$ select nightlight_private.record_attendance(p_event,p_attendee,p_action,p_expected_version,p_request,p_token) $$;
revoke all on all functions in schema nightlight_private from public,anon,authenticated;
revoke all on function public.create_volunteer_pass(uuid,text,integer),public.revoke_volunteer_pass(uuid),public.door_snapshot(uuid,text),public.record_attendance(uuid,uuid,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function nightlight_private.create_pass(uuid,text,integer),nightlight_private.revoke_pass(uuid),public.create_volunteer_pass(uuid,text,integer),public.revoke_volunteer_pass(uuid) to authenticated;
grant execute on function nightlight_private.door_snapshot(uuid,text),nightlight_private.record_attendance(uuid,uuid,text,integer,uuid,text),public.door_snapshot(uuid,text),public.record_attendance(uuid,uuid,text,integer,uuid,text) to anon,authenticated;

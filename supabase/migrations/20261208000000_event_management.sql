-- Organizers edit event details, archive finished events and create events safely on retry.
-- Every change is appended to event_changes. Archiving makes an event read-only: records,
-- history and the closeout export stay available, but nothing new can be written for it.
alter table public.events add column version integer not null default 0 check(version >= 0),
 add column archived_at timestamptz,
 add column create_request uuid;
create unique index events_create_request on public.events(organization_id,create_request) where create_request is not null;

create table public.event_changes (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 version integer not null check(version > 0),
 action text not null check(action in ('edit','archive','restore')),
 previous jsonb not null,
 current jsonb not null,
 reason text check(reason is null or (length(btrim(reason)) between 1 and 300 and reason = btrim(reason))),
 revoked_passes integer not null default 0 check(revoked_passes >= 0),
 request_id uuid not null,
 actor_user_id uuid not null references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(event_id,version), unique(event_id,request_id)
);
create index event_changes_actor_idx on public.event_changes(actor_user_id);
alter table public.event_changes enable row level security;
revoke all on public.event_changes from public,anon,authenticated;
grant select on public.event_changes to authenticated;
create policy organizer_event_changes on public.event_changes for select to authenticated
 using(exists(select 1 from public.events e where e.id=event_changes.event_id));
create function nightlight_private.keep_event_change() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Event history is append-only';end $$;
create trigger keep_event_change before update or delete on public.event_changes for each row execute function nightlight_private.keep_event_change();

-- The column update grant exists only so the capacity trigger can lock the event row. Changes to
-- the row itself must go through the audited functions below.
create function nightlight_private.keep_event() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('authenticated','anon') then
  raise exception 'Change events through update_event' using errcode='42501'; end if;
 return new;
end $$;
create trigger keep_event before update on public.events for each row execute function nightlight_private.keep_event();

-- Archived events accept no new records. Cancelling an interrupted request stays possible so a
-- device is never left unable to settle it, and revoking tickets or passes stays possible.
create function nightlight_private.refuse_archived() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.events where id=new.event_id and archived_at is not null) then
  raise exception 'This event is archived' using errcode='P0004'; end if;
 return new;
end $$;
revoke all on function nightlight_private.refuse_archived(),nightlight_private.keep_event(),nightlight_private.keep_event_change() from public,anon,authenticated;
create trigger refuse_archived before insert on public.attendees for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.tickets for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.attendance_log for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.attendance_adjustments for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.admission_reviews for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.volunteer_passes for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.ticket_emails for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.attendee_changes for each row execute function nightlight_private.refuse_archived();
create trigger refuse_archived before insert on public.attendee_withdrawals for each row execute function nightlight_private.refuse_archived();

create function nightlight_private.event_facts(e public.events) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('name',e.name,'venue',e.venue,'event_date',e.event_date,'capacity',e.capacity,'archived',e.archived_at is not null)
$$;
create function nightlight_private.event_result(e public.events) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.id,'organization_id',e.organization_id,'name',e.name,'venue',e.venue,'event_date',e.event_date,
 'capacity',e.capacity,'version',e.version,'archived_at',e.archived_at)
$$;
revoke all on function nightlight_private.event_facts(public.events),nightlight_private.event_result(public.events) from public,anon,authenticated;

-- A creation retried with the same request returns the event it already made, never a second one.
create function nightlight_private.create_event(p_organization uuid,p_name text,p_venue text,p_date date,p_capacity integer,p_request uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); existing public.events; created public.events;
 new_name text:=btrim(p_name); new_venue text:=btrim(p_venue);
begin
 if actor is null then raise exception 'Access unavailable' using errcode='42501'; end if;
 perform 1 from public.memberships where organization_id=p_organization and user_id=actor and active and role='organizer' for share;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 if p_request is null or new_name is null or length(new_name) not between 1 and 120 or new_venue is null
  or length(new_venue) not between 1 and 200 or p_date is null or p_capacity is null or p_capacity not between 1 and 200 then
  raise exception 'Use a name of 1–120 characters, a venue of 1–200 characters, a date and a limit of 1–200' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization::text||':'||p_request::text,0));
 select * into existing from public.events where organization_id=p_organization and create_request=p_request;
 if found then
  if existing.name<>new_name or existing.venue<>new_venue or existing.event_date<>p_date or existing.capacity<>p_capacity then
   raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','event',nightlight_private.event_result(existing));
 end if;
 insert into public.events(organization_id,name,venue,event_date,capacity,create_request)
 values(p_organization,new_name,new_venue,p_date,p_capacity,p_request) returning * into created;
 return jsonb_build_object('outcome','saved','event',nightlight_private.event_result(created));
end $$;

create function nightlight_private.update_event(p_event uuid,p_name text,p_venue text,p_date date,p_capacity integer,p_expected_version integer,p_request uuid,p_reason text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; event public.events; before jsonb; previous public.event_changes; used integer;
 new_name text:=btrim(p_name); new_venue text:=btrim(p_venue); note text:=nullif(btrim(coalesce(p_reason,'')),'');
begin
 actor:=nightlight_private.organizer(p_event);
 if p_request is null or p_expected_version is null or new_name is null or length(new_name) not between 1 and 120
  or new_venue is null or length(new_venue) not between 1 and 200 or p_date is null or p_capacity is null
  or p_capacity not between 1 and 200 or (note is not null and length(note)>300) then
  raise exception 'Use a name of 1–120 characters, a venue of 1–200 characters, a date, a limit of 1–200 and a note of at most 300 characters' using errcode='22023'; end if;
 -- The same row lock as attendee inserts, so a lower limit and a new attendee cannot cross.
 select * into event from public.events where id=p_event for update;
 select * into previous from public.event_changes where event_id=p_event and request_id=p_request;
 if found then
  if previous.action<>'edit' or previous.actor_user_id<>actor or previous.reason is distinct from note
   or previous.current->>'name'<>new_name or previous.current->>'venue'<>new_venue
   or (previous.current->>'event_date')::date<>p_date or (previous.current->>'capacity')::integer<>p_capacity then
   raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','event',nightlight_private.event_result(event));
 end if;
 if event.version<>p_expected_version then
  raise exception 'This event was changed on another device. Review the current details and try again.' using errcode='40001'; end if;
 if event.archived_at is not null then
  raise exception 'Restore this event before editing it' using errcode='P0004'; end if;
 if event.name=new_name and event.venue=new_venue and event.event_date=p_date and event.capacity=p_capacity then
  return jsonb_build_object('outcome','unchanged','event',nightlight_private.event_result(event)); end if;
 select count(*) into used from public.attendees where event_id=p_event and withdrawn_at is null;
 if p_capacity<used then
  raise exception 'The limit cannot be lower than the % attendees on the roster',used using errcode='23514',detail=used::text; end if;
 before:=nightlight_private.event_facts(event);
 update public.events set name=new_name,venue=new_venue,event_date=p_date,capacity=p_capacity,version=version+1
 where id=p_event returning * into event;
 insert into public.event_changes(event_id,version,action,previous,current,reason,request_id,actor_user_id)
 values(p_event,event.version,'edit',before,nightlight_private.event_facts(event),note,p_request,actor);
 return jsonb_build_object('outcome','saved','event',nightlight_private.event_result(event));
end $$;

-- Archiving ends volunteer access now and blocks new records. Restoring reopens the event; the
-- revoked volunteer links stay revoked, so new ones must be shared.
create function nightlight_private.set_event_archived(p_event uuid,p_archived boolean,p_request uuid,p_reason text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; event public.events; before jsonb; previous public.event_changes; revoked integer:=0;
 act text:=case when p_archived then 'archive' when not p_archived then 'restore' end;
 note text:=nullif(btrim(coalesce(p_reason,'')),'');
begin
 actor:=nightlight_private.organizer(p_event);
 if act is null or p_request is null or (note is not null and length(note)>300) then
  raise exception 'Invalid archive request' using errcode='22023'; end if;
 select * into event from public.events where id=p_event for update;
 select * into previous from public.event_changes where event_id=p_event and request_id=p_request;
 if found then
  if previous.action<>act or previous.actor_user_id<>actor or previous.reason is distinct from note then
   raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','revoked_passes',previous.revoked_passes,'event',nightlight_private.event_result(event));
 end if;
 if (event.archived_at is not null)=(act='archive') then
  return jsonb_build_object('outcome','unchanged','revoked_passes',0,'event',nightlight_private.event_result(event)); end if;
 -- A public page still inviting families must be changed first, so archiving never hides it silently.
 if act='archive' and exists(select 1 from public.public_events where event_id=p_event and status in ('published','sold_out')) then
  raise exception 'Set the public event page to cancelled or archived first' using errcode='55000'; end if;
 before:=nightlight_private.event_facts(event);
 if act='archive' then
  update public.volunteer_passes set revoked_at=clock_timestamp() where event_id=p_event and revoked_at is null and expires_at>clock_timestamp();
  get diagnostics revoked=row_count;
 end if;
 update public.events set archived_at=case when act='archive' then clock_timestamp() end,version=version+1
 where id=p_event returning * into event;
 insert into public.event_changes(event_id,version,action,previous,current,reason,revoked_passes,request_id,actor_user_id)
 values(p_event,event.version,act,before,nightlight_private.event_facts(event),note,revoked,p_request,actor);
 return jsonb_build_object('outcome','saved','revoked_passes',revoked,'event',nightlight_private.event_result(event));
end $$;

create function public.create_event(p_organization uuid,p_name text,p_venue text,p_date date,p_capacity integer,p_request uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.create_event(p_organization,p_name,p_venue,p_date,p_capacity,p_request)$$;
create function public.update_event(p_event uuid,p_name text,p_venue text,p_date date,p_capacity integer,p_expected_version integer,p_request uuid,p_reason text default null) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.update_event(p_event,p_name,p_venue,p_date,p_capacity,p_expected_version,p_request,p_reason)$$;
create function public.set_event_archived(p_event uuid,p_archived boolean,p_request uuid,p_reason text default null) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.set_event_archived(p_event,p_archived,p_request,p_reason)$$;
revoke all on function public.create_event(uuid,text,text,date,integer,uuid),nightlight_private.create_event(uuid,text,text,date,integer,uuid),
 public.update_event(uuid,text,text,date,integer,integer,uuid,text),nightlight_private.update_event(uuid,text,text,date,integer,integer,uuid,text),
 public.set_event_archived(uuid,boolean,uuid,text),nightlight_private.set_event_archived(uuid,boolean,uuid,text) from public,anon,authenticated;
grant execute on function public.create_event(uuid,text,text,date,integer,uuid),nightlight_private.create_event(uuid,text,text,date,integer,uuid),
 public.update_event(uuid,text,text,date,integer,integer,uuid,text),nightlight_private.update_event(uuid,text,text,date,integer,integer,uuid,text),
 public.set_event_archived(uuid,boolean,uuid,text),nightlight_private.set_event_archived(uuid,boolean,uuid,text) to authenticated;

-- Organizer corrections to an attendee's name or roster ID. Every change is appended with the
-- previous and new values; the attendee row keeps its id, so tickets, reviews and attendance stay linked.
create table public.attendee_changes (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 attendee_id uuid not null references public.attendees(id),
 version integer not null check(version > 0),
 previous_name text not null,
 previous_external_id text not null,
 name text not null check(length(btrim(name)) between 1 and 120 and name = btrim(name)),
 external_id text not null check(length(btrim(external_id)) between 1 and 80 and external_id = btrim(external_id)),
 reason text check(reason is null or (length(btrim(reason)) between 1 and 300 and reason = btrim(reason))),
 request_id uuid not null,
 actor_user_id uuid not null references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(attendee_id,version), unique(event_id,request_id)
);
create index attendee_changes_actor_idx on public.attendee_changes(actor_user_id);
alter table public.attendee_changes enable row level security;
revoke all on public.attendee_changes from public,anon,authenticated;
grant select on public.attendee_changes to authenticated;
create policy organizer_attendee_changes on public.attendee_changes for select to authenticated
 using(exists(select 1 from public.events e where e.id=attendee_changes.event_id));
create function nightlight_private.keep_attendee_change() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Attendee change history is append-only';end $$;
create trigger keep_attendee_change before update or delete on public.attendee_changes for each row execute function nightlight_private.keep_attendee_change();

create function nightlight_private.edit_attendee(p_event uuid,p_attendee uuid,p_name text,p_external_id text,p_expected_version integer,p_request uuid,p_reason text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; person public.attendees; previous public.attendee_changes; current_version integer;
 new_name text:=btrim(p_name); new_id text:=btrim(p_external_id); note text:=nullif(btrim(coalesce(p_reason,'')),'');
begin
 actor:=nightlight_private.organizer(p_event);
 if new_name is null or length(new_name) not between 1 and 120 or new_id is null or length(new_id) not between 1 and 80
  or (note is not null and length(note)>300) or p_expected_version is null or p_expected_version<0 or p_request is null then
  raise exception 'Use a name of 1–120 characters, a roster ID of 1–80 characters and a note of at most 300 characters' using errcode='22023'; end if;
 -- Same lock as attendance, tickets and reviews, so a scan never sees a half-applied correction.
 select * into person from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 select * into previous from public.attendee_changes where event_id=p_event and request_id=p_request;
 if found then
  if previous.attendee_id<>p_attendee or previous.name<>new_name or previous.external_id<>new_id
   or previous.reason is distinct from note or previous.actor_user_id<>actor then
   raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','version',previous.version,'name',previous.name,'external_id',previous.external_id);
 end if;
 select coalesce(max(version),0) into current_version from public.attendee_changes where attendee_id=p_attendee;
 if current_version<>p_expected_version then
  raise exception 'This attendee was changed on another device. Review the current details and try again.' using errcode='40001'; end if;
 if person.name=new_name and person.external_id=new_id then
  return jsonb_build_object('outcome','unchanged','version',current_version,'name',person.name,'external_id',person.external_id); end if;
 if new_id<>person.external_id and exists(select 1 from public.attendees where event_id=p_event and external_id=new_id) then
  raise exception 'Another attendee already uses this roster ID' using errcode='23505'; end if;
 update public.attendees set name=new_name,external_id=new_id where id=p_attendee;
 insert into public.attendee_changes(event_id,attendee_id,version,previous_name,previous_external_id,name,external_id,reason,request_id,actor_user_id)
 values(p_event,p_attendee,current_version+1,person.name,person.external_id,new_name,new_id,note,p_request,actor);
 return jsonb_build_object('outcome','saved','version',current_version+1,'name',new_name,'external_id',new_id);
end $$;
create function public.edit_attendee(p_event uuid,p_attendee uuid,p_name text,p_external_id text,p_expected_version integer,p_request uuid,p_reason text default null) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.edit_attendee(p_event,p_attendee,p_name,p_external_id,p_expected_version,p_request,p_reason)$$;
revoke all on function nightlight_private.keep_attendee_change(),nightlight_private.edit_attendee(uuid,uuid,text,text,integer,uuid,text),public.edit_attendee(uuid,uuid,text,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function nightlight_private.edit_attendee(uuid,uuid,text,text,integer,uuid,text),public.edit_attendee(uuid,uuid,text,text,integer,uuid,text) to authenticated;

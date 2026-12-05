-- An optional contact email an organizer entered for an attendee (by hand or from a roster import).
-- It is not a verified guardian contact and records no messaging consent. Only organizers read it:
-- door, ticket, mobile-ticket and export functions build their responses from named columns and
-- never include it. Stored trimmed, lower-case and as exactly one address, so later bulk ticket
-- email can use it without re-parsing.
alter table public.attendees add column email text
 constraint attendees_email_format check(email is null or (
  length(email) between 6 and 254
  and email ~ '^[a-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&''*+/=?^_`{|}~-]+)*@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$'
  and length(split_part(email,'@',1)) <= 64));

-- Corrections now also record the email before and after. Older rows predate the column.
alter table public.attendee_changes
 add column previous_email text,
 add column email text constraint attendee_changes_email_format check(email is null or (
  length(email) between 6 and 254
  and email ~ '^[a-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&''*+/=?^_`{|}~-]+)*@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$'
  and length(split_part(email,'@',1)) <= 64));

-- Trims, lower-cases and validates one address; blank means "no email". Accepts ASCII only, so
-- lower-casing can never turn an unusual character into a different valid address.
create function nightlight_private.attendee_email(p_email text) returns text
 language plpgsql immutable set search_path='' as $$
declare value text:=btrim(coalesce(p_email,''),E' \t\r\n');
begin
 if value='' then return null; end if;
 if length(value)>254 or value !~ '^[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$'
  or length(split_part(value,'@',1))>64 then
  raise exception 'Enter one email address, or leave it blank' using errcode='22023'; end if;
 return lower(value);
end $$;

drop function public.edit_attendee(uuid,uuid,text,text,integer,uuid,text);
drop function nightlight_private.edit_attendee(uuid,uuid,text,text,integer,uuid,text);

-- p_set_email=false keeps the saved email, so an older client that sends only name and roster ID
-- never clears it. With p_set_email=true, p_email replaces it (blank or null removes it).
create function nightlight_private.edit_attendee(p_event uuid,p_attendee uuid,p_name text,p_external_id text,p_expected_version integer,p_request uuid,p_reason text,p_email text,p_set_email boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; person public.attendees; previous public.attendee_changes; current_version integer;
 new_name text:=btrim(p_name); new_id text:=btrim(p_external_id); note text:=nullif(btrim(coalesce(p_reason,'')),'');
 set_email boolean:=coalesce(p_set_email,false); new_email text;
begin
 actor:=nightlight_private.organizer(p_event);
 if new_name is null or length(new_name) not between 1 and 120 or new_id is null or length(new_id) not between 1 and 80
  or (note is not null and length(note)>300) or p_expected_version is null or p_expected_version<0 or p_request is null then
  raise exception 'Use a name of 1–120 characters, a roster ID of 1–80 characters and a note of at most 300 characters' using errcode='22023'; end if;
 if set_email then new_email:=nightlight_private.attendee_email(p_email); end if;
 -- Same lock as attendance, tickets and reviews, so a scan never sees a half-applied correction.
 select * into person from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 if not set_email then new_email:=person.email; end if;
 select * into previous from public.attendee_changes where event_id=p_event and request_id=p_request;
 if found then
  if previous.attendee_id<>p_attendee or previous.name<>new_name or previous.external_id<>new_id
   or previous.reason is distinct from note or previous.actor_user_id<>actor
   or (set_email and previous.email is distinct from new_email) then
   raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','version',previous.version,'name',previous.name,
   'external_id',previous.external_id,'email',previous.email);
 end if;
 select coalesce(max(version),0) into current_version from public.attendee_changes where attendee_id=p_attendee;
 if current_version<>p_expected_version then
  raise exception 'This attendee was changed on another device. Review the current details and try again.' using errcode='40001'; end if;
 if person.name=new_name and person.external_id=new_id and person.email is not distinct from new_email then
  return jsonb_build_object('outcome','unchanged','version',current_version,'name',person.name,
   'external_id',person.external_id,'email',person.email); end if;
 if new_id<>person.external_id and exists(select 1 from public.attendees where event_id=p_event and external_id=new_id) then
  raise exception 'Another attendee already uses this roster ID' using errcode='23505'; end if;
 update public.attendees set name=new_name,external_id=new_id,email=new_email where id=p_attendee;
 insert into public.attendee_changes(event_id,attendee_id,version,previous_name,previous_external_id,name,external_id,
  previous_email,email,reason,request_id,actor_user_id)
 values(p_event,p_attendee,current_version+1,person.name,person.external_id,new_name,new_id,
  person.email,new_email,note,p_request,actor);
 return jsonb_build_object('outcome','saved','version',current_version+1,'name',new_name,'external_id',new_id,'email',new_email);
end $$;
create function public.edit_attendee(p_event uuid,p_attendee uuid,p_name text,p_external_id text,p_expected_version integer,p_request uuid,p_reason text default null,p_email text default null,p_set_email boolean default false) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.edit_attendee(p_event,p_attendee,p_name,p_external_id,p_expected_version,p_request,p_reason,p_email,p_set_email)$$;
revoke all on function nightlight_private.attendee_email(text),
 nightlight_private.edit_attendee(uuid,uuid,text,text,integer,uuid,text,text,boolean),
 public.edit_attendee(uuid,uuid,text,text,integer,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function nightlight_private.edit_attendee(uuid,uuid,text,text,integer,uuid,text,text,boolean),
 public.edit_attendee(uuid,uuid,text,text,integer,uuid,text,text,boolean) to authenticated;

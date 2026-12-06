-- Organizers withdraw an attendee instead of deleting them. The row, its corrections, reviews,
-- tickets and history stay; the person leaves the door list, their tickets stop working and their
-- capacity slot is released. Restoring reverses this, subject to capacity. Anyone who has checked in
-- keeps their attendance record and cannot be withdrawn.
alter table public.attendees add column withdrawn_at timestamptz;

create table public.attendee_withdrawals (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 attendee_id uuid not null references public.attendees(id),
 action text not null check(action in ('withdraw','restore')),
 reason text check(reason is null or (length(btrim(reason)) between 1 and 300 and reason = btrim(reason))),
 revoked_tickets integer not null default 0 check(revoked_tickets >= 0),
 request_id uuid not null,
 actor_user_id uuid not null references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(event_id,request_id)
);
create index attendee_withdrawals_attendee_idx on public.attendee_withdrawals(attendee_id);
create index attendee_withdrawals_actor_idx on public.attendee_withdrawals(actor_user_id);
alter table public.attendee_withdrawals enable row level security;
revoke all on public.attendee_withdrawals from public,anon,authenticated;
grant select on public.attendee_withdrawals to authenticated;
create policy organizer_attendee_withdrawals on public.attendee_withdrawals for select to authenticated
 using(exists(select 1 from public.events e where e.id=attendee_withdrawals.event_id));
create function nightlight_private.keep_attendee_withdrawal() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Withdrawal history is append-only';end $$;
create trigger keep_attendee_withdrawal before update or delete on public.attendee_withdrawals for each row execute function nightlight_private.keep_attendee_withdrawal();

-- Withdrawn attendees no longer count toward capacity.
create or replace function public.enforce_event_capacity() returns trigger
 language plpgsql security invoker set search_path = '' as $$
declare allowed integer;
begin
 select capacity into allowed from public.events where id = new.event_id for update;
 if allowed is null then raise exception 'Event unavailable' using errcode = '42501'; end if;
 if (select count(*) from public.attendees where event_id = new.event_id and withdrawn_at is null) >= allowed then
  raise exception 'Event is at capacity' using errcode = '23514';
 end if;
 return new;
end;
$$;
revoke all on function public.enforce_event_capacity() from public, anon, authenticated;

-- Backstops for every writer, including ones added later: no check-in, attendance adjustment or new
-- ticket for a withdrawn attendee. Each writer already holds the attendee row lock, so these reads
-- cannot race a withdrawal. Checkout needs no guard: only people never checked in can be withdrawn.
create function nightlight_private.refuse_withdrawn() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.attendees where id=new.attendee_id and withdrawn_at is not null) then
  raise exception 'This attendee was withdrawn by the organizer' using errcode='P0003'; end if;
 return new;
end $$;
revoke all on function nightlight_private.refuse_withdrawn(),nightlight_private.keep_attendee_withdrawal() from public,anon,authenticated;
create trigger refuse_withdrawn before insert on public.attendance_log for each row when (new.action='check_in') execute function nightlight_private.refuse_withdrawn();
create trigger refuse_withdrawn before insert on public.attendance_adjustments for each row execute function nightlight_private.refuse_withdrawn();
create trigger refuse_withdrawn before insert on public.tickets for each row execute function nightlight_private.refuse_withdrawn();

create function nightlight_private.set_attendee_withdrawn(p_event uuid,p_attendee uuid,p_withdrawn boolean,p_request uuid,p_reason text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; person public.attendees; previous public.attendee_withdrawals; allowed integer; revoked integer:=0;
 act text:=case when p_withdrawn then 'withdraw' when not p_withdrawn then 'restore' end;
 note text:=nullif(btrim(coalesce(p_reason,'')),'');
begin
 actor:=nightlight_private.organizer(p_event);
 if act is null or p_request is null or (note is not null and length(note)>300) then
  raise exception 'Invalid withdrawal request' using errcode='22023'; end if;
 -- Restoring may consume a capacity slot. Lock the event first, in the same order as attendee inserts.
 if act='restore' then
  select capacity into allowed from public.events where id=p_event for update;
 end if;
 select * into person from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 select * into previous from public.attendee_withdrawals where event_id=p_event and request_id=p_request;
 if found then
  if previous.attendee_id<>p_attendee or previous.action<>act or previous.reason is distinct from note
   or previous.actor_user_id<>actor then raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','withdrawn',act='withdraw','revoked_tickets',previous.revoked_tickets);
 end if;
 if (person.withdrawn_at is not null)=(act='withdraw') then
  return jsonb_build_object('outcome','unchanged','withdrawn',person.withdrawn_at is not null,'revoked_tickets',0); end if;
 if act='withdraw' then
  if nightlight_private.attendance_state(p_attendee)->>'checked_in_at' is not null then
   raise exception 'Attendees who have checked in keep their attendance record and cannot be withdrawn' using errcode='55000'; end if;
  update public.tickets set revoked_at=clock_timestamp() where attendee_id=p_attendee and revoked_at is null;
  get diagnostics revoked=row_count;
  update public.attendees set withdrawn_at=clock_timestamp() where id=p_attendee;
 else
  if (select count(*) from public.attendees where event_id=p_event and withdrawn_at is null)>=allowed then
   raise exception 'Event is at capacity' using errcode='23514'; end if;
  update public.attendees set withdrawn_at=null where id=p_attendee;
 end if;
 insert into public.attendee_withdrawals(event_id,attendee_id,action,reason,revoked_tickets,request_id,actor_user_id)
 values(p_event,p_attendee,act,note,revoked,p_request,actor);
 return jsonb_build_object('outcome','saved','withdrawn',act='withdraw','revoked_tickets',revoked);
end $$;
create function public.set_attendee_withdrawn(p_event uuid,p_attendee uuid,p_withdrawn boolean,p_request uuid,p_reason text default null) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.set_attendee_withdrawn(p_event,p_attendee,p_withdrawn,p_request,p_reason)$$;
revoke all on function public.set_attendee_withdrawn(uuid,uuid,boolean,uuid,text),nightlight_private.set_attendee_withdrawn(uuid,uuid,boolean,uuid,text) from public,anon,authenticated;
grant execute on function public.set_attendee_withdrawn(uuid,uuid,boolean,uuid,text),nightlight_private.set_attendee_withdrawn(uuid,uuid,boolean,uuid,text) to authenticated;

-- Door staff see only attendees who are still expected.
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
 from public.attendees a cross join lateral (select (j->>'version')::integer version,j->>'status' status,(j->>'checked_in_at')::timestamptz checked_in_at,(j->>'checked_out_at')::timestamptz checked_out_at from (select nightlight_private.attendance_state(a.id) j) x) s
 where a.event_id=e.id and a.withdrawn_at is null),'[]'::jsonb),'as_of',clock_timestamp()) into result from public.events e where e.id=p_event;
 return result;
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
 if person.withdrawn_at is not null then
 skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','withdrawn'));
 elsif nightlight_private.attendance_state(person.id)->>'status'='departed' then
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

-- Withdrawn attendees never checked in, so the attendance export leaves them out.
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
 order by a.name,a.id) from public.attendees a where a.event_id=e.id and a.withdrawn_at is null),'[]'::jsonb)) into result from public.events e where e.id=p_event;
 return result;
end $$;

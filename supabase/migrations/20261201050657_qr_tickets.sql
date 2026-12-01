create table public.tickets (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 attendee_id uuid not null references public.attendees(id),
 token_hash bytea not null unique,
 issued_by uuid not null references auth.users(id),
 issued_at timestamptz not null default now(),
 revoked_at timestamptz
);
create unique index tickets_one_active on public.tickets(attendee_id) where revoked_at is null;
create index tickets_event_idx on public.tickets(event_id);
create index tickets_issuer_idx on public.tickets(issued_by);
alter table public.tickets enable row level security;
revoke all on public.tickets from public,anon,authenticated;
grant select(id,event_id,attendee_id,issued_at,revoked_at) on public.tickets to authenticated;
create policy organizer_tickets on public.tickets for select to authenticated
 using(exists(select 1 from public.events e where e.id=tickets.event_id));
alter table public.attendance_log add column ticket_id uuid references public.tickets(id);
create index attendance_log_ticket_idx on public.attendance_log(ticket_id);

create function nightlight_private.issue_ticket(p_event uuid,p_attendee uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; token text; ticket uuid;
begin
 actor:=nightlight_private.organizer(p_event);
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 if exists(select 1 from public.attendance_log where attendee_id=p_attendee and action='check_out') then
  raise exception 'Attendee has departed; re-entry is disabled' using errcode='22023'; end if;
 update public.tickets set revoked_at=clock_timestamp() where attendee_id=p_attendee and revoked_at is null;
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 insert into public.tickets(event_id,attendee_id,token_hash,issued_by) values(p_event,p_attendee,sha256(convert_to(token,'UTF8')),actor) returning id into ticket;
 return jsonb_build_object('id',ticket,'credential','nightlight:v1:'||token);
end $$;
create function nightlight_private.revoke_ticket(p_event uuid,p_attendee uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 perform nightlight_private.organizer(p_event);
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 update public.tickets set revoked_at=clock_timestamp() where attendee_id=p_attendee and revoked_at is null;
end $$;
create function nightlight_private.resolve_ticket(p_event uuid,p_credential text,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare person uuid; result jsonb;
begin
 perform nightlight_private.door_actor(p_event,p_token);
 if p_credential is null or p_credential !~ '^nightlight:v1:[a-f0-9]{64}$' then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select attendee_id into person from public.tickets where event_id=p_event and revoked_at is null and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if person is null then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select jsonb_build_object('id',a.id,'name',a.name,'external_id',a.external_id,'version',s.version,
 'status',case s.version when 0 then 'not_arrived' when 1 then 'inside' else 'departed' end,
 'checked_in_at',s.checked_in_at,'checked_out_at',s.checked_out_at) into result
 from public.attendees a cross join lateral(select count(*)::integer version,
 min(recorded_at) filter(where action='check_in') checked_in_at,min(recorded_at) filter(where action='check_out') checked_out_at
 from public.attendance_log where attendee_id=a.id) s where a.id=person;
 return result;
end $$;
create function nightlight_private.record_ticket_attendance(p_event uuid,p_credential text,p_action text,p_expected_version integer,p_request uuid,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare person uuid; ticket uuid; result jsonb; prior_ticket uuid;
begin
 perform nightlight_private.door_actor(p_event,p_token);
 if p_credential is null or p_credential !~ '^nightlight:v1:[a-f0-9]{64}$' then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select attendee_id into person from public.tickets where event_id=p_event and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if person is null then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 -- Issue, revoke and attendance all lock the attendee first to avoid races/deadlocks.
 perform 1 from public.attendees where id=person and event_id=p_event for update;
 select id into ticket from public.tickets where event_id=p_event and attendee_id=person and revoked_at is null and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if ticket is null then raise exception 'Ticket unavailable' using errcode='22023'; end if;
 select ticket_id into prior_ticket from public.attendance_log where event_id=p_event and request_id=p_request;
 if found and prior_ticket is distinct from ticket then raise exception 'Request ID already used' using errcode='22023'; end if;
 result:=nightlight_private.record_attendance(p_event,person,p_action,p_expected_version,p_request,p_token);
 if result->>'outcome'='saved' then update public.attendance_log set ticket_id=ticket where event_id=p_event and request_id=p_request; end if;
 return result;
end $$;
create function public.issue_ticket(p_event uuid,p_attendee uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.issue_ticket(p_event,p_attendee)$$;
create function public.revoke_ticket(p_event uuid,p_attendee uuid) returns void language sql security invoker set search_path='' as $$select nightlight_private.revoke_ticket(p_event,p_attendee)$$;
create function public.resolve_ticket(p_event uuid,p_credential text,p_token text default null) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.resolve_ticket(p_event,p_credential,p_token)$$;
create function public.record_ticket_attendance(p_event uuid,p_credential text,p_action text,p_expected_version integer,p_request uuid,p_token text default null) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.record_ticket_attendance(p_event,p_credential,p_action,p_expected_version,p_request,p_token)$$;
revoke all on function nightlight_private.issue_ticket(uuid,uuid),nightlight_private.revoke_ticket(uuid,uuid),nightlight_private.resolve_ticket(uuid,text,text),nightlight_private.record_ticket_attendance(uuid,text,text,integer,uuid,text),public.issue_ticket(uuid,uuid),public.revoke_ticket(uuid,uuid),public.resolve_ticket(uuid,text,text),public.record_ticket_attendance(uuid,text,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function nightlight_private.issue_ticket(uuid,uuid),nightlight_private.revoke_ticket(uuid,uuid),public.issue_ticket(uuid,uuid),public.revoke_ticket(uuid,uuid) to authenticated;
grant execute on function nightlight_private.resolve_ticket(uuid,text,text),nightlight_private.record_ticket_attendance(uuid,text,text,integer,uuid,text),public.resolve_ticket(uuid,text,text),public.record_ticket_attendance(uuid,text,text,integer,uuid,text) to anon,authenticated;

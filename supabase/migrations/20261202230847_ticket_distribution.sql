-- Credentials remain hash-only. Batch creation never replaces an active ticket.
create function nightlight_private.issue_ticket_batch(p_event uuid,p_attendees uuid[]) returns jsonb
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
 if exists(select 1 from public.attendance_log where attendee_id=person.id and action='check_out') then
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
create function public.issue_ticket_batch(p_event uuid,p_attendees uuid[]) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.issue_ticket_batch(p_event,p_attendees)$$;
revoke all on function nightlight_private.issue_ticket_batch(uuid,uuid[]),public.issue_ticket_batch(uuid,uuid[]) from public,anon,authenticated;
grant execute on function nightlight_private.issue_ticket_batch(uuid,uuid[]),public.issue_ticket_batch(uuid,uuid[]) to authenticated;

-- Possession of the opaque credential reveals only the ticket card, never roster/history/contacts.
create function nightlight_private.mobile_ticket(p_credential text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if p_credential is null or p_credential !~ '^nightlight:v1:[a-f0-9]{64}$' then raise exception 'Ticket unavailable' using errcode='22023';end if;
 select jsonb_build_object('name',a.name,'external_id',a.external_id,'event_name',e.name,'event_date',e.event_date,'venue',e.venue)
 into result from public.tickets t join public.attendees a on a.id=t.attendee_id join public.events e on e.id=t.event_id
 where t.token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8')) and t.revoked_at is null;
 if result is null then raise exception 'Ticket unavailable' using errcode='22023';end if;
 return result;
end $$;
create function public.mobile_ticket(p_credential text) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.mobile_ticket(p_credential)$$;
revoke all on function nightlight_private.mobile_ticket(text),public.mobile_ticket(text) from public,anon,authenticated;
grant execute on function nightlight_private.mobile_ticket(text),public.mobile_ticket(text) to anon,authenticated;

create table public.ticket_emails (
 id uuid primary key,
 event_id uuid not null references public.events(id),
 attendee_id uuid not null references public.attendees(id),
 ticket_id uuid not null references public.tickets(id),
 requested_by uuid not null references auth.users(id),
 recipient text not null,
 event_name text not null,
 attendee_name text not null,
 payload_hash bytea not null,
 created_at timestamptz not null default clock_timestamp(),
 accepted_at timestamptz,
 provider_id text
);
create index ticket_emails_event_idx on public.ticket_emails(event_id,created_at);
create index ticket_emails_attendee_idx on public.ticket_emails(attendee_id,created_at);
create index ticket_emails_ticket_idx on public.ticket_emails(ticket_id);
create index ticket_emails_actor_idx on public.ticket_emails(requested_by);
alter table public.ticket_emails enable row level security;
revoke all on public.ticket_emails from public,anon,authenticated;
grant select(id,event_id,attendee_id,recipient,created_at,accepted_at) on public.ticket_emails to authenticated;
create policy organizer_ticket_emails on public.ticket_emails for select to authenticated using(exists(select 1 from public.events e where e.id=ticket_emails.event_id));

-- Only the server can reserve/acknowledge email; it supplies an Auth-verified user ID.
create function nightlight_private.prepare_ticket_email(p_actor uuid,p_event uuid,p_attendee uuid,p_credential text,p_recipient text,p_request uuid,p_sender text,p_origin text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare ticket uuid; entry public.ticket_emails; fingerprint bytea;
begin
 perform 1 from public.memberships m join public.events e on e.organization_id=m.organization_id
 where e.id=p_event and m.user_id=p_actor and m.active and m.role='organizer' for share of m;
 if not found then raise exception 'Access unavailable' using errcode='42501';end if;
 if p_request is null or p_credential is null or p_credential !~ '^nightlight:v1:[a-f0-9]{64}$'
 or p_recipient is null or length(p_recipient)>254 or p_recipient !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
 or p_sender is null or p_origin is null then raise exception 'Invalid email request' using errcode='22023';end if;
 -- Serialize event-level limits and simultaneous same-request retries.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ticket-email:'||p_event::text,0));
 select id into ticket from public.tickets where event_id=p_event and attendee_id=p_attendee and revoked_at is null
 and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if ticket is null then raise exception 'Ticket unavailable' using errcode='22023';end if;
 fingerprint:=sha256(convert_to(jsonb_build_array(p_actor,p_event,p_attendee,p_credential,p_recipient,p_sender,p_origin)::text,'UTF8'));
 select * into entry from public.ticket_emails where id=p_request;
 if found then
 if entry.payload_hash<>fingerprint then raise exception 'Request already used' using errcode='22023';end if;
 if entry.accepted_at is null and entry.created_at<clock_timestamp()-interval '23 hours' then raise exception 'Retry window expired; review delivery before a new send' using errcode='22023';end if;
 else
 if (select count(*) from public.ticket_emails where event_id=p_event and created_at>clock_timestamp()-interval '1 hour')>=500
 or (select count(*) from public.ticket_emails where attendee_id=p_attendee and created_at>clock_timestamp()-interval '1 hour')>=3 then
 raise exception 'Email limit reached; retry later' using errcode='54000';end if;
 insert into public.ticket_emails(id,event_id,attendee_id,ticket_id,requested_by,recipient,event_name,attendee_name,payload_hash)
 select p_request,p_event,p_attendee,ticket,p_actor,p_recipient,e.name,a.name,fingerprint
 from public.events e join public.attendees a on a.event_id=e.id where e.id=p_event and a.id=p_attendee returning * into entry;
 end if;
 return jsonb_build_object('id',entry.id,'recipient',entry.recipient,'event_name',entry.event_name,'attendee_name',entry.attendee_name,'accepted',entry.accepted_at is not null);
end $$;
create function public.prepare_ticket_email(p_actor uuid,p_event uuid,p_attendee uuid,p_credential text,p_recipient text,p_request uuid,p_sender text,p_origin text) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.prepare_ticket_email(p_actor,p_event,p_attendee,p_credential,p_recipient,p_request,p_sender,p_origin)$$;
create function nightlight_private.accept_ticket_email(p_request uuid,p_provider text) returns void
 language sql security definer set search_path='' as $$update public.ticket_emails set accepted_at=coalesce(accepted_at,clock_timestamp()),provider_id=coalesce(provider_id,p_provider) where id=p_request$$;
create function public.accept_ticket_email(p_request uuid,p_provider text) returns void language sql security invoker set search_path='' as $$select nightlight_private.accept_ticket_email(p_request,p_provider)$$;
grant usage on schema nightlight_private to service_role;
revoke all on function nightlight_private.prepare_ticket_email(uuid,uuid,uuid,text,text,uuid,text,text),public.prepare_ticket_email(uuid,uuid,uuid,text,text,uuid,text,text),public.accept_ticket_email(uuid,text),nightlight_private.accept_ticket_email(uuid,text) from public,anon,authenticated;
grant execute on function nightlight_private.prepare_ticket_email(uuid,uuid,uuid,text,text,uuid,text,text),public.prepare_ticket_email(uuid,uuid,uuid,text,text,uuid,text,text),public.accept_ticket_email(uuid,text),nightlight_private.accept_ticket_email(uuid,text) to service_role;

-- Recoverable tickets and one ticket delivery pipeline (December 6, 2026 owner decision).
--
-- New tickets get a credential the server derives: 'nightlight:v1:' || hex(HMAC-SHA256(secret,
-- ticket id || ':' || key version)). The database never receives that credential or the secret: the
-- server passes the ticket id it chose and sha256 of the hex part, exactly what token_hash already
-- stores, so resolve_ticket, mobile_ticket and attendance lookups are unchanged. key_version records
-- which server secret derived the ticket; null marks a ticket issued before this change, which keeps
-- working but cannot be re-derived (and so cannot be emailed until it is replaced).
--
-- The older issue_ticket and issue_ticket_batch functions stay for already-deployed clients and keep
-- issuing non-recoverable (key_version null) tickets.

alter table public.tickets add column key_version integer check (key_version between 1 and 32767);
grant select(key_version) on public.tickets to authenticated;

-- Membership check for server-only functions, which receive an Auth-verified user ID.
create function nightlight_private.service_organizer(p_actor uuid,p_event uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.memberships m join public.events e on e.organization_id=m.organization_id
 where e.id=p_event and m.user_id=p_actor and m.active and m.role='organizer' for share of m;
 if p_actor is null or not found then raise exception 'Access unavailable' using errcode='42501'; end if;
end $$;

create function nightlight_private.valid_ticket_material(p_ticket uuid,p_hash text,p_key_version integer) returns void
 language plpgsql immutable set search_path='' as $$
begin
 if p_ticket is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_key_version is null or p_key_version not between 1 and 32767 then
  raise exception 'Invalid ticket material' using errcode='22023'; end if;
end $$;

-- Single issue or explicit replacement. A repeated ticket id returns the same ticket (the server
-- re-derives the same credential), so a lost response is retried rather than replaced.
create function nightlight_private.issue_recoverable_ticket(p_actor uuid,p_event uuid,p_attendee uuid,p_ticket uuid,p_hash text,p_key_version integer,p_replace boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare prior public.tickets;
begin
 perform nightlight_private.service_organizer(p_actor,p_event);
 perform nightlight_private.valid_ticket_material(p_ticket,p_hash,p_key_version);
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501'; end if;
 select * into prior from public.tickets where id=p_ticket;
 if found then
  if prior.attendee_id=p_attendee and prior.event_id=p_event and prior.revoked_at is null and prior.key_version=p_key_version then
   return jsonb_build_object('outcome','replayed','id',prior.id,'key_version',prior.key_version,'hash',encode(prior.token_hash,'hex')); end if;
  raise exception 'Request already used' using errcode='22023';
 end if;
 if nightlight_private.attendance_state(p_attendee)->>'status'='departed' then
  raise exception 'Attendee has departed; re-entry is disabled' using errcode='22023'; end if;
 if exists(select 1 from public.tickets where attendee_id=p_attendee and revoked_at is null) and not coalesce(p_replace,false) then
  raise exception 'An active ticket exists; replace it explicitly' using errcode='55000'; end if;
 update public.tickets set revoked_at=clock_timestamp() where attendee_id=p_attendee and revoked_at is null;
 insert into public.tickets(id,event_id,attendee_id,token_hash,issued_by,key_version)
 values(p_ticket,p_event,p_attendee,decode(p_hash,'hex'),p_actor,p_key_version);
 return jsonb_build_object('outcome','issued','id',p_ticket,'key_version',p_key_version,'hash',p_hash);
end $$;

-- Missing-ticket batch. Never replaces an active ticket; a repeated ticket id for an attendee whose
-- active ticket it already is counts as issued, so a lost batch response can be retried in full.
create function nightlight_private.issue_recoverable_ticket_batch(p_actor uuid,p_event uuid,p_items jsonb,p_key_version integer) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare person public.attendees; item jsonb; prior public.tickets; issued jsonb:='[]'; skipped jsonb:='[]'; n integer;
begin
 perform nightlight_private.service_organizer(p_actor,p_event);
 if jsonb_typeof(p_items)<>'array' then raise exception 'Choose 1–200 distinct attendees' using errcode='22023'; end if;
 n:=jsonb_array_length(p_items);
 if n<1 or n>200
 or (select count(distinct x->>'attendee') from jsonb_array_elements(p_items) x)<>n
 or (select count(distinct x->>'ticket') from jsonb_array_elements(p_items) x)<>n
 or exists(select 1 from jsonb_array_elements(p_items) x where x->>'attendee' is null or x->>'attendee' !~* '^[0-9a-f-]{36}$' or x->>'ticket' is null or x->>'ticket' !~* '^[0-9a-f-]{36}$') then
  raise exception 'Choose 1–200 distinct attendees' using errcode='22023'; end if;
 if (select count(*) from public.attendees where event_id=p_event and id in (select (x->>'attendee')::uuid from jsonb_array_elements(p_items) x))<>n then
  raise exception 'Attendee unavailable' using errcode='42501'; end if;
 for person in select * from public.attendees where event_id=p_event and id in (select (x->>'attendee')::uuid from jsonb_array_elements(p_items) x) order by id for update loop
  select x into item from jsonb_array_elements(p_items) x where (x->>'attendee')::uuid=person.id;
  perform nightlight_private.valid_ticket_material((item->>'ticket')::uuid,item->>'hash',p_key_version);
  select * into prior from public.tickets where id=(item->>'ticket')::uuid;
  if found then
   if prior.attendee_id<>person.id or prior.revoked_at is not null or prior.key_version is distinct from p_key_version then
    raise exception 'Request already used' using errcode='22023'; end if;
   issued:=issued||jsonb_build_array(jsonb_build_object('id',person.id,'name',person.name,'external_id',person.external_id,'ticket',prior.id,'key_version',prior.key_version,'hash',encode(prior.token_hash,'hex')));
  elsif person.withdrawn_at is not null then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','withdrawn'));
  elsif nightlight_private.attendance_state(person.id)->>'status'='departed' then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','departed'));
  elsif exists(select 1 from public.tickets where attendee_id=person.id and revoked_at is null) then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','active_ticket'));
  else
   insert into public.tickets(id,event_id,attendee_id,token_hash,issued_by,key_version)
   values((item->>'ticket')::uuid,p_event,person.id,decode(item->>'hash','hex'),p_actor,p_key_version);
   issued:=issued||jsonb_build_array(jsonb_build_object('id',person.id,'name',person.name,'external_id',person.external_id,'ticket',(item->>'ticket')::uuid,'key_version',p_key_version,'hash',item->>'hash'));
  end if;
 end loop;
 return jsonb_build_object('issued',issued,'skipped',skipped);
end $$;

-- One row per "deliver this attendee's ticket to this recipient". The row is written before the
-- provider is called and its id is the provider idempotency key. Recipient, ticket, source, request
-- key and the names, date and venue shown in the email are fixed when it is queued, so every retry
-- sends an identical message. 'accepted' means the provider accepted it; inbox delivery is unknown.
create table public.ticket_deliveries (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 attendee_id uuid not null references public.attendees(id),
 ticket_id uuid not null references public.tickets(id),
 source text not null check (source in ('organizer_single','organizer_bulk','checkout')),
 -- How the ticket is delivered. Only email exists; later channels (for example a wallet pass link)
 -- add values here and reuse the same queue/send/idempotency rules.
 channel text not null default 'email' check (channel in ('email')),
 idempotency_key text not null check (length(idempotency_key) between 1 and 200),
 requested_by uuid references auth.users(id),
 recipient text not null,
 attendee_name text not null,
 event_name text not null,
 event_date date not null,
 venue text not null,
 sender text not null,
 origin text not null,
 status text not null default 'queued' check (status in ('queued','sending','accepted','failed','uncertain')),
 attempts integer not null default 0,
 last_attempt_at timestamptz,
 uncertain_since timestamptz,
 last_error text check (last_error ~ '^[a-z0-9_]{1,40}$'),
 provider_id text,
 created_at timestamptz not null default clock_timestamp(),
 accepted_at timestamptz,
 unique (source,idempotency_key,attendee_id)
);
create index ticket_deliveries_event_idx on public.ticket_deliveries(event_id,created_at);
create index ticket_deliveries_attendee_idx on public.ticket_deliveries(attendee_id,created_at);
create index ticket_deliveries_ticket_idx on public.ticket_deliveries(ticket_id);
create index ticket_deliveries_actor_idx on public.ticket_deliveries(requested_by);
alter table public.ticket_deliveries enable row level security;
revoke all on public.ticket_deliveries from public,anon,authenticated;
grant select(id,event_id,attendee_id,ticket_id,source,channel,recipient,status,attempts,last_attempt_at,last_error,created_at,accepted_at) on public.ticket_deliveries to authenticated;
create policy organizer_ticket_deliveries on public.ticket_deliveries for select to authenticated
 using(exists(select 1 from public.events e where e.id=ticket_deliveries.event_id));
create trigger refuse_archived before insert on public.ticket_deliveries for each row execute function nightlight_private.refuse_archived();
create trigger refuse_withdrawn before insert on public.ticket_deliveries for each row execute function nightlight_private.refuse_withdrawn();

-- The 1,000 per organization per 24 hours limit now counts both the older receipts and deliveries.
create function nightlight_private.organization_emails(p_event uuid) returns integer
 language sql stable security definer set search_path='' as $$
 select ((select count(*) from public.ticket_emails t join public.events e on e.id=t.event_id
   where e.organization_id=(select organization_id from public.events where id=p_event) and t.created_at>clock_timestamp()-interval '24 hours')
 +(select count(*) from public.ticket_deliveries t join public.events e on e.id=t.event_id
   where e.organization_id=(select organization_id from public.events where id=p_event) and t.created_at>clock_timestamp()-interval '24 hours'))::integer
$$;
create or replace function nightlight_private.limit_organization_email() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if nightlight_private.organization_emails(new.event_id)>=1000 then
  raise exception 'Email limit reached; retry later' using errcode='54000'; end if;
 return new;
end $$;
create trigger limit_organization_email before insert on public.ticket_deliveries for each row execute function nightlight_private.limit_organization_email();

-- A 'sending' row whose attempt has not finished within two minutes may or may not have reached the
-- provider (the server stopped mid-request), so it is shown and handled as uncertain.
create function nightlight_private.delivery_status(d public.ticket_deliveries) returns text
 language sql stable set search_path='' as $$
 select case when d.status='sending' and d.last_attempt_at<clock_timestamp()-interval '2 minutes' then 'uncertain' else d.status end
$$;
-- Resend keeps idempotency keys for 24 hours. A delivery that may have been sent can only be retried
-- with the same key inside that window (23 hours, leaving margin); after that it needs review.
create function nightlight_private.delivery_expired(d public.ticket_deliveries) returns boolean
 language sql stable set search_path='' as $$
 select coalesce(d.uncertain_since,case when nightlight_private.delivery_status(d)='uncertain' then d.last_attempt_at end)<clock_timestamp()-interval '23 hours'
$$;

create function nightlight_private.delivery_json(d public.ticket_deliveries) returns jsonb
 language sql stable set search_path='' as $$
 select jsonb_build_object('id',d.id,'ticket_id',d.ticket_id,'source',d.source,'recipient',d.recipient,
 'status',nightlight_private.delivery_status(d),'expired',coalesce(nightlight_private.delivery_expired(d),false),
 'attempts',d.attempts,'last_error',d.last_error,'created_at',d.created_at,'accepted_at',d.accepted_at)
$$;

-- Records deliveries before anything is sent. Each item is decided under its attendee row lock, so
-- the outcome reflects the roster at that moment, whatever the organizer previewed:
--  existing   the same request was already recorded (a retry); its delivery is returned
--  queued     a delivery was recorded, issuing a recoverable ticket first if there was none
--  skipped    with reason: withdrawn, departed, legacy_ticket, ticket_changed, unfinished,
--             already_emailed, unconfirmed, attendee_limit or organization_limit
-- Source 'checkout' is reserved for the future payment webhook and refused until orders exist.
create function nightlight_private.queue_ticket_deliveries(p_actor uuid,p_event uuid,p_source text,p_items jsonb,p_resend boolean,p_key_version integer,p_sender text,p_origin text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare ev public.events; person public.attendees; item jsonb; t public.tickets; d public.ticket_deliveries;
 results jsonb:='[]'; n integer; recipient text; reason text; issued boolean;
begin
 if p_source='checkout' then raise exception 'Checkout delivery is not available' using errcode='0A000'; end if;
 if p_source is null or p_source not in ('organizer_single','organizer_bulk') then raise exception 'Invalid source' using errcode='22023'; end if;
 perform nightlight_private.service_organizer(p_actor,p_event);
 select * into ev from public.events where id=p_event;
 if ev.archived_at is not null then raise exception 'This event is archived' using errcode='P0004'; end if;
 if p_sender is null or length(p_sender)>320 or p_sender ~ '[\r\n]' or p_origin is null or p_origin !~ '^https?://[^/\s]+$' then
  raise exception 'Invalid email settings' using errcode='22023'; end if;
 if jsonb_typeof(p_items)<>'array' then raise exception 'Invalid request' using errcode='22023'; end if;
 n:=jsonb_array_length(p_items);
 if n<1 or n>50 or (select count(distinct x->>'attendee') from jsonb_array_elements(p_items) x)<>n
 or exists(select 1 from jsonb_array_elements(p_items) x where x->>'attendee' is null or x->>'attendee' !~* '^[0-9a-f-]{36}$'
   or x->>'key' is null or length(x->>'key') not between 1 and 200
   or (x->>'ticket' is not null and x->>'ticket' !~* '^[0-9a-f-]{36}$')
   or x->>'new_ticket' is null or x->>'new_ticket' !~* '^[0-9a-f-]{36}$'
   or x->>'recipient' is null or length(x->>'recipient')>254
   or x->>'recipient' !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') then
  raise exception 'Invalid request' using errcode='22023'; end if;
 if (select count(*) from public.attendees where event_id=p_event and id in (select (x->>'attendee')::uuid from jsonb_array_elements(p_items) x))<>n then
  raise exception 'Attendee unavailable' using errcode='42501'; end if;
 for person in select * from public.attendees where event_id=p_event and id in (select (x->>'attendee')::uuid from jsonb_array_elements(p_items) x) order by id for update loop
  select x into item from jsonb_array_elements(p_items) x where (x->>'attendee')::uuid=person.id;
  recipient:=item->>'recipient'; reason:=null; issued:=false;
  select * into d from public.ticket_deliveries where source=p_source and idempotency_key=item->>'key' and attendee_id=person.id;
  if found then
   if d.event_id<>p_event or d.recipient<>recipient then raise exception 'Request already used' using errcode='22023'; end if;
   results:=results||jsonb_build_array(jsonb_build_object('attendee',person.id,'outcome','existing','delivery',nightlight_private.delivery_json(d)));
   continue;
  end if;
  select * into t from public.tickets where attendee_id=person.id and revoked_at is null;
  if person.withdrawn_at is not null then reason:='withdrawn';
  elsif nightlight_private.attendance_state(person.id)->>'status'='departed' then reason:='departed';
  elsif item->>'ticket' is not null and (t.id is null or t.id<>(item->>'ticket')::uuid) then reason:='ticket_changed';
  elsif t.id is not null and t.key_version is null then reason:='legacy_ticket';
  elsif t.id is not null and exists(select 1 from public.ticket_deliveries x where x.ticket_id=t.id
    and (x.status in ('queued','sending') or (x.status='uncertain' and not coalesce(nightlight_private.delivery_expired(x),false)))) then reason:='unfinished';
  elsif t.id is not null and not coalesce(p_resend,false) and exists(select 1 from public.ticket_deliveries x where x.ticket_id=t.id and x.status='accepted') then reason:='already_emailed';
  elsif t.id is not null and not coalesce(p_resend,false) and exists(select 1 from public.ticket_deliveries x where x.ticket_id=t.id and x.status='uncertain') then reason:='unconfirmed';
  elsif (select count(*) from public.ticket_deliveries where attendee_id=person.id and created_at>clock_timestamp()-interval '1 hour')
   +(select count(*) from public.ticket_emails where attendee_id=person.id and created_at>clock_timestamp()-interval '1 hour')>=3 then reason:='attendee_limit';
  elsif nightlight_private.organization_emails(p_event)>=1000 then reason:='organization_limit';
  end if;
  if reason is not null then
   results:=results||jsonb_build_array(jsonb_build_object('attendee',person.id,'outcome','skipped','reason',reason));
   continue;
  end if;
  if t.id is null then
   perform nightlight_private.valid_ticket_material((item->>'new_ticket')::uuid,item->>'new_hash',p_key_version);
   insert into public.tickets(id,event_id,attendee_id,token_hash,issued_by,key_version)
   values((item->>'new_ticket')::uuid,p_event,person.id,decode(item->>'new_hash','hex'),p_actor,p_key_version) returning * into t;
   issued:=true;
  end if;
  insert into public.ticket_deliveries(event_id,attendee_id,ticket_id,source,idempotency_key,requested_by,recipient,attendee_name,event_name,event_date,venue,sender,origin)
  values(p_event,person.id,t.id,p_source,item->>'key',p_actor,recipient,person.name,ev.name,ev.event_date,ev.venue,p_sender,p_origin) returning * into d;
  results:=results||jsonb_build_array(jsonb_build_object('attendee',person.id,'outcome','queued','issued',issued,'delivery',nightlight_private.delivery_json(d)));
 end loop;
 return jsonb_build_object('results',results);
end $$;

-- Starts one provider attempt. Returns what the server needs to rebuild the identical message, or:
--  accepted     already accepted; nothing is sent again
--  in_progress  another attempt started under two minutes ago
--  refused      with reason (archived, withdrawn, departed, ticket_revoked, retry_window_expired);
--               a delivery that was never possibly sent is marked failed with that reason
create function nightlight_private.begin_ticket_delivery(p_actor uuid,p_delivery uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare d public.ticket_deliveries; t public.tickets; reason text;
begin
 select * into d from public.ticket_deliveries where id=p_delivery for update;
 if not found then raise exception 'Delivery unavailable' using errcode='42501'; end if;
 -- Checkout deliveries will be authorized by their paid order instead of an organizer.
 perform nightlight_private.service_organizer(p_actor,d.event_id);
 if d.status='accepted' then return jsonb_build_object('outcome','accepted','delivery',nightlight_private.delivery_json(d)); end if;
 if d.status='sending' and d.last_attempt_at>=clock_timestamp()-interval '2 minutes' then
  return jsonb_build_object('outcome','in_progress','delivery',nightlight_private.delivery_json(d)); end if;
 if d.status='sending' then
  update public.ticket_deliveries set status='uncertain',uncertain_since=coalesce(uncertain_since,last_attempt_at),last_error='interrupted'
  where id=d.id returning * into d; end if;
 select * into t from public.tickets where id=d.ticket_id;
 if exists(select 1 from public.events where id=d.event_id and archived_at is not null) then reason:='archived';
 elsif exists(select 1 from public.attendees where id=d.attendee_id and withdrawn_at is not null) then reason:='withdrawn';
 elsif t.revoked_at is not null then reason:='ticket_revoked';
 elsif nightlight_private.attendance_state(d.attendee_id)->>'status'='departed' then reason:='departed';
 elsif d.uncertain_since<clock_timestamp()-interval '23 hours' then reason:='retry_window_expired';
 end if;
 if reason is not null then
  if d.status='queued' or d.status='failed' then
   update public.ticket_deliveries set status='failed',last_error=reason where id=d.id returning * into d; end if;
  return jsonb_build_object('outcome','refused','reason',reason,'delivery',nightlight_private.delivery_json(d));
 end if;
 update public.ticket_deliveries set status='sending',attempts=attempts+1,last_attempt_at=clock_timestamp() where id=d.id returning * into d;
 return jsonb_build_object('outcome','send','attempt',d.attempts,'id',d.id,'event_id',d.event_id,'attendee_id',d.attendee_id,
 'ticket_id',d.ticket_id,'key_version',t.key_version,'token_hash',encode(t.token_hash,'hex'),'recipient',d.recipient,'attendee_name',d.attendee_name,
 'event_name',d.event_name,'event_date',d.event_date,'venue',d.venue,'sender',d.sender,'origin',d.origin);
end $$;

-- Records an attempt's result. Acceptance is never undone, and a late answer from an older attempt
-- cannot overwrite a newer one. A provider rate limit leaves the delivery queued: nothing was sent.
create function nightlight_private.finish_ticket_delivery(p_delivery uuid,p_attempt integer,p_outcome text,p_provider text,p_error text) returns text
 language plpgsql security definer set search_path='' as $$
declare d public.ticket_deliveries;
begin
 if p_outcome not in ('accepted','failed','rate_limited','uncertain') or (p_error is not null and p_error !~ '^[a-z0-9_]{1,40}$')
 or (p_outcome='accepted' and (p_provider is null or length(p_provider)>200)) then
  raise exception 'Invalid result' using errcode='22023'; end if;
 select * into d from public.ticket_deliveries where id=p_delivery for update;
 if not found then raise exception 'Delivery unavailable' using errcode='42501'; end if;
 if d.status='accepted' then return d.status; end if;
 if p_outcome='accepted' then
  update public.ticket_deliveries set status='accepted',accepted_at=clock_timestamp(),provider_id=p_provider,last_error=null where id=d.id returning * into d;
 elsif d.attempts=p_attempt and d.status='sending' then
  update public.ticket_deliveries set
   status=case p_outcome when 'failed' then 'failed' when 'rate_limited' then 'queued' else 'uncertain' end,
   uncertain_since=case when p_outcome='uncertain' then coalesce(uncertain_since,last_attempt_at) else uncertain_since end,
   last_error=case when p_outcome='rate_limited' then 'rate_limited' else p_error end
  where id=d.id returning * into d;
 end if;
 return nightlight_private.delivery_status(d);
end $$;

-- Organizers may discard a delivery that was never possibly sent (queued). Stays available on
-- archived events, like cancelling other interrupted requests.
create function nightlight_private.cancel_ticket_delivery(p_event uuid,p_delivery uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare d public.ticket_deliveries;
begin
 perform nightlight_private.organizer(p_event);
 select * into d from public.ticket_deliveries where id=p_delivery and event_id=p_event for update;
 if not found then raise exception 'Delivery unavailable' using errcode='42501'; end if;
 if d.status='queued' then
  update public.ticket_deliveries set status='failed',last_error='cancelled' where id=d.id returning * into d; end if;
 return nightlight_private.delivery_json(d);
end $$;

-- Organizer-only view for the bulk email preview: contact email, withdrawal, departure, whether the
-- active ticket is recoverable, the latest delivery and whether the current ticket was emailed.
create function nightlight_private.ticket_delivery_overview(p_event uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform nightlight_private.organizer(p_event);
 select jsonb_build_object('used',nightlight_private.organization_emails(p_event),'limit',1000,
 'archived',e.archived_at is not null,
 'attendees',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'external_id',a.external_id,'email',a.email,
  'withdrawn',a.withdrawn_at is not null,'departed',nightlight_private.attendance_state(a.id)->>'status'='departed',
  'ticket',(select jsonb_build_object('id',t.id,'recoverable',t.key_version is not null) from public.tickets t where t.attendee_id=a.id and t.revoked_at is null),
  'emailed',exists(select 1 from public.ticket_deliveries d join public.tickets t on t.id=d.ticket_id where d.attendee_id=a.id and t.revoked_at is null and d.status='accepted'),
  'delivery',(select nightlight_private.delivery_json(d)||jsonb_build_object('current',t.revoked_at is null)
   from public.ticket_deliveries d join public.tickets t on t.id=d.ticket_id where d.attendee_id=a.id order by d.created_at desc,d.id limit 1))
  order by a.name,a.id) from public.attendees a where a.event_id=e.id),'[]'::jsonb))
 into result from public.events e where e.id=p_event;
 return result;
end $$;

create function public.issue_recoverable_ticket(p_actor uuid,p_event uuid,p_attendee uuid,p_ticket uuid,p_hash text,p_key_version integer,p_replace boolean) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.issue_recoverable_ticket(p_actor,p_event,p_attendee,p_ticket,p_hash,p_key_version,p_replace)$$;
create function public.issue_recoverable_ticket_batch(p_actor uuid,p_event uuid,p_items jsonb,p_key_version integer) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.issue_recoverable_ticket_batch(p_actor,p_event,p_items,p_key_version)$$;
create function public.queue_ticket_deliveries(p_actor uuid,p_event uuid,p_source text,p_items jsonb,p_resend boolean,p_key_version integer,p_sender text,p_origin text) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.queue_ticket_deliveries(p_actor,p_event,p_source,p_items,p_resend,p_key_version,p_sender,p_origin)$$;
create function public.begin_ticket_delivery(p_actor uuid,p_delivery uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.begin_ticket_delivery(p_actor,p_delivery)$$;
create function public.finish_ticket_delivery(p_delivery uuid,p_attempt integer,p_outcome text,p_provider text,p_error text) returns text
 language sql security invoker set search_path='' as $$select nightlight_private.finish_ticket_delivery(p_delivery,p_attempt,p_outcome,p_provider,p_error)$$;
create function public.cancel_ticket_delivery(p_event uuid,p_delivery uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.cancel_ticket_delivery(p_event,p_delivery)$$;
create function public.ticket_delivery_overview(p_event uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.ticket_delivery_overview(p_event)$$;

revoke all on function nightlight_private.service_organizer(uuid,uuid),
 nightlight_private.valid_ticket_material(uuid,text,integer),
 nightlight_private.organization_emails(uuid),
 nightlight_private.delivery_status(public.ticket_deliveries),
 nightlight_private.delivery_expired(public.ticket_deliveries),
 nightlight_private.delivery_json(public.ticket_deliveries),
 nightlight_private.issue_recoverable_ticket(uuid,uuid,uuid,uuid,text,integer,boolean),
 nightlight_private.issue_recoverable_ticket_batch(uuid,uuid,jsonb,integer),
 nightlight_private.queue_ticket_deliveries(uuid,uuid,text,jsonb,boolean,integer,text,text),
 nightlight_private.begin_ticket_delivery(uuid,uuid),
 nightlight_private.finish_ticket_delivery(uuid,integer,text,text,text),
 nightlight_private.cancel_ticket_delivery(uuid,uuid),
 nightlight_private.ticket_delivery_overview(uuid),
 public.issue_recoverable_ticket(uuid,uuid,uuid,uuid,text,integer,boolean),
 public.issue_recoverable_ticket_batch(uuid,uuid,jsonb,integer),
 public.queue_ticket_deliveries(uuid,uuid,text,jsonb,boolean,integer,text,text),
 public.begin_ticket_delivery(uuid,uuid),
 public.finish_ticket_delivery(uuid,integer,text,text,text),
 public.cancel_ticket_delivery(uuid,uuid),
 public.ticket_delivery_overview(uuid) from public,anon,authenticated;
-- Issuance and sending take an Auth-verified actor from the server and are never callable by clients.
grant execute on function nightlight_private.issue_recoverable_ticket(uuid,uuid,uuid,uuid,text,integer,boolean),
 nightlight_private.issue_recoverable_ticket_batch(uuid,uuid,jsonb,integer),
 nightlight_private.queue_ticket_deliveries(uuid,uuid,text,jsonb,boolean,integer,text,text),
 nightlight_private.begin_ticket_delivery(uuid,uuid),
 nightlight_private.finish_ticket_delivery(uuid,integer,text,text,text),
 public.issue_recoverable_ticket(uuid,uuid,uuid,uuid,text,integer,boolean),
 public.issue_recoverable_ticket_batch(uuid,uuid,jsonb,integer),
 public.queue_ticket_deliveries(uuid,uuid,text,jsonb,boolean,integer,text,text),
 public.begin_ticket_delivery(uuid,uuid),
 public.finish_ticket_delivery(uuid,integer,text,text,text) to service_role;
grant execute on function nightlight_private.cancel_ticket_delivery(uuid,uuid),
 nightlight_private.ticket_delivery_overview(uuid),
 public.cancel_ticket_delivery(uuid,uuid),
 public.ticket_delivery_overview(uuid) to authenticated;

-- Invite-only workspaces. Provision organizations and memberships as an administrator.
create table public.organizations (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(btrim(name)) between 1 and 120)
);
create table public.memberships (
 organization_id uuid not null references public.organizations(id),
 user_id uuid not null references auth.users(id),
 role text not null check (role = 'organizer'),
 active boolean not null default true,
 primary key (organization_id, user_id)
);
create index memberships_user_idx on public.memberships(user_id);
create table public.events (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 name text not null check (length(btrim(name)) between 1 and 120),
 venue text not null check (length(btrim(venue)) between 1 and 200),
 event_date date not null,
 capacity integer not null check (capacity between 1 and 200),
 created_at timestamptz not null default now()
);
create index events_org_idx on public.events(organization_id);
create table public.attendees (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 external_id text not null check (length(btrim(external_id)) between 1 and 80 and external_id = btrim(external_id)),
 name text not null check (length(btrim(name)) between 1 and 120),
 created_at timestamptz not null default now(),
 unique (event_id, external_id)
);
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.events enable row level security;
alter table public.attendees enable row level security;
revoke all on public.organizations, public.memberships, public.events, public.attendees from anon, authenticated;
grant select on public.organizations, public.memberships, public.events, public.attendees to authenticated;
grant insert on public.events, public.attendees to authenticated;
-- A column-scoped update grant permits the capacity trigger's row lock. Ownership cannot change.
grant update(name) on public.events to authenticated;
create policy own_membership on public.memberships for select to authenticated
 using (user_id = (select auth.uid()) and active);
create policy member_organization on public.organizations for select to authenticated
 using (exists (select 1 from public.memberships m where m.organization_id = organizations.id and m.user_id = (select auth.uid()) and m.active));
create policy member_events_read on public.events for select to authenticated
 using (exists (select 1 from public.memberships m where m.organization_id = events.organization_id and m.user_id = (select auth.uid()) and m.active));
create policy member_events_insert on public.events for insert to authenticated
 with check (exists (select 1 from public.memberships m where m.organization_id = events.organization_id and m.user_id = (select auth.uid()) and m.active));
create policy member_events_update on public.events for update to authenticated
 using (exists (select 1 from public.memberships m where m.organization_id = events.organization_id and m.user_id = (select auth.uid()) and m.active))
 with check (exists (select 1 from public.memberships m where m.organization_id = events.organization_id and m.user_id = (select auth.uid()) and m.active));
create policy member_attendees_read on public.attendees for select to authenticated
 using (exists (select 1 from public.events e where e.id = attendees.event_id));
create policy member_attendees_insert on public.attendees for insert to authenticated
 with check (exists (select 1 from public.events e where e.id = attendees.event_id));
-- Serialize attendee inserts per event; the invoker remains subject to event RLS.
create function public.enforce_event_capacity() returns trigger
 language plpgsql security invoker set search_path = '' as $$
declare allowed integer;
begin
 select capacity into allowed from public.events where id = new.event_id for update;
 if allowed is null then raise exception 'Event unavailable' using errcode = '42501'; end if;
 if (select count(*) from public.attendees where event_id = new.event_id) >= allowed then
  raise exception 'Event is at capacity' using errcode = '23514';
 end if;
 return new;
end;
$$;
revoke all on function public.enforce_event_capacity() from public, anon, authenticated;
create trigger attendee_capacity before insert on public.attendees for each row execute function public.enforce_event_capacity();

-- Organizers can create their own school or group once their email is confirmed. The creator
-- becomes its first manager. Changes to who belongs to an organization are kept in an
-- append-only history. Organizations created before this were provisioned by an administrator;
-- their active organizers become managers so each keeps the control they have today.
alter table public.organizations
 add column created_by uuid references auth.users(id),
 add column created_at timestamptz,
 add column create_request uuid;
alter table public.organizations alter column created_at set default now();
create unique index organizations_create_request on public.organizations(created_by,create_request) where create_request is not null;
create index organizations_created_by on public.organizations(created_by);

alter table public.memberships
 add column manager boolean not null default false,
 add column joined_at timestamptz;
alter table public.memberships alter column joined_at set default now();
update public.memberships set manager=true where active;

create table public.organization_changes (
 id bigint generated always as identity primary key,
 organization_id uuid not null references public.organizations(id),
 action text not null check(action in ('create','invite','cancel_invite','join','decline','remove','leave','grant_manager','revoke_manager')),
 subject_user_id uuid references auth.users(id),
 subject_email text,
 actor_user_id uuid not null references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp()
);
create index organization_changes_org_idx on public.organization_changes(organization_id,recorded_at);
create index organization_changes_subject_idx on public.organization_changes(subject_user_id);
create index organization_changes_actor_idx on public.organization_changes(actor_user_id);
alter table public.organization_changes enable row level security;
revoke all on public.organization_changes from public,anon,authenticated;
grant select on public.organization_changes to authenticated;
create policy member_organization_changes on public.organization_changes for select to authenticated
 using(exists(select 1 from public.memberships m where m.organization_id=organization_changes.organization_id and m.user_id=(select auth.uid()) and m.active));
create function nightlight_private.keep_organization_change() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Organization history is append-only';end $$;
revoke all on function nightlight_private.keep_organization_change() from public,anon,authenticated;
create trigger keep_organization_change before update or delete on public.organization_changes for each row execute function nightlight_private.keep_organization_change();

create function nightlight_private.create_organization(p_name text,p_request uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); clean text:=btrim(p_name); org public.organizations;
begin
 if actor is null or not exists(select 1 from auth.users where id=actor and email_confirmed_at is not null) then
  raise exception 'Confirm your email before creating an organization' using errcode='42501'; end if;
 if p_request is null or clean is null or length(clean) not between 1 and 120 then
  raise exception 'Give a name of 1–120 characters' using errcode='22023'; end if;
 -- One creation at a time per person keeps the limit exact and replays race-free.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('create_organization:'||actor::text,0));
 select * into org from public.organizations where created_by=actor and create_request=p_request;
 if found then
  if org.name<>clean then raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','organization',jsonb_build_object('id',org.id,'name',org.name));
 end if;
 if (select count(*) from public.organizations where created_by=actor)>=3 then
  raise exception 'Organization limit reached' using errcode='23514'; end if;
 insert into public.organizations(name,created_by,create_request) values(clean,actor,p_request) returning * into org;
 insert into public.memberships(organization_id,user_id,role,active,manager) values(org.id,actor,'organizer',true,true);
 insert into public.organization_changes(organization_id,action,subject_user_id,actor_user_id) values(org.id,'create',actor,actor);
 return jsonb_build_object('outcome','saved','organization',jsonb_build_object('id',org.id,'name',org.name));
end $$;
create function public.create_organization(p_name text,p_request uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.create_organization(p_name,p_request)$$;
revoke all on function public.create_organization(text,uuid),nightlight_private.create_organization(text,uuid) from public,anon,authenticated;
grant execute on function public.create_organization(text,uuid),nightlight_private.create_organization(text,uuid) to authenticated;

-- Anyone can now create an organization, so ticket email is also limited per organization,
-- on top of the existing per-event and per-attendee limits.
create function nightlight_private.limit_organization_email() returns trigger
 language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 select organization_id into org from public.events where id=new.event_id;
 if (select count(*) from public.ticket_emails t join public.events e on e.id=t.event_id
     where e.organization_id=org and t.created_at>clock_timestamp()-interval '24 hours')>=1000 then
  raise exception 'Email limit reached; retry later' using errcode='54000'; end if;
 return new;
end $$;
revoke all on function nightlight_private.limit_organization_email() from public,anon,authenticated;
create trigger limit_organization_email before insert on public.ticket_emails for each row execute function nightlight_private.limit_organization_email();

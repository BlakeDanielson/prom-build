-- Approved identities/domains are provisioned by an administrator, never inferred from a Host header.
create table public.public_sites (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations,
 name text not null check(length(btrim(name)) between 1 and 120), description text not null default '' check(length(description)<=2000),
 accent text not null default '#28574b' check(accent ~ '^#[0-9a-fA-F]{6}$'),
 logo_url text check(logo_url ~ '^https://[a-zA-Z0-9.-]+/[^[:space:]]*$'),
 contact_email text check(contact_email ~ '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'),
 active boolean not null default false
);
create table public.public_domains (
 hostname text primary key check(length(hostname)<=253 and hostname ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
 site_id uuid not null references public.public_sites, verified_at timestamptz,
 active boolean not null default false, is_primary boolean not null default false,
 check(hostname not in ('schoolstub.com','www.schoolstub.com','app.schoolstub.com','api.schoolstub.com','admin.schoolstub.com','auth.schoolstub.com','mail.schoolstub.com','support.schoolstub.com','billing.schoolstub.com','status.schoolstub.com','prom-build.vercel.app')),
 check(hostname not like '%.vercel.app' and hostname not like '%.localhost'),
 check(not active or verified_at is not null)
);
create unique index public_domain_primary on public.public_domains(site_id) where is_primary;
create table public.public_events (
 event_id uuid primary key references public.events, site_id uuid not null references public.public_sites,
 slug text not null check(length(slug) between 1 and 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and slug not in ('organizer','door','ticket','api','sites','staff','_next')),
 title text not null check(length(btrim(title)) between 1 and 120), description text not null default '' check(length(description)<=5000),
 artwork_url text check(artwork_url ~ '^https://[a-zA-Z0-9.-]+/[^[:space:]]*$'),
 status text not null default 'draft' check(status in ('draft','published','sold_out','cancelled','archived')),
 version integer not null default 1, unique(site_id,slug), unique(site_id,event_id)
);
create table public.public_event_paths (
 site_id uuid not null, slug text not null, event_id uuid not null,
 primary key(site_id,slug), foreign key(site_id,event_id) references public.public_events(site_id,event_id)
);
-- Keep ownership immutable even for administrative renames. Deactivate; never recycle addresses.
create function nightlight_private.keep_public_identity() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Deactivate public identities instead of deleting'; end if;
 if tg_table_name='public_domains' then
 if new.site_id<>old.site_id or new.hostname<>old.hostname then raise exception 'Domain ownership is immutable'; end if;
 end if;
 if tg_table_name='public_sites' then
 if new.id<>old.id or new.organization_id<>old.organization_id then raise exception 'Site ownership is immutable'; end if;
 end if;
 return new;
end; $$;
create trigger keep_domain before update or delete on public.public_domains for each row execute function nightlight_private.keep_public_identity();
create trigger keep_site before update or delete on public.public_sites for each row execute function nightlight_private.keep_public_identity();
create function nightlight_private.keep_public_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Archive public events instead of deleting'; end if;
 if tg_op='UPDATE' and (new.event_id<>old.event_id or new.site_id<>old.site_id) then raise exception 'Public event ownership is immutable'; end if;
 if not exists(select 1 from public.events e join public.public_sites s on s.organization_id=e.organization_id where e.id=new.event_id and s.id=new.site_id) then raise exception 'Event does not belong to site' using errcode='42501'; end if;
 return new;
end; $$;
create trigger keep_public_event before insert or update or delete on public.public_events for each row execute function nightlight_private.keep_public_event();
create function nightlight_private.remember_public_path() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.public_event_paths where site_id=new.site_id and slug=new.slug and event_id<>new.event_id) then raise exception 'Address already reserved' using errcode='23505'; end if;
 insert into public.public_event_paths values(new.site_id,new.slug,new.event_id) on conflict do nothing;
 return new;
end; $$;
create trigger remember_public_path after insert or update on public.public_events for each row execute function nightlight_private.remember_public_path();
create function nightlight_private.keep_public_path() returns trigger language plpgsql set search_path='' as $$begin raise exception 'Public paths are immutable'; end;$$;
create trigger keep_public_path before update or delete on public.public_event_paths for each row execute function nightlight_private.keep_public_path();

alter table public.public_sites enable row level security;
alter table public.public_domains enable row level security;
alter table public.public_events enable row level security;
alter table public.public_event_paths enable row level security;
revoke all on public.public_sites,public.public_domains,public.public_events,public.public_event_paths from anon,authenticated;
grant select on public.public_sites,public.public_domains,public.public_events to authenticated;
create policy site_member on public.public_sites for select to authenticated using(exists(select 1 from public.memberships m where m.organization_id=public_sites.organization_id and m.user_id=auth.uid() and m.active));
create policy domain_member on public.public_domains for select to authenticated using(exists(select 1 from public.public_sites s where s.id=site_id));
create policy publication_member on public.public_events for select to authenticated using(exists(select 1 from public.public_sites s where s.id=site_id));

create function nightlight_private.public_site_page(p_hostname text,p_slug text) returns jsonb language plpgsql security definer stable set search_path='' as $$
declare s public.public_sites; canonical text; selected uuid; result jsonb;
begin
 select ps.* into s from public.public_domains d join public.public_sites ps on ps.id=d.site_id where d.hostname=p_hostname and d.active and d.verified_at is not null and ps.active;
 if s.id is null then return null; end if;
 select hostname into canonical from public.public_domains where site_id=s.id and is_primary and active and verified_at is not null;
 if canonical is null then return null; end if;
 if p_slug is not null then
 select pe.event_id into selected from public.public_event_paths path join public.public_events pe on pe.event_id=path.event_id and pe.site_id=path.site_id where path.site_id=s.id and path.slug=p_slug and pe.status in ('published','sold_out','cancelled');
 if selected is null then return null; end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',pe.event_id,'slug',pe.slug,'title',pe.title,'description',pe.description,'artwork_url',pe.artwork_url,'status',pe.status,'date',e.event_date,'venue',e.venue) order by e.event_date,pe.event_id),'[]'::jsonb) into result
 from public.public_events pe join public.events e on e.id=pe.event_id where pe.site_id=s.id and pe.status in ('published','sold_out','cancelled') and (selected is null or pe.event_id=selected);
 return jsonb_build_object('id',s.id,'name',s.name,'description',s.description,'accent',s.accent,'logo_url',s.logo_url,'contact_email',s.contact_email,'hostname',canonical,'events',result);
end; $$;
create function public.public_site_page(p_hostname text,p_slug text default null) returns jsonb language sql security invoker stable set search_path='' as $$select nightlight_private.public_site_page(p_hostname,p_slug)$$;

create function nightlight_private.staff_site_context(p_site uuid,p_event uuid) returns jsonb language plpgsql security definer stable set search_path='' as $$
declare org uuid;
begin
 select s.organization_id into org from public.public_sites s join public.memberships m on m.organization_id=s.organization_id where s.id=p_site and m.user_id=auth.uid() and m.active;
 if org is null or (p_event is not null and not exists(select 1 from public.events where id=p_event and organization_id=org)) then raise exception 'School access unavailable' using errcode='42501'; end if;
 return jsonb_build_object('organization_id',org,'event_id',p_event);
end; $$;
create function public.staff_site_context(p_site uuid,p_event uuid default null) returns jsonb language sql security invoker stable set search_path='' as $$select nightlight_private.staff_site_context(p_site,p_event)$$;

create function nightlight_private.save_public_event(p_event uuid,p_site uuid,p_slug text,p_title text,p_description text,p_artwork text,p_status text,p_version integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare current_version integer;
begin
 if p_version is null or p_version<0 then raise exception 'Expected publication version required' using errcode='22023'; end if;
 perform nightlight_private.staff_site_context(p_site,p_event);
 -- Serialize initial publication and later optimistic updates on the stable event.
 perform 1 from public.events where id=p_event for update;
 if exists(select 1 from public.public_events where event_id=p_event and site_id<>p_site) then raise exception 'Site is immutable' using errcode='42501'; end if;
 select version into current_version from public.public_events where event_id=p_event;
 if coalesce(current_version,0)<>p_version then raise exception 'Publication changed; reload before saving' using errcode='40001'; end if;
 insert into public.public_events(event_id,site_id,slug,title,description,artwork_url,status) values(p_event,p_site,p_slug,p_title,p_description,nullif(p_artwork,''),p_status)
 on conflict(event_id) do update set slug=excluded.slug,title=excluded.title,description=excluded.description,artwork_url=excluded.artwork_url,status=excluded.status,version=public.public_events.version+1;
 return (select to_jsonb(pe) from public.public_events pe where pe.event_id=p_event);
end; $$;
create function public.save_public_event(p_event uuid,p_site uuid,p_slug text,p_title text,p_description text,p_artwork text,p_status text,p_version integer) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.save_public_event(p_event,p_site,p_slug,p_title,p_description,p_artwork,p_status,p_version)$$;

revoke all on function nightlight_private.keep_public_identity(),nightlight_private.keep_public_event(),nightlight_private.remember_public_path(),nightlight_private.keep_public_path(),nightlight_private.public_site_page(text,text),nightlight_private.staff_site_context(uuid,uuid),nightlight_private.save_public_event(uuid,uuid,text,text,text,text,text,integer) from public,anon,authenticated;
revoke all on function public.public_site_page(text,text),public.staff_site_context(uuid,uuid),public.save_public_event(uuid,uuid,text,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function nightlight_private.public_site_page(text,text),public.public_site_page(text,text) to anon,authenticated;
grant execute on function nightlight_private.staff_site_context(uuid,uuid),public.staff_site_context(uuid,uuid),nightlight_private.save_public_event(uuid,uuid,text,text,text,text,text,integer),public.save_public_event(uuid,uuid,text,text,text,text,text,integer) to authenticated;

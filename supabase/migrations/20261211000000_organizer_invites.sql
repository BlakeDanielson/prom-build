-- Managers invite co-organizers by email. An invitation carries no secret: it is accepted by
-- signing in with that confirmed email address, so a forwarded email grants nothing. Managers can
-- remove organizers and change who manages; an organization always keeps one active manager.
-- Team changes lock the organization row, so concurrent changes cannot remove the last manager.
create table public.organizer_invites (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 email text not null check(length(email) between 3 and 254 and email=lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
 manager boolean not null default false,
 invited_by uuid not null references auth.users(id),
 request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 accepted_at timestamptz,
 accepted_by uuid references auth.users(id),
 declined_at timestamptz,
 cancelled_at timestamptz,
 cancelled_by uuid references auth.users(id),
 unique(organization_id,request_id)
);
create unique index organizer_invites_one_open on public.organizer_invites(organization_id,email)
 where accepted_at is null and declined_at is null and cancelled_at is null;
create index organizer_invites_email_idx on public.organizer_invites(email);
create index organizer_invites_inviter_idx on public.organizer_invites(invited_by);
create index organizer_invites_accepted_idx on public.organizer_invites(accepted_by);
create index organizer_invites_cancelled_idx on public.organizer_invites(cancelled_by);
alter table public.organizer_invites enable row level security;
revoke all on public.organizer_invites from public,anon,authenticated;

create table public.organizer_invite_emails (
 id uuid primary key,
 invite_id uuid not null references public.organizer_invites(id),
 organization_id uuid not null references public.organizations(id),
 requested_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 accepted_at timestamptz,
 provider_id text
);
create index organizer_invite_emails_invite_idx on public.organizer_invite_emails(invite_id,created_at);
create index organizer_invite_emails_org_idx on public.organizer_invite_emails(organization_id,created_at);
create index organizer_invite_emails_actor_idx on public.organizer_invite_emails(requested_by);
alter table public.organizer_invite_emails enable row level security;
revoke all on public.organizer_invite_emails from public,anon,authenticated;

-- Locks the organization for a team change and returns the caller, who must be an active
-- organizer, and a manager when p_manager is set. Anything else reads as unavailable.
create function nightlight_private.team_actor(p_org uuid,p_manager boolean) returns uuid
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Access unavailable' using errcode='42501'; end if;
 perform 1 from public.organizations where id=p_org for update;
 if not found or not exists(select 1 from public.memberships where organization_id=p_org and user_id=actor and active and (manager or not p_manager)) then
  raise exception 'Access unavailable' using errcode='42501'; end if;
 return actor;
end $$;
-- The signed-in person's confirmed email, lower-cased; null when unconfirmed.
create function nightlight_private.confirmed_email() returns text
 language plpgsql stable security definer set search_path='' as $$
begin return (select lower(email) from auth.users where id=auth.uid() and email_confirmed_at is not null);end $$;
create function nightlight_private.invite_json(i public.organizer_invites) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 return jsonb_build_object('id',i.id,'email',i.email,'manager',i.manager,'created_at',i.created_at,'expires_at',i.expires_at,
  'expired',i.expires_at<=clock_timestamp(),'invited_by',(select email from auth.users where id=i.invited_by),
  'emailed_at',(select max(accepted_at) from public.organizer_invite_emails where invite_id=i.id));
end $$;
revoke all on function nightlight_private.team_actor(uuid,boolean),nightlight_private.confirmed_email(),nightlight_private.invite_json(public.organizer_invites) from public,anon,authenticated;

create function nightlight_private.organization_team(p_org uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from public.memberships where organization_id=p_org and user_id=actor and active) then
  raise exception 'Access unavailable' using errcode='42501'; end if;
 return jsonb_build_object(
  'manager',(select manager from public.memberships where organization_id=p_org and user_id=actor),
  'members',coalesce((select jsonb_agg(jsonb_build_object('user_id',m.user_id,'email',u.email,'manager',m.manager,'joined_at',m.joined_at) order by lower(u.email))
   from public.memberships m join auth.users u on u.id=m.user_id where m.organization_id=p_org and m.active),'[]'),
  'invites',coalesce((select jsonb_agg(nightlight_private.invite_json(i) order by i.created_at)
   from public.organizer_invites i where i.organization_id=p_org and i.accepted_at is null and i.declined_at is null and i.cancelled_at is null),'[]'),
  'history',coalesce((select jsonb_agg(h order by at desc,id desc) from (
   select c.id,c.recorded_at at,jsonb_build_object('action',c.action,'subject',coalesce(s.email,c.subject_email),'actor',a.email,'recorded_at',c.recorded_at) h
   from public.organization_changes c left join auth.users s on s.id=c.subject_user_id left join auth.users a on a.id=c.actor_user_id
   where c.organization_id=p_org order by c.recorded_at desc,c.id desc limit 20) recent),'[]'));
end $$;

create function nightlight_private.invite_organizer(p_org uuid,p_email text,p_manager boolean,p_request uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; address text:=lower(btrim(p_email)); invite public.organizer_invites;
begin
 actor:=nightlight_private.team_actor(p_org,true);
 if p_request is null or p_manager is null or address is null or length(address) not between 3 and 254
  or address !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
  raise exception 'Enter one valid email address' using errcode='22023'; end if;
 select * into invite from public.organizer_invites where organization_id=p_org and request_id=p_request;
 if found then
  if invite.email<>address or invite.manager<>p_manager then raise exception 'Request ID already used' using errcode='22023'; end if;
  return jsonb_build_object('outcome','replayed','invite',nightlight_private.invite_json(invite));
 end if;
 if exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id where m.organization_id=p_org and m.active and lower(u.email)=address) then
  raise exception 'Already an organizer' using errcode='23505'; end if;
 select * into invite from public.organizer_invites where organization_id=p_org and email=address
  and accepted_at is null and declined_at is null and cancelled_at is null;
 if found then
  if invite.expires_at>clock_timestamp() then
   return jsonb_build_object('outcome','already_invited','invite',nightlight_private.invite_json(invite)); end if;
  -- An expired invitation is replaced by the new one.
  update public.organizer_invites set cancelled_at=clock_timestamp(),cancelled_by=actor where id=invite.id;
 end if;
 if (select count(*) from public.memberships where organization_id=p_org and active)>=25 then
  raise exception 'Team limit reached' using errcode='23514'; end if;
 if (select count(*) from public.organizer_invites where organization_id=p_org and accepted_at is null and declined_at is null and cancelled_at is null and expires_at>clock_timestamp())>=20
  or (select count(*) from public.organizer_invites where organization_id=p_org and created_at>clock_timestamp()-interval '24 hours')>=30 then
  raise exception 'Invitation limit reached; retry later' using errcode='54000'; end if;
 insert into public.organizer_invites(organization_id,email,manager,invited_by,request_id,expires_at)
  values(p_org,address,p_manager,actor,p_request,clock_timestamp()+interval '14 days') returning * into invite;
 insert into public.organization_changes(organization_id,action,subject_email,actor_user_id) values(p_org,'invite',address,actor);
 return jsonb_build_object('outcome','saved','invite',nightlight_private.invite_json(invite));
end $$;

create function nightlight_private.cancel_organizer_invite(p_org uuid,p_invite uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; invite public.organizer_invites;
begin
 actor:=nightlight_private.team_actor(p_org,true);
 select * into invite from public.organizer_invites where id=p_invite and organization_id=p_org for update;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 if invite.cancelled_at is not null then return jsonb_build_object('outcome','unchanged'); end if;
 if invite.accepted_at is not null or invite.declined_at is not null then
  return jsonb_build_object('outcome','answered'); end if;
 update public.organizer_invites set cancelled_at=clock_timestamp(),cancelled_by=actor where id=p_invite;
 insert into public.organization_changes(organization_id,action,subject_email,actor_user_id) values(p_org,'cancel_invite',invite.email,actor);
 return jsonb_build_object('outcome','saved');
end $$;

create function nightlight_private.my_organizer_invites() returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare address text:=nightlight_private.confirmed_email();
begin
 if address is null then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(nightlight_private.invite_json(i)||jsonb_build_object('organization_id',o.id,'organization_name',o.name) order by i.created_at)
  from public.organizer_invites i join public.organizations o on o.id=i.organization_id
  where i.email=address and i.accepted_at is null and i.declined_at is null and i.cancelled_at is null and i.expires_at>clock_timestamp()
   and not exists(select 1 from public.memberships m where m.organization_id=i.organization_id and m.user_id=auth.uid() and m.active)),'[]');
end $$;

create function nightlight_private.answer_organizer_invite(p_invite uuid,p_accept boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); address text:=nightlight_private.confirmed_email(); invite public.organizer_invites; org uuid; org_name text;
begin
 if actor is null or address is null or p_accept is null then raise exception 'Access unavailable' using errcode='42501'; end if;
 select organization_id into org from public.organizer_invites where id=p_invite and email=address;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 -- Same lock order as other team changes: organization, then invitation.
 select name into org_name from public.organizations where id=org for update;
 select * into invite from public.organizer_invites where id=p_invite for update;
 if invite.accepted_at is not null then
  return jsonb_build_object('outcome',case when p_accept and invite.accepted_by=actor then 'replayed' else 'unavailable' end,'reason','answered','organization',jsonb_build_object('id',invite.organization_id,'name',org_name)); end if;
 if invite.declined_at is not null then
  return jsonb_build_object('outcome',case when not p_accept then 'replayed' else 'unavailable' end,'reason','answered'); end if;
 if invite.cancelled_at is not null then return jsonb_build_object('outcome','unavailable','reason','cancelled'); end if;
 if invite.expires_at<=clock_timestamp() then return jsonb_build_object('outcome','unavailable','reason','expired'); end if;
 if not p_accept then
  update public.organizer_invites set declined_at=clock_timestamp() where id=p_invite;
  insert into public.organization_changes(organization_id,action,subject_user_id,subject_email,actor_user_id) values(invite.organization_id,'decline',actor,address,actor);
  return jsonb_build_object('outcome','saved');
 end if;
 if not exists(select 1 from public.memberships where organization_id=invite.organization_id and user_id=actor and active)
  and (select count(*) from public.memberships where organization_id=invite.organization_id and active)>=25 then
  raise exception 'Team limit reached' using errcode='23514'; end if;
 insert into public.memberships(organization_id,user_id,role,active,manager,joined_at)
  values(invite.organization_id,actor,'organizer',true,invite.manager,now())
  on conflict(organization_id,user_id) do update set
   manager=case when public.memberships.active then public.memberships.manager or excluded.manager else excluded.manager end,
   joined_at=case when public.memberships.active then public.memberships.joined_at else excluded.joined_at end,
   active=true;
 update public.organizer_invites set accepted_at=clock_timestamp(),accepted_by=actor where id=p_invite;
 insert into public.organization_changes(organization_id,action,subject_user_id,subject_email,actor_user_id) values(invite.organization_id,'join',actor,address,actor);
 return jsonb_build_object('outcome','saved','organization',jsonb_build_object('id',invite.organization_id,'name',org_name));
end $$;

create function nightlight_private.remove_organizer(p_org uuid,p_user uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; target public.memberships;
begin
 -- Anyone may leave; only managers remove others.
 actor:=nightlight_private.team_actor(p_org,p_user is distinct from auth.uid());
 select * into target from public.memberships where organization_id=p_org and user_id=p_user;
 if not found or not target.active then return jsonb_build_object('outcome','unchanged'); end if;
 if target.manager and not exists(select 1 from public.memberships where organization_id=p_org and active and manager and user_id<>p_user) then
  raise exception 'An organization must keep a manager' using errcode='55000'; end if;
 update public.memberships set active=false,manager=false where organization_id=p_org and user_id=p_user;
 insert into public.organization_changes(organization_id,action,subject_user_id,actor_user_id)
  values(p_org,case when p_user=actor then 'leave' else 'remove' end,p_user,actor);
 return jsonb_build_object('outcome','saved');
end $$;

create function nightlight_private.set_organizer_manager(p_org uuid,p_user uuid,p_manager boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; target public.memberships;
begin
 actor:=nightlight_private.team_actor(p_org,true);
 if p_manager is null then raise exception 'Choose manager or organizer' using errcode='22023'; end if;
 select * into target from public.memberships where organization_id=p_org and user_id=p_user and active;
 if not found then raise exception 'Organizer unavailable' using errcode='42501'; end if;
 if target.manager=p_manager then return jsonb_build_object('outcome','unchanged'); end if;
 if not p_manager and not exists(select 1 from public.memberships where organization_id=p_org and active and manager and user_id<>p_user) then
  raise exception 'An organization must keep a manager' using errcode='55000'; end if;
 update public.memberships set manager=p_manager where organization_id=p_org and user_id=p_user;
 insert into public.organization_changes(organization_id,action,subject_user_id,actor_user_id)
  values(p_org,case when p_manager then 'grant_manager' else 'revoke_manager' end,p_user,actor);
 return jsonb_build_object('outcome','saved');
end $$;

-- Invitation email. The server route calls these with the manager's own sign-in; it never needs
-- the service-role key. A send is reserved before the provider call and acknowledged after it,
-- and the request ID doubles as the provider's idempotency key.
create function nightlight_private.prepare_organizer_invite_email(p_org uuid,p_invite uuid,p_request uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; invite public.organizer_invites; entry public.organizer_invite_emails; result jsonb;
begin
 actor:=nightlight_private.team_actor(p_org,true);
 if p_request is null then raise exception 'Request required' using errcode='22023'; end if;
 select * into invite from public.organizer_invites where id=p_invite and organization_id=p_org;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 select * into entry from public.organizer_invite_emails where id=p_request;
 if found and (entry.invite_id<>p_invite or entry.requested_by<>actor) then
  raise exception 'Request ID already used' using errcode='22023'; end if;
 if not found then
  if invite.accepted_at is not null or invite.declined_at is not null or invite.cancelled_at is not null or invite.expires_at<=clock_timestamp() then
   raise exception 'Invitation is no longer open' using errcode='55000'; end if;
  if (select count(*) from public.organizer_invite_emails where invite_id=p_invite and created_at>clock_timestamp()-interval '24 hours')>=3
   or (select count(*) from public.organizer_invite_emails where organization_id=p_org and created_at>clock_timestamp()-interval '24 hours')>=30 then
   raise exception 'Email limit reached; retry later' using errcode='54000'; end if;
  insert into public.organizer_invite_emails(id,invite_id,organization_id,requested_by) values(p_request,p_invite,p_org,actor) returning * into entry;
 end if;
 return jsonb_build_object('id',entry.id,'accepted',entry.accepted_at is not null,'email',invite.email,
  'organization_name',(select name from public.organizations where id=p_org),
  'inviter_email',(select email from auth.users where id=actor),'expires_at',invite.expires_at);
end $$;
create function nightlight_private.accept_organizer_invite_email(p_request uuid,p_provider text) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if p_provider is null or length(p_provider) not between 1 and 200 then raise exception 'Provider ID required' using errcode='22023'; end if;
 update public.organizer_invite_emails set accepted_at=coalesce(accepted_at,clock_timestamp()),provider_id=coalesce(provider_id,p_provider)
  where id=p_request and requested_by=auth.uid();
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
end $$;

create function public.organization_team(p_org uuid) returns jsonb language sql stable security invoker set search_path='' as $$select nightlight_private.organization_team(p_org)$$;
create function public.invite_organizer(p_org uuid,p_email text,p_manager boolean,p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.invite_organizer(p_org,p_email,p_manager,p_request)$$;
create function public.cancel_organizer_invite(p_org uuid,p_invite uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.cancel_organizer_invite(p_org,p_invite)$$;
create function public.my_organizer_invites() returns jsonb language sql stable security invoker set search_path='' as $$select nightlight_private.my_organizer_invites()$$;
create function public.answer_organizer_invite(p_invite uuid,p_accept boolean) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.answer_organizer_invite(p_invite,p_accept)$$;
create function public.remove_organizer(p_org uuid,p_user uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.remove_organizer(p_org,p_user)$$;
create function public.set_organizer_manager(p_org uuid,p_user uuid,p_manager boolean) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.set_organizer_manager(p_org,p_user,p_manager)$$;
create function public.prepare_organizer_invite_email(p_org uuid,p_invite uuid,p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.prepare_organizer_invite_email(p_org,p_invite,p_request)$$;
create function public.accept_organizer_invite_email(p_request uuid,p_provider text) returns void language sql security invoker set search_path='' as $$select nightlight_private.accept_organizer_invite_email(p_request,p_provider)$$;

revoke all on function
 public.organization_team(uuid),nightlight_private.organization_team(uuid),
 public.invite_organizer(uuid,text,boolean,uuid),nightlight_private.invite_organizer(uuid,text,boolean,uuid),
 public.cancel_organizer_invite(uuid,uuid),nightlight_private.cancel_organizer_invite(uuid,uuid),
 public.my_organizer_invites(),nightlight_private.my_organizer_invites(),
 public.answer_organizer_invite(uuid,boolean),nightlight_private.answer_organizer_invite(uuid,boolean),
 public.remove_organizer(uuid,uuid),nightlight_private.remove_organizer(uuid,uuid),
 public.set_organizer_manager(uuid,uuid,boolean),nightlight_private.set_organizer_manager(uuid,uuid,boolean),
 public.prepare_organizer_invite_email(uuid,uuid,uuid),nightlight_private.prepare_organizer_invite_email(uuid,uuid,uuid),
 public.accept_organizer_invite_email(uuid,text),nightlight_private.accept_organizer_invite_email(uuid,text)
 from public,anon,authenticated;
grant execute on function
 public.organization_team(uuid),nightlight_private.organization_team(uuid),
 public.invite_organizer(uuid,text,boolean,uuid),nightlight_private.invite_organizer(uuid,text,boolean,uuid),
 public.cancel_organizer_invite(uuid,uuid),nightlight_private.cancel_organizer_invite(uuid,uuid),
 public.my_organizer_invites(),nightlight_private.my_organizer_invites(),
 public.answer_organizer_invite(uuid,boolean),nightlight_private.answer_organizer_invite(uuid,boolean),
 public.remove_organizer(uuid,uuid),nightlight_private.remove_organizer(uuid,uuid),
 public.set_organizer_manager(uuid,uuid,boolean),nightlight_private.set_organizer_manager(uuid,uuid,boolean),
 public.prepare_organizer_invite_email(uuid,uuid,uuid),nightlight_private.prepare_organizer_invite_email(uuid,uuid,uuid),
 public.accept_organizer_invite_email(uuid,text),nightlight_private.accept_organizer_invite_email(uuid,text)
 to authenticated;

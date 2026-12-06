-- Managers assign event leads in the app instead of an administrator editing event_leads by hand.
-- Only event leads make audited attendance corrections and backup-roster entries.
--
-- * Only active managers of the event's organization assign or remove leads. Assignments lock
--   the organization row first, like every other team change, so they serialize with removals.
-- * Only active organizers of that organization can be leads.
-- * Lead rights end with membership: when an organizer is removed or leaves, their lead rows for
--   the organization's events are removed and recorded. Re-joining restores nothing; a manager
--   assigns the lead again.
-- * Archived events accept no new leads (P0004). Removing a lead stays possible, like revoking a
--   ticket or a volunteer link. Corrections on archived events stay refused by refuse_archived.
-- * Every change is appended to event_lead_changes.
create table public.event_lead_changes (
 id bigint generated always as identity primary key,
 event_id uuid not null references public.events(id),
 organization_id uuid not null references public.organizations(id),
 action text not null check(action in ('assign','unassign')),
 reason text not null check(reason in ('manager','membership_ended')),
 subject_user_id uuid not null references auth.users(id),
 -- Null only when membership ended outside a signed-in session (an administrator's SQL).
 actor_user_id uuid references auth.users(id),
 recorded_at timestamptz not null default clock_timestamp()
);
create index event_lead_changes_event_idx on public.event_lead_changes(event_id,recorded_at);
create index event_lead_changes_org_idx on public.event_lead_changes(organization_id);
create index event_lead_changes_subject_idx on public.event_lead_changes(subject_user_id);
create index event_lead_changes_actor_idx on public.event_lead_changes(actor_user_id);
alter table public.event_lead_changes enable row level security;
revoke all on public.event_lead_changes from public,anon,authenticated;
create function nightlight_private.keep_event_lead_change() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Event lead history is append-only';end $$;
create trigger keep_event_lead_change before update or delete on public.event_lead_changes for each row execute function nightlight_private.keep_event_lead_change();
create trigger refuse_archived before insert on public.event_leads for each row execute function nightlight_private.refuse_archived();

-- Lead rows left for people who are no longer active organizers granted nothing (every lead check
-- also requires an active membership), but would come back on re-joining. Remove them now.
with gone as (
 delete from public.event_leads l using public.events e
 where e.id=l.event_id and not exists(select 1 from public.memberships m
  where m.organization_id=e.organization_id and m.user_id=l.user_id and m.active)
 returning l.event_id,l.user_id,e.organization_id)
insert into public.event_lead_changes(event_id,organization_id,action,reason,subject_user_id,actor_user_id)
select event_id,organization_id,'unassign','membership_ended',user_id,null from gone;

-- Membership ending removes lead rights in the same transaction, whichever path deactivates it.
create function nightlight_private.end_event_leads() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 with gone as (
  delete from public.event_leads l using public.events e
  where e.id=l.event_id and e.organization_id=new.organization_id and l.user_id=new.user_id
  returning l.event_id)
 insert into public.event_lead_changes(event_id,organization_id,action,reason,subject_user_id,actor_user_id)
 select event_id,new.organization_id,'unassign','membership_ended',new.user_id,auth.uid() from gone;
 return new;
end $$;
create trigger end_event_leads after update of active on public.memberships for each row
 when (old.active and not new.active) execute function nightlight_private.end_event_leads();

-- Locks the organization (as team changes do) and then the event, and returns the acting manager
-- and the event. Unknown events and other organizations read as unavailable.
create function nightlight_private.lead_actor(p_event uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare org uuid; actor uuid; event public.events;
begin
 if auth.uid() is null then raise exception 'Access unavailable' using errcode='42501'; end if;
 select organization_id into org from public.events where id=p_event;
 if not found then raise exception 'Access unavailable' using errcode='42501'; end if;
 actor:=nightlight_private.team_actor(org,true);
 select * into event from public.events where id=p_event for share;
 return jsonb_build_object('actor',actor,'organization_id',event.organization_id,'archived',event.archived_at is not null);
end $$;

create function nightlight_private.event_leads(p_event uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); event public.events;
begin
 select * into event from public.events where id=p_event;
 if actor is null or not found or not exists(select 1 from public.memberships
  where organization_id=event.organization_id and user_id=actor and active and role='organizer') then
  raise exception 'Access unavailable' using errcode='42501'; end if;
 return jsonb_build_object(
  'manager',(select manager from public.memberships where organization_id=event.organization_id and user_id=actor),
  'archived',event.archived_at is not null,
  'organizers',coalesce((select jsonb_agg(jsonb_build_object('user_id',m.user_id,'email',u.email,'manager',m.manager,
    'lead',exists(select 1 from public.event_leads l where l.event_id=p_event and l.user_id=m.user_id)) order by lower(u.email),m.user_id)
   from public.memberships m join auth.users u on u.id=m.user_id
   where m.organization_id=event.organization_id and m.active and m.role='organizer'),'[]'),
  'history',coalesce((select jsonb_agg(h order by at desc,id desc) from (
   select c.id,c.recorded_at at,jsonb_build_object('action',c.action,'reason',c.reason,'subject',s.email,'actor',a.email,'recorded_at',c.recorded_at) h
   from public.event_lead_changes c left join auth.users s on s.id=c.subject_user_id left join auth.users a on a.id=c.actor_user_id
   where c.event_id=p_event order by c.recorded_at desc,c.id desc limit 20) recent),'[]'));
end $$;

-- Naturally idempotent: assigning a current lead or removing someone who is not a lead returns
-- 'unchanged', so an unconfirmed save can simply be sent again.
create function nightlight_private.set_event_lead(p_event uuid,p_user uuid,p_lead boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare ctx jsonb; actor uuid; org uuid;
begin
 ctx:=nightlight_private.lead_actor(p_event);
 actor:=(ctx->>'actor')::uuid; org:=(ctx->>'organization_id')::uuid;
 if p_user is null or p_lead is null then raise exception 'Choose an organizer and lead or not' using errcode='22023'; end if;
 if not p_lead then
  delete from public.event_leads where event_id=p_event and user_id=p_user;
  if not found then return jsonb_build_object('outcome','unchanged','lead',false); end if;
  insert into public.event_lead_changes(event_id,organization_id,action,reason,subject_user_id,actor_user_id)
   values(p_event,org,'unassign','manager',p_user,actor);
  return jsonb_build_object('outcome','saved','lead',false);
 end if;
 perform 1 from public.memberships where organization_id=org and user_id=p_user and active and role='organizer' for share;
 if not found then raise exception 'Organizer unavailable' using errcode='42501'; end if;
 if exists(select 1 from public.event_leads where event_id=p_event and user_id=p_user) then
  return jsonb_build_object('outcome','unchanged','lead',true); end if;
 if (ctx->>'archived')::boolean then raise exception 'This event is archived' using errcode='P0004'; end if;
 insert into public.event_leads(event_id,user_id) values(p_event,p_user);
 insert into public.event_lead_changes(event_id,organization_id,action,reason,subject_user_id,actor_user_id)
  values(p_event,org,'assign','manager',p_user,actor);
 return jsonb_build_object('outcome','saved','lead',true);
end $$;

create function public.event_leads(p_event uuid) returns jsonb language sql stable security invoker set search_path='' as $$select nightlight_private.event_leads(p_event)$$;
create function public.set_event_lead(p_event uuid,p_user uuid,p_lead boolean) returns jsonb language sql security invoker set search_path='' as $$select nightlight_private.set_event_lead(p_event,p_user,p_lead)$$;

revoke all on function nightlight_private.keep_event_lead_change(),nightlight_private.end_event_leads(),nightlight_private.lead_actor(uuid) from public,anon,authenticated;
revoke all on function
 public.event_leads(uuid),nightlight_private.event_leads(uuid),
 public.set_event_lead(uuid,uuid,boolean),nightlight_private.set_event_lead(uuid,uuid,boolean)
 from public,anon,authenticated;
grant execute on function
 public.event_leads(uuid),nightlight_private.event_leads(uuid),
 public.set_event_lead(uuid,uuid,boolean),nightlight_private.set_event_lead(uuid,uuid,boolean)
 to authenticated;

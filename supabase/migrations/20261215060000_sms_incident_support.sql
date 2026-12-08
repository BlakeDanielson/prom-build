create table public.sms_support_audit (
 id uuid primary key default gen_random_uuid(),event_id uuid references public.events,actor_id uuid references auth.users,
 action text not null,association_id uuid references public.attendee_guardians,recorded_at timestamptz not null default clock_timestamp()
);
alter table public.sms_support_audit enable row level security;
revoke all on public.sms_support_audit from public,anon,authenticated,service_role;
create function public.sms_wrong_number(p_actor uuid,p_association uuid) returns void
language plpgsql security definer set search_path='' as $$
declare association public.attendee_guardians; scope uuid; digest text;
begin
 select * into association from public.attendee_guardians where id=p_association;
 perform nightlight_private.sms_member(p_actor,association.event_id);
 perform 1 from public.attendees where id=association.attendee_id for update;
 select sender_scope into scope from public.event_messaging_settings where event_id=association.event_id;
 select phone_digest into digest from public.guardian_endpoints where id=association.endpoint_id;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-suppression:'||scope::text||':'||digest,0));
 insert into public.sms_suppressions(sender_scope,phone_digest,reason) values(scope,digest,'wrong_number') on conflict(sender_scope,phone_digest) do update set reason='wrong_number',updated_at=clock_timestamp();
 perform public.sms_revoke_association(p_actor,p_association);
 update public.sms_deliveries set state='suppressed',reason='wrong_number' where sender_scope=scope and phone_digest=digest and state in ('pending','retry_due','review');
 update public.sms_deliveries set reason='wrong_number_after_dispatch' where sender_scope=scope and phone_digest=digest and state in ('dispatching','acceptance_unknown','provider_accepted','sent','delivered','delivery_unknown');
 insert into public.sms_support_audit(event_id,actor_id,action,association_id) values(association.event_id,p_actor,'wrong_number_sender_suppression',p_association);
end $$;
-- Restore fencing: a backup is not evidence that post-backup sends or STOP receipts did not occur.
-- This RPC is operator-only, never exposed through a public application route.
create function public.sms_restore_quarantine() returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.attendees order by id for update;
 update public.sms_sender_scopes set enabled=false;
 update public.event_messaging_settings set mode='disabled';
 update public.sms_deliveries set state=case when state='dispatching' then 'acceptance_unknown' else 'suppressed' end,reason='restore_requires_provider_reconciliation' where state in ('pending','retry_due','review','dispatching');
 insert into public.sms_support_audit(action) values('restore_quarantine');
end $$;
revoke all on function public.sms_wrong_number(uuid,uuid),public.sms_restore_quarantine() from public,anon,authenticated;
grant execute on function public.sms_wrong_number(uuid,uuid),public.sms_restore_quarantine() to service_role;

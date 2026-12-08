-- Parent texting foundation. All access is through narrow RPCs; no phone data in door projections.
-- Endpoint IDs are immutable versions. An invitation is bound to an organizer-approved version.
alter table public.events add constraint events_id_org_unique unique(id,organization_id);
alter table public.attendees add constraint attendees_id_event_unique unique(id,event_id);
create table public.sms_sender_scopes (
 id uuid primary key default gen_random_uuid(), account_sid text not null, service_sid text not null,
 enabled boolean not null default false, segments_per_second numeric not null default 1 check(segments_per_second>0 and segments_per_second<=100),
 next_authorization_at timestamptz not null default '-infinity', unique(account_sid,service_sid)
);
create table public.event_messaging_settings (
 event_id uuid primary key, organization_id uuid not null, sender_scope uuid not null references public.sms_sender_scopes,
 timezone text not null, starts_at timestamptz not null, ends_at timestamptz not null,
 display_name text not null check(length(btrim(display_name)) between 1 and 80),
 support_contact text not null check(length(btrim(support_contact)) between 1 and 160),
 mode text not null default 'disabled' check(mode in ('disabled','shadow','live')),
 activated_at timestamptz, freshness_seconds integer not null default 600 check(freshness_seconds between 1 and 600),
 max_segments integer not null default 2400 check(max_segments between 1 and 10000),
 retention_hold boolean not null default false, closed_at timestamptz,
 foreign key(event_id,organization_id) references public.events(id,organization_id),
 unique(event_id,organization_id,sender_scope), check(isfinite(starts_at) and isfinite(ends_at) and ends_at>starts_at)
);
create table public.guardian_endpoints (
 id uuid primary key, organization_id uuid not null references public.organizations,
 phone_ciphertext text not null check(length(phone_ciphertext) between 30 and 500),
 phone_digest text not null check(phone_digest ~ '^[a-f0-9]{64}$'),
 suffix text not null check(suffix ~ '^[0-9]{4}$'), created_at timestamptz not null default clock_timestamp(),
 revoked_at timestamptz, unique(id,organization_id)
);
create table public.attendee_guardians (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, event_id uuid not null,
 attendee_id uuid not null, endpoint_id uuid not null,
 display_name text not null check(length(btrim(display_name)) between 1 and 80),
 approved_by uuid not null references auth.users, approved_at timestamptz not null default clock_timestamp(),
 relationship_reference text not null check(length(btrim(relationship_reference)) between 1 and 200),
 verified_at timestamptz, revoked_at timestamptz,
 foreign key(event_id,organization_id) references public.events(id,organization_id),
 foreign key(attendee_id,event_id) references public.attendees(id,event_id),
 foreign key(endpoint_id,organization_id) references public.guardian_endpoints(id,organization_id),
 unique(id,event_id,endpoint_id), unique(event_id,attendee_id,endpoint_id)
);
create table public.guardian_invitations (
 token_hash text primary key check(token_hash ~ '^[a-f0-9]{64}$'),
 association_id uuid not null references public.attendee_guardians, expires_at timestamptz not null,
 used_at timestamptz, revoked_at timestamptz
);
create table public.guardian_sessions (
 token_hash text primary key check(token_hash ~ '^[a-f0-9]{64}$'),
 association_id uuid not null references public.attendee_guardians, expires_at timestamptz not null,
 verified_at timestamptz, revoked_at timestamptz,
 challenge_sid text, challenge_at timestamptz, code_attempts integer not null default 0
);
create table public.guardian_verification_requests (
 id uuid primary key default gen_random_uuid(), association_id uuid not null references public.attendee_guardians,
 phone_digest text not null, ip_digest text not null, created_at timestamptz not null default clock_timestamp()
);
create index guardian_verify_phone_time on public.guardian_verification_requests(phone_digest,created_at);
create index guardian_verify_ip_time on public.guardian_verification_requests(ip_digest,created_at);
create table public.sms_consents (
 id uuid primary key default gen_random_uuid(), association_id uuid not null, event_id uuid not null, endpoint_id uuid not null,
 action text not null check(action in ('opt_in','withdraw')), disclosure text not null,
 disclosure_version text not null, created_at timestamptz not null default clock_timestamp(),
 foreign key(association_id,event_id,endpoint_id) references public.attendee_guardians(id,event_id,endpoint_id)
);
create index sms_consents_latest on public.sms_consents(association_id,created_at desc);
create table public.sms_suppressions (
 sender_scope uuid not null references public.sms_sender_scopes, phone_digest text not null,
 reason text not null, updated_at timestamptz not null default clock_timestamp(), primary key(sender_scope,phone_digest)
);
create table public.sms_inbound_receipts (
 sender_scope uuid not null references public.sms_sender_scopes, provider_sid text not null,
 phone_digest text not null, keyword text not null, received_at timestamptz not null default clock_timestamp(),
 primary key(sender_scope,provider_sid)
);
-- STOP tombstones intentionally have no automatic START deletion path: receipt order is not event order.
create function nightlight_private.sms_member(p_actor uuid,p_event uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.memberships m join public.events e on e.organization_id=m.organization_id
 where e.id=p_event and m.user_id=p_actor and m.active for share of m;
 if not found then raise exception 'Access unavailable' using errcode='42501';end if;
end $$;
create function public.sms_create_invitation(p_actor uuid,p_event uuid,p_attendee uuid,p_endpoint uuid,p_ciphertext text,p_digest text,p_suffix text,p_name text,p_reference text,p_token_hash text) returns uuid
language plpgsql security definer set search_path='' as $$
declare settings public.event_messaging_settings; association uuid; org uuid;
begin
 perform nightlight_private.sms_member(p_actor,p_event);
 perform 1 from public.attendees where id=p_attendee and event_id=p_event for update;
 if not found then raise exception 'Attendee unavailable' using errcode='42501';end if;
 select * into settings from public.event_messaging_settings where event_id=p_event;
 if not found or settings.closed_at is not null or clock_timestamp()>=settings.ends_at then raise exception 'Enrollment unavailable' using errcode='22023';end if;
 org:=settings.organization_id;
 if (select count(*) from public.attendee_guardians where attendee_id=p_attendee and revoked_at is null)>=2 then raise exception 'Two recipients maximum' using errcode='54000';end if;
 if exists(select 1 from public.attendee_guardians g join public.guardian_endpoints ep on ep.id=g.endpoint_id where g.attendee_id=p_attendee and g.revoked_at is null and ep.phone_digest=p_digest) then raise exception 'Recipient already associated' using errcode='22023';end if;
 insert into public.guardian_endpoints(id,organization_id,phone_ciphertext,phone_digest,suffix) values(p_endpoint,org,p_ciphertext,p_digest,p_suffix);
 insert into public.attendee_guardians(organization_id,event_id,attendee_id,endpoint_id,display_name,approved_by,relationship_reference)
 values(org,p_event,p_attendee,p_endpoint,p_name,p_actor,p_reference) returning id into association;
 insert into public.guardian_invitations values(p_token_hash,association,least(clock_timestamp()+interval '7 days',settings.ends_at),null,null);
 return association;
end $$;
create function public.sms_exchange_invitation(p_invite text,p_session text) returns void
language plpgsql security definer set search_path='' as $$
declare invitation public.guardian_invitations; association public.attendee_guardians; ending timestamptz;
begin
 select * into invitation from public.guardian_invitations where token_hash=p_invite;
 if not found then raise exception 'Invitation unavailable' using errcode='42501';end if;
 select * into association from public.attendee_guardians where id=invitation.association_id;
 perform 1 from public.attendees where id=association.attendee_id for update;
 select * into invitation from public.guardian_invitations where token_hash=p_invite for update;
 select ends_at into ending from public.event_messaging_settings where event_id=association.event_id and closed_at is null;
 if ending is null or ending<=clock_timestamp() or invitation.used_at is not null or invitation.revoked_at is not null or invitation.expires_at<=clock_timestamp()
 or exists(select 1 from public.attendee_guardians where id=association.id and revoked_at is not null)
 or exists(select 1 from public.guardian_endpoints where id=association.endpoint_id and revoked_at is not null) then raise exception 'Invitation unavailable' using errcode='42501';end if;
 update public.guardian_invitations set used_at=clock_timestamp() where token_hash=p_invite;
 insert into public.guardian_sessions(token_hash,association_id,expires_at) values(p_session,association.id,least(ending,clock_timestamp()+interval '30 minutes'));
end $$;
-- Private helper locks attendee before session. OTP and approval changes serialize with attendance.
create function nightlight_private.sms_session(p_session text,p_verified boolean) returns public.attendee_guardians
language plpgsql security definer set search_path='' as $$
declare session public.guardian_sessions; association public.attendee_guardians;
begin
 select * into session from public.guardian_sessions where token_hash=p_session;
 select * into association from public.attendee_guardians where id=session.association_id;
 if association.id is null then raise exception 'Session unavailable' using errcode='42501';end if;
 perform 1 from public.attendees where id=association.attendee_id for update;
 select * into session from public.guardian_sessions where token_hash=p_session for update;
 select * into association from public.attendee_guardians where id=session.association_id;
 if session.expires_at<=clock_timestamp() or session.revoked_at is not null or association.revoked_at is not null
 or (p_verified and session.verified_at is null)
 or exists(select 1 from public.guardian_endpoints where id=association.endpoint_id and revoked_at is not null) then raise exception 'Session unavailable' using errcode='42501';end if;
 return association;
end $$;
create function public.sms_begin_verification(p_session text,p_ip_digest text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare association public.attendee_guardians; endpoint public.guardian_endpoints;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-verification-budget',0));
 association:=nightlight_private.sms_session(p_session,false);
 select * into endpoint from public.guardian_endpoints where id=association.endpoint_id;
 if exists(select 1 from public.guardian_verification_requests where association_id=association.id and created_at>clock_timestamp()-interval '1 minute')
 or (select count(*) from public.guardian_verification_requests where phone_digest=endpoint.phone_digest and created_at>clock_timestamp()-interval '1 hour')>=5
 or (select count(*) from public.guardian_verification_requests where ip_digest=p_ip_digest and created_at>clock_timestamp()-interval '1 hour')>=20
 or (select count(*) from public.guardian_verification_requests where created_at>clock_timestamp()-interval '1 hour')>=500 then raise exception 'Try later' using errcode='54000';end if;
 insert into public.guardian_verification_requests(association_id,phone_digest,ip_digest) values(association.id,endpoint.phone_digest,p_ip_digest);
 update public.guardian_sessions set challenge_sid=null,challenge_at=clock_timestamp(),code_attempts=0 where token_hash=p_session;
 return jsonb_build_object('endpoint_id',endpoint.id,'ciphertext',endpoint.phone_ciphertext);
end $$;
create function public.sms_set_challenge(p_session text,p_sid text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform nightlight_private.sms_session(p_session,false);
 if p_sid !~ '^VE[a-fA-F0-9]{32}$' then raise exception 'Invalid verification' using errcode='22023';end if;
 update public.guardian_sessions set challenge_sid=p_sid where token_hash=p_session and challenge_at>clock_timestamp()-interval '1 minute' and challenge_sid is null;
 if not found then raise exception 'Challenge unavailable' using errcode='42501';end if;
end $$;
create function public.sms_check_challenge(p_session text) returns text
language plpgsql security definer set search_path='' as $$
declare sid text;
begin
 perform nightlight_private.sms_session(p_session,false);
 update public.guardian_sessions set code_attempts=code_attempts+1 where token_hash=p_session and challenge_at>clock_timestamp()-interval '10 minutes' and challenge_sid is not null and code_attempts<5 returning challenge_sid into sid;
 if sid is null then raise exception 'Challenge unavailable' using errcode='42501';end if;
 return sid;
end $$;
create function public.sms_verify_session(p_session text,p_sid text) returns void
language plpgsql security definer set search_path='' as $$
declare association public.attendee_guardians;
begin
 association:=nightlight_private.sms_session(p_session,false);
 update public.guardian_sessions set verified_at=clock_timestamp() where token_hash=p_session and challenge_sid=p_sid and challenge_at>clock_timestamp()-interval '10 minutes';
 if not found then raise exception 'Challenge unavailable' using errcode='42501';end if;
 update public.attendee_guardians set verified_at=clock_timestamp() where id=association.id;
end $$;
create function public.sms_guardian_context(p_session text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare association public.attendee_guardians; result jsonb;
begin
 association:=nightlight_private.sms_session(p_session,true);
 select jsonb_build_object('student',association.display_name,'event',s.display_name,'support',s.support_contact,'starts_at',s.starts_at,'ends_at',s.ends_at,'timezone',s.timezone,'suffix',ep.suffix,
 'consent',coalesce((select action from public.sms_consents where association_id=association.id order by created_at desc,id desc limit 1),'none')) into result
 from public.event_messaging_settings s join public.guardian_endpoints ep on ep.id=association.endpoint_id where s.event_id=association.event_id;
 return result;
end $$;
create function public.sms_record_consent(p_session text,p_action text,p_disclosure text) returns void
language plpgsql security definer set search_path='' as $$
declare association public.attendee_guardians;
begin
 association:=nightlight_private.sms_session(p_session,true);
 if p_action not in ('opt_in','withdraw') or p_action is null or length(p_disclosure) not between 20 and 3000 then raise exception 'Invalid consent' using errcode='22023';end if;
 if p_action='opt_in' and not exists(select 1 from public.event_messaging_settings where event_id=association.event_id and closed_at is null and ends_at>clock_timestamp()) then raise exception 'Enrollment closed' using errcode='22023';end if;
 if (select action from public.sms_consents where association_id=association.id order by created_at desc,id desc limit 1)=p_action then return;end if;
 insert into public.sms_consents(association_id,event_id,endpoint_id,action,disclosure,disclosure_version) values(association.id,association.event_id,association.endpoint_id,p_action,p_disclosure,'schoolstub-event-sms-v1');
end $$;
-- Organizer-assisted withdrawal stays available after close, without disclosing student data publicly.
create function public.sms_revoke_association(p_actor uuid,p_association uuid) returns void
language plpgsql security definer set search_path='' as $$
declare association public.attendee_guardians;
begin
 select * into association from public.attendee_guardians where id=p_association;
 perform nightlight_private.sms_member(p_actor,association.event_id);
 perform 1 from public.attendees where id=association.attendee_id for update;
 update public.attendee_guardians set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=p_association;
 update public.guardian_endpoints set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=association.endpoint_id;
 update public.guardian_sessions set revoked_at=coalesce(revoked_at,clock_timestamp()) where association_id=p_association;
 update public.guardian_invitations set revoked_at=coalesce(revoked_at,clock_timestamp()) where association_id=p_association;
 insert into public.sms_consents(association_id,event_id,endpoint_id,action,disclosure,disclosure_version) values(p_association,association.event_id,association.endpoint_id,'withdraw','Organizer recorded withdrawal or endpoint replacement','schoolstub-event-sms-v1');
end $$;
create function public.sms_inbound(p_scope uuid,p_sid text,p_digest text,p_keyword text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_sid !~ '^SM[a-fA-F0-9]{32}$' or p_digest !~ '^[a-f0-9]{64}$' or p_keyword not in ('STOP','START','HELP','OTHER') then raise exception 'Invalid receipt' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sms-suppression:'||p_scope::text||':'||p_digest,0));
 insert into public.sms_inbound_receipts(sender_scope,provider_sid,phone_digest,keyword) values(p_scope,p_sid,p_digest,p_keyword) on conflict do nothing;
 -- Always apply STOP, including duplicate/reordered receipts. START never proves a newer provider unblock.
 if p_keyword='STOP' then
 insert into public.sms_suppressions(sender_scope,phone_digest,reason) values(p_scope,p_digest,'provider_stop') on conflict(sender_scope,phone_digest) do update set reason='provider_stop',updated_at=clock_timestamp();
 end if;
end $$;
create function nightlight_private.sms_eligible(p_association uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.attendee_guardians g join public.guardian_endpoints ep on ep.id=g.endpoint_id
 join public.event_messaging_settings s on s.event_id=g.event_id
 where g.id=p_association and g.revoked_at is null and ep.revoked_at is null and g.verified_at is not null
 and (select action from public.sms_consents where association_id=g.id order by created_at desc,id desc limit 1)='opt_in'
 and not exists(select 1 from public.sms_suppressions x where x.sender_scope=s.sender_scope and x.phone_digest=ep.phone_digest))
$$;
-- RPC-only data: deny every client table operation, including SELECT. Service uses functions too.
do $$declare t text; f record;begin
 foreach t in array array['sms_sender_scopes','event_messaging_settings','guardian_endpoints','attendee_guardians','guardian_invitations','guardian_sessions','guardian_verification_requests','sms_consents','sms_suppressions','sms_inbound_receipts'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 end loop;
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','nightlight_private') and p.proname like 'sms_%' loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);
 execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;

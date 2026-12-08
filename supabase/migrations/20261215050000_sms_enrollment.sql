-- Enrollment confirmation has a distinct consent source, never a fabricated attendance action.
create function nightlight_private.sms_capture_consent() returns trigger
language plpgsql security definer set search_path='' as $$
declare settings public.event_messaging_settings; association public.attendee_guardians; endpoint public.guardian_endpoints; intent uuid;
begin
 if new.action='withdraw' then
 update public.sms_deliveries set state='suppressed',reason='consent_withdrawn' where association_id=new.association_id and state in ('pending','retry_due','review');return new;
 end if;
 select * into settings from public.event_messaging_settings where event_id=new.event_id;
 if settings.event_id is null or settings.mode='disabled' or settings.closed_at is not null or settings.activated_at is null or settings.activated_at>clock_timestamp() or settings.ends_at<=clock_timestamp() then return new;end if;
 select * into association from public.attendee_guardians where id=new.association_id;
 if not nightlight_private.sms_eligible(association.id) then return new;end if;
 select * into endpoint from public.guardian_endpoints where id=new.endpoint_id;
 insert into public.attendance_notice_intents(event_id,attendee_id,source_kind,source_id,revision,kind,disposition)
 values(new.event_id,association.attendee_id,'enrollment',new.id,0,'enrollment','captured') returning id into intent;
 insert into public.sms_deliveries(intent_id,event_id,attendee_id,association_id,endpoint_id,consent_id,sender_scope,phone_digest,kind,student_name,event_name,timezone,deadline)
 values(intent,new.event_id,association.attendee_id,association.id,endpoint.id,new.id,settings.sender_scope,endpoint.phone_digest,'enrollment',association.display_name,settings.display_name,settings.timezone,least(clock_timestamp()+interval '10 minutes',settings.ends_at));
 return new;
end $$;
create trigger sms_capture_consent after insert on public.sms_consents for each row execute function nightlight_private.sms_capture_consent();
revoke all on function nightlight_private.sms_capture_consent() from public,anon,authenticated,service_role;

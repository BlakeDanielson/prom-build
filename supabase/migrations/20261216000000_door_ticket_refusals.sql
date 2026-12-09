-- Door refusals name the ticket holder (Cedar Ridge rehearsal finding, December 5, 2026).
--
-- resolve_ticket refuses a replaced, revoked or unknown credential with one generic error, so a
-- volunteer could not tell whose ticket it was or what to do next. This read-only lookup runs only
-- after that refusal. For a ticket issued for this same event it returns the holder's name and
-- roster ID (which door_snapshot already shows the same caller) and why the ticket no longer works.
-- A credential from another event, or one never issued, returns only 'unknown', so nothing crosses
-- event boundaries. It writes nothing, returns no review notes, contacts or ticket data, and cannot
-- record attendance. resolve_ticket and every attendance function are unchanged.
create function nightlight_private.explain_ticket_refusal(p_event uuid,p_credential text,p_token text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare ticket public.tickets; person public.attendees;
begin
 perform nightlight_private.door_actor(p_event,p_token);
 if p_credential is null or p_credential !~ '^nightlight:v1:[a-f0-9]{64}$' then
  return jsonb_build_object('reason','unknown'); end if;
 select * into ticket from public.tickets where event_id=p_event
  and token_hash=sha256(convert_to(substring(p_credential from length('nightlight:v1:')+1),'UTF8'));
 if not found then return jsonb_build_object('reason','unknown'); end if;
 select * into person from public.attendees where id=ticket.attendee_id and event_id=p_event;
 if not found then return jsonb_build_object('reason','unknown'); end if;
 return jsonb_build_object(
  'reason',case
   when ticket.revoked_at is null then 'active'
   when person.withdrawn_at is not null then 'withdrawn'
   when exists(select 1 from public.tickets t where t.attendee_id=person.id and t.revoked_at is null) then 'replaced'
   else 'revoked' end,
  'name',person.name,
  'external_id',person.external_id);
end $$;
create function public.explain_ticket_refusal(p_event uuid,p_credential text,p_token text default null) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.explain_ticket_refusal(p_event,p_credential,p_token)$$;
revoke all on function nightlight_private.explain_ticket_refusal(uuid,text,text),public.explain_ticket_refusal(uuid,text,text) from public,anon,authenticated;
grant execute on function nightlight_private.explain_ticket_refusal(uuid,text,text),public.explain_ticket_refusal(uuid,text,text) to anon,authenticated;

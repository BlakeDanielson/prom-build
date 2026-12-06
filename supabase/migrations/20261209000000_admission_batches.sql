-- Organizers clear several attendees for admission at once. Each person still gets their own
-- versioned admission review; the batch records who did it, the shared note and the outcome.
-- A person is cleared only if their review is unchanged since the organizer looked and still
-- needs review: holds, people already cleared and withdrawn attendees are skipped, never overridden.
create table public.admission_batches (
 id uuid primary key,
 event_id uuid not null references public.events(id),
 request_id uuid not null,
 actor_user_id uuid not null references auth.users(id),
 note text not null check(length(btrim(note)) between 1 and 300 and note = btrim(note)),
 attendee_ids uuid[] not null,
 expected_versions integer[] not null,
 result jsonb not null,
 recorded_at timestamptz not null default clock_timestamp(),
 unique(event_id,request_id)
);
create index admission_batches_actor_idx on public.admission_batches(actor_user_id);
alter table public.admission_batches enable row level security;
revoke all on public.admission_batches from public,anon,authenticated;
grant select on public.admission_batches to authenticated;
create policy organizer_admission_batches on public.admission_batches for select to authenticated
 using(exists(select 1 from public.events e where e.id=admission_batches.event_id));
create function nightlight_private.keep_admission_batch() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Admission batches are append-only';end $$;
revoke all on function nightlight_private.keep_admission_batch() from public,anon,authenticated;
create trigger keep_admission_batch before update or delete on public.admission_batches for each row execute function nightlight_private.keep_admission_batch();
create trigger refuse_archived before insert on public.admission_batches for each row execute function nightlight_private.refuse_archived();

-- Reviews point at their batch. The batch row is written last, with the outcome, in the same transaction.
alter table public.admission_reviews add column batch_id uuid references public.admission_batches(id) deferrable initially deferred;
create index admission_reviews_batch_idx on public.admission_reviews(batch_id);

create function nightlight_private.clear_admission_batch(p_event uuid,p_attendees uuid[],p_expected integer[],p_note text,p_request uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid; previous public.admission_batches; batch uuid:=gen_random_uuid(); person public.attendees;
 latest public.admission_reviews; expected integer; cleared jsonb:='[]'; skipped jsonb:='[]'; result jsonb;
 note text:=btrim(p_note);
begin
 actor:=nightlight_private.organizer(p_event);
 if p_request is null or p_attendees is null or p_expected is null or note is null or length(note) not between 1 and 300
  or cardinality(p_attendees) not between 1 and 200 or cardinality(p_expected)<>cardinality(p_attendees)
  or array_position(p_attendees,null) is not null or array_position(p_expected,null) is not null
  or exists(select 1 from unnest(p_expected) v where v<0)
  or (select count(distinct x) from unnest(p_attendees) x)<>cardinality(p_attendees) then
  raise exception 'Choose 1–200 different attendees and give a short review note' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event::text||':'||p_request::text,0));
 select * into previous from public.admission_batches where event_id=p_event and request_id=p_request;
 if found then
  if previous.actor_user_id<>actor or previous.note<>note or previous.attendee_ids<>p_attendees
   or previous.expected_versions<>p_expected then raise exception 'Request ID already used' using errcode='22023'; end if;
  return previous.result||jsonb_build_object('outcome','replayed');
 end if;
 if exists(select 1 from public.admission_reviews where event_id=p_event and request_id=p_request) then
  raise exception 'Request ID already used' using errcode='22023'; end if;
 if (select count(*) from public.attendees where event_id=p_event and id=any(p_attendees))<>cardinality(p_attendees) then
  raise exception 'Attendee unavailable' using errcode='42501'; end if;
 -- Same per-attendee lock as attendance and single reviews, taken in a fixed order.
 for person in select * from public.attendees where event_id=p_event and id=any(p_attendees) order by id for update loop
  expected:=p_expected[array_position(p_attendees,person.id)];
  latest:=null;
  select * into latest from public.admission_reviews where attendee_id=person.id order by version desc limit 1;
  if person.withdrawn_at is not null then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','withdrawn'));
  elsif coalesce(latest.version,0)<>expected then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','changed'));
  elsif latest.status='cleared' then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','already_cleared'));
  elsif latest.status='hold' then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('id',person.id,'reason','on_hold'));
  else
   insert into public.admission_reviews(event_id,attendee_id,status,note,version,request_id,actor_user_id,batch_id)
   values(p_event,person.id,'cleared',note,expected+1,gen_random_uuid(),actor,batch);
   cleared:=cleared||jsonb_build_array(jsonb_build_object('id',person.id,'version',expected+1));
  end if;
 end loop;
 result:=jsonb_build_object('cleared',cleared,'skipped',skipped);
 insert into public.admission_batches(id,event_id,request_id,actor_user_id,note,attendee_ids,expected_versions,result)
 values(batch,p_event,p_request,actor,note,p_attendees,p_expected,result);
 return result||jsonb_build_object('outcome','saved');
end $$;
create function public.clear_admission_batch(p_event uuid,p_attendees uuid[],p_expected integer[],p_note text,p_request uuid) returns jsonb
 language sql security invoker set search_path='' as $$select nightlight_private.clear_admission_batch(p_event,p_attendees,p_expected,p_note,p_request)$$;
revoke all on function public.clear_admission_batch(uuid,uuid[],integer[],text,uuid),nightlight_private.clear_admission_batch(uuid,uuid[],integer[],text,uuid) from public,anon,authenticated;
grant execute on function public.clear_admission_batch(uuid,uuid[],integer[],text,uuid),nightlight_private.clear_admission_batch(uuid,uuid[],integer[],text,uuid) to authenticated;

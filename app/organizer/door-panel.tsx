'use client';
import {useCallback, useEffect, useRef, useState} from 'react';
import QrScanner from './qr-scanner';
import type {SupabaseClient} from '@supabase/supabase-js';

type Attendee = {id:string;external_id:string;name:string;version:number;status:'not_arrived'|'inside'|'departed';checked_in_at:string|null;checked_out_at:string|null};
type Snapshot = {event:{name:string;venue:string};operator:string;attendees:Attendee[];as_of:string};
type Pending = {person:Attendee;action:'check_in'|'check_out';request:string;credential?:string};
const statusLabel = {not_arrived:'Not arrived',inside:'Inside',departed:'Departed'};
export default function DoorPanel({db,eventId,token=null}:{db:SupabaseClient;eventId:string;token?:string|null}) {
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null), [query,setQuery]=useState('');
 const [notice,setNotice]=useState(''), [busy,setBusy]=useState(false), [online,setOnline]=useState(true);
 const [confirm,setConfirm]=useState<Pending|null>(null), [pending,setPending]=useState<Pending|null>(null);
 const working=useRef(false), alive=useRef(true), revision=useRef(0);
 const refresh=useCallback(async()=>{
  const request=++revision.current;
  try {
  const {data,error}=await db.rpc('door_snapshot',{p_event:eventId,p_token:token});
  if(!alive.current || request!==revision.current) return;
  if(error) {setSnapshot(null);setNotice(error.code==='42501'?'Access is unavailable. Your link may be expired or revoked. Ask the organizer for help.':'Could not refresh attendance. Check your connection and retry.');return;}
  setSnapshot(data);
  } catch { if(alive.current && request===revision.current){setSnapshot(null);setNotice('Could not refresh attendance. Check your connection and retry.');} }
 },[db,eventId,token]);
 useEffect(()=>{
  alive.current=true;
  const connection=()=>{setOnline(navigator.onLine);if(!navigator.onLine){revision.current++;setSnapshot(null);setConfirm(null);}};
  connection(); void refresh();
  const interval=setInterval(()=>{if(!working.current && navigator.onLine) void refresh();},10000);
  window.addEventListener('offline',connection);window.addEventListener('online',connection);
  return()=>{alive.current=false;revision.current++;clearInterval(interval);window.removeEventListener('offline',connection);window.removeEventListener('online',connection);};
 },[refresh]);
 async function save(attempt:Pending) {
  if(working.current || !navigator.onLine) {setNotice('Offline: nothing can be confirmed until you reconnect.');return;}
  working.current=true;revision.current++;setBusy(true);setConfirm(null);setPending(attempt);setNotice('Saving attendance…');
  try {
   const {data,error}=await db.rpc(attempt.credential?'record_ticket_attendance':'record_attendance',{p_event:eventId,...(attempt.credential?{p_credential:attempt.credential}:{p_attendee:attempt.person.id}),p_action:attempt.action,p_expected_version:attempt.person.version,p_request:attempt.request,p_token:token});
   if(!alive.current)return;
   if(error) {
    if(['42501','40001','22023','23505'].includes(error.code)) {setPending(null);setNotice(error.code==='40001'?'Another device changed this attendee. Review the refreshed status.':error.code==='42501'?'Access unavailable. Ask your organizer to check your pass.':'This action is not allowed. Review the refreshed status.');}
    else {setNotice('Save not confirmed. Retry this same action to safely check its result.');setSnapshot(null);}
   } else {setPending(null);setNotice(`${attempt.person.name}: ${data.action==='check_in'?'check-in':'check-out'} confirmed${data.outcome==='replayed'?' (already saved)':''}. No parent message was sent.`);}
   await refresh();
  } catch {if(alive.current){setSnapshot(null);setNotice('Save not confirmed. Reconnect and retry this same action.');}}
  finally {working.current=false;if(alive.current)setBusy(false);}
 }
 async function scan(credential:string,action:'check_in'|'check_out') {
  if(working.current||pending||!navigator.onLine)return;
  working.current=true;revision.current++;setBusy(true);setConfirm(null);setNotice('Checking QR ticket…');
  try{const {data,error}=await db.rpc('resolve_ticket',{p_event:eventId,p_credential:credential,p_token:token});
   if(!alive.current)return;
   if(error){setNotice('Ticket unavailable: it may be invalid, revoked, for another event, or your access has ended.');return;}
   if((action==='check_in'&&data.version!==0)||(action==='check_out'&&data.version!==1)){setNotice(data.status==='departed'?'This attendee has departed. Re-entry is disabled.':action==='check_in'?'Already checked in. No attendance changed.':'This attendee has not checked in. No attendance changed.');return;}
   setConfirm({person:data,action,request:crypto.randomUUID(),credential});setNotice('Ticket found. Confirm identity and admission requirements before saving.');
  }catch{if(alive.current)setNotice('Could not check ticket. Reconnect and try again.');}
  finally{working.current=false;if(alive.current)setBusy(false);}
 }
 const attendees=snapshot?.attendees??[];
 const filtered=attendees.filter(person=>`${person.name} ${person.external_id}`.toLowerCase().includes(query.toLowerCase().trim()));
 return <section className="door-panel" aria-label="Live attendance">
  <h3>Live check-in &amp; check-out</h3>
  <p>Confirm the attendee’s identity and required permissions before recording admission. Checkout is final; re-entry is disabled. No parent notifications are sent.</p>
  {!online && <p role="alert">Offline. Attendance cannot be confirmed. Nothing is queued automatically.</p>}
  {notice && <p role="status" className="organizer-space-notice">{notice}</p>}
  <button disabled={busy || !online} onClick={()=>{if(!working.current)void refresh();}}>Refresh attendance</button>
  {pending && <div className="organizer-space-banner"><p>Unconfirmed {pending.action==='check_in'?'check-in':'check-out'} for {pending.person.name}. Resolve this before recording another action.</p><button disabled={busy || !online} onClick={()=>void save(pending)}>Retry unconfirmed action</button></div>}
  {snapshot ? <><p><strong>{snapshot.event.name}</strong> · Operator: {snapshot.operator}</p><p className="attendance-counts"><strong>{attendees.filter(p=>p.status==='inside').length} inside</strong> · {attendees.filter(p=>p.status==='not_arrived').length} not arrived · {attendees.filter(p=>p.status==='departed').length} departed</p><p>Last refreshed: {new Date(snapshot.as_of).toLocaleTimeString()} · Refreshes every 10 seconds</p>
   <QrScanner disabled={busy||!!pending||!!confirm||!online} onRead={(credential,action)=>void scan(credential,action)}/><label>Find attendee by name or roster ID<input value={query} onChange={e=>setQuery(e.target.value)} autoComplete="off" /></label>
   {confirm && <div className="organizer-space-banner" role="region" aria-label="Confirm attendance"><h4>{confirm.action==='check_in'?'Check in':'Check out'} {confirm.person.name}?</h4><p>Roster ID: {confirm.person.external_id}{confirm.action==='check_out'?' · This marks the attendee as departed. Re-entry is disabled.':''}</p><button disabled={busy||!online||!!pending} onClick={()=>void save(confirm)}>Confirm {confirm.action==='check_in'?'check-in':'check-out'}</button> <button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button></div>}
   <ul className="roster-list">{filtered.map(person=><li key={person.id}><strong>{person.name}</strong><span>{person.external_id} · {statusLabel[person.status]}</span>{person.checked_in_at&&<span>In: {new Date(person.checked_in_at).toLocaleString()}</span>}{person.checked_out_at&&<span>Out: {new Date(person.checked_out_at).toLocaleString()}</span>}{person.status!=='departed'&&<button disabled={busy||!!pending||!online} onClick={()=>setConfirm({person,action:person.status==='inside'?'check_out':'check_in',request:crypto.randomUUID()})}>{person.status==='inside'?'Check out':'Check in'} {person.name}</button>}</li>)}</ul>{!filtered.length&&<p>No matching attendees.</p>}
  </>:<p>Attendance is unavailable until a fresh authorized connection succeeds.</p>}
 </section>;
}

'use client';
import {useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
type Entry={id:string;attendee_id:string;action:string;actor_label:string;recorded_at:string;ticket_id:string|null};
export default function AttendanceHistory({db,eventId,roster}:{db:SupabaseClient;eventId:string;roster:{id:string;name:string;external_id:string}[]}){
 const [entries,setEntries]=useState<Entry[]>([]),[notice,setNotice]=useState('Loading history…'),[tick,setTick]=useState(0);
 useEffect(()=>{let alive=true;db.from('attendance_log').select('id,attendee_id,action,actor_label,recorded_at,ticket_id').eq('event_id',eventId).order('recorded_at',{ascending:false}).then(({data,error})=>{if(!alive)return;setEntries(error?[]:data??[]);setNotice(error?'History unavailable. Check access and retry.':'');});return()=>{alive=false;};},[db,eventId,tick]);
 return <details><summary>Attendance history</summary><p>Server timestamps and the organizer or volunteer pass used for each action. Records cannot be edited from this workspace.</p><button onClick={()=>setTick(value=>value+1)}>Refresh history</button>{notice&&<p role="status">{notice}</p>}<ul className="roster-list">{entries.map(entry=>{const person=roster.find(p=>p.id===entry.attendee_id);return <li key={entry.id}><strong>{person?.name??'Attendee'} · {entry.action==='check_in'?'Checked in':'Checked out'}</strong><span>{person?.external_id} · {new Date(entry.recorded_at).toLocaleString()} · {entry.actor_label} · {entry.ticket_id?'QR ticket':'Roster lookup'}</span></li>;})}</ul>{!notice&&!entries.length&&<p>No attendance recorded yet.</p>}</details>;
}

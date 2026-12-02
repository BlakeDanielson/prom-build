'use client';
import {FormEvent,useCallback,useEffect,useRef,useState} from 'react';
import {Camera,ScanLine} from 'lucide-react';
import jsQR from 'jsqr';
import {validTicketCredential} from '@/lib/live/tickets';
export default function QrScanner({disabled,onRead,mode,onModeChange,onFind}:{disabled:boolean;mode:'check_in'|'check_out';onModeChange:(mode:'check_in'|'check_out')=>void;onFind:()=>void;onRead:(credential:string,action:'check_in'|'check_out')=>void}){
 const [code,setCode]=useState(''),[running,setRunning]=useState(false),[notice,setNotice]=useState('');
 const video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),generation=useRef(0);
 const stop=useCallback(()=>{generation.current++;if(timer.current)clearTimeout(timer.current);stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;if(video.current)video.current.srcObject=null;setRunning(false);},[]);
 useEffect(()=>{if(disabled)stop();},[disabled,stop]);
 useEffect(()=>{const hidden=()=>{if(document.hidden)stop();};document.addEventListener('visibilitychange',hidden);return()=>{document.removeEventListener('visibilitychange',hidden);stop();};},[stop]);
 function read(value:string){stop();const trimmed=value.trim();if(!validTicketCredential(trimmed)){setNotice('This is not a Nightlight ticket. Try again or use roster lookup.');return;}setCode('');setNotice('QR read. Checking ticket…');onRead(trimmed,mode);}
 async function start(){if(disabled||running)return;stop();const current=generation.current;setRunning(true);setNotice('Allow camera access to scan. Images stay on this device.');try{
  const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
  if(current!==generation.current){media.getTracks().forEach(track=>track.stop());return;}stream.current=media;if(!video.current){stop();return;}video.current.srcObject=media;await video.current.play();
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
  const scan=()=>{if(current!==generation.current||!video.current||!context)return;const source=video.current;if(source.readyState>=2&&source.videoWidth){canvas.width=Math.min(source.videoWidth,960);canvas.height=Math.round(source.videoHeight*canvas.width/source.videoWidth);context.drawImage(source,0,0,canvas.width,canvas.height);const pixels=context.getImageData(0,0,canvas.width,canvas.height);const result=jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});if(result){read(result.data);return;}}timer.current=setTimeout(scan,200);};
  setNotice('Point the camera at one ticket. Scanning stops after each code.');scan();
 }catch{if(current===generation.current){stop();setNotice('Camera unavailable or permission denied. Upload a ticket image, paste its code, or use roster lookup.');}}}
 async function image(file:File|undefined){if(!file||disabled)return;stop();const current=generation.current;setNotice('Reading image locally…');if(file.size>10_000_000||!['image/png','image/jpeg','image/webp'].includes(file.type)){setNotice('Choose a PNG, JPEG or WebP image under 10 MB.');return;}const url=URL.createObjectURL(file);try{const source=new Image();source.src=url;await source.decode();if(current!==generation.current)return;const scale=Math.min(1,1600/Math.max(source.width,source.height)),canvas=document.createElement('canvas');canvas.width=Math.round(source.width*scale);canvas.height=Math.round(source.height*scale);const context=canvas.getContext('2d');if(!context)throw Error();context.drawImage(source,0,0,canvas.width,canvas.height);const pixels=context.getImageData(0,0,canvas.width,canvas.height),result=jsQR(pixels.data,pixels.width,pixels.height);if(result)read(result.data);else setNotice('No QR code found. Try a clearer image or use roster lookup.');}catch{if(current===generation.current)setNotice('Could not read that image. Try another image or use roster lookup.');}finally{URL.revokeObjectURL(url);}}
 function submit(e:FormEvent){e.preventDefault();if(!disabled)read(code);}
 return <section className="qr-scanner" aria-label="Scan QR ticket">
 <div className="scan-mode" role="group" aria-label="Scan mode"><button aria-pressed={mode==='check_in'} disabled={disabled||running} onClick={()=>onModeChange('check_in')}>Check in</button><button className="checkout-mode" aria-pressed={mode==='check_out'} disabled={disabled||running} onClick={()=>onModeChange('check_out')}>Check out</button></div>
 <div className="camera-stage"><video ref={video} muted playsInline className={running?'scanner-video':'scanner-video hidden-video'} aria-label="Ticket camera preview"/>{!running&&<div className="camera-placeholder"><ScanLine aria-hidden="true"/><p>Camera is off. Start when you’re ready.</p></div>}</div>
 {running?<button className="scan-primary" onClick={stop}>Stop camera</button>:<button className="scan-primary" disabled={disabled} onClick={()=>void start()}><Camera aria-hidden="true"/> Start camera</button>}
 <button className="text-button find-attendee" disabled={disabled||running} onClick={onFind}>Find attendee</button>
 <details className="scan-options"><summary>More options</summary><label>Upload ticket image<input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled||running} onChange={e=>{void image(e.target.files?.[0]);e.target.value='';}}/></label><form onSubmit={submit}><label>Scan or paste ticket code<input autoComplete="off" spellCheck={false} maxLength={100} value={code} disabled={disabled||running} onChange={e=>setCode(e.target.value)}/></label><button disabled={disabled||running||!code.trim()}>Look up QR ticket</button></form></details>
 {mode==='check_out'&&<p className="scanner-help">Checkout is final. You’ll confirm each departure.</p>}
 {notice&&<p role="status" className="scanner-help">{notice}</p>}</section>;
}

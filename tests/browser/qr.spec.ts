import {test,expect} from '@playwright/test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QRCodeSVG} from 'qrcode.react';
const event='20000000-0000-0000-0000-000000000001',pass='a'.repeat(64),credential='nightlight:v1:'+'b'.repeat(64);
const svg=renderToStaticMarkup(createElement(QRCodeSVG,{value:credential,size:480,marginSize:4,level:'M'})).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
test('camera decodes QR pixels, stops, and duplicate scans cannot toggle attendance',async({page})=>{
 test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL,'Requires configured test build.');
 await page.addInitScript(({svg})=>{
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
   const canvas=document.createElement('canvas');canvas.width=480;canvas.height=480;const image=new Image();image.src='data:image/svg+xml;base64,'+btoa(svg);await image.decode();canvas.getContext('2d')!.drawImage(image,0,0);return canvas.captureStream(10);
  }});
 },{svg});
 let version=0,resolves=0,saves=0;
 const person=()=>({id:'30000000-0000-0000-0000-000000000001',name:'QR Fictional Guest',external_id:'QR-001',version,admission_status:'cleared',status:['not_arrived','inside','departed'][version],checked_in_at:version?new Date().toISOString():null,checked_out_at:version===2?new Date().toISOString():null});
 await page.route('**/rest/v1/rpc/*',async route=>{
  const args=route.request().postDataJSON(),name=route.request().url().split('/').pop();expect(args.p_token).toBe(pass);expect(args.p_event).toBe(event);
  if(name==='door_snapshot'){await route.fulfill({json:{event:{name:'QR rehearsal',venue:'Hall'},operator:'Test volunteer',as_of:new Date().toISOString(),attendees:[person()]}});return;}
  expect(args.p_credential).toBe(credential);
  if(name==='resolve_ticket'){resolves++;await route.fulfill({json:person()});return;}
  expect(name).toBe('record_ticket_attendance');saves++;expect(args.p_expected_version).toBe(version);version++;await route.fulfill({json:{outcome:'saved',action:args.p_action}});
 });
 await page.goto(`/door?event=${event}#pass=${pass}`);
 await page.getByRole('button',{name:'Start camera',exact:true}).click();
 await expect(page.getByRole('button',{name:'Confirm check-in',exact:true})).toBeVisible();
 expect(saves).toBe(0);expect(resolves).toBe(1);
 await expect(page.getByRole('button',{name:'Stop camera',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Confirm check-in',exact:true}).click();
 await expect(page.getByText(/QR Fictional Guest: check-in confirmed/)).toBeVisible();
 await page.getByRole('button',{name:'Scan next ticket',exact:true}).click();
 await page.getByText('More options',{exact:true}).click();
 await page.getByRole('textbox',{name:'Scan or paste ticket code',exact:true}).fill(credential);
 await page.getByRole('button',{name:'Look up QR ticket',exact:true}).click();
 await expect(page.getByText('Already checked in. No attendance changed.',{exact:true})).toBeVisible();expect(saves).toBe(1);
 await page.getByRole('button',{name:'Check out',exact:true}).click();
 // Decode the same QR from a PNG file through the real image path.
 const png=await page.evaluate(async svg=>{const canvas=document.createElement('canvas');canvas.width=480;canvas.height=480;const image=new Image();image.src='data:image/svg+xml;base64,'+btoa(svg);await image.decode();canvas.getContext('2d')!.drawImage(image,0,0);return canvas.toDataURL().split(',')[1];},svg);
 await page.getByLabel('Upload ticket image',{exact:true}).setInputFiles({name:'fictional-ticket.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await expect(page.getByRole('button',{name:'Confirm check-out',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Confirm check-out',exact:true}).click();
 await expect(page.getByText('QR-001 · Departed',{exact:true})).toBeVisible();expect(saves).toBe(2);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('camera denial and foreign codes fail without attendance writes',async({page})=>{
 test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL,'Requires configured test build.');
 await page.addInitScript(()=>{Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{throw new DOMException('Denied','NotAllowedError');}});});
 let lookups=0;
 await page.route('**/rest/v1/rpc/*',async route=>{
  if(route.request().url().endsWith('/door_snapshot'))await route.fulfill({json:{event:{name:'Test event'},operator:'Test volunteer',as_of:new Date().toISOString(),attendees:[]}});
  else{expect(route.request().url()).toContain('resolve_ticket');lookups++;await route.fulfill({status:400,json:{code:'22023',message:'Ticket unavailable'}});}
 });
 await page.goto(`/door?event=${event}#pass=${pass}`);
 await page.getByRole('button',{name:'Start camera',exact:true}).click();await expect(page.getByText(/Camera unavailable or permission denied/)).toBeVisible();
 await page.getByText('More options',{exact:true}).click();
 await page.getByRole('textbox',{name:'Scan or paste ticket code',exact:true}).fill('https://unrelated.example/ticket');await page.getByRole('button',{name:'Look up QR ticket',exact:true}).click();await expect(page.getByText(/This is not a Schoolstub ticket/)).toBeVisible();expect(lookups).toBe(0);
 await page.getByRole('textbox',{name:'Scan or paste ticket code',exact:true}).fill(credential);await page.getByRole('button',{name:'Look up QR ticket',exact:true}).click();await expect(page.getByText(/Ticket unavailable: it may be invalid/)).toBeVisible();expect(lookups).toBe(1);await expect(page.getByRole('button',{name:/Confirm check/})).toHaveCount(0);
});

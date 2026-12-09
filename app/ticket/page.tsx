'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { QRCodeCanvas } from 'qrcode.react';
import { validTicketCredential } from '@/lib/live/tickets';
import { problemCode } from '@/lib/live/diagnostics';
import { reportProblem } from '@/lib/live/report';
import '../organizer/workspace.css';
type Card = {
  name: string;
  external_id: string;
  event_name: string;
  event_date: string;
  venue: string;
};
// The QR is the credential already in the private link, so it can be shown without a connection.
// Only the door scan decides admission; an unverified code is labelled and never shows card details.
type Check =
  | 'checking'
  | 'verified'
  | 'unverified'
  | 'timed_out'
  | 'invalid'
  | 'bad_link'
  | 'unconfigured';
// A check on a weak venue connection gives up after this long and still shows the code, so a
// family is never left waiting on a spinner at the door.
const TICKET_CHECK_TIMEOUT_MS = 8000;
const notices: Record<Check, string> = {
  checking: 'Checking your ticket…',
  verified: 'Save the QR image before you travel. Keep this link private.',
  unverified:
    'You appear to be offline, so this ticket has not been re-checked. You can still show the code; staff will check it at the door.',
  timed_out:
    'The connection is slow, so this ticket has not been re-checked. You can still show the code; staff will check it at the door.',
  invalid: 'Ticket unavailable. It may have been replaced or revoked. Contact your organizer.',
  bad_link: 'Ticket unavailable. Open the full private link from your organizer.',
  unconfigured: 'Ticket service is not configured. Contact your organizer.',
};
// States in which the QR stays on screen: only the database's own refusal hides it.
const codeShown = new Set<Check>(['checking', 'verified', 'unverified', 'timed_out']);
export default function MobileTicket() {
  const [card, setCard] = useState<Card | null>(null),
    [credential, setCredential] = useState(''),
    [check, setCheck] = useState<Check>('checking'),
    [concealed, setConcealed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    revision = useRef(0);
  const load = useCallback(async () => {
    const rev = ++revision.current;
    const code = new URLSearchParams(window.location.hash.slice(1)).get('code') ?? '';
    setCredential(code);
    setCard(null);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) {
      setCheck('unconfigured');
      return;
    }
    if (!validTicketCredential(code)) {
      setCheck('bad_link');
      return;
    }
    if (!navigator.onLine) {
      setCheck('unverified');
      return;
    }
    setCheck('checking');
    const timeout = new AbortController(),
      timer = setTimeout(() => timeout.abort(), TICKET_CHECK_TIMEOUT_MS);
    try {
      const db = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
      });
      const request = db.rpc('mobile_ticket', { p_credential: code });
      const { data, error } = await request.abortSignal(timeout.signal);
      if (rev !== revision.current) return;
      if (timeout.signal.aborted) {
        reportProblem({
          area: 'ticket.check',
          code: 'timeout',
          role: 'public',
          online: navigator.onLine,
        });
        setCheck('timed_out');
        return;
      }
      // Only the database's own rejection withdraws the code; a failed connection proves nothing.
      if (error) {
        // A replaced or revoked ticket is expected; only service failures are reported.
        if (error.code !== '22023')
          reportProblem({
            area: 'ticket.check',
            code: problemCode(error),
            role: 'public',
            online: navigator.onLine,
          });
        setCheck(error.code === '22023' ? 'invalid' : 'unverified');
        return;
      }
      if (
        !data ||
        !['name', 'external_id', 'event_name', 'event_date', 'venue'].every(
          (k) => typeof data[k] === 'string',
        )
      ) {
        reportProblem({
          area: 'ticket.check',
          code: 'invalid_response',
          role: 'public',
          online: navigator.onLine,
        });
        setCheck('invalid');
        return;
      }
      setCard(data);
      setCheck('verified');
    } catch {
      reportProblem({
        area: 'ticket.check',
        code: 'network',
        role: 'public',
        online: navigator.onLine,
      });
      const result = timeout.signal.aborted ? 'timed_out' : 'unverified';
      if (rev === revision.current) setCheck(result);
    } finally {
      clearTimeout(timer);
    }
  }, []);
  useEffect(() => {
    void load();
    const visible = () => {
      if (document.visibilityState === 'visible') {
        setConcealed(false);
        void load();
      } else {
        revision.current++;
        setConcealed(true);
      }
    };
    window.addEventListener('hashchange', load);
    window.addEventListener('online', load);
    window.addEventListener('offline', load);
    document.addEventListener('visibilitychange', visible);
    return () => {
      revision.current++;
      window.removeEventListener('hashchange', load);
      window.removeEventListener('online', load);
      window.removeEventListener('offline', load);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [load]);
  const showCode = !concealed && codeShown.has(check);
  function download() {
    if (!canvas.current) return;
    const a = document.createElement('a');
    a.href = canvas.current.toDataURL('image/png');
    a.download = 'schoolstub-private-ticket.png';
    a.click();
  }
  return (
    <main className="organizer-space mobile-ticket">
      <h1>Your Schoolstub ticket</h1>
      <p role="status">{notices[check]}</p>
      {showCode && (
        <>
          <div className="ticket-card">
            {card ? (
              <>
                <h2>{card.event_name}</h2>
                <p>
                  {card.event_date} · {card.venue}
                </p>
                <strong>{card.name}</strong>
                <p>{card.external_id}</p>
              </>
            ) : (
              <h2>{check === 'checking' ? 'Checking ticket…' : 'Not re-checked'}</h2>
            )}
            <QRCodeCanvas
              ref={canvas}
              value={credential}
              size={320}
              marginSize={4}
              level="M"
              title="Your private ticket QR"
            />
            <p>Present this code to event staff.</p>
          </div>
          <button onClick={download}>Save QR image</button>
          <button className="secondary-button" onClick={() => window.print()}>
            Print ticket
          </button>
          <p>
            On a phone, save the downloaded image to Photos or keep a screenshot. Saved images still
            need a valid ticket when scanned.
          </p>
          <p>
            Your ticket does not confirm payment or permissions. Admission requires organizer
            clearance and an identity check.
          </p>
        </>
      )}
      <button className="text-button" onClick={() => void load()}>
        Refresh ticket
      </button>
      <p>Wrong attendee or lost ticket? Contact the organizer for a replacement.</p>
    </main>
  );
}

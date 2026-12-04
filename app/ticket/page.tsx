'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { QRCodeCanvas } from 'qrcode.react';
import { validTicketCredential } from '@/lib/live/tickets';
import '../organizer/workspace.css';
type Card = {
  name: string;
  external_id: string;
  event_name: string;
  event_date: string;
  venue: string;
};
export default function MobileTicket() {
  const [card, setCard] = useState<Card | null>(null),
    [credential, setCredential] = useState(''),
    [notice, setNotice] = useState('Loading your ticket…');
  const canvas = useRef<HTMLCanvasElement>(null),
    revision = useRef(0);
  const load = useCallback(async () => {
    const rev = ++revision.current;
    setCard(null);
    const code = new URLSearchParams(window.location.hash.slice(1)).get('code') ?? '';
    setCredential(code);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) {
      setNotice('Ticket service is not configured. Contact your organizer.');
      return;
    }
    if (!validTicketCredential(code)) {
      setNotice('Ticket unavailable. Open the full private link from your organizer.');
      return;
    }
    if (!navigator.onLine) {
      setNotice('Connect to the internet to refresh your ticket, or use your saved QR image.');
      return;
    }
    setNotice('Checking your ticket…');
    try {
      const db = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
      });
      const { data, error } = await db.rpc('mobile_ticket', { p_credential: code });
      if (rev !== revision.current) return;
      if (
        error ||
        !data ||
        !['name', 'external_id', 'event_name', 'event_date', 'venue'].every(
          (k) => typeof data[k] === 'string',
        )
      )
        throw new Error();
      setCard(data);
      setNotice('Save the QR image before you travel. Keep this link private.');
    } catch {
      if (rev === revision.current) {
        setCard(null);
        setNotice(
          'Ticket unavailable. It may have been replaced or revoked. Contact your organizer.',
        );
      }
    }
  }, []);
  useEffect(() => {
    void load();
    const visible = () => {
      if (document.visibilityState === 'visible') void load();
      else {
        revision.current++;
        setCard(null);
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
      <p role="status">{notice}</p>
      {card && (
        <>
          <div className="ticket-card">
            <h2>{card.event_name}</h2>
            <p>
              {card.event_date} · {card.venue}
            </p>
            <strong>{card.name}</strong>
            <p>{card.external_id}</p>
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

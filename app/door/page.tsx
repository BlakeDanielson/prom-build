'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import SchoolstubMark from '../schoolstub-mark';
import DoorPanel from '../organizer/door-panel';
import '../organizer/workspace.css';
export default function VolunteerDoor() {
  const [locked, setLocked] = useState(false),
    [kept, setKept] = useState(true);
  const [access, setAccess] = useState<{ event: string; token: string } | null>(null),
    [ready, setReady] = useState(false);
  const [db] = useState(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    return url && key
      ? createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        })
      : null;
  });
  useEffect(() => {
    const event = new URLSearchParams(window.location.search).get('event');
    const token = new URLSearchParams(window.location.hash.slice(1)).get('pass');
    if (event && /^[0-9a-f-]{36}$/i.test(event)) {
      const key = `nightlight-door:${event}`;
      try {
        // Kept for this device, not this tab: phones discard idle tabs and their session storage.
        if (token && /^[0-9a-f]{64}$/.test(token)) {
          localStorage.setItem(key, token);
          if (localStorage.getItem(key) !== token) throw new Error('Storage unavailable');
        }
        const saved = token ?? localStorage.getItem(key);
        if (saved && /^[0-9a-f]{64}$/.test(saved)) setAccess({ event, token: saved });
      } catch {
        if (token && /^[0-9a-f]{64}$/.test(token)) {
          setAccess({ event, token });
          setKept(false);
        }
      }
    }
    // Fragments never reach the server; remove the credential from the address bar after receipt.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setReady(true);
  }, []);
  useEffect(() => {
    if (!access || !kept || locked) return;
    // Ending the session in another tab ends it here, once no save is unresolved.
    const check = () => {
      try {
        if (localStorage.getItem(`nightlight-door:${access.event}`) === null) setAccess(null);
      } catch {}
    };
    check();
    window.addEventListener('storage', check);
    return () => window.removeEventListener('storage', check);
  }, [access, kept, locked]);
  function leave() {
    if (access) {
      try {
        localStorage.removeItem(`nightlight-door:${access.event}`);
      } catch {}
    }
    setAccess(null);
  }
  return (
    <main className="organizer-space scanner-workspace">
      <header className="organizer-space-header">
        <span className="live-brand">
          <SchoolstubMark /> Schoolstub
        </span>
        <span>Volunteer door access</span>
        {access && (
          <button disabled={locked} onClick={leave}>
            End this device session
          </button>
        )}
      </header>
      {!access && <h1>A warm welcome. A clear headcount.</h1>}
      <p className="organizer-space-banner">
        Early access · Use fictional attendees until your pilot is approved. Agreements and parent
        notifications are not enabled.
      </p>
      {access && !kept && (
        <p role="alert" className="organizer-space-banner">
          This device cannot keep your volunteer link. Reloading or closing this page will end door
          access here, so keep this page open and keep the link from your organizer.
        </p>
      )}
      {!ready ? (
        <p>Opening your access link…</p>
      ) : !db ? (
        <p>Door access is not configured yet.</p>
      ) : access ? (
        <DoorPanel
          key={`${access.event}:${access.token}`}
          db={db}
          eventId={access.event}
          token={access.token}
          onLockChange={setLocked}
        />
      ) : (
        <section className="organizer-space-card">
          <h2>Open your private volunteer link</h2>
          <p>
            Ask your event organizer for a link assigned to you. It gives access to one event and
            expires automatically.
          </p>
        </section>
      )}
    </main>
  );
}

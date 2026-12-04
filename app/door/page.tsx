'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import SchoolstubMark from '../schoolstub-mark';
import DoorPanel from '../organizer/door-panel';
import '../organizer/workspace.css';
export default function VolunteerDoor() {
  const [locked, setLocked] = useState(false);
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
      try {
        if (token && /^[0-9a-f]{64}$/.test(token))
          sessionStorage.setItem(`nightlight-door:${event}`, token);
        const saved = token ?? sessionStorage.getItem(`nightlight-door:${event}`);
        if (saved && /^[0-9a-f]{64}$/.test(saved)) setAccess({ event, token: saved });
      } catch {
        if (token && /^[0-9a-f]{64}$/.test(token)) setAccess({ event, token });
      }
    }
    // Fragments never reach the server; remove the credential from the address bar after receipt.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setReady(true);
  }, []);
  function leave() {
    if (access) {
      try {
        sessionStorage.removeItem(`nightlight-door:${access.event}`);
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

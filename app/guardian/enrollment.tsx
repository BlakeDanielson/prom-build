'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import '../organizer/workspace.css';
type Context = {
  student: string;
  event: string;
  support: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  suffix: string;
  consent: string;
};
export default function GuardianEnrollment() {
  const [invite, setInvite] = useState(''),
    [stage, setStage] = useState<'invite' | 'verify' | 'consent'>('invite'),
    [context, setContext] = useState<Context | null>(null),
    [disclosure, setDisclosure] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [checked, setChecked] = useState(false),
    [code, setCode] = useState('');
  useEffect(() => {
    const value = new URLSearchParams(location.hash.slice(1)).get('invite');
    if (value) {
      setInvite(value);
      history.replaceState(null, '', location.pathname);
    }
  }, []);
  async function call(action: string, extra: Record<string, unknown> = {}) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch('/api/guardians', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const result = await response.json();
      setNotice(result.message);
      if (response.ok) {
        if (action === 'exchange') setStage('verify');
        if (result.context) {
          setContext(result.context);
          setDisclosure(result.disclosure);
          setStage('consent');
        }
        if (action === 'consent') setChecked(false);
      }
    } catch {
      setNotice(
        'Connection interrupted. Check your subscription before repeating an action. Contact your organizer to withdraw.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="live-app" style={{ maxWidth: 640, margin: 'auto', padding: 24 }}>
      <Link href="/">Schoolstub</Link>
      <h1>Parent arrival and departure updates</h1>
      <p>Optional event texts. A departure record does not confirm pickup or arrival home.</p>
      <p role="status" aria-live="polite">
        {notice}
      </p>
      {stage === 'invite' && (
        <section>
          <h2>Private invitation</h2>
          <p>
            Your organizer must approve your relationship and the exact phone number. Verification
            cannot transfer an invitation to another phone.
          </p>
          <button
            disabled={busy || !invite}
            onClick={() => call('exchange', { invitation: invite })}
          >
            Open invitation
          </button>
          <button disabled={busy} onClick={() => call('context')}>
            Check existing session
          </button>
        </section>
      )}
      {stage === 'verify' && (
        <section>
          <h2>Verify your approved phone</h2>
          <p>
            Request a code only if you want to verify your phone. Student details stay hidden until
            verification. To use a different number, contact your organizer.
          </p>
          <button disabled={busy} onClick={() => call('challenge', { requested: true })}>
            Text me a verification code
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void call('verify', { code });
            }}
          >
            <label>
              Verification code
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                required
              />
            </label>
            <button disabled={busy}>Verify code</button>
          </form>
        </section>
      )}
      {stage === 'consent' && context && (
        <section>
          <h2>
            {context.student} · {context.event}
          </h2>
          <p>
            Approved phone ending {context.suffix}. Current consent: {context.consent}.
          </p>
          <p>
            Notice window: {context.starts_at} through {context.ends_at}, plus 30 minutes (
            {context.timezone}).
          </p>
          <p>{disclosure}</p>
          <p>
            Read our <a href="https://schoolstub.com/terms/">terms</a> and{' '}
            <a href="https://schoolstub.com/privacy/">privacy policy</a>.
          </p>
          <p>Event support: {context.support}</p>
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />{' '}
            I choose event attendance texts for this student and phone.
          </label>
          <div>
            <button
              disabled={busy || !checked}
              onClick={() => call('consent', { choice: 'opt_in', confirmed: true })}
            >
              Opt in to this event
            </button>
            <button disabled={busy} onClick={() => call('consent', { choice: 'withdraw' })}>
              Decline or withdraw consent
            </button>
            <button disabled={busy} onClick={() => call('context')}>
              Refresh subscription
            </button>
          </div>
        </section>
      )}
      <section>
        <h2>Stop texts or change a number</h2>
        <p>
          Reply STOP to the sending number at any time, including after enrollment closes. STOP
          applies across events using that sender. START alone does not renew event consent.
        </p>
        <p>
          If your invitation or session has expired, ask your event organizer to record withdrawal
          or revoke the old phone association. This remains available while sending is paused. A
          replacement phone needs a new reviewed invitation. Messages already in transit may arrive.
        </p>
        <p>
          For urgent concerns, use your event’s established contact process. This is not an
          emergency service.
        </p>
      </section>
    </main>
  );
}

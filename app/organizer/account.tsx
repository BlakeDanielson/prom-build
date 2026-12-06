'use client';
import { FormEvent, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { authMessage, passwordProblem } from '@/lib/live/account';

/** Where Supabase Auth sends people back to from reset, invitation and confirmation emails. */
export function organizerUrl() {
  return `${window.location.origin}/organizer`;
}

/** Sets a new password for the signed-in organizer. */
export function PasswordForm({
  db,
  submitLabel = 'Save password',
  onSaved,
  disabled,
}: {
  db: SupabaseClient;
  submitLabel?: string;
  onSaved: () => void;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const element = e.currentTarget,
      form = new FormData(element);
    const password = String(form.get('newPassword'));
    const problem = passwordProblem(password, String(form.get('confirmPassword')));
    if (problem) {
      setMessage(problem);
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const { error } = await db.auth.updateUser({ password });
      if (error) setMessage(authMessage(error, 'password'));
      else {
        element.reset();
        onSaved();
      }
    } catch {
      setMessage('Connection interrupted. Your password may not have changed; try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save}>
      <label>
        New password
        <input
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
        />
      </label>
      <label>
        Confirm new password
        <input
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
        />
      </label>
      <p className="scanner-help">At least 12 characters. A short phrase is easy to remember.</p>
      <button disabled={busy || disabled}>{busy ? 'Saving…' : submitLabel}</button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}

/** Shown after following a reset or invitation link, before the workspace. */
export function ChoosePassword({
  db,
  reason,
  email,
  onDone,
}: {
  db: SupabaseClient;
  reason: 'recovery' | 'invite';
  email?: string;
  onDone: (saved: boolean) => void;
}) {
  return (
    <section className="organizer-space-card signin-card">
      <h1>{reason === 'recovery' ? 'Choose a new password' : 'Welcome to Schoolstub'}</h1>
      <p>
        {reason === 'recovery'
          ? `You followed a password reset link${email ? ` for ${email}` : ''}. Choose a new password to finish.`
          : `Choose a password${email ? ` for ${email}` : ''} so you can sign in next time.`}
      </p>
      <PasswordForm db={db} submitLabel="Save new password" onSaved={() => onDone(true)} />
      <button type="button" className="text-button" onClick={() => onDone(false)}>
        Not now
      </button>
    </section>
  );
}

type Mode = 'signin' | 'reset' | 'signup';
const cooldownSeconds = 60;

export function SignInCard({
  db,
  initialMode = 'signin',
  initialMessage = '',
}: {
  db: SupabaseClient;
  initialMode?: Mode;
  initialMessage?: string;
}) {
  const [mode, setMode] = useState<Mode>(initialMode),
    [email, setEmail] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(initialMessage),
    // The address waiting for its confirmation link, after sign-up or an unconfirmed sign-in.
    [confirming, setConfirming] = useState(''),
    [waitUntil, setWaitUntil] = useState(0),
    [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (waitUntil <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [waitUntil, now]);
  const wait = Math.max(0, Math.ceil((waitUntil - now) / 1000));
  function holdBack() {
    setWaitUntil(Date.now() + cooldownSeconds * 1000);
    setNow(Date.now());
  }

  function switchTo(next: Mode) {
    setMode(next);
    setConfirming('');
    setMessage('');
  }
  async function attempt(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch {
      setMessage('Unable to connect. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get('password'));
    void attempt(async () => {
      const address = email.trim();
      const { error } = await db.auth.signInWithPassword({ email: address, password });
      if (error?.code === 'email_not_confirmed') {
        setConfirming(address);
        setMessage('Confirm your email first: open the link we sent when you created the account.');
      } else if (error?.status === 429) setMessage(authMessage(error, 'reset'));
      else if (error)
        setMessage(
          'Sign-in failed. Check your email and password, or use “Forgot your password?”.',
        );
    });
  }
  function requestReset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (wait) return;
    void attempt(async () => {
      const address = email.trim();
      const { error } = await db.auth.resetPasswordForEmail(address, {
        redirectTo: organizerUrl(),
      });
      if (error) setMessage(authMessage(error, 'reset'));
      else {
        // The same answer whether or not an account exists, so addresses cannot be probed.
        setMessage(
          `If an organizer account uses ${address}, a reset link is on its way. It works once; check spam if it does not arrive in a few minutes.`,
        );
        holdBack();
      }
    });
  }
  function signUp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get('newPassword'));
    const problem = passwordProblem(password, String(form.get('confirmPassword')));
    if (problem) {
      setMessage(problem);
      return;
    }
    void attempt(async () => {
      const address = email.trim();
      const { data, error } = await db.auth.signUp({
        email: address,
        password,
        options: { emailRedirectTo: organizerUrl() },
      });
      if (error) setMessage(authMessage(error, 'signup'));
      // With email confirmation off, the new organizer is signed in straight away.
      else if (!data.session) {
        setConfirming(address);
        holdBack();
      }
    });
  }
  function resend() {
    if (wait) return;
    void attempt(async () => {
      const { error } = await db.auth.resend({
        type: 'signup',
        email: confirming,
        options: { emailRedirectTo: organizerUrl() },
      });
      if (error) setMessage(authMessage(error, 'resend'));
      else {
        setMessage(`Another confirmation link is on its way to ${confirming}.`);
        holdBack();
      }
    });
  }

  const emailField = (
    <label>
      Email
      <input
        name="email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </label>
  );
  const status = message && <p role="status">{message}</p>;
  const resendButton = confirming && (
    <button type="button" className="secondary-button" disabled={busy || wait > 0} onClick={resend}>
      {wait ? `Resend in ${wait}s` : 'Resend confirmation email'}
    </button>
  );
  const back = (
    <button type="button" className="text-button" onClick={() => switchTo('signin')}>
      Back to sign in
    </button>
  );
  if (mode === 'signup' && confirming)
    return (
      <section className="organizer-space-card signin-card">
        <h1>Check your email</h1>
        <p>
          We sent a confirmation link to <strong>{confirming}</strong>. Open it on this device to
          finish setting up your account. It can take a few minutes; check spam too.
        </p>
        <p>
          If you already have an account with this email, sign in or reset your password instead.
        </p>
        {resendButton}
        {status}
        {back}
      </section>
    );
  return (
    <section className="organizer-space-card signin-card">
      {mode === 'signin' ? (
        <>
          <h1>Welcome, organizers.</h1>
          <p>Sign in to prepare your event and manage attendance.</p>
          <form onSubmit={signIn}>
            {emailField}
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
          {status}
          {resendButton}
          <button type="button" className="text-button" onClick={() => switchTo('reset')}>
            Forgot your password?
          </button>
          <p>
            New to Schoolstub?{' '}
            <button type="button" className="text-button" onClick={() => switchTo('signup')}>
              Create an organizer account
            </button>
          </p>
        </>
      ) : mode === 'reset' ? (
        <>
          <h1>Reset your password</h1>
          <p>Enter the email you sign in with. We will send a link to choose a new password.</p>
          <form onSubmit={requestReset}>
            {emailField}
            <button disabled={busy || wait > 0}>
              {busy ? 'Sending…' : wait ? `Send again in ${wait}s` : 'Send reset link'}
            </button>
          </form>
          {status}
          {back}
        </>
      ) : (
        <>
          <h1>Create an organizer account</h1>
          <p>
            For parent volunteers and staff running an event. Families and door volunteers do not
            need an account. If your team already uses Schoolstub, ask them to invite this email.
          </p>
          <form onSubmit={signUp}>
            {emailField}
            <label>
              New password
              <input
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={12}
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                minLength={12}
                required
              />
            </label>
            <p className="scanner-help">
              At least 12 characters. A short phrase is easy to remember.
            </p>
            <button disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
          </form>
          {status}
          {back}
        </>
      )}
    </section>
  );
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  addressWithoutAuth,
  authMessage,
  linkFailureCode,
  passwordProblem,
  readAuthRedirect,
  redirectMessage,
  signedInRedirectMessage,
} from '../lib/live/account';

test('email-link results are read without keeping tokens', () => {
  assert.deepEqual(readAuthRedirect('#access_token=x&refresh_token=y&type=recovery', ''), {
    kind: 'recovery',
  });
  assert.deepEqual(readAuthRedirect('#access_token=x&type=invite', ''), { kind: 'invite' });
  assert.deepEqual(readAuthRedirect('#access_token=x&type=signup', ''), { kind: 'signup' });
  assert.equal(readAuthRedirect('#access_token=x&type=magiclink', ''), null);
  assert.equal(readAuthRedirect('#type=recovery', ''), null);
  assert.equal(readAuthRedirect('', '?site=x'), null);
  assert.deepEqual(readAuthRedirect('#error=access_denied&error_code=otp_expired', ''), {
    kind: 'error',
    code: 'otp_expired',
  });
  assert.deepEqual(readAuthRedirect('', '?error=server_error'), {
    kind: 'error',
    code: 'server_error',
  });
  assert.equal(
    (readAuthRedirect(`#error_code=${'x'.repeat(200)}`, '') as { code: string }).code.length,
    64,
  );
});

test('direct email links carry a token hash for the app to verify', () => {
  const hash = 'a'.repeat(56);
  for (const type of ['recovery', 'invite', 'signup', 'email'] as const) {
    assert.deepEqual(readAuthRedirect(`#token_hash=${hash}&type=${type}`, ''), {
      kind: 'verify',
      type,
      tokenHash: hash,
    });
    assert.deepEqual(readAuthRedirect('', `?token_hash=${hash}&type=${type}`), {
      kind: 'verify',
      type,
      tokenHash: hash,
    });
  }
  // The fragment wins over the query string, and PKCE-style hashes are accepted.
  assert.deepEqual(readAuthRedirect('#token_hash=pkce_abc12345&type=email', '?type=recovery'), {
    kind: 'verify',
    type: 'email',
    tokenHash: 'pkce_abc12345',
  });
  // Unknown types and malformed hashes are refused without being sent anywhere.
  for (const [h, q] of [
    [`#token_hash=${hash}&type=magiclink`, ''],
    [`#token_hash=${hash}`, ''],
    ['#token_hash=short&type=recovery', ''],
    ['', `?token_hash=${'b'.repeat(257)}&type=recovery`],
    ['', '?token_hash=%3Cscript%3E12345&type=recovery'],
  ])
    assert.deepEqual(readAuthRedirect(h, q), { kind: 'error', code: 'invalid_link' });
  // Provider errors still win.
  assert.deepEqual(
    readAuthRedirect(`#token_hash=${hash}&type=recovery`, '?error_code=otp_expired'),
    {
      kind: 'error',
      code: 'otp_expired',
    },
  );
});

test('email-link tokens and errors leave the address, other context stays', () => {
  const base = 'https://app.example.test/organizer';
  assert.equal(addressWithoutAuth(`${base}#token_hash=abc12345&type=recovery`), '/organizer');
  assert.equal(addressWithoutAuth(`${base}?token_hash=abc12345&type=signup`), '/organizer');
  assert.equal(
    addressWithoutAuth(`${base}?site=cedar&token_hash=abc12345&type=email&event=e1`),
    '/organizer?site=cedar&event=e1',
  );
  assert.equal(
    addressWithoutAuth(`${base}?error=access_denied&error_code=otp_expired&error_description=x`),
    '/organizer',
  );
  assert.equal(
    addressWithoutAuth(`${base}#error=access_denied&error_code=otp_expired`),
    '/organizer',
  );
  // A `type` without a token hash is not ours to remove, and unrelated fragments stay.
  assert.equal(addressWithoutAuth(`${base}?type=other#section`), '/organizer?type=other#section');
});

test('failed email-link checks get plain messages without provider text', () => {
  assert.equal(linkFailureCode({ code: 'otp_expired', status: 403 }), 'otp_expired');
  assert.equal(linkFailureCode({ status: 0, name: 'AuthRetryableFetchError' }), 'network');
  assert.equal(linkFailureCode({ status: 503, name: 'AuthRetryableFetchError' }), 'network');
  assert.equal(linkFailureCode({ code: 'Token has expired', status: 403 }), 'verify_failed');
  assert.equal(linkFailureCode(null), 'verify_failed');
  assert.equal(
    redirectMessage('otp_expired'),
    'That email link has expired or was already used. Request a new one below.',
  );
  assert.match(redirectMessage('verify_failed'), /could not be used/);
  assert.match(redirectMessage('network'), /Check your connection/);
  assert.match(signedInRedirectMessage('otp_expired'), /still signed in/);
  assert.match(signedInRedirectMessage('network'), /could not be checked. You are still signed in/);
});

test('auth email templates link straight to the app with a token hash', () => {
  const dir = new URL('../supabase/templates/', import.meta.url);
  const expected: Record<string, string> = {
    'confirm-signup.html': 'email',
    'reset-password.html': 'recovery',
    'invite.html': 'invite',
  };
  const files = readdirSync(dir).filter((f) => f.endsWith('.html'));
  assert.deepEqual(files.sort(), Object.keys(expected).sort());
  for (const file of files) {
    const html = readFileSync(new URL(file, dir), 'utf8');
    const link = `{{ .SiteURL }}#token_hash={{ .TokenHash }}&type=${expected[file]}`;
    assert.ok(html.includes(`href="${link}"`), file);
    // Never the Supabase-hosted verify link, and no other link domain.
    assert.ok(!html.includes('ConfirmationURL'), file);
    assert.ok(!/supabase\.co|https?:\/\//.test(html), file);
    assert.match(html, /Schoolstub/);
  }
});

test('passwords and auth refusals get plain messages', () => {
  assert.equal(passwordProblem('a'.repeat(12), 'a'.repeat(12)), null);
  assert.ok(passwordProblem('a'.repeat(11), 'a'.repeat(11)));
  assert.ok(passwordProblem('a'.repeat(12), 'b'.repeat(12)));
  assert.match(authMessage({ status: 429 }, 'reset'), /Too many emails/);
  assert.match(authMessage({ code: 'weak_password' }, 'password'), /stronger/);
  assert.match(authMessage({ code: 'signup_disabled' }, 'signup'), /not open/);
  assert.match(authMessage({ status: 500 }, 'signup'), /Account could not be created/);
  assert.match(authMessage(null, 'password'), /Password could not be saved/);
});

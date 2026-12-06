import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authMessage, passwordProblem, readAuthRedirect } from '../lib/live/account';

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

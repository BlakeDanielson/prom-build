import test from 'node:test';
import assert from 'node:assert/strict';
import { validate, emailFor, submit } from '../lib/contact.mjs';

const good = { name: ' Jordan Example ', email: 'jordan@example.test', group: 'Cedar Ridge After-Prom', date: 'late April', size: '150', note: 'Hello\r\nthere', website: '' };
const env = { RESEND_API_KEY: 'test-key', CONTACT_TO: 'inbox@example.test', CONTACT_FROM: 'Site <site@example.test>' };

test('accepts a complete submission and trims it', () => {
  const result = validate(good);
  assert.equal(result.ok, true);
  assert.equal(result.value.name, 'Jordan Example');
  assert.equal(result.value.note, 'Hello\nthere');
});

test('rejects missing required fields, bad email and oversize input', () => {
  assert.equal(validate({ ...good, group: '  ' }).reason, 'missing');
  assert.equal(validate({ ...good, email: 'not-an-email' }).reason, 'email');
  assert.equal(validate({ ...good, note: 'x'.repeat(2001) }).reason, 'too_long');
  assert.equal(validate({ ...good, name: ['a'] }).reason, 'invalid');
  assert.equal(validate(null).reason, 'invalid');
});

test('refuses line breaks in single-line fields so headers cannot be forged', () => {
  assert.equal(validate({ ...good, group: 'A\nBcc: someone@example.test' }).reason, 'invalid');
  assert.equal(validate({ ...good, email: 'a@example.test\nx' }).reason, 'invalid');
});

test('treats a filled honeypot as spam without sending', async () => {
  let calls = 0;
  const result = await submit({ ...good, website: 'http://spam.test' }, env, async () => (calls++, { ok: true }));
  assert.equal(result.outcome, 'spam');
  assert.equal(calls, 0);
});

test('reports unconfigured instead of pretending to send', async () => {
  let calls = 0;
  const result = await submit(good, {}, async () => (calls++, { ok: true }));
  assert.equal(result.outcome, 'unconfigured');
  assert.equal(calls, 0);
});

test('sends one email to the configured inbox with the visitor as reply-to', async () => {
  const sent = [];
  const result = await submit(good, env, async (url, init) => (sent.push({ url, init }), { ok: true }));
  assert.equal(result.outcome, 'sent');
  assert.equal(sent.length, 1);
  const body = JSON.parse(sent[0].init.body);
  assert.deepEqual(body.to, ['inbox@example.test']);
  assert.equal(body.reply_to, 'jordan@example.test');
  assert.match(body.text, /Expected attendance: 150/);
  assert.equal(sent[0].init.headers.Authorization, 'Bearer test-key');
});

test('reports failure when the provider refuses or the request throws', async () => {
  assert.equal((await submit(good, env, async () => ({ ok: false, status: 422 }))).outcome, 'failed');
  assert.equal((await submit(good, env, async () => { throw new Error('network'); })).outcome, 'failed');
});

test('email subject stays bounded', () => {
  const mail = emailFor({ ...validate(good).value, group: 'g'.repeat(150) }, { to: 'a@b.test', from: 'c@d.test' });
  assert.ok(mail.subject.length <= 180);
});

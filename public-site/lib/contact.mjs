// Contact form handling for the public site. No message is stored: a valid
// submission is emailed to the Schoolstub inbox through Resend, and nothing else.
const limits = { name: 100, email: 200, group: 150, date: 60, size: 20, note: 2000 };
const required = ['name', 'email', 'group'];

/** Returns { ok: true, value } with trimmed inert text, or { ok: false, reason }. */
export function validate(input) {
  if (!input || typeof input !== 'object') return { ok: false, reason: 'invalid' };
  // Honeypot: real visitors never see or fill this field.
  if (typeof input.website === 'string' && input.website.trim()) return { ok: false, reason: 'spam' };
  const value = {};
  for (const [field, max] of Object.entries(limits)) {
    const raw = input[field];
    if (raw != null && typeof raw !== 'string') return { ok: false, reason: 'invalid' };
    const text = (raw ?? '').replace(/\r\n?/g, '\n').trim();
    if (text.length > max) return { ok: false, reason: 'too_long' };
    // Single-line fields must not carry line breaks into the email.
    if (field !== 'note' && /[\n\u0000-\u001f]/.test(text)) return { ok: false, reason: 'invalid' };
    value[field] = text;
  }
  if (required.some((field) => !value[field])) return { ok: false, reason: 'missing' };
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.email)) return { ok: false, reason: 'email' };
  return { ok: true, value };
}

export function emailFor(value, { to, from }) {
  return {
    from,
    to: [to],
    reply_to: value.email,
    subject: `Schoolstub pilot enquiry: ${value.group}`.slice(0, 180),
    text: [
      `Name: ${value.name}`,
      `Email: ${value.email}`,
      `School or group: ${value.group}`,
      `Approximate event date: ${value.date || 'not given'}`,
      `Expected attendance: ${value.size || 'not given'}`,
      '',
      value.note || '(no note)',
      '',
      'Sent from the contact form on schoolstub.com.',
    ].join('\n'),
  };
}

/**
 * Sends one submission. Returns an outcome and never throws.
 * Outcomes: sent, rejected (bad input), spam (silently accepted), unconfigured, failed.
 */
export async function submit(input, env = process.env, send = fetch) {
  const checked = validate(input);
  if (!checked.ok) return { outcome: checked.reason === 'spam' ? 'spam' : 'rejected', reason: checked.reason };
  const { RESEND_API_KEY: key, CONTACT_TO: to, CONTACT_FROM: from } = env;
  if (!key || !to || !from) return { outcome: 'unconfigured' };
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(emailFor(checked.value, { to, from })),
      signal: AbortSignal.timeout(8000),
    });
    return response.ok ? { outcome: 'sent' } : { outcome: 'failed', status: response.status };
  } catch {
    return { outcome: 'failed' };
  }
}

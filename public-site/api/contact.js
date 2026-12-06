// Vercel function for the pilot contact form. Accepts a JSON or form-encoded POST.
import { submit } from '../lib/contact.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false });
  }
  const wantsJson = (req.headers['content-type'] ?? '').includes('application/json');
  const result = await submit(req.body);
  // Log the outcome only. Never the message, name or address.
  console.log(JSON.stringify({ area: 'site.contact', outcome: result.outcome, status: result.status }));
  // A spam trap hit is answered like a success so it teaches nothing.
  const ok = result.outcome === 'sent' || result.outcome === 'spam';
  res.setHeader('Cache-Control', 'no-store');
  if (wantsJson) {
    const status = ok ? 200 : result.outcome === 'rejected' ? 400 : 503;
    return res.status(status).json({ ok, reason: ok ? undefined : result.outcome });
  }
  return res.redirect(303, ok ? '/pilot/thanks/' : '/pilot/problem/');
}

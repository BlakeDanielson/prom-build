// Captures marketing screenshots of the real organizer workspace using fictional data.
// Hosted requests are answered locally; no account, database or real record is involved.
// Usage (from the repository root, after a build with CI's synthetic configuration):
//   NEXT_PUBLIC_SUPABASE_URL=https://nightlight-test.supabase.co \
//   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_only npm run build
//   npx next start --hostname 127.0.0.1 --port 3200 &
//   node public-site/scripts/capture-screenshots.mjs
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:3200';
const out = fileURLToPath(new URL('../src/assets/product/', import.meta.url));
const debug = !!process.env.DEBUG_CAPTURE;
mkdirSync(out, { recursive: true });

const eventId = '20000000-0000-0000-0000-000000000001';
const user = '00000000-0000-0000-0000-000000000001';
const event = {
  id: eventId,
  name: 'Cedar Ridge After-Prom',
  venue: 'Cedar Ridge Community Center',
  event_date: '2027-04-24',
  capacity: 180,
  organization_id: 'org',
  archived_at: null,
};
// Fictional names only.
const roster = [
  ['Avery Lindqvist', 'inside', 'cleared'],
  ['Beckett Okafor', 'inside', 'cleared'],
  ['Camila Reyes-Hart', 'not_arrived', 'cleared'],
  ['Dashiell Moon', 'inside', 'cleared'],
  ['Eliana Brightwater', 'departed', 'cleared'],
  ['Finn Castellano', 'not_arrived', 'pending'],
  ['Georgia Nakamura', 'inside', 'cleared'],
  ['Harlan Oyelaran', 'not_arrived', 'hold'],
  ['Imogen Vasquez', 'inside', 'cleared'],
  ['Jonah Whitfield', 'not_arrived', 'cleared'],
  ['Keira Solberg', 'inside', 'cleared'],
  ['Leo Marchetti', 'departed', 'cleared'],
  ['Maya Thornbury', 'inside', 'cleared'],
  ['Nico Abernathy', 'not_arrived', 'cleared'],
].map(([name, status, admission], i) => ({
  id: `30000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
  name,
  external_id: `CR-${String(101 + i)}`,
  email: null,
  withdrawn_at: null,
  version: status === 'not_arrived' ? 0 : status === 'inside' ? 1 : 2,
  admission_status: admission,
  status,
  checked_in_at: status === 'not_arrived' ? null : `2027-04-25T05:${String(10 + i * 3)}:00Z`,
  checked_out_at: status === 'departed' ? '2027-04-25T08:20:00Z' : null,
}));

async function mock(context) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: user, exp, role: 'authenticated' }), 'x'].join('.');
  const account = { id: user, aud: 'authenticated', email: 'organizer@example.test' };
  await context.addInitScript(
    ({ token, exp, account }) =>
      localStorage.setItem(
        'sb-nightlight-test-auth-token',
        JSON.stringify({ access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: account }),
      ),
    { token, exp, account },
  );
  await context.route('**/auth/v1/**', (r) => r.fulfill({ json: account }));
  await context.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname.replace(/.*\/rest\/v1\//, '');
    const single = (r.request().headers().accept ?? '').includes('vnd.pgrst.object');
    const snapshot = {
      event: { name: event.name },
      operator: 'Organizer',
      as_of: new Date().toISOString(),
      attendees: roster,
    };
    const table = {
      organizations: [{ id: 'org', name: 'Cedar Ridge After-Prom Committee' }],
      events: [event],
      attendees: roster,
      admission_reviews: roster.map((p) => ({ attendee_id: p.id, status: p.admission_status, version: 1 })),
      tickets: roster.slice(0, 12).map((p) => ({ attendee_id: p.id })),
      attendance_log: roster
        .filter((p) => p.checked_in_at)
        .flatMap((p, i) => [
          { id: `in-${i}`, attendee_id: p.id, action: 'check_in', actor_label: i % 2 ? 'Door 2 · Priya' : 'Door 1 · Marcus', recorded_at: p.checked_in_at, ticket_id: 't' },
          ...(p.checked_out_at
            ? [{ id: `out-${i}`, attendee_id: p.id, action: 'check_out', actor_label: 'Door 1 · Marcus', recorded_at: p.checked_out_at, ticket_id: 't' }]
            : []),
        ])
        .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))
        .slice(0, 6),
      volunteer_passes: [
        { id: 'p1', label: 'Door 1 · Marcus', expires_at: '2027-04-25T12:00:00Z', revoked_at: null, created_at: '2027-04-20T18:00:00Z' },
        { id: 'p2', label: 'Door 2 · Priya', expires_at: '2027-04-25T12:00:00Z', revoked_at: null, created_at: '2027-04-20T18:00:00Z' },
      ],
      'rpc/door_snapshot': snapshot,
      'rpc/mobile_ticket': {
        name: roster[2].name,
        external_id: roster[2].external_id,
        event_name: event.name,
        event_date: event.event_date,
        venue: event.venue,
      },
    }[path];
    if (debug) console.log(table === undefined ? 'UNHANDLED' : 'ok', r.request().method(), path);
    const body = table ?? [];
    await r.fulfill({ json: single && Array.isArray(body) ? (body[0] ?? null) : body });
  });
}

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {},
);
async function session(device, run) {
  const context = await browser.newContext({ ...device, deviceScaleFactor: 2, timezoneId: 'America/Denver', locale: 'en-US' });
  await mock(context);
  const page = await context.newPage();
  if (debug) page.on('pageerror', (e) => console.log('pageerror', e.message));
  await run(page);
  await context.close();
}
const shot = (page, name, options = {}) => page.screenshot({ path: `${out}${name}.png`, ...options });

await session({ viewport: { width: 1280, height: 800 } }, async (page) => {
  await page.goto(`${base}/organizer`);
  await page.getByRole('button', { name: /Cedar Ridge After-Prom/ }).click();
  await page.getByLabel('Attendance counts').waitFor();
  await shot(page, 'overview');
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('button', { name: 'View Avery Lindqvist', exact: true }).waitFor();
  await shot(page, 'attendees');
});

const phone = devices['iPhone 13'];
await session({ viewport: phone.viewport, userAgent: phone.userAgent, isMobile: true, hasTouch: true }, async (page) => {
  await page.goto(`${base}/organizer`);
  await page.getByRole('button', { name: /Cedar Ridge After-Prom/ }).click();
  await page.getByRole('button', { name: 'Open scanner', exact: true }).click();
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await page.getByLabel('Find attendee by name or roster ID', { exact: true }).fill('Camila');
  await page.waitForTimeout(400);
  await shot(page, 'scanner-find');
  await page.getByRole('button', { name: 'Check in Camila Reyes-Hart', exact: true }).click();
  await page.waitForTimeout(400);
  await shot(page, 'scanner-confirm');
});

await browser.close();
console.log('Saved screenshots to', out);

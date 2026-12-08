import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const event = '20000000-0000-0000-0000-000000000001',
  personId = '30000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001';
const pass = 'a'.repeat(64),
  credential = 'nightlight:v1:' + 'b'.repeat(64);
const person = (version = 0) => ({
  id: personId,
  name: 'Recovery Guest',
  external_id: 'RECOVERY-001',
  version,
  status: ['not_arrived', 'inside', 'departed'][version],
  admission_status: 'cleared',
  checked_in_at: version ? '2027-05-01T01:00:00Z' : null,
  checked_out_at: null,
});
const snapshot = (version = 0) => ({
  event: { name: 'Recovery rehearsal' },
  operator: 'Test volunteer',
  as_of: new Date().toISOString(),
  attendees: [person(version)],
});
async function lookup(page: Page) {
  await page.getByText('More options', { exact: true }).click();
  await page.getByLabel('Scan or paste ticket code', { exact: true }).fill(credential);
  await page.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
}
async function markers(page: Page) {
  return page.evaluate(() =>
    [...Object.entries(sessionStorage), ...Object.entries(localStorage)].filter(([key]) =>
      key.startsWith('nightlight-recovery:'),
    ),
  );
}

test('reload resolves a saved QR action without retaining its credential or repeating attendance', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires synthetic configured build');
  let version = 0,
    writes = 0,
    resolves = 0,
    request = '',
    revoked = false,
    recoveryCalls = 0;
  page.on('dialog', (dialog) => dialog.accept());
  await page.route('**/rest/v1/rpc/*', async (r) => {
    const name = r.request().url().split('/').pop(),
      args = r.request().postDataJSON();
    if (name === 'door_snapshot') await r.fulfill({ json: snapshot(version) });
    else if (name === 'resolve_ticket') {
      resolves++;
      await r.fulfill({ json: person(version) });
    } else if (name === 'record_ticket_attendance') {
      writes++;
      if (writes === 1) {
        version = 1;
        request = args.p_request;
        await r.abort();
      } else await r.fulfill({ status: 400, json: { code: '22023', message: 'Ticket revoked' } });
    } else if (name === 'recover_attendance') {
      recoveryCalls++;
      expect(args.p_request).toBe(request);
      expect(args.p_attendee).toBe(personId);
      expect(args).not.toHaveProperty('p_credential');
      await r.fulfill(
        revoked
          ? { status: 403, json: { code: '42501', message: 'Access unavailable' } }
          : { json: { outcome: 'saved', action: 'check_in', recorded_at: '2027-05-01T01:00:00Z' } },
      );
    } else throw new Error(`Unexpected RPC ${name}`);
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await lookup(page);
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry unconfirmed action' })).toBeEnabled();
  const stored = await markers(page);
  expect(stored).toHaveLength(1);
  expect(JSON.stringify(stored)).not.toContain(credential);
  expect(JSON.stringify(stored)).not.toContain(pass);
  expect(JSON.stringify(stored)).not.toContain('Recovery Guest');
  await page.getByRole('button', { name: 'Retry unconfirmed action' }).click();
  await expect(page.getByText(/original save may have completed/)).toBeVisible();
  expect(await markers(page)).toHaveLength(1);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Resolve interrupted save', exact: true }),
  ).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'End this device session' })).toBeDisabled();
  await page.context().setOffline(true);
  await expect(
    page.getByRole('button', { name: 'Resolve interrupted save', exact: true }),
  ).toBeDisabled();
  await page.context().setOffline(false);
  revoked = true;
  await page.getByRole('button', { name: 'Resolve interrupted save', exact: true }).click();
  await expect(page.getByText(/Recovery access unavailable/)).toBeVisible();
  expect(await markers(page)).toHaveLength(1);
  revoked = false;
  await page.getByRole('button', { name: 'Resolve interrupted save', exact: true }).click();
  await expect(page.getByText(/the action was already saved/)).toBeVisible();
  expect(await markers(page)).toHaveLength(0);
  expect(writes).toBe(2);
  expect(resolves).toBe(1);
  expect(recoveryCalls).toBe(2);
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeVisible();
});

test('reload cancels an absent request, retries recovery safely and requires a new confirmation', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires synthetic configured build');
  let version = 0,
    recovered = false;
  const requests: string[] = [],
    recoveries: string[] = [];
  page.on('dialog', (dialog) => dialog.accept());
  await page.route('**/rest/v1/rpc/*', async (r) => {
    const name = r.request().url().split('/').pop(),
      args = r.request().postDataJSON();
    if (name === 'door_snapshot') await r.fulfill({ json: snapshot(version) });
    else if (name === 'record_attendance') {
      requests.push(args.p_request);
      if (requests.length === 1) await r.abort();
      else {
        version = 1;
        await r.fulfill({ json: { outcome: 'saved', action: 'check_in' } });
      }
    } else if (name === 'recover_attendance') {
      recoveries.push(args.p_request);
      if (!recovered) {
        recovered = true;
        await r.abort();
      } else await r.fulfill({ json: { outcome: 'cancelled', action: 'check_in' } });
    } else throw new Error(`Unexpected RPC ${name}`);
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await page.getByRole('button', { name: 'Check in Recovery Guest', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry unconfirmed action' })).toBeEnabled();
  await page.reload();
  await page.getByRole('button', { name: 'Resolve interrupted save', exact: true }).click();
  await expect(page.getByText(/Recovery not confirmed/)).toBeVisible();
  expect(await markers(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Resolve interrupted save', exact: true }).click();
  await expect(page.getByText(/did not save and has been cancelled/)).toBeVisible();
  expect(recoveries).toEqual([requests[0], requests[0]]);
  expect(requests).toHaveLength(1);
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await page.getByRole('button', { name: 'Check in Recovery Guest', exact: true }).click();
  expect(requests).toHaveLength(1);
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Scan next ticket', exact: true })).toBeVisible();
  expect(requests[0]).not.toBe(requests[1]);
  expect(await markers(page)).toHaveLength(0);
});

test('unavailable browser recovery storage prevents sending a new attendance write', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires synthetic configured build');
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('nightlight-recovery:')) throw new Error('Storage blocked');
      return original.call(this, key, value);
    };
  });
  let writes = 0;
  await page.route('**/rest/v1/rpc/*', async (r) => {
    if (r.request().url().endsWith('/door_snapshot')) await r.fulfill({ json: snapshot() });
    else {
      writes++;
      await r.fulfill({ json: { outcome: 'saved', action: 'check_in' } });
    }
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await page.getByRole('button', { name: 'Check in Recovery Guest', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(page.getByText(/Could not preserve this request for recovery/)).toBeVisible();
  expect(writes).toBe(0);
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toHaveCount(0);
});

async function signIn(page: Page) {
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: user, exp, role: 'authenticated' })).toString('base64url'),
      'test',
    ].join('.');
  const storageKey = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0]}-auth-token`;
  await page.addInitScript(
    ({ storageKey, token, exp, user }) =>
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          access_token: token,
          refresh_token: 'test',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: exp,
          user: { id: user, aud: 'authenticated', email: 'fictional@example.test' },
        }),
      ),
    { storageKey, token, exp, user },
  );
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ json: { id: user, aud: 'authenticated', email: 'fictional@example.test' } }),
  );
}
test('organizer exports a fresh full roster and download failures never reuse stale data', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires synthetic configured build');
  await signIn(page);
  let fail = false,
    exports = 0,
    downloads = 0;
  page.on('download', () => downloads++);
  const report = {
    event: { id: event, name: 'Closeout rehearsal', event_date: '2027-04-30', venue: 'Hall' },
    exported_at: '2027-05-01T01:00:00Z',
    attendees: [
      {
        attendee_id: personId,
        external_id: '=FORMULA()',
        name: 'Fictional, "No-show"',
        status: 'not_arrived',
        admission_status: 'pending',
        checked_in_at: null,
        checked_in_by: null,
        checked_out_at: null,
        checked_out_by: null,
      },
    ],
  };
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/organizations'))
      await r.fulfill({ json: [{ id: 'org', name: 'Test org' }] });
    else if (path.endsWith('/events'))
      await r.fulfill({ json: [{ ...report.event, capacity: 200 }] });
    else if (path.endsWith('/attendees')) await r.fulfill({ json: [] });
    else if (path.endsWith('/rpc/door_snapshot')) await r.fulfill({ json: snapshot() });
    else if (path.endsWith('/rpc/export_attendance')) {
      exports++;
      await r.fulfill(
        fail
          ? { status: 403, json: { code: '42501', message: 'Access unavailable' } }
          : { json: report },
      );
    } else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Closeout rehearsal/ }).click();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download attendance CSV', exact: true }).click();
  const download = await file;
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv).toContain('"\'=FORMULA()"');
  expect(csv).toContain('Fictional, ""No-show""');
  expect(csv).toContain('Not arrived');
  await expect(page.getByText(/Exported 1 attendees, including 0 still inside/)).toBeVisible();
  expect(exports).toBe(1);
  expect(downloads).toBe(1);
  await page.screenshot({ path: test.info().outputPath('closeout-export.png'), fullPage: true });
  fail = true;
  await page.getByRole('button', { name: 'Download attendance CSV', exact: true }).click();
  await expect(page.getByText(/Export unavailable. No file was downloaded/)).toBeVisible();
  expect(exports).toBe(2);
  expect(downloads).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

import { test, expect, type Page } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001',
  pass = 'a'.repeat(64),
  oldTicket = 'nightlight:v1:' + 'b'.repeat(64),
  foreignTicket = 'nightlight:v1:' + 'c'.repeat(64);

async function lookup(page: Page, code: string) {
  if (!(await page.getByLabel('Scan or paste ticket code', { exact: true }).isVisible()))
    await page.getByText('More options', { exact: true }).click();
  await page.getByLabel('Scan or paste ticket code', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
}

test('refused tickets show a large refusal that names the holder, and write nothing', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  const explained: string[] = [];
  let writes = 0;
  await page.addInitScript(() => {
    (window as any).buzzes = 0;
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: () => {
        (window as any).buzzes++;
        return true;
      },
    });
  });
  await page.route('**/rest/v1/rpc/*', async (route) => {
    const name = route.request().url().split('/').pop(),
      args = route.request().postDataJSON();
    expect(args.p_token).toBe(pass);
    if (name === 'door_snapshot')
      return route.fulfill({
        json: {
          event: { name: 'Door polish rehearsal' },
          operator: 'Test volunteer',
          as_of: new Date().toISOString(),
          attendees: [],
        },
      });
    if (name === 'resolve_ticket')
      return route.fulfill({ status: 400, json: { code: '22023', message: 'Ticket unavailable' } });
    if (name === 'explain_ticket_refusal') {
      explained.push(args.p_credential);
      return route.fulfill({
        json:
          args.p_credential === oldTicket
            ? { reason: 'replaced', name: 'Fictional Replaced', external_id: 'POLISH-001' }
            : { reason: 'unknown' },
      });
    }
    writes++;
    return route.fulfill({ status: 500, json: { message: 'Unexpected' } });
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  const refusal = page.locator('.door-rejection');

  await lookup(page, oldTicket);
  await expect(refusal).toHaveAttribute('role', 'alert');
  await expect(refusal.getByRole('heading', { name: 'Old ticket' })).toBeVisible();
  await expect(refusal.getByText('Fictional Replaced', { exact: true })).toBeVisible();
  await expect(refusal.getByText('Roster ID: POLISH-001', { exact: true })).toBeVisible();
  await expect(refusal.getByText(/old ticket for Fictional Replaced/)).toBeVisible();
  // The camera frame turns red with it, and the phone buzzes where it can.
  await expect(page.locator('.camera-stage.rejected')).toHaveCount(1);
  expect(await page.evaluate(() => (window as any).buzzes)).toBe(1);
  await expect(page.getByRole('button', { name: /Confirm check/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear and scan next', exact: true }).click();
  await expect(refusal).toHaveCount(0);
  await expect(page.locator('.camera-stage.rejected')).toHaveCount(0);

  // Another event's ticket: no name, because this event's door cannot know it.
  await lookup(page, foreignTicket);
  await expect(refusal.getByRole('heading', { name: 'Ticket not recognized' })).toBeVisible();
  await expect(refusal.getByText(/Roster ID/)).toHaveCount(0);

  // A code that is not a ticket never reaches the database.
  await lookup(page, 'https://unrelated.example/ticket');
  await expect(refusal.getByRole('heading', { name: 'Not a Schoolstub ticket' })).toBeVisible();

  expect(explained).toEqual([oldTicket, foreignTicket]);
  expect(writes).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('door-refusal.png'), fullPage: true });
});

test('a slow ticket check gives up and keeps showing the code', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  let calls = 0;
  // The venue connection never answers.
  await page.route('**/rest/v1/rpc/mobile_ticket', () => {
    calls++;
  });
  await page.goto('/ticket#' + new URLSearchParams({ code: oldTicket }));
  await expect(page.getByText('Checking your ticket…')).toBeVisible();
  await expect(
    page.getByText(/The connection is slow, so this ticket has not been re-checked/),
  ).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('canvas')).toBeVisible();
  expect(calls).toBe(1);
});

async function signIn(page: Page, attendees: { name: string; external_id: string }[]) {
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: user, exp, role: 'authenticated' })).toString('base64url'),
      'test',
    ].join('.');
  const storageKey =
    'sb-' + new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0] + '-auth-token';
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
  const rows = attendees.map((person, i) => ({
    id: `30000000-0000-0000-0000-00000000000${i + 1}`,
    attendee_id: `30000000-0000-0000-0000-00000000000${i + 1}`,
    ...person,
    admission_status: 'cleared',
    status: 'not_arrived',
    version: 0,
    checked_in_at: null,
    checked_in_by: null,
    checked_out_at: null,
    checked_out_by: null,
  }));
  let exports = 0;
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/organizations'))
      return r.fulfill({ json: [{ id: 'org', name: 'Fictional' }] });
    if (path.endsWith('/events'))
      return r.fulfill({
        json: [
          {
            id: event,
            organization_id: 'org',
            name: 'Paper rehearsal',
            venue: 'Fictional hall',
            event_date: '2027-05-01',
            capacity: 20,
          },
        ],
      });
    if (path.endsWith('/attendees')) return r.fulfill({ json: rows });
    if (path.endsWith('/rpc/export_attendance')) {
      exports++;
      return r.fulfill({
        json: {
          event: { id: event, name: 'Paper rehearsal', event_date: '2027-05-01', venue: 'Hall' },
          exported_at: '2027-04-30T18:00:00.000Z',
          attendees: rows,
        },
      });
    }
    return r.fulfill({ json: [] });
  });
  return () => exports;
}

test('organizers print a paper roster that flags students who share a name', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  const exports = await signIn(page, [
    { name: 'Jordan Lee', external_id: 'PAPER-001' },
    { name: 'Avery Kim', external_id: 'PAPER-002' },
    { name: 'Jordan Lee', external_id: 'PAPER-003' },
  ]);
  let printed = 0;
  await page.exposeFunction('countPrint', () => printed++);
  await page.addInitScript(() => {
    window.print = () => void (window as any).countPrint();
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Paper rehearsal/ }).click();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.getByRole('button', { name: 'Prepare printable paper roster', exact: true }).click();
  const roster = page.getByRole('region', { name: 'Printable paper roster' });
  await expect(roster.getByText(/Paper roster ready: 3 attendees, 2 sharing a name/)).toBeVisible();
  expect(exports()).toBe(1);
  const rows = roster.locator('tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Same name as row 3. Check the roster ID.');
  await expect(rows.nth(0)).toContainText('PAPER-001');
  await expect(rows.nth(1)).not.toContainText('Same name');
  await expect(rows.nth(2)).toContainText('Same name as row 1. Check the roster ID.');
  await expect(roster.getByText(/2027-04-30T18:00:00.000Z \/ row/)).toBeVisible();

  await roster.getByRole('button', { name: 'Print paper roster', exact: true }).click();
  expect(printed).toBe(1);

  // On paper only the roster prints: no app chrome, buttons or other tabs.
  await page.emulateMedia({ media: 'print' });
  await expect(roster.locator('table')).toBeVisible();
  await expect(roster.getByRole('button', { name: 'Print paper roster' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download attendance CSV' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Activity', exact: true })).toBeHidden();
  await page.emulateMedia({ media: 'screen' });

  await roster.getByRole('button', { name: 'Close paper roster', exact: true }).click();
  await expect(roster).toHaveCount(0);
});

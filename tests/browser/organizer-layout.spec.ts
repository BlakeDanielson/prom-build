import { test, expect, type Page } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001';
async function setup(page: Page) {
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
test('organizer navigation keeps setup out of scanning and preserves pending attendance', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await setup(page);
  let version = 0,
    first = true;
  const requests: string[] = [];
  const person = () => ({
    id: '30000000-0000-0000-0000-000000000001',
    name: 'Layout Guest',
    external_id: 'LAYOUT-001',
    version,
    admission_status: 'cleared',
    status: version ? 'inside' : 'not_arrived',
    checked_in_at: version ? '2027-04-30T20:45:00Z' : null,
    checked_out_at: null,
  });
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/organizations'))
      await r.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    else if (path.endsWith('/events'))
      await r.fulfill({
        json: [
          {
            id: event,
            name: 'Layout rehearsal',
            venue: 'Test hall',
            event_date: '2027-04-30',
            capacity: 3,
            organization_id: 'org',
          },
        ],
      });
    else if (path.endsWith('/attendees')) await r.fulfill({ json: [person()] });
    else if (path.endsWith('/rpc/door_snapshot'))
      await r.fulfill({
        json: {
          event: { name: 'Layout rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [person()],
        },
      });
    else if (path.endsWith('/rpc/record_attendance')) {
      requests.push(r.request().postDataJSON().p_request);
      if (first) {
        first = false;
        version = 1;
        await r.abort();
      } else await r.fulfill({ json: { outcome: 'replayed', action: 'check_in' } });
    } else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Layout rehearsal/ }).click();
  await expect(page.getByLabel('Attendance counts')).toContainText('Inside now');
  await page.screenshot({ path: test.info().outputPath('overview.png'), fullPage: true });
  await expect(page.getByRole('button', { name: 'Save attendee', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  if (page.viewportSize()!.width <= 700) {
    const searchBox = await page.getByLabel('Search attendees', { exact: true }).boundingBox();
    for (const name of ['Add attendee', 'Import roster']) {
      const button = await page.getByRole('button', { name, exact: true }).boundingBox();
      expect(button!.y).toBeGreaterThanOrEqual(searchBox!.y + searchBox!.height);
      expect(button!.width).toBeGreaterThan(120);
    }
  }
  await page.getByRole('button', { name: 'View Layout Guest', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'QR tickets', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Attendance history', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Issue QR ticket', exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('attendee.png'), fullPage: true });
  await page.getByRole('button', { name: 'Open scanner', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Event navigation' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'QR tickets', exact: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('scanner.png'), fullPage: true });
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  // iPhone Safari zooms focused fields below 16px; Chromium only verifies the CSS prerequisite.
  const search = page.getByLabel('Find attendee by name or roster ID', { exact: true });
  expect(
    await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(16);
  await search.fill('LAYOUT-001');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Check in Layout Guest', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Exit scanner', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry unconfirmed action' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Exit scanner', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Retry unconfirmed action' }).click();
  await expect(page.getByRole('button', { name: 'Scan next ticket', exact: true })).toBeVisible();
  expect(requests[0]).toBe(requests[1]);
  await page.getByRole('button', { name: 'Exit scanner', exact: true }).click();
  await expect(page.getByLabel('Attendance counts')).toContainText('1Inside now');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('focused roster forms retain add and CSV import workflows', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await setup(page);
  const people: { id: string; name: string; external_id: string }[] = [];
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/organizations'))
      await r.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    else if (path.endsWith('/events'))
      await r.fulfill({
        json: [
          {
            id: event,
            name: 'Import rehearsal',
            venue: 'Hall',
            event_date: '2027-04-30',
            capacity: 3,
          },
        ],
      });
    else if (path.endsWith('/attendees')) {
      if (r.request().method() === 'POST') {
        const body = r.request().postDataJSON();
        const entries = (Array.isArray(body) ? body : [body]).map((p, i) => ({
          ...p,
          id: String(people.length + i + 1),
        }));
        people.push(...entries);
        await r.fulfill({ json: Array.isArray(body) ? entries : entries[0] });
      } else await r.fulfill({ json: people });
    } else if (path.endsWith('/rpc/door_snapshot'))
      await r.fulfill({
        json: {
          event: { name: 'Import rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: people.map((p) => ({ ...p, status: 'not_arrived', version: 0 })),
        },
      });
    else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Import rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('button', { name: 'Add attendee', exact: true }).click();
  await page.getByLabel('Organizer roster ID', { exact: true }).fill('ONE');
  await page.getByLabel('Attendee name', { exact: true }).fill('First Fictional');
  await page.getByRole('button', { name: 'Save attendee', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'View First Fictional', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Import roster', exact: true }).click();
  await page.getByText('Or paste CSV text', { exact: true }).click();
  await page
    .getByLabel('Roster CSV', { exact: true })
    .fill('external_id,name\nTWO,Second Fictional');
  // The original two-column format skips the column step and goes straight to the preview.
  await page.getByRole('button', { name: 'Continue with pasted text', exact: true }).click();
  await expect(page.getByText('1 new · 0 already saved and skipped')).toBeVisible();
  await page.getByRole('button', { name: 'Import 1 new attendee', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'View Second Fictional', exact: true }),
  ).toBeVisible();
  expect(people).toHaveLength(2);
  await page.getByLabel('Search attendees', { exact: true }).fill('TWO');
  await expect(page.getByRole('button', { name: 'View First Fictional', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Team', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Create volunteer link', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit event details', exact: true })).toBeVisible();
});

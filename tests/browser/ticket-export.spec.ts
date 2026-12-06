import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
const credential = 'nightlight:v1:' + 'c'.repeat(64);
const ticketId = '50000000-0000-4000-8000-000000000001';
test('organizer exports a decodable PNG and prints only the ticket', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  const user = '00000000-0000-0000-0000-000000000001',
    event = '20000000-0000-0000-0000-000000000001',
    person = '30000000-0000-0000-0000-000000000001';
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [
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
  let issued = false;
  await page.route('**/auth/v1/**', (route) =>
    route.fulfill({ json: { id: user, aud: 'authenticated', email: 'fictional@example.test' } }),
  );
  await page.route('**/rest/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/organizations'))
      await route.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    else if (path.endsWith('/events'))
      await route.fulfill({
        json: [
          {
            id: event,
            organization_id: 'org',
            name: 'Export rehearsal',
            venue: 'Test hall',
            event_date: '2027-04-30',
            capacity: 3,
          },
        ],
      });
    else if (path.endsWith('/attendees'))
      await route.fulfill({
        json: [{ id: person, name: 'Export Fictional Guest', external_id: 'EXPORT-001' }],
      });
    else if (path.endsWith('/tickets'))
      await route.fulfill({
        json: issued ? [{ attendee_id: person, id: ticketId, key_version: 1 }] : [],
      });
    else if (path.endsWith('/rpc/revoke_ticket')) {
      issued = false;
      await route.fulfill({ json: null });
    } else if (path.endsWith('/rpc/door_snapshot'))
      await route.fulfill({
        json: {
          event: { name: 'Export rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [{ id: person, status: 'not_arrived', version: 0 }],
        },
      });
    else await route.fulfill({ json: [] });
  });
  // New tickets are issued by the server, which derives a recoverable credential.
  await page.route('**/api/tickets/issue', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
    expect(route.request().postDataJSON()).toMatchObject({ action: 'single', replace: false });
    issued = true;
    await route.fulfill({ json: { ticketId, credential } });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Export rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('button', { name: 'View Export Fictional Guest', exact: true }).click();
  await page.getByRole('button', { name: 'Issue QR ticket', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download QR image', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('schoolstub-ticket-EXPORT-001.png');
  const png = await readFile((await download.path())!);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  const pixels = await page.evaluate(async (encoded) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + encoded;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return {
      data: Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data),
      width: canvas.width,
      height: canvas.height,
    };
  }, png.toString('base64'));
  expect(jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height)?.data).toBe(
    credential,
  );
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Save event', exact: true })).not.toBeVisible();
  await expect(page.locator('.ticket-card')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(1100);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Back to attendees', exact: true }).click();
  await page.getByRole('button', { name: 'View Export Fictional Guest', exact: true }).click();
  await expect(page.getByText(/It can be emailed again below/)).toBeVisible();
  await expect(page.locator('.ticket-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Revoke QR ticket', exact: true }).click();
  expect(issued).toBe(true);
  await page.getByRole('button', { name: 'Cancel revocation', exact: true }).click();
  expect(issued).toBe(true);
  await page.getByRole('button', { name: 'Revoke QR ticket', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm revocation', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Issue QR ticket', exact: true })).toBeVisible();
  expect(issued).toBe(false);
});

import { test, expect } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
const event = '20000000-0000-0000-0000-000000000001',
  pass = 'a'.repeat(64),
  credential = 'nightlight:v1:' + 'b'.repeat(64);
const svg = renderToStaticMarkup(
  createElement(QRCodeSVG, { value: credential, size: 480, marginSize: 4, level: 'M' }),
).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
const person = (version: number) => ({
  id: '30000000-0000-0000-0000-000000000001',
  name: 'Resilient Fictional Guest',
  external_id: 'NET-001',
  version,
  admission_status: 'cleared',
  status: ['not_arrived', 'inside', 'departed'][version],
  checked_in_at: version ? new Date().toISOString() : null,
  checked_out_at: null,
});
const snapshot = (version: number) => ({
  event: { name: 'Network rehearsal', venue: 'Hall' },
  operator: 'Test volunteer',
  as_of: new Date().toISOString(),
  attendees: [person(version)],
});
test('a failed refresh keeps the camera and open confirmation; ended access still stops both', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  test.setTimeout(90000); // waits through several real refresh intervals
  await page.addInitScript(
    ({ svg }) => {
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 480;
          canvas.height = 480;
          const image = new Image();
          image.src = 'data:image/svg+xml;base64,' + btoa(svg);
          await image.decode();
          canvas.getContext('2d')!.drawImage(image, 0, 0);
          return canvas.captureStream(10);
        },
      });
    },
    { svg },
  );
  let version = 0,
    network: 'ok' | 'down' | 'revoked' = 'ok',
    failedRefreshes = 0,
    saves = 0;
  await page.route('**/rest/v1/rpc/*', async (route) => {
    const args = route.request().postDataJSON(),
      name = route.request().url().split('/').pop();
    if (network === 'revoked') {
      await route.fulfill({ status: 403, json: { code: '42501', message: 'Access unavailable' } });
      return;
    }
    if (name === 'door_snapshot') {
      if (network === 'down') {
        failedRefreshes++;
        await route.abort();
        return;
      }
      await route.fulfill({ json: snapshot(version) });
      return;
    }
    if (name === 'resolve_ticket') {
      await route.fulfill({ json: person(version) });
      return;
    }
    expect(name).toBe('record_ticket_attendance');
    expect(args.p_expected_version).toBe(version);
    saves++;
    version++;
    await route.fulfill({ json: { outcome: 'saved', action: args.p_action } });
  });
  const reports: string[] = [];
  await page.route('**/api/diagnostics', async (route) => {
    reports.push(route.request().postData() ?? '');
    await route.fulfill({ status: 204 });
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await page.getByRole('button', { name: 'Start camera', exact: true }).click();
  const confirm = page.getByRole('button', { name: 'Confirm check-in', exact: true });
  await expect(confirm).toBeVisible();

  network = 'down';
  await expect(page.getByText(/Reconnecting… Showing attendance from/)).toBeVisible({
    timeout: 15000,
  });
  // Failures retry sooner than the normal interval, without discarding the volunteer's work.
  await expect.poll(() => failedRefreshes, { timeout: 10000 }).toBeGreaterThan(1);
  await expect(confirm).toBeVisible();
  await expect(page.getByText('Network rehearsal', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toHaveCount(0);
  expect(saves).toBe(0);
  // The failure is reported once, with identifiers only: no pass, credential or attendee details.
  await expect.poll(() => reports.length).toBe(1);
  expect(JSON.parse(reports[0])).toEqual({
    area: 'door.refresh',
    code: 'network',
    role: 'volunteer',
    online: true,
    eventId: event,
  });
  for (const secret of [pass, credential, 'Resilient', 'NET-001'])
    expect(reports.join()).not.toContain(secret);

  network = 'ok';
  await expect(page.getByText(/Reconnecting…/)).toHaveCount(0, { timeout: 15000 });
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await confirm.click();
  await expect(page.getByText(/Resilient Fictional Guest: check-in confirmed/)).toBeVisible();
  expect(saves).toBe(1);
  await page.getByRole('button', { name: 'Scan next ticket', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop camera', exact: true })).toBeVisible();

  network = 'revoked';
  await expect(page.getByText(/Your link may be expired or revoked/)).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText('Network rehearsal', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Reconnecting…/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stop camera', exact: true })).toHaveCount(0);
  await expect.poll(() => reports.map((r) => JSON.parse(r).code)).toEqual(['network', '42501']);
  expect(reports.join()).not.toContain(pass);
});
test('a roster that cannot be refreshed for two minutes is withdrawn, then restored cleanly', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  let down = false;
  await page.route('**/rest/v1/rpc/*', async (route) => {
    if (down) await route.abort();
    else await route.fulfill({ json: snapshot(0) });
  });
  await page.clock.install();
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await expect(page.getByText('Network rehearsal', { exact: true })).toBeVisible();
  down = true;
  await page.clock.runFor(30000);
  await expect(page.getByText(/Reconnecting… Showing attendance from/)).toBeVisible();
  await expect(page.getByText('Network rehearsal', { exact: true })).toBeVisible();
  await page.clock.runFor(120000);
  await expect(
    page.getByText('Could not refresh attendance. Check your connection and retry.'),
  ).toBeVisible();
  await expect(page.getByText('Network rehearsal', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Reconnecting…/)).toHaveCount(0);
  down = false;
  await page.clock.runFor(15000);
  await expect(page.getByText('Network rehearsal', { exact: true })).toBeVisible();
  await expect(page.getByText(/Could not refresh attendance/)).toHaveCount(0);
});

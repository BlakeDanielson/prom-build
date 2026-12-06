import { test, expect } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  token = 'a'.repeat(64);
test('door without a private link exposes no roster', async ({ page }) => {
  await page.goto('/door');
  await expect(
    page.getByRole('heading', { name: 'A warm welcome. A clear headcount.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Confirm check/ })).toHaveCount(0);
});
test('volunteer confirms in/out, retries the same request, and loses access on revocation', async ({
  page,
}) => {
  test.skip(
    !process.env.NEXT_PUBLIC_SUPABASE_URL,
    'Requires a configured build; all database traffic is mocked.',
  );
  let version = 0,
    firstAttempt = true,
    revoked = false;
  const requests: string[] = [];
  await page.route('**/rest/v1/rpc/*', async (route) => {
    const body = route.request().postDataJSON();
    expect(body.p_event).toBe(event);
    expect(body.p_token).toBe(token);
    if (revoked) {
      await route.fulfill({ status: 403, json: { code: '42501', message: 'Access unavailable' } });
      return;
    }
    if (route.request().url().endsWith('/door_snapshot')) {
      await route.fulfill({
        json: {
          event: { name: 'Fictional rehearsal', venue: 'Test hall' },
          operator: 'Test volunteer',
          as_of: new Date().toISOString(),
          attendees: [
            {
              id: '30000000-0000-0000-0000-000000000001',
              name: 'Fictional Guest',
              external_id: 'TEST-001',
              version,
              admission_status: 'cleared',
              status: ['not_arrived', 'inside', 'departed'][version],
              checked_in_at: version ? new Date().toISOString() : null,
              checked_out_at: version === 2 ? new Date().toISOString() : null,
            },
          ],
        },
      });
      return;
    }
    requests.push(body.p_request);
    if (firstAttempt) {
      firstAttempt = false;
      version = 1;
      await route.abort();
      return;
    }
    if (body.p_action === 'check_out') version = 2;
    await route.fulfill({
      json: { outcome: body.p_action === 'check_in' ? 'replayed' : 'saved', action: body.p_action },
    });
  });
  await page.goto(`/door?event=${event}#pass=${token}`);
  await expect(page.getByText('Fictional rehearsal', { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/#pass/);
  await page.context().setOffline(true);
  await expect(
    page.getByText('Offline. Attendance cannot be confirmed. Nothing is queued automatically.'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Refresh attendance', exact: true }),
  ).toBeDisabled();
  expect(requests.length).toBe(0);
  await page.context().setOffline(false);
  await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click();
  await expect(page.getByText('Fictional rehearsal', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await page.getByRole('button', { name: 'Check in Fictional Guest', exact: true }).click();
  expect(requests.length).toBe(0);
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry unconfirmed action' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'End this device session' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Find attendee', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry unconfirmed action' }).click();
  await expect(page.getByText(/check-in confirmed \(already saved\)/)).toBeVisible();
  expect(requests[0]).toBe(requests[1]);
  await page.getByRole('button', { name: 'Scan next ticket', exact: true }).click();
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await page.getByRole('button', { name: 'Check out Fictional Guest', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm check-out', exact: true }).click();
  await expect(page.getByText('TEST-001 · Departed', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Check in Fictional Guest', exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  revoked = true;
  await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click();
  await expect(page.getByText(/Your link may be expired or revoked/)).toBeVisible();
  await expect(page.getByText('Fictional Guest', { exact: true })).toHaveCount(0);
});

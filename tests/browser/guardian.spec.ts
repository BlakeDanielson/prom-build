import { test, expect } from '@playwright/test';
test('guardian invitation hides student facts until verification and requires explicit opt-in', async ({
  page,
}) => {
  const requests: any[] = [];
  await page.route('**/api/guardians', async (route) => {
    const data = route.request().postDataJSON();
    requests.push(data);
    if (data.action === 'exchange')
      return route.fulfill({ json: { message: 'Invitation opened.' } });
    if (data.action === 'challenge') return route.fulfill({ json: { message: 'Code requested.' } });
    if (data.action === 'verify' && data.code !== '123456')
      return route.fulfill({ status: 400, json: { message: 'Code not verified.' } });
    if (data.action === 'verify')
      return route.fulfill({
        json: {
          message: 'Phone verified.',
          context: {
            student: 'Fictional Alex R.',
            event: 'Fictional after-prom',
            support: 'Fictional organizer',
            starts_at: '2027-04-25T05:00:00Z',
            ends_at: '2027-04-25T10:00:00Z',
            timezone: 'America/Phoenix',
            suffix: '0123',
            consent: 'none',
          },
          disclosure: 'Optional event notices. Message and data rates may apply. STOP to stop.',
        },
      });
    return route.fulfill({
      json: {
        message: data.choice === 'withdraw' ? 'Consent withdrawn.' : 'Event consent recorded.',
      },
    });
  });
  const response = await page.goto('/guardian#invite=' + 'a'.repeat(64));
  expect(response?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(page.getByRole('button', { name: 'Open invitation' })).toBeEnabled();
  expect(page.url()).not.toContain('#');
  await page.getByRole('button', { name: 'Open invitation' }).click();
  await expect(page.getByText('Fictional Alex R.', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Text me a verification code' }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('000000');
  await page.getByRole('button', { name: 'Verify code', exact: true }).click();
  await expect(page.getByText('Code not verified.', { exact: true })).toBeVisible();
  await expect(page.getByText('Fictional Alex R.', { exact: false })).toHaveCount(0);
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Verify code', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Fictional Alex R. · Fictional after-prom' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Opt in to this event' })).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Opt in to this event' }).click();
  await expect(page.getByText('Event consent recorded.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Decline or withdraw consent' }).click();
  await expect(page.getByText('Consent withdrawn.', { exact: true })).toBeVisible();
  expect(requests.find((r) => r.action === 'challenge').requested).toBe(true);
  expect(requests.find((r) => r.choice === 'opt_in').confirmed).toBe(true);
  await page.setViewportSize({ width: 320, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('unconfigured guardian endpoint fails closed and withdrawal support stays visible', async ({
  page,
}) => {
  await page.goto('/guardian#invite=' + 'b'.repeat(64));
  await page.getByRole('button', { name: 'Open invitation' }).click();
  await expect(page.getByRole('status')).toContainText('unavailable');
  await expect(page.getByText(/Reply STOP to the sending number at any time/)).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
});

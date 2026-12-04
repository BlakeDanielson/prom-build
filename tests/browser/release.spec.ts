import { test, expect } from '@playwright/test';

test('public demo loads assets without runtime errors and advertises its limits', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const failedAssets: string[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/_next/') && response.status() >= 400)
      failedAssets.push(response.url());
  });
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['x-robots-tag']).toContain('noindex');
  expect(response?.headers()['x-content-type-options']).toBe('nosniff');
  await expect(page.getByText(/Fictional attendees. Simulated messages/)).toBeVisible();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Family preview', exact: true })
    .click();
  await page.getByRole('button', { name: 'Register Harper (demo)' }).click();
  await page.getByRole('button', { name: 'Guardian', exact: true }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Sign demo agreement' }).click();
  await page.evaluate(() => document.fonts.ready);
  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
  await page.reload();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Family preview', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Register Harper (demo)' })).toBeEnabled();
});

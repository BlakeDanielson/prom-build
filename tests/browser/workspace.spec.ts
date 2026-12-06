import { test, expect } from '@playwright/test';
test('organizer workspace stays separate from the synthetic demo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Organizer sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, organizers.' })).toBeVisible();
  await expect(page.getByText(/Agreements and parent notifications are not enabled/)).toBeVisible();
  // CI has no hosted credentials. An unconfigured deployment must fail closed.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    await expect(
      page.getByRole('heading', { name: 'Workspace setup is in progress' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save event', exact: true })).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

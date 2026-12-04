import { test, expect } from '@playwright/test';

test('complete demo journey and message failure recovery', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Family preview', exact: true }).click();
  await page.getByRole('button', { name: 'Register Harper (demo)' }).click();
  await expect(page.getByRole('heading', { name: 'Harper Lane' })).toBeVisible();
  await page.getByRole('button', { name: 'Guardian', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign demo agreement' })).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Sign demo agreement' }).click();
  await expect(page.getByText('Demo agreement signed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Student', exact: true }).click();
  await page.getByRole('button', { name: 'Use this ticket at the demo door' }).click();
  await page.getByRole('button', { name: 'Simulate check-in', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Harper Lane checked in');
  await page.getByRole('button', { name: 'Simulate check-in', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Already checked in');
  await page.getByLabel('Fail the next notification').check();
  await page.getByRole('button', { name: 'Check out', exact: true }).click();
  await page.getByRole('button', { name: 'Simulate check-out', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Simulated text failed');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: /Messages/ })
    .click();
  await page.getByRole('button', { name: 'Simulate retry' }).click();
  await expect(page.getByRole('status')).toContainText('No real text was sent');
  await expect(page.getByText('Simulated failure', { exact: true })).toHaveCount(0);
});

test('door blockers, search, and export', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Door station', exact: true }).click();
  await page.getByLabel('Ticket ID or QR text').fill('NL-1002');
  await page.getByRole('button', { name: 'Simulate check-in', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('guardian agreement is still needed');
  await page.getByLabel('Ticket ID or QR text').fill('NL-1001');
  await page.getByLabel('Simulate connection loss').check();
  await page.getByRole('button', { name: 'Simulate check-in', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('No change or message was recorded');
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search attendees' }).fill('not-a-student');
  await expect(page.getByRole('heading', { name: 'No matching attendees' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('row')).toHaveCount(13);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export demo roster' }).click();
  expect((await download).suggestedFilename()).toBe('schoolstub-fictional-roster.csv');
});

test('responsive overview has no page overflow', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'A good night starts here.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `test-results/${info.project.name}-overview.png`, fullPage: true });
});

test('every view fits and demo can be reset accessibly', async ({ page }, info) => {
  await page.goto('/');
  for (const name of ['Attendees', 'Door station', 'Messages', 'Family preview', 'Pilot offer']) {
    await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Family preview', exact: true })
    .click();
  await page.getByRole('button', { name: 'Register Harper (demo)' }).click();
  const resets = page.getByRole('button', { name: 'Reset demonstration', exact: true });
  const reset = info.project.name === 'mobile' ? resets.last() : resets.first();
  await reset.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await reset.click();
  await page.getByRole('button', { name: 'Reset demo', exact: true }).click();
  await page.getByRole('button', { name: 'Family preview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Register Harper (demo)' })).toBeEnabled();
});

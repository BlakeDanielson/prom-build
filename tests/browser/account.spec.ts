import { test, expect, type Page } from '@playwright/test';
const user = '00000000-0000-0000-0000-000000000001';
const email = 'fictional@example.test';
// Supabase Auth names its error codes in `code` for this API version.
const apiVersion = {
  'x-supabase-api-version': '2024-01-01',
  'access-control-expose-headers': 'x-supabase-api-version',
};
function token() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: user, exp, role: 'authenticated' })).toString('base64url'),
    'test',
  ].join('.');
}
async function workspaceData(page: Page) {
  await page.route('**/rest/v1/**', (r) =>
    r.fulfill({
      json: new URL(r.request().url()).pathname.endsWith('/organizations')
        ? [{ id: 'org', name: 'Test organization' }]
        : [],
    }),
  );
}

test('organizer requests a password reset without learning whether the account exists', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const requests: { body: { email: string }; redirect: string | null }[] = [];
  await page.route('**/auth/v1/**', async (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith('/recover')) {
      requests.push({
        body: r.request().postDataJSON(),
        redirect: url.searchParams.get('redirect_to'),
      });
      await r.fulfill({ json: {} });
    } else await r.fulfill({ status: 401, json: { code: 'no_authorization' } });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(` ${email} `);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText(
    `If an organizer account uses ${email}, a reset link is on its way.`,
  );
  expect(requests).toEqual([
    { body: expect.objectContaining({ email }), redirect: expect.stringMatching(/\/organizer$/) },
  ]);
  // Repeated requests are held back briefly.
  await expect(page.getByRole('button', { name: /Send again in \d+s/ })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('password-reset.png'), fullPage: true });

  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, organizers.' })).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
});

test('rate-limited reset requests explain the wait', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await page.route('**/auth/v1/**', (r) =>
    new URL(r.request().url()).pathname.endsWith('/recover')
      ? r.fulfill({
          status: 429,
          headers: apiVersion,
          json: { code: 'over_email_send_rate_limit', msg: 'rate limit' },
        })
      : r.fulfill({ status: 401, json: { code: 'no_authorization' } }),
  );
  await page.goto('/organizer');
  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Too many emails were requested. Wait a few minutes, then try again.',
  );
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeEnabled();
});

test('a reset link asks for a new password before opening the workspace', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const saved: string[] = [];
  let weak = true;
  await page.route('**/auth/v1/**', async (r) => {
    const method = r.request().method();
    if (method === 'PUT') {
      if (weak) {
        weak = false;
        await r.fulfill({
          status: 422,
          headers: apiVersion,
          json: { code: 'weak_password', msg: 'weak' },
        });
        return;
      }
      saved.push(r.request().postDataJSON().password);
    }
    await r.fulfill({ json: { id: user, aud: 'authenticated', email } });
  });
  await workspaceData(page);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  await page.goto(
    `/organizer#access_token=${token()}&expires_at=${exp}&expires_in=3600&refresh_token=test&token_type=bearer&type=recovery`,
  );
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await expect(page.getByText(`password reset link for ${email}`)).toBeVisible();
  // Tokens are removed from the address once the session is saved.
  await expect.poll(() => new URL(page.url()).hash).toBe('');

  await page.getByLabel('New password', { exact: true }).fill('short');
  await page.getByLabel('Confirm new password').fill('short');
  await page.getByRole('button', { name: 'Save new password' }).click();
  // The browser refuses the short value before anything is sent.
  expect(saved).toEqual([]);
  await page.getByLabel('New password', { exact: true }).fill('a fictional long phrase');
  await page.getByLabel('Confirm new password').fill('a fictional long phrase!');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.locator('p[role="alert"]')).toHaveText(
    'Use at least 12 characters and enter the same password twice.',
  );
  await page.getByLabel('Confirm new password').fill('a fictional long phrase');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.locator('p[role="alert"]')).toHaveText(
    'Choose a stronger password: longer, and not one used on other sites.',
  );
  await page.getByLabel('New password', { exact: true }).fill('another fictional phrase');
  await page.getByLabel('Confirm new password').fill('another fictional phrase');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Password saved. Use your email and new password to sign in next time.',
  );
  expect(saved).toEqual(['another fictional phrase']);
  await expect(page.getByRole('heading', { name: 'Your events' })).toBeVisible();
});

test('an expired email link offers a new reset link', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ status: 401, json: { code: 'no_authorization' } }),
  );
  await page.goto(
    '/organizer#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
  );
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(
    'That email link has expired or was already used. Request a new one below.',
  );
  await expect.poll(() => page.url()).toMatch(/\/organizer$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

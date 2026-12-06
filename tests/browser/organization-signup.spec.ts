import { test, expect, type Page } from '@playwright/test';
const user = '00000000-0000-0000-0000-000000000001';
const email = 'fictional@example.test';
const apiVersion = {
  'x-supabase-api-version': '2024-01-01',
  'access-control-expose-headers': 'x-supabase-api-version',
};
async function signIn(page: Page) {
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: user, exp, role: 'authenticated' })).toString('base64url'),
      'test',
    ].join('.');
  const storageKey = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0]}-auth-token`;
  await page.addInitScript(
    ({ storageKey, token, exp, user, email }) =>
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          access_token: token,
          refresh_token: 'test',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: exp,
          user: { id: user, aud: 'authenticated', email },
        }),
      ),
    { storageKey, token, exp, user, email },
  );
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ json: { id: user, aud: 'authenticated', email } }),
  );
}

test('a new organizer creates an account and is asked to confirm their email', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const signups: { body: { email: string; password: string }; redirect: string | null }[] = [];
  await page.route('**/auth/v1/**', async (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith('/signup')) {
      signups.push({
        body: r.request().postDataJSON(),
        redirect: url.searchParams.get('redirect_to'),
      });
      // Supabase answers the same way for a new address and for one already registered.
      await r.fulfill({
        headers: apiVersion,
        json: { id: user, aud: 'authenticated', email, identities: [] },
      });
    } else await r.fulfill({ status: 401, json: { code: 'no_authorization' } });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: 'Create an organizer account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an organizer account' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('New password', { exact: true }).fill('a fictional long phrase');
  await page.getByLabel('Confirm new password').fill('a different long phrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Use at least 12 characters and enter the same password twice.',
  );
  expect(signups).toEqual([]);
  await page.getByLabel('Confirm new password').fill('a fictional long phrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(`We sent a confirmation link to ${email}`)).toBeVisible();
  expect(signups).toEqual([
    {
      body: expect.objectContaining({ email, password: 'a fictional long phrase' }),
      redirect: expect.stringMatching(/\/organizer$/),
    },
  ]);
  await expect(page.getByRole('button', { name: /Resend in \d+s/ })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('check-email.png'), fullPage: true });
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, organizers.' })).toBeVisible();
});

test('signing in before confirming offers a fresh confirmation link', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const resent: unknown[] = [];
  await page.route('**/auth/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/token'))
      await r.fulfill({
        status: 400,
        headers: apiVersion,
        json: { code: 'email_not_confirmed', msg: 'Email not confirmed' },
      });
    else if (path.endsWith('/resend')) {
      resent.push(r.request().postDataJSON());
      await r.fulfill({ headers: apiVersion, json: {} });
    } else await r.fulfill({ status: 401, json: { code: 'no_authorization' } });
  });
  await page.goto('/organizer');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('a fictional long phrase');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Confirm your email first: open the link we sent when you created the account.',
  );
  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect(page.getByRole('status')).toHaveText(
    `Another confirmation link is on its way to ${email}.`,
  );
  expect(resent).toEqual([expect.objectContaining({ type: 'signup', email })]);
  await expect(page.getByRole('button', { name: /Resend in \d+s/ })).toBeDisabled();
});

test('a signed-in organizer without a school sets one up through a lost response', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  const organizations: { id: string; name: string }[] = [];
  const created = new Map<string, { id: string; name: string }>();
  const requests: { p_name: string; p_request: string }[] = [];
  let dropNext = true;
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/rpc/create_organization')) {
      const body = r.request().postDataJSON();
      requests.push(body);
      const replay = created.get(body.p_request);
      const org = replay ?? {
        id: '10000000-0000-0000-0000-000000000077',
        name: body.p_name.trim(),
      };
      if (!replay) {
        created.set(body.p_request, org);
        organizations.push(org);
      }
      if (dropNext) {
        dropNext = false;
        await r.abort();
      } else
        await r.fulfill({ json: { organization: org, outcome: replay ? 'replayed' : 'saved' } });
    } else if (path.endsWith('/organizations')) await r.fulfill({ json: organizations });
    else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await expect(page.getByRole('heading', { name: 'Welcome to Schoolstub' })).toBeVisible();
  await expect(page.getByText('All your organizations')).toHaveCount(0);
  await expect(page.getByText(`Ask them to invite ${email} instead.`)).toBeVisible();
  const setup = page.getByRole('region', { name: 'Set up your school or group' });
  await setup.getByLabel('School or group name').fill('Fictional High After-Prom');
  await page.screenshot({ path: test.info().outputPath('organization-setup.png'), fullPage: true });
  await setup.getByRole('button', { name: 'Create organization' }).click();
  await expect(setup.getByRole('status')).toHaveText(
    'Not confirmed. Retry creating it, or reload to see whether it was saved.',
  );
  await expect(setup.getByLabel('School or group name')).toBeDisabled();
  await setup.getByRole('button', { name: 'Retry creating Fictional High After-Prom' }).click();
  await expect(page.getByRole('status').first()).toHaveText(
    'Fictional High After-Prom is ready. Create your first event below.',
  );
  expect(requests.map((q) => q.p_request)).toEqual([requests[0].p_request, requests[0].p_request]);
  expect(organizations).toHaveLength(1);
  await expect(page.getByRole('heading', { name: 'Create an event' })).toBeVisible();
  await expect(page.locator('select[name="organization"]')).toHaveValue(
    '10000000-0000-0000-0000-000000000077',
  );
  await expect(page.getByRole('heading', { name: 'Your events' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

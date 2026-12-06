import { test, expect, type Page } from '@playwright/test';
// Auth emails link straight to the app with a one-time token hash, which the page verifies itself.
const user = '00000000-0000-0000-0000-000000000001';
const email = 'fictional@example.test';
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
const account = { id: user, aud: 'authenticated', email };

/** A synthetic Auth service whose token hashes work once; `expired` ones never work. */
function authService(options: { expired?: string[]; offline?: boolean } = {}) {
  const used = new Set<string>(options.expired ?? []);
  const verified: { token_hash: string; type: string }[] = [];
  const passwords: string[] = [];
  async function attach(page: Page) {
    await page.route('**/auth/v1/**', async (r) => {
      const url = new URL(r.request().url()),
        method = r.request().method();
      if (url.pathname.endsWith('/verify') && method === 'POST') {
        if (options.offline) return r.abort('internetdisconnected');
        const body = r.request().postDataJSON();
        verified.push({ token_hash: body.token_hash, type: body.type });
        if (used.has(body.token_hash))
          return r.fulfill({
            status: 403,
            headers: apiVersion,
            json: { code: 'otp_expired', msg: 'Email link is invalid or has expired' },
          });
        used.add(body.token_hash);
        return r.fulfill({
          json: {
            access_token: token(),
            refresh_token: 'test',
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user: account,
          },
        });
      }
      if (url.pathname.endsWith('/user') && method === 'PUT')
        passwords.push(r.request().postDataJSON().password);
      if (url.pathname.endsWith('/user')) return r.fulfill({ json: account });
      await r.fulfill({ status: 401, json: { code: 'no_authorization' } });
    });
    await page.route('**/rest/v1/**', (r) =>
      r.fulfill({
        json: new URL(r.request().url()).pathname.endsWith('/organizations')
          ? [{ id: 'org', name: 'Test organization' }]
          : [],
      }),
    );
  }
  return { attach, verified, passwords };
}
/** Collects every request address so tests can prove the token hash never leaves in one. */
function watchAddresses(page: Page) {
  const seen: string[] = [];
  page.on('request', (request) => seen.push(request.url()));
  return seen;
}

test('a direct reset link is verified in the app, once, and opens "Choose a new password"', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const auth = authService();
  await auth.attach(page);
  const addresses = watchAddresses(page);
  const hash = 'f'.repeat(56);
  await page.goto(`/organizer#token_hash=${hash}&type=recovery`);
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await expect(page.getByText(`password reset link for ${email}`)).toBeVisible();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/organizer');
  expect(new URL(page.url()).hash).toBe('');
  expect(auth.verified).toEqual([{ token_hash: hash, type: 'recovery' }]);
  // The token hash goes only in the verification request body, never in an address.
  expect(addresses.filter((address) => address.includes(hash))).toEqual([]);

  await page.getByLabel('New password', { exact: true }).fill('another fictional phrase');
  await page.getByLabel('Confirm new password').fill('another fictional phrase');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Password saved. Use your email and new password to sign in next time.',
  );
  expect(auth.passwords).toEqual(['another fictional phrase']);
  await expect(page.getByRole('heading', { name: 'Your events' })).toBeVisible();

  // Opening the same email link again (a new page load), while still signed in, explains it was
  // already used.
  await page.goto('about:blank');
  await page.goto(`/organizer#token_hash=${hash}&type=recovery`);
  await expect(page.getByRole('heading', { name: 'Your events' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(
    'That email link has expired or was already used. You are still signed in.',
  );
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toHaveCount(0);
  expect(auth.verified).toHaveLength(2);
  await expect.poll(() => page.url()).toMatch(/\/organizer$/);
});

test('a direct confirmation link signs the new organizer in', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const auth = authService();
  await auth.attach(page);
  const hash = 'pkce_' + 'c'.repeat(40);
  // The query-string form is accepted too; other context in the address is kept.
  await page.goto(`/organizer?token_hash=${hash}&type=email`);
  await expect(page.getByRole('heading', { name: 'Your events' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Email confirmed. You are signed in.');
  expect(auth.verified).toEqual([{ token_hash: hash, type: 'email' }]);
  expect(new URL(page.url()).search).toBe('');
  await page.screenshot({ path: test.info().outputPath('email-confirmed.png'), fullPage: true });
});

test('an expired direct link shows the plain error and the reset form', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const hash = 'e'.repeat(56);
  const auth = authService({ expired: [hash] });
  await auth.attach(page);
  await page.goto(`/organizer#token_hash=${hash}&type=recovery`);
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(
    'That email link has expired or was already used. Request a new one below.',
  );
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toHaveCount(0);
  expect(auth.verified).toHaveLength(1);
  await expect.poll(() => page.url()).toMatch(/\/organizer$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a reused direct link in another browser shows the plain error and the reset form', async ({
  browser,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const auth = authService();
  const hash = 'd'.repeat(56);
  const first = await browser.newContext();
  const firstPage = await first.newPage();
  await auth.attach(firstPage);
  await firstPage.goto(`/organizer#token_hash=${hash}&type=recovery`);
  await expect(firstPage.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await first.close();

  const second = await browser.newContext();
  const page = await second.newPage();
  await auth.attach(page);
  await page.goto(`/organizer#token_hash=${hash}&type=recovery`);
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(
    'That email link has expired or was already used. Request a new one below.',
  );
  expect(auth.verified).toHaveLength(2);
  await second.close();
});

test('a direct link that cannot be checked says so without signing in', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const auth = authService({ offline: true });
  await auth.attach(page);
  await page.goto(`/organizer#token_hash=${'a'.repeat(56)}&type=signup`);
  await expect(page.getByRole('status')).toHaveText(
    'That email link could not be checked. Check your connection, then open the link from your email again.',
  );
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect.poll(() => page.url()).toMatch(/\/organizer$/);
});

test('a malformed direct link is refused without contacting Auth', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const auth = authService();
  await auth.attach(page);
  await page.goto(`/organizer#token_hash=${'a'.repeat(56)}&type=magiclink`);
  await expect(page.getByRole('status')).toHaveText(
    'That email link could not be used. Request a new one below.',
  );
  expect(auth.verified).toEqual([]);
  await expect.poll(() => page.url()).toMatch(/\/organizer$/);
});

test("a co-organizer's reset link works in a browser signed in as someone else, and stops the other tab", async ({
  context,
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  // Two fictional organizers sharing one browser: Sally is signed in, Pat opens a reset link.
  const sally = { id: '00000000-0000-0000-0000-00000000000a', email: 'sally@example.test' };
  const pat = { id: '00000000-0000-0000-0000-00000000000b', email: 'pat@example.test' };
  const people = [sally, pat];
  const jwt = (sub: string) =>
    [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(
        JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' }),
      ).toString('base64url'),
      'test',
    ].join('.');
  const sessionFor = (person: { id: string; email: string }) => ({
    access_token: jwt(person.id),
    refresh_token: 'test',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { ...person, aud: 'authenticated' },
  });
  /** Who a request was sent as, from its bearer token. */
  const sender = (authorization = '') => {
    try {
      const sub = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()).sub;
      return people.find((person) => person.id === sub) ?? null;
    } catch {
      return null;
    }
  };
  const dataRequests: string[] = [];
  const passwordsBy: string[] = [];
  await context.route('**/auth/v1/**', async (r) => {
    const url = new URL(r.request().url()),
      method = r.request().method();
    if (url.pathname.endsWith('/verify') && method === 'POST')
      return r.fulfill({ json: sessionFor(pat) });
    if (url.pathname.endsWith('/user')) {
      const who = sender(r.request().headers().authorization);
      if (!who) return r.fulfill({ status: 401, json: { code: 'no_authorization' } });
      if (method === 'PUT') passwordsBy.push(who.email);
      return r.fulfill({ json: { ...who, aud: 'authenticated' } });
    }
    await r.fulfill({ status: 401, json: { code: 'no_authorization' } });
  });
  await context.route('**/rest/v1/**', (r) => {
    dataRequests.push(sender(r.request().headers().authorization)?.email ?? 'nobody');
    return r.fulfill({
      json: new URL(r.request().url()).pathname.endsWith('/organizations')
        ? [{ id: 'org', name: 'Test organization' }]
        : [],
    });
  });
  // Seeded once, so later page loads keep whatever sign-in the browser has by then.
  await context.addInitScript((saved) => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem('sb-nightlight-test-auth-token', JSON.stringify(saved));
  }, sessionFor(sally));

  await page.goto('/organizer');
  await expect(page.getByRole('heading', { name: 'Your events' })).toBeVisible();
  await expect(page.getByText(sally.email)).toBeVisible();

  const linkTab = await context.newPage();
  await linkTab.goto(`/organizer#token_hash=${'e'.repeat(56)}&type=recovery`);
  // The tab that opened the link becomes Pat's and offers the password form; it is not stopped.
  await expect(linkTab.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await expect(linkTab.getByText(`password reset link for ${pat.email}`)).toBeVisible();
  await expect(linkTab.getByText('Reload to continue as that account.')).toHaveCount(0);
  await linkTab.getByLabel('New password', { exact: true }).fill('another fictional phrase');
  await linkTab.getByLabel('Confirm new password').fill('another fictional phrase');
  await linkTab.getByRole('button', { name: 'Save new password' }).click();
  await expect(linkTab.getByRole('heading', { name: 'Your events' })).toBeVisible();
  await expect(linkTab.getByText(pat.email)).toBeVisible();
  expect(passwordsBy).toEqual([pat.email]);

  // Sally's tab stops instead of carrying on as Pat.
  await expect(
    page.getByRole('heading', { name: `This browser is now signed in as ${pat.email}.` }),
  ).toBeVisible();
  expect(dataRequests).not.toContain('nobody');
});

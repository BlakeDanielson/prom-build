import { test, expect, type Page } from '@playwright/test';
const site = '30000000-0000-0000-0000-000000000001',
  event = '20000000-0000-0000-0000-000000000001',
  org = '10000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001';
async function session(page: Page, lifetime = 3600) {
  const exp = Math.floor(Date.now() / 1000) + lifetime,
    token = [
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
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ json: { id: user, aud: 'authenticated', email: 'fictional@example.test' } }),
  );
}
async function workspace(page: Page, deny = false) {
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/rpc/staff_site_context'))
      return r.fulfill(
        deny
          ? { status: 403, json: { message: 'Denied' } }
          : { json: { organization_id: org, event_id: event } },
      );
    if (path.endsWith('/organizations'))
      return r.fulfill({
        json: [
          { id: org, name: 'Maple School' },
          { id: 'other', name: 'Birch School' },
        ],
      });
    if (path.endsWith('/events'))
      return r.fulfill({
        json: [
          {
            id: event,
            organization_id: org,
            name: 'Maple Concert',
            venue: 'Maple Hall',
            event_date: '2027-04-30',
            capacity: 200,
          },
          {
            id: 'other-event',
            organization_id: 'other',
            name: 'Birch Concert',
            venue: 'Birch Hall',
            event_date: '2027-04-30',
            capacity: 200,
          },
        ],
      });
    if (path.endsWith('/public_sites'))
      return r.fulfill({ json: [{ id: site, name: 'Maple School' }] });
    if (path.endsWith('/public_events')) return r.fulfill({ json: null });
    if (path.endsWith('/rpc/door_snapshot'))
      return r.fulfill({
        json: {
          event: { name: 'Maple Concert' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [],
        },
      });
    return r.fulfill({ json: [] });
  });
}
test('branded public home and event isolate schools, link staff centrally and render mobile layouts', async ({
  page,
  request,
}) => {
  test.skip(!!process.env.BASE_URL, 'Local fictional host fixture only');
  await page.goto('http://maple.schoolstub.test:3200');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Maple');
  await expect(page.getByRole('link', { name: /Staff sign in/ })).toHaveAttribute(
    'href',
    `https://app.schoolstub.com/organizer?site=${site}#`,
  );
  await page.screenshot({ path: test.info().outputPath('public-home.png'), fullPage: true });
  await page.getByRole('link', { name: /Maple Spring Concert/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Maple Spring Concert', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Maple Community Hall', { exact: true })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://maple.schoolstub.test/concert',
  );
  await expect(page.getByRole('button', { name: /buy/i })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('public-event.png'), fullPage: true });
  if (test.info().project.name === 'mobile') {
    await page.setViewportSize({ width: 320, height: 720 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: test.info().outputPath('public-event-320.png'), fullPage: true });
  }
  await page.goto('http://birch.schoolstub.test:3200/concert');
  await expect(
    page.getByRole('heading', { name: 'Birch Spring Concert', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Maple Community Hall')).toHaveCount(0);
  for (const [host, path] of [
    ['unknown.schoolstub.test', '/'],
    ['maple.schoolstub.test', '/draft'],
    ['maple.schoolstub.test', '/ticket'],
    ['maple.schoolstub.test', '/organizer'],
    ['app.schoolstub.com', '/sites/concert'],
  ]) {
    const response = await request.get('http://127.0.0.1:3200' + path, {
      headers: { host },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(404);
  }
  const alias = await request.get('http://127.0.0.1:3200/old-concert?code=private', {
    headers: { host: 'old-maple.schoolstub.test' },
    maxRedirects: 0,
  });
  expect(alias.status()).toBe(308);
  expect(alias.headers().location).toBe('https://maple.schoolstub.test/concert#');
  expect(alias.headers()['cache-control']).toContain('no-store');
});
test('staff context selects only a verified membership and retains multi-school switching', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL);
  await session(page);
  await workspace(page);
  await page.goto(`/organizer?site=${site}&event=${event}`);
  await expect(page.getByRole('heading', { name: 'Maple Concert', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'All events', exact: true }).click();
  await expect(page.getByRole('button', { name: /Birch Concert/ })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'School or group', exact: true }).selectOption('other');
  await expect(page.getByRole('button', { name: /Birch Concert/ })).toBeVisible();
  await page.goto(`/organizer?site=${site}&next=https://evil.test`);
  await expect(page.getByRole('heading', { name: 'School access unavailable' })).toBeVisible();
  await workspace(page, true);
  await page.goto(`/organizer?site=${site}`);
  await expect(page.getByRole('heading', { name: 'School access unavailable' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Maple Concert/ })).toHaveCount(0);
});
test('expired staff access requires sign-in and keeps the validated school context', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL);
  await session(page, -3600);
  await workspace(page);
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({
      status: 400,
      json: { code: 'refresh_token_not_found', message: 'Expired test session' },
    }),
  );
  await page.goto(`/organizer?site=${site}&event=${event}`);
  await expect(page.getByRole('heading', { name: 'Welcome, organizers.' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('site')).toBe(site);
  await expect(page.getByRole('heading', { name: 'Maple Concert', exact: true })).toHaveCount(0);
});
test('publication is explicit and uncertain saves block navigation until reloaded', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL);
  await session(page);
  await workspace(page);
  await page.route('**/rpc/save_public_event', (r) => r.abort());
  await page.goto(`/organizer?site=${site}&event=${event}`);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Event address', { exact: true }).fill('spring-concert');
  await expect(page.getByLabel('Visibility')).toHaveValue('draft');
  await page.getByLabel('Visibility').selectOption('published');
  await page.getByRole('button', { name: 'Save public page', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open scanner', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Reload saved settings' }).click();
  await expect(page.getByRole('button', { name: 'Open scanner', exact: true })).toBeEnabled();
});
test('family event link reaches central password sign-in then the authorized event and signs out', async ({
  page,
}) => {
  test.skip(
    !!process.env.BASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_URL,
    'Local fictional-host auth journey',
  );
  await workspace(page);
  await page.route('https://app.schoolstub.com/**', async (r) => {
    const url = new URL(r.request().url());
    const response = await r.fetch({
      url: 'http://127.0.0.1:3200' + url.pathname + url.search,
      headers: { ...r.request().headers(), host: 'app.schoolstub.com' },
    });
    await r.fulfill({ response });
  });
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: user, exp, role: 'authenticated' })).toString('base64url'),
      'test',
    ].join('.');
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({
      json: r.request().url().includes('/token')
        ? {
            access_token: token,
            refresh_token: 'test',
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: exp,
            user: { id: user, aud: 'authenticated', email: 'fictional@example.test' },
          }
        : { id: user, aud: 'authenticated', email: 'fictional@example.test' },
    }),
  );
  await page.goto('http://maple.schoolstub.test:3200/concert');
  await page.getByRole('link', { name: /Staff sign in/ }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, organizers.' })).toBeVisible();
  expect(new URL(page.url()).origin).toBe('https://app.schoolstub.com');
  await page.getByLabel('Email', { exact: true }).fill('fictional@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fictional-test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Maple Concert', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, organizers.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Maple Concert', exact: true })).toHaveCount(0);
});

import { test, expect, type BrowserContext, type Page, type Request } from '@playwright/test';

// Two fictional organizers sharing one browser, as at the Cedar Ridge rehearsal.
const sally = { id: '00000000-0000-0000-0000-00000000000a', email: 'sally@example.test' };
const pat = { id: '00000000-0000-0000-0000-00000000000b', email: 'pat@example.test' };
const users = [sally, pat];
const event = '20000000-0000-0000-0000-000000000001';
const person = '30000000-0000-0000-0000-000000000001';
const request = '40000000-0000-0000-0000-000000000001';
const recoveryKey = `nightlight-recovery:v1:${event}:organizer:${sally.id}`;
const marker = JSON.stringify({
  version: 1,
  eventId: event,
  attendeeId: person,
  action: 'check_in',
  requestId: request,
});

function token(id: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: id, exp, role: 'authenticated' })).toString('base64url'),
    'test',
  ].join('.');
}
function session(user: (typeof users)[number]) {
  return {
    access_token: token(user.id),
    refresh_token: `refresh-${user.id}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: user.id, aud: 'authenticated', email: user.email },
  };
}
function subjectOf(r: Request) {
  const value = r.headers().authorization?.split('.')[1];
  if (!value) return null;
  try {
    return (JSON.parse(Buffer.from(value, 'base64url').toString()) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

type Sent = { page: Page | null; path: string; subject: string | null; body: unknown };
async function browserFor(context: BrowserContext) {
  const sent: Sent[] = [];
  const storageKey = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0]}-auth-token`;
  // Sally is signed in when the first tab opens; later loads keep whatever the browser holds.
  await context.addInitScript(
    ({ storageKey, value }) => {
      if (!localStorage.getItem(storageKey) && !sessionStorage.getItem('seeded-session')) {
        localStorage.setItem(storageKey, value);
        sessionStorage.setItem('seeded-session', '1');
      }
    },
    { storageKey, value: JSON.stringify(session(sally)) },
  );
  await context.route('**/auth/v1/**', async (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith('/logout')) return r.fulfill({ status: 204 });
    if (url.pathname.endsWith('/token')) {
      const body = r.request().postDataJSON() as { email?: string; refresh_token?: string };
      const user = users.find(
        (u) => u.email === body.email || body.refresh_token === `refresh-${u.id}`,
      );
      return user
        ? r.fulfill({ json: session(user) })
        : r.fulfill({ status: 400, json: { code: 'invalid_credentials' } });
    }
    const user = users.find((u) => u.id === subjectOf(r.request()));
    return user
      ? r.fulfill({ json: { id: user.id, aud: 'authenticated', email: user.email } })
      : r.fulfill({ status: 401, json: { code: 'no_authorization' } });
  });
  await context.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    const subject = subjectOf(r.request());
    let page: Page | null = null;
    try {
      page = r.request().frame().page();
    } catch {
      // Not from a page frame.
    }
    sent.push({ page, path, subject, body: r.request().postDataJSON() });
    const mine = subject === sally.id ? 'Sally rehearsal' : 'Pat planning night';
    const attendee = {
      id: person,
      name: subject === sally.id ? 'Sally Guest' : 'Pat Guest',
      external_id: 'FICT-001',
      withdrawn_at: null,
      admission_status: 'cleared',
      version: 0,
      status: 'not_arrived',
      checked_in_at: null,
      checked_out_at: null,
    };
    if (path.endsWith('/organizations'))
      return r.fulfill({ json: [{ id: 'org', name: 'Fictional school' }] });
    if (path.endsWith('/events'))
      return r.fulfill({
        json: [
          {
            id: event,
            organization_id: 'org',
            name: mine,
            venue: 'Fictional hall',
            event_date: '2027-04-30',
            capacity: 20,
          },
        ],
      });
    if (path.endsWith('/attendees')) return r.fulfill({ json: [attendee] });
    if (path.endsWith('/rpc/door_snapshot'))
      return r.fulfill({
        json: {
          event: { name: mine },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [attendee],
        },
      });
    if (path.endsWith('/rpc/recover_attendance'))
      return r.fulfill({ json: { outcome: 'cancelled', action: 'check_in' } });
    return r.fulfill({ json: [] });
  });
  return sent;
}
/** Opens Pat's password-reset link in another tab of the same browser. */
async function patOpensResetLink(context: BrowserContext) {
  const other = await context.newPage();
  const exp = Math.floor(Date.now() / 1000) + 3600;
  await other.goto(
    `/organizer#access_token=${token(pat.id)}&expires_at=${exp}&expires_in=3600&refresh_token=refresh-${pat.id}&token_type=bearer&type=recovery`,
  );
  await expect(other.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  return other;
}

test('a tab stops when another tab signs the browser into a different account', async ({
  context,
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const sent = await browserFor(context);
  await page.goto('/organizer');
  await expect(page.locator('.signed-in-as')).toContainText(sally.email);
  await page.getByRole('button', { name: /Sally rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await expect(page.getByText('Sally Guest', { exact: true })).toBeVisible();

  const other = await patOpensResetLink(context);

  await expect(
    page.getByRole('heading', { name: `This browser is now signed in as ${pat.email}.` }),
  ).toBeVisible();
  await expect(page.getByText('Reload to continue as that account.')).toBeVisible();
  await expect(page.getByText(`This tab was working as ${sally.email}.`)).toBeVisible();
  // Sally's records leave the view and the tab never offers Pat's password form.
  await expect(page.getByText(/Sally Guest/)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toHaveCount(0);
  await expect(page.locator('.signed-in-as')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Account' })).toBeDisabled();
  // Nothing was ever requested from Sally's tab as Pat.
  expect(sent.filter((s) => s.page === page && s.subject !== sally.id)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('account-switched.png'), fullPage: true });

  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('.signed-in-as')).toContainText(pat.email);
  await expect(page.getByRole('button', { name: /Pat planning night/ })).toBeVisible();
  await other.close();
});

test('an unresolved attendance save survives the switch and is settled by its own operator', async ({
  context,
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const sent = await browserFor(context);
  await page.addInitScript(
    ({ recoveryKey, marker }) => {
      if (!sessionStorage.getItem('seeded-marker')) {
        sessionStorage.setItem(recoveryKey, marker);
        sessionStorage.setItem('seeded-marker', '1');
      }
    },
    { recoveryKey, marker },
  );
  const kept = () => page.evaluate((key) => sessionStorage.getItem(key), recoveryKey);
  const recoveries = () => sent.filter((s) => /\/rpc\/recover_/.test(s.path));

  await page.goto('/organizer');
  await page.getByRole('button', { name: /Sally rehearsal/ }).click();
  await page.getByRole('button', { name: 'Open scanner' }).click();
  await expect(page.getByRole('heading', { name: 'Resolve interrupted attendance' })).toBeVisible();
  await expect(page.getByText(`Request reference: ${request}`)).toBeVisible();

  const other = await patOpensResetLink(context);

  await expect(
    page.getByRole('heading', { name: `This browser is now signed in as ${pat.email}.` }),
  ).toBeVisible();
  await expect(
    page.getByText(`An attendance save made as ${sally.email} on this tab is still unconfirmed.`),
  ).toBeVisible();
  expect(await kept()).toBe(marker);
  expect(recoveries()).toEqual([]);

  // Reloading keeps the request; Pat cannot see or settle it, and the tab says so.
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('.signed-in-as')).toContainText(pat.email);
  await expect(
    page.getByText(
      'This tab still holds an unconfirmed attendance save started by another organizer account.',
    ),
  ).toBeVisible();
  expect(await kept()).toBe(marker);
  expect(recoveries()).toEqual([]);

  // Pat signs out here; the other tab stops rather than carrying on signed out.
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, organizers.' })).toBeVisible();
  await expect(
    other.getByRole('heading', { name: 'This browser is no longer signed in.' }),
  ).toBeVisible();
  expect(await kept()).toBe(marker);

  // Sally signs in again on this tab and settles her own request.
  await page.getByLabel('Email', { exact: true }).fill(sally.email);
  await page.getByLabel('Password', { exact: true }).fill('a fictional long phrase');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.signed-in-as')).toContainText(sally.email);
  await page.getByRole('button', { name: /Sally rehearsal/ }).click();
  await page.getByRole('button', { name: 'Open scanner' }).click();
  await page.getByRole('button', { name: 'Resolve interrupted save' }).click();
  await expect(
    page.getByText('The interrupted request did not save and has been cancelled.', {
      exact: false,
    }),
  ).toBeVisible();
  expect(recoveries()).toEqual([
    expect.objectContaining({
      subject: sally.id,
      body: expect.objectContaining({ p_request: request, p_attendee: person }),
    }),
  ]);
  expect(await kept()).toBeNull();
  await other.close();
});

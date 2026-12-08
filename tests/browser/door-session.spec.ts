import { test, expect, type BrowserContext, type Page } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  personId = '30000000-0000-0000-0000-000000000001',
  pass = 'c'.repeat(64),
  credential = 'nightlight:v1:' + 'd'.repeat(64);
const person = {
  id: personId,
  name: 'Session Fictional Guest',
  external_id: 'SESSION-001',
  version: 0,
  admission_status: 'cleared',
  status: 'not_arrived',
  checked_in_at: null,
  checked_out_at: null,
};
const snapshot = {
  event: { name: 'Session rehearsal', venue: 'Hall' },
  operator: 'Test volunteer',
  as_of: new Date().toISOString(),
  attendees: [person],
};
const roster = (page: Page) => page.getByText('Session rehearsal', { exact: true });
const askForLink = (page: Page) =>
  page.getByRole('heading', { name: 'Open your private volunteer link' });
const stored = (page: Page) =>
  page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]));
async function serve(context: BrowserContext, save?: (request: string) => void) {
  await context.route('**/rest/v1/rpc/*', async (route) => {
    const name = route.request().url().split('/').pop(),
      args = route.request().postDataJSON();
    expect(args.p_token).toBe(pass);
    if (name === 'door_snapshot') await route.fulfill({ json: snapshot });
    else if (name === 'resolve_ticket') await route.fulfill({ json: person });
    else if (name === 'record_ticket_attendance' && save) {
      save(args.p_request);
      await route.abort();
    } else if (name === 'recover_attendance')
      await route.fulfill({ json: { outcome: 'cancelled', action: 'check_in' } });
    else throw new Error(`Unexpected RPC ${name}`);
  });
}

test('door access survives a closed tab and a reload until the volunteer ends the session', async ({
  context,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  await serve(context);
  const first = await context.newPage();
  await first.goto(`/door?event=${event}#pass=${pass}`);
  await expect(roster(first)).toBeVisible();
  // The pass never stays in the address, so a reopened page cannot get it from there.
  expect(first.url()).not.toContain(pass);
  await first.close();

  // A new page has empty session storage, like a tab the phone discarded and restored.
  const second = await context.newPage();
  await second.goto(`/door?event=${event}`);
  await expect(roster(second)).toBeVisible();
  expect(second.url()).not.toContain(pass);
  await second.reload();
  await expect(roster(second)).toBeVisible();
  // Access stays scoped to its event.
  const other = await context.newPage();
  await other.goto('/door?event=20000000-0000-0000-0000-000000000002');
  await expect(askForLink(other)).toBeVisible();
  await other.close();

  const third = await context.newPage();
  await third.goto(`/door?event=${event}`);
  await expect(roster(third)).toBeVisible();
  await second.getByRole('button', { name: 'End this device session' }).click();
  await expect(askForLink(second)).toBeVisible();
  // Ending the session removes the pass from the device and closes other open door pages.
  await expect(askForLink(third)).toBeVisible();
  expect(await stored(second)).not.toContain(pass);
  await second.reload();
  await expect(askForLink(second)).toBeVisible();
  await expect(roster(second)).toHaveCount(0);
});

test('an unresolved save is still found after its tab is lost, without storing the pass or ticket', async ({
  context,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  let request = '';
  await serve(context, (id) => (request = id));
  const first = await context.newPage();
  first.on('dialog', (dialog) => dialog.accept());
  await first.goto(`/door?event=${event}#pass=${pass}`);
  await first.getByText('More options', { exact: true }).click();
  await first.getByLabel('Scan or paste ticket code', { exact: true }).fill(credential);
  await first.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
  await first.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(first.getByRole('button', { name: 'Retry unconfirmed action' })).toBeEnabled();
  const kept = await stored(first);
  expect(kept).toContain(request);
  expect(kept.split(pass)).toHaveLength(2); // the pass itself, once; never in a marker or address
  for (const secret of [credential, 'Session Fictional Guest', 'SESSION-001'])
    expect(kept).not.toContain(secret);
  await first.close({ runBeforeUnload: false });

  const second = await context.newPage();
  await second.goto(`/door?event=${event}`);
  await expect(second.getByText(`Request reference: ${request}`)).toBeVisible();
  await expect(second.getByRole('button', { name: 'Start camera', exact: true })).toHaveCount(0);
  await expect(second.getByRole('button', { name: 'End this device session' })).toBeDisabled();
  await second.getByRole('button', { name: 'Resolve interrupted save', exact: true }).click();
  await expect(second.getByText(/did not save and has been cancelled/)).toBeVisible();
  expect(await stored(second)).not.toContain(request);
  await expect(second.getByRole('button', { name: 'End this device session' })).toBeEnabled();
});

test('a device that cannot store the link says so, and a reload asks for the link again', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  await serve(page.context());
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Blocked', 'QuotaExceededError');
    };
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await expect(roster(page)).toBeVisible();
  await expect(page.getByText(/This device cannot keep your volunteer link/)).toBeVisible();
  expect(await stored(page)).not.toContain(pass);
  await page.reload();
  await expect(askForLink(page)).toBeVisible();
  await expect(page.getByText(/This device cannot keep your volunteer link/)).toHaveCount(0);
});

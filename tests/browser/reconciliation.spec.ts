import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const event = '20000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001',
  person = '30000000-0000-0000-0000-000000000001';
const recoveryKey = 'nightlight-recovery:v1:' + event + ':organizer:' + user;
async function setup(page: Page, canCorrect = true) {
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: user, exp, role: 'authenticated' })).toString('base64url'),
      'test',
    ].join('.');
  const storageKey =
    'sb-' + new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0] + '-auth-token';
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
  const model = {
    state: {
      version: 0,
      status: 'not_arrived',
      checked_in_at: null as string | null,
      checked_out_at: null as string | null,
    },
    changes: [] as any[],
  };
  const attendee = () => ({
    id: person,
    name: 'Reconcile Guest',
    external_id: 'PAPER-001',
    admission_status: 'cleared',
    ...model.state,
  });
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/organizations'))
      return r.fulfill({ json: [{ id: 'org', name: 'Fictional' }] });
    if (path.endsWith('/events'))
      return r.fulfill({
        json: [
          {
            id: event,
            organization_id: 'org',
            name: 'Reconciliation rehearsal',
            venue: 'Fictional hall',
            event_date: '2026-01-01',
            capacity: 20,
          },
        ],
      });
    if (path.endsWith('/attendees')) return r.fulfill({ json: [attendee()] });
    if (path.endsWith('/rpc/door_snapshot'))
      return r.fulfill({
        json: {
          event: { name: 'Reconciliation rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [attendee()],
        },
      });
    if (path.endsWith('/rpc/attendance_review'))
      return r.fulfill({
        json: { state: model.state, can_correct: canCorrect, adjustments: model.changes },
      });
    if (path.endsWith('/rpc/resolve_ticket')) return r.fulfill({ json: attendee() });
    if (path.endsWith('/rpc/export_attendance'))
      return r.fulfill({
        json: {
          event: {
            id: event,
            name: 'Reconciliation rehearsal',
            event_date: '2026-01-01',
            venue: 'Hall',
          },
          exported_at: new Date().toISOString(),
          attendees: [
            { ...attendee(), attendee_id: person, checked_in_by: null, checked_out_by: null },
          ],
        },
      });
    return r.fulfill({ json: [] });
  });
  return model;
}
async function open(page: Page) {
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Reconciliation rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('button', { name: 'View Reconcile Guest', exact: true }).click();
  await page
    .getByRole('button', { name: 'Correct attendance / enter backup roster', exact: true })
    .click();
}
async function draft(page: Page) {
  await page.getByRole('combobox', { name: 'Record type', exact: true }).selectOption('paper');
  await page.getByLabel('Actual arrival', { exact: true }).fill('2026-01-01T12:00:00');
  await page
    .getByLabel('Backup roster sheet / row reference', { exact: true })
    .fill('Sheet 1 row 1');
  await page
    .getByLabel('Reason or evidence reference', { exact: true })
    .fill('PRIVATE paper review');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review adjustment', exact: true }).click();
}
test('lost adjustment response survives reload, settles in scanner and permits QR checkout at a corrected revision', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL);
  const model = await setup(page);
  let request = '',
    writes = 0,
    recoveries = 0;
  page.on('dialog', (d) => d.accept());
  await page.route('**/rpc/reconcile_attendance', async (r) => {
    writes++;
    const args = r.request().postDataJSON();
    request = args.p_request;
    expect(
      await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)!), recoveryKey),
    ).toEqual({
      version: 1,
      eventId: event,
      attendeeId: person,
      action: 'reconcile',
      requestId: request,
    });
    model.state = { version: 3, status: 'inside', checked_in_at: args.p_in, checked_out_at: null };
    await r.abort();
  });
  await page.route('**/rpc/recover_reconciliation', async (r) => {
    recoveries++;
    expect(r.request().postDataJSON()).toEqual({
      p_event: event,
      p_attendee: person,
      p_request: request,
    });
    await r.fulfill({ json: { outcome: 'saved', state: model.state } });
  });
  await page.route('**/rpc/record_ticket_attendance', async (r) => {
    expect(r.request().postDataJSON().p_expected_version).toBe(3);
    model.state = {
      ...model.state,
      version: 4,
      status: 'departed',
      checked_out_at: new Date().toISOString(),
    };
    await r.fulfill({ json: { outcome: 'saved', action: 'check_out' } });
  });
  await open(page);
  await draft(page);
  await expect(page.getByRole('button', { name: 'Open scanner', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Confirm adjustment', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resolve interrupted adjustment' })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('PRIVATE');
  await page.reload();
  await page.getByRole('button', { name: /Reconciliation rehearsal/ }).click();
  await page.getByRole('button', { name: 'Open scanner', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Resolve interrupted save' }).click();
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeVisible();
  expect(writes).toBe(1);
  expect(recoveries).toBe(1);
  expect(await page.evaluate((k) => sessionStorage.getItem(k), recoveryKey)).toBeNull();
  await page.getByRole('button', { name: 'Check out', exact: true }).click();
  await page.getByText('More options', { exact: true }).click();
  await page
    .getByLabel('Scan or paste ticket code', { exact: true })
    .fill('nightlight:v1:' + 'b'.repeat(64));
  await page.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm check-out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Scan next ticket', exact: true })).toBeVisible();
});
test('paper entry confirms before saving, exposes audit history and exports a printable reconciliation roster', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL);
  const model = await setup(page);
  let writes = 0;
  await page.route('**/rpc/reconcile_attendance', async (r) => {
    writes++;
    const args = r.request().postDataJSON();
    expect(args.p_source).toBe('paper');
    expect(args.p_reference).toBe('Sheet 1 row 1');
    const before = model.state;
    model.state = { version: 1, status: 'inside', checked_in_at: args.p_in, checked_out_at: null };
    model.changes = [
      {
        id: 'change',
        source: 'paper',
        reference: args.p_reference,
        reason: args.p_reason,
        actor_user_id: user,
        recorded_at: new Date().toISOString(),
        before_state: before,
        after_state: model.state,
      },
    ];
    await r.fulfill({ json: { outcome: 'saved', state: model.state } });
  });
  await open(page);
  await draft(page);
  expect(writes).toBe(0);
  await page.getByRole('button', { name: 'Confirm adjustment', exact: true }).click();
  await expect(page.getByText('Attendance adjustment confirmed.', { exact: false })).toBeVisible();
  expect(writes).toBe(1);
  await expect(
    page.getByRole('heading', { name: 'Adjustment history', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('PRIVATE paper review', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('reconciliation.png'), fullPage: true });
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup attendance roster CSV' }).click();
  const download = await pending;
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv).toContain('Actual arrival');
  expect(csv).toContain('Volunteer initials');
  expect(csv).not.toContain('PRIVATE');
  expect(download.suggestedFilename()).toContain('paper-roster');
});
test('ordinary organizers cannot correct; blocked storage prevents sending an adjustment', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL);
  await setup(page, false);
  await open(page);
  await expect(
    page.getByText('Your account is not a designated lead', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review adjustment' })).toHaveCount(0);
  await page.route('**/rpc/attendance_review', (r) =>
    r.fulfill({
      json: {
        state: { version: 0, status: 'not_arrived', checked_in_at: null, checked_out_at: null },
        can_correct: true,
        adjustments: [],
      },
    }),
  );
  await page.getByRole('button', { name: 'Reload attendance review' }).click();
  await draft(page);
  let sent = 0;
  await page.route('**/rpc/reconcile_attendance', (r) => {
    sent++;
    return r.abort();
  });
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k.startsWith('nightlight-recovery:')) throw Error('blocked');
      return original.call(this, k, v);
    };
  });
  await page.getByRole('button', { name: 'Confirm adjustment' }).click();
  await expect(page.getByText('No request was sent.', { exact: false })).toBeVisible();
  expect(sent).toBe(0);
});

test('explicit clear buttons repair a checkout without changing arrival precision or submitting early', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL);
  const model = await setup(page);
  let writes = 0;
  const arrival = '2026-01-01T01:00:00.123456+00:00';
  model.state = {
    version: 2,
    status: 'departed',
    checked_in_at: arrival,
    checked_out_at: '2026-01-01T02:00:00+00:00',
  };
  await page.route('**/rpc/reconcile_attendance', async (r) => {
    writes++;
    const args = r.request().postDataJSON();
    expect(args.p_in).toBe(arrival);
    expect(args.p_out).toBeNull();
    expect(args.p_source).toBe('correction');
    expect(args.p_expected_version).toBe(2);
    model.state = { ...model.state, version: 3, status: 'inside', checked_out_at: null };
    await r.fulfill({ json: { outcome: 'saved', state: model.state } });
  });
  await open(page);
  const originalArrival = await page.getByLabel('Actual arrival', { exact: true }).inputValue();
  await page.getByRole('button', { name: 'Clear departure time', exact: true }).click();
  await expect(page.getByLabel('Actual departure', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Actual arrival', { exact: true })).toHaveValue(originalArrival);
  await expect(page.getByRole('button', { name: 'Review adjustment', exact: true })).toBeVisible();
  expect(writes).toBe(0);
  await page
    .getByLabel('Reason or evidence reference', { exact: true })
    .fill('Fictional mistaken checkout');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review adjustment', exact: true }).click();
  await expect(page.getByText(/^After: Arrival .*Departure None$/)).toBeVisible();
  expect(writes).toBe(0);
  await page.getByRole('button', { name: 'Confirm adjustment', exact: true }).click();
  await expect(page.getByText('Attendance adjustment confirmed.', { exact: false })).toBeVisible();
  expect(writes).toBe(1);
  await page.getByRole('button', { name: 'Clear arrival time', exact: true }).click();
  await expect(page.getByLabel('Actual arrival', { exact: true })).toHaveValue('');
  expect(writes).toBe(1);
});

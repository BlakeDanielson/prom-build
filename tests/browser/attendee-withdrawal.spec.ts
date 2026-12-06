import { test, expect, type Page } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001',
  alpha = '30000000-0000-0000-0000-000000000001',
  beta = '30000000-0000-0000-0000-000000000002';
async function signIn(page: Page) {
  const exp = Math.floor(Date.now() / 1000) + 3600,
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
test('organizer withdraws and restores attendees through lost responses and full events', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  // A small stand-in for the database, holding real state and replaying repeated requests.
  const capacity = 2;
  const people: { id: string; name: string; external_id: string; withdrawn_at: string | null }[] = [
    { id: alpha, name: 'Fictional Alpha', external_id: 'WD-001', withdrawn_at: null },
    { id: beta, name: 'Fictional Beta', external_id: 'WD-002', withdrawn_at: null },
  ];
  const checkedIn = new Set([beta]);
  const tickets = new Set([alpha]);
  const log: { request: string; action: string; reason: string | null; recorded_at: string }[] = [];
  const requests: string[] = [];
  let dropNext = false;
  await page.route('**/rest/v1/**', async (r) => {
    const url = new URL(r.request().url()),
      path = url.pathname;
    if (path.endsWith('/organizations'))
      await r.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    else if (path.endsWith('/events'))
      await r.fulfill({
        json: [
          {
            id: event,
            name: 'Withdrawal rehearsal',
            venue: 'Test hall',
            event_date: '2027-04-30',
            capacity,
            organization_id: 'org',
          },
        ],
      });
    else if (path.endsWith('/attendees')) {
      if (r.request().method() === 'POST') {
        const body = r.request().postDataJSON();
        if (people.some((p) => p.external_id === body.external_id)) {
          await r.fulfill({ status: 409, json: { code: '23505', message: 'duplicate' } });
          return;
        }
        if (people.filter((p) => !p.withdrawn_at).length >= capacity) {
          await r.fulfill({ status: 400, json: { code: '23514', message: 'capacity' } });
          return;
        }
        const added = { ...body, id: crypto.randomUUID(), withdrawn_at: null };
        people.push(added);
        await r.fulfill({ json: added });
      } else {
        const only = url.searchParams.get('id')?.replace('eq.', '');
        await r.fulfill({ json: people.filter((p) => !only || p.id === only) });
      }
    } else if (path.endsWith('/attendee_withdrawals')) {
      await r.fulfill({
        json: log.map(({ action, reason, recorded_at }) => ({
          action,
          reason,
          recorded_at,
          revoked_tickets: action === 'withdraw' ? 1 : 0,
        })),
      });
    } else if (path.endsWith('/rpc/set_attendee_withdrawn')) {
      const body = r.request().postDataJSON();
      requests.push(body.p_request);
      const earlier = log.find((entry) => entry.request === body.p_request);
      if (earlier) {
        await r.fulfill({
          json: {
            outcome: 'replayed',
            withdrawn: earlier.action === 'withdraw',
            revoked_tickets: 1,
          },
        });
        return;
      }
      const person = people.find((p) => p.id === body.p_attendee)!;
      if (body.p_withdrawn && checkedIn.has(person.id)) {
        await r.fulfill({ status: 400, json: { code: '55000', message: 'checked in' } });
        return;
      }
      if (!body.p_withdrawn && people.filter((p) => !p.withdrawn_at).length >= capacity) {
        await r.fulfill({ status: 400, json: { code: '23514', message: 'capacity' } });
        return;
      }
      const revoked = body.p_withdrawn && tickets.delete(person.id) ? 1 : 0;
      person.withdrawn_at = body.p_withdrawn ? new Date().toISOString() : null;
      log.unshift({
        request: body.p_request,
        action: body.p_withdrawn ? 'withdraw' : 'restore',
        reason: body.p_reason,
        recorded_at: new Date().toISOString(),
      });
      if (dropNext) {
        dropNext = false;
        await r.abort();
      } else
        await r.fulfill({
          json: { outcome: 'saved', withdrawn: body.p_withdrawn, revoked_tickets: revoked },
        });
    } else if (path.endsWith('/tickets'))
      await r.fulfill({ json: [...tickets].map((attendee_id) => ({ attendee_id })) });
    else if (path.endsWith('/rpc/door_snapshot'))
      await r.fulfill({
        json: {
          event: { name: 'Withdrawal rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: people
            .filter((p) => !p.withdrawn_at)
            .map((p) => ({
              ...p,
              status: checkedIn.has(p.id) ? 'inside' : 'not_arrived',
              version: checkedIn.has(p.id) ? 1 : 0,
            })),
        },
      });
    else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Withdrawal rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await expect(page.getByText('2 of 2 places used')).toBeVisible();

  // 1. Someone who has checked in keeps their record.
  await page.getByRole('button', { name: 'View Fictional Beta', exact: true }).click();
  const beta_ = page.getByRole('region', { name: 'Withdrawal' });
  await beta_.getByRole('button', { name: 'Withdraw Fictional Beta' }).click();
  await beta_.getByRole('button', { name: 'Confirm withdrawal' }).click();
  await expect(
    beta_.getByText(/has checked in, so they keep their attendance record/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to attendees' }).click();

  // 2. The withdrawal commits but its response is lost; the retry reuses the same request.
  await page.getByRole('button', { name: 'View Fictional Alpha', exact: true }).click();
  const card = page.getByRole('region', { name: 'Withdrawal' });
  await card.getByRole('button', { name: 'Withdraw Fictional Alpha' }).click();
  await expect(card.getByText(/Their ticket will stop working/)).toBeVisible();
  await card.getByLabel('Note (optional)').fill('Plans changed');
  await page.screenshot({
    path: test.info().outputPath('attendee-withdrawal.png'),
    fullPage: true,
  });
  dropNext = true;
  await card.getByRole('button', { name: 'Confirm withdrawal' }).click();
  await expect(card.getByText(/Change not confirmed/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to attendees' })).toBeDisabled();
  await card.getByRole('button', { name: 'Retry this same change' }).click();
  await expect(card.getByRole('status')).toContainText('Fictional Alpha was withdrawn.');
  expect(requests.at(-1)).toBe(requests.at(-2));
  expect(log).toHaveLength(1);
  await expect(card.getByRole('heading', { name: 'Withdrawn' })).toBeVisible();
  await expect(
    page.getByText('Withdrawn attendees have no ticket.', { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Correct attendance / enter backup roster' }),
  ).toBeDisabled();
  await card.getByText('Withdrawal history (1)').click();
  await expect(card).toContainText('Withdrawn, ticket cancelled (Plans changed)');

  // 3. The roster shows the freed place; the withdrawn roster ID cannot be reused.
  await page.getByRole('button', { name: 'Back to attendees' }).click();
  await expect(page.getByText('1 of 2 places used · 1 withdrawn')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'View Fictional Alpha', exact: true }),
  ).toBeHidden();
  await page.getByRole('button', { name: 'Add attendee', exact: true }).click();
  await page.getByLabel('Organizer roster ID').fill('WD-001');
  await page.getByLabel('Attendee name').fill('Someone Else');
  await page.getByRole('button', { name: 'Save attendee' }).click();
  await expect(page.getByText(/belongs to a withdrawn attendee/)).toBeVisible();
  await page.getByLabel('Organizer roster ID').fill('WD-003');
  await page.getByLabel('Attendee name').fill('Fictional Gamma');
  await page.getByRole('button', { name: 'Save attendee' }).click();
  await expect(page.getByText('2 of 2 places used · 1 withdrawn')).toBeVisible();

  // 4. Restoring into a full event is refused in plain words.
  await page.getByText('Withdrawn (1)').click();
  await page.getByRole('button', { name: 'View Fictional Alpha', exact: true }).click();
  await card.getByRole('button', { name: 'Restore attendee' }).click();
  await expect(card.getByText(/The event is full/)).toBeVisible();
  expect(people.find((p) => p.id === alpha)!.withdrawn_at).not.toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

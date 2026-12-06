import { test, expect, type Page } from '@playwright/test';
const ann = '00000000-0000-0000-0000-000000000001',
  ben = '00000000-0000-0000-0000-000000000002';
const org = '10000000-0000-0000-0000-000000000001',
  event = '20000000-0000-0000-0000-000000000001',
  person = '30000000-0000-0000-0000-000000000001';

async function signIn(page: Page) {
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: ann, exp, role: 'authenticated' })).toString('base64url'),
      'test',
    ].join('.');
  const storageKey = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0]}-auth-token`;
  await page.addInitScript(
    ({ storageKey, token, exp, ann }) =>
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          access_token: token,
          refresh_token: 'test',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: exp,
          user: { id: ann, aud: 'authenticated', email: 'ann@example.test' },
        }),
      ),
    { storageKey, token, exp, ann },
  );
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ json: { id: ann, aud: 'authenticated', email: 'ann@example.test' } }),
  );
}

/** A small stand-in for the event lead functions, holding real state. */
async function mock(page: Page, { manager = true, archived = false, leads = [] as string[] } = {}) {
  const state = { leads: new Set(leads), history: [] as Record<string, unknown>[] };
  const calls: unknown[] = [];
  let dropNext = false;
  const organizers = [
    { user_id: ann, email: 'ann@example.test', manager },
    { user_id: ben, email: 'ben@example.test', manager: !manager },
  ];
  const email = (id: string) => organizers.find((o) => o.user_id === id)!.email;
  const attendee = {
    id: person,
    name: 'Fictional Guest',
    external_id: 'S-001',
    admission_status: 'cleared',
    version: 0,
    status: 'not_arrived',
    checked_in_at: null,
    checked_out_at: null,
  };
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    const body = r.request().method() === 'POST' ? r.request().postDataJSON() : null;
    if (path.endsWith('/organizations'))
      return r.fulfill({ json: [{ id: org, name: 'Fictional PTSA' }] });
    if (path.endsWith('/events'))
      return r.fulfill({
        json: [
          {
            id: event,
            organization_id: org,
            name: 'Spring After-Prom',
            venue: 'Gym',
            event_date: '2027-04-30',
            capacity: 50,
            version: 0,
            archived_at: archived ? '2027-05-01T00:00:00Z' : null,
          },
        ],
      });
    if (path.endsWith('/attendees')) return r.fulfill({ json: [attendee] });
    if (path.endsWith('/rpc/organization_team'))
      return r.fulfill({
        json: {
          manager,
          members: organizers.map((o) => ({ ...o, joined_at: '2026-12-01T00:00:00Z' })),
          invites: [],
          history: [],
        },
      });
    if (path.endsWith('/rpc/event_leads'))
      return r.fulfill({
        json: {
          manager,
          archived,
          organizers: organizers.map((o) => ({ ...o, lead: state.leads.has(o.user_id) })),
          history: state.history,
        },
      });
    if (path.endsWith('/rpc/set_event_lead')) {
      calls.push(body);
      // A dropped save commits, but its answer never reaches the browser.
      const drop = dropNext;
      dropNext = false;
      if (body.p_lead === state.leads.has(body.p_user))
        return r.fulfill({ json: { outcome: 'unchanged', lead: body.p_lead } });
      if (body.p_lead && archived)
        return r.fulfill({ status: 400, json: { code: 'P0004', message: 'archived' } });
      if (body.p_lead) state.leads.add(body.p_user);
      else state.leads.delete(body.p_user);
      state.history.unshift({
        action: body.p_lead ? 'assign' : 'unassign',
        reason: 'manager',
        subject: email(body.p_user),
        actor: 'ann@example.test',
        recorded_at: new Date().toISOString(),
      });
      if (drop) return r.abort('connectionreset');
      return r.fulfill({ json: { outcome: 'saved', lead: body.p_lead } });
    }
    if (path.endsWith('/rpc/attendance_review'))
      return r.fulfill({
        json: {
          state: { version: 0, status: 'not_arrived', checked_in_at: null, checked_out_at: null },
          can_correct: state.leads.has(ann),
          adjustments: [],
        },
      });
    if (path.endsWith('/rpc/door_snapshot'))
      return r.fulfill({
        json: {
          event: { name: 'Spring After-Prom' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [attendee],
        },
      });
    return r.fulfill({ json: [] });
  });
  return { state, calls, drop: () => (dropNext = true) };
}

async function openTeam(page: Page, archived = false) {
  await page.goto('/organizer');
  if (archived) await page.locator('summary', { hasText: 'Archived events' }).click();
  await page.getByRole('button', { name: /Spring After-Prom/ }).click();
  await page.getByRole('button', { name: 'Team', exact: true }).click();
  return page.getByRole('region', { name: 'Event leads' });
}
async function openCorrection(page: Page) {
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('button', { name: 'View Fictional Guest', exact: true }).click();
  await page
    .getByRole('button', { name: 'Correct attendance / enter backup roster', exact: true })
    .click();
}

test('a manager assigns and removes event leads, retrying an unconfirmed save', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  const model = await mock(page);
  const panel = await openTeam(page);
  await expect(panel).toContainText(
    'No event lead yet. Without one, nobody can correct attendance for this event.',
  );
  const list = panel.getByRole('list', { name: 'Organizers and event leads' });
  const benRow = list.getByRole('listitem').filter({ hasText: 'ben@example.test' });
  const annRow = list.getByRole('listitem').filter({ hasText: 'ann@example.test' });

  // Assigning asks first; an unanswered save offers a retry of the same change.
  model.drop();
  await benRow.getByRole('button', { name: 'Make lead' }).click();
  await expect(panel.getByText(/Make ben@example.test an event lead\?/)).toBeVisible();
  await panel.getByRole('button', { name: 'Make event lead' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'Change not confirmed. Retry this same change.',
  );
  // Nothing else can change while the save is unresolved.
  await expect(annRow.getByRole('button', { name: 'Make lead' })).toBeDisabled();
  await panel.getByRole('button', { name: 'Retry this same change' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'ben@example.test is now an event lead for Spring After-Prom.',
  );
  expect(model.calls).toEqual([
    { p_event: event, p_user: ben, p_lead: true },
    { p_event: event, p_user: ben, p_lead: true },
  ]);
  await expect(benRow).toContainText('Event lead');
  await expect(panel).toContainText('Lead: ben@example.test.');

  // A manager who is not a lead is told whom to ask on the correction screen.
  await openCorrection(page);
  await expect(page.getByText('Your account is not an event lead for this event.')).toBeVisible();
  await expect(
    page.getByText(/Ask ben@example.test to make the change, or ask a manager/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review adjustment' })).toHaveCount(0);

  // Once assigned, the manager can correct attendance.
  await page.getByRole('button', { name: 'Team', exact: true }).click();
  await annRow.getByRole('button', { name: 'Make lead' }).click();
  await panel.getByRole('button', { name: 'Make event lead' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'You are now an event lead for Spring After-Prom.',
  );
  await openCorrection(page);
  await expect(page.getByRole('button', { name: 'Review adjustment' })).toBeVisible();

  // Removing asks first, and Cancel changes nothing.
  await page.getByRole('button', { name: 'Team', exact: true }).click();
  await benRow.getByRole('button', { name: 'Remove lead' }).click();
  await expect(panel.getByText(/Remove ben@example.test as an event lead\?/)).toBeVisible();
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(benRow).toContainText('Event lead');
  await benRow.getByRole('button', { name: 'Remove lead' }).click();
  await panel.getByRole('button', { name: 'Remove event lead' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'ben@example.test is no longer an event lead for Spring After-Prom.',
  );
  await expect(benRow).toContainText('Not a lead');
  await panel.getByText('Event lead history').click();
  await expect(
    panel.getByText(/ann@example.test removed ben@example.test as an event lead/),
  ).toBeVisible();
  await expect(
    panel.getByText(/ann@example.test made ben@example.test an event lead/),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('event-leads.png'), fullPage: true });
});

test('organizers who do not manage see the leads without controls', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  await mock(page, { manager: false, leads: [ben] });
  const panel = await openTeam(page);
  await expect(panel).toContainText('Lead: ben@example.test.');
  await expect(panel).toContainText('Ask a manager to add or remove a lead.');
  await expect(panel.getByRole('button')).toHaveCount(0);
  await openCorrection(page);
  await expect(
    page.getByText(/Ask ben@example.test to make the change, or ask a manager/),
  ).toBeVisible();
});

test('archived events keep removal but offer no new leads', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  await mock(page, { archived: true, leads: [ben] });
  const panel = await openTeam(page, true);
  await expect(panel).toContainText('This event is archived. Leads can be removed but not added');
  await expect(panel.getByRole('button', { name: 'Make lead' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Remove lead' }).click();
  await panel.getByRole('button', { name: 'Remove event lead' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'ben@example.test is no longer an event lead for Spring After-Prom.',
  );
  await expect(panel).toContainText('No event lead yet.');
});

import { test, expect, type Page } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001';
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
type Row = {
  id: string;
  organization_id: string;
  name: string;
  venue: string;
  event_date: string;
  capacity: number;
  version: number;
  archived_at: string | null;
};
test('organizer creates, edits, archives and restores events through lost responses and conflicts', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  // A small stand-in for the database functions, holding real state and replaying requests.
  const events: Row[] = [
    {
      id: event,
      organization_id: 'org',
      name: 'Spring After-Prom',
      venue: 'Test hall',
      event_date: '2027-04-30',
      capacity: 10,
      version: 0,
      archived_at: null,
    },
  ];
  const created = new Map<string, Row>();
  const changes: Record<string, unknown>[] = [];
  const attendees = ['A', 'B', 'C'].map((x) => ({
    id: crypto.randomUUID(),
    name: `Fictional ${x}`,
    external_id: `EV-${x}`,
    withdrawn_at: null,
  }));
  let publicPagePublished = true,
    dropNextCreate = false,
    otherDeviceNextEdit = false;
  const facts = (e: Row) => ({
    name: e.name,
    venue: e.venue,
    event_date: e.event_date,
    capacity: e.capacity,
  });
  await page.route('**/rest/v1/**', async (r) => {
    const url = new URL(r.request().url()),
      path = url.pathname;
    const body = r.request().method() === 'POST' ? r.request().postDataJSON() : null;
    if (path.endsWith('/organizations'))
      await r.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    else if (path.endsWith('/events')) {
      const only = url.searchParams.get('id')?.replace('eq.', '');
      await r.fulfill({ json: events.filter((e) => !only || e.id === only) });
    } else if (path.endsWith('/attendees')) await r.fulfill({ json: attendees });
    else if (path.endsWith('/event_changes')) await r.fulfill({ json: changes });
    else if (path.endsWith('/rpc/create_event')) {
      const earlier = created.get(body.p_request);
      if (earlier) {
        await r.fulfill({ json: { outcome: 'replayed', event: earlier } });
        return;
      }
      const row: Row = {
        id: crypto.randomUUID(),
        organization_id: body.p_organization,
        name: body.p_name,
        venue: body.p_venue,
        event_date: body.p_date,
        capacity: body.p_capacity,
        version: 0,
        archived_at: null,
      };
      events.push(row);
      created.set(body.p_request, row);
      if (dropNextCreate) {
        dropNextCreate = false;
        await r.abort();
      } else await r.fulfill({ json: { outcome: 'saved', event: row } });
    } else if (path.endsWith('/rpc/update_event')) {
      const target = events.find((e) => e.id === body.p_event)!;
      const record = (next: Partial<Row>, request: string, reason: string | null) => {
        const previous = facts(target);
        Object.assign(target, next, { version: target.version + 1 });
        changes.unshift({
          version: target.version,
          action: 'edit',
          previous,
          current: facts(target),
          reason,
          revoked_passes: 0,
          recorded_at: new Date().toISOString(),
          request_id: request,
        });
      };
      if (otherDeviceNextEdit) {
        otherDeviceNextEdit = false;
        record({ name: 'Spring After-Prom (other device)' }, crypto.randomUUID(), null);
        await r.fulfill({ status: 409, json: { code: '40001', message: 'changed' } });
        return;
      }
      if (body.p_expected_version !== target.version) {
        await r.fulfill({ status: 409, json: { code: '40001', message: 'changed' } });
        return;
      }
      record(
        {
          name: body.p_name,
          venue: body.p_venue,
          event_date: body.p_date,
          capacity: body.p_capacity,
        },
        body.p_request,
        body.p_reason,
      );
      await r.fulfill({ json: { outcome: 'saved', event: target } });
    } else if (path.endsWith('/rpc/set_event_archived')) {
      const target = events.find((e) => e.id === body.p_event)!;
      if (body.p_archived && publicPagePublished) {
        await r.fulfill({ status: 400, json: { code: '55000', message: 'public page' } });
        return;
      }
      const previous = facts(target);
      target.archived_at = body.p_archived ? new Date().toISOString() : null;
      target.version++;
      changes.unshift({
        version: target.version,
        action: body.p_archived ? 'archive' : 'restore',
        previous,
        current: facts(target),
        reason: body.p_reason,
        revoked_passes: body.p_archived ? 1 : 0,
        recorded_at: new Date().toISOString(),
      });
      await r.fulfill({
        json: { outcome: 'saved', revoked_passes: body.p_archived ? 1 : 0, event: target },
      });
    } else if (path.endsWith('/rpc/door_snapshot'))
      await r.fulfill({
        json: {
          event: facts(events[0]),
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: attendees.map((p) => ({ ...p, status: 'not_arrived', version: 0 })),
        },
      });
    else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');

  // 1. Creating: the response is lost; the retry returns the same event instead of a second one.
  await page.getByRole('button', { name: 'Create event', exact: true }).click();
  await page.getByLabel('Event name').fill('Fall Social');
  await page.getByLabel('Venue').fill('Cafeteria');
  await page.getByLabel('Event date').fill('2027-10-15');
  await page.getByLabel('Attendee limit').fill('80');
  dropNextCreate = true;
  await page.getByRole('button', { name: 'Save event', exact: true }).click();
  await expect(page.getByText(/Event not confirmed/)).toBeVisible();
  await expect(page.getByLabel('Event name')).toBeDisabled();
  await page.getByRole('button', { name: 'Retry saving this event' }).click();
  await expect(page.getByText('Event was already saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fall Social', level: 1 })).toBeVisible();
  expect(events).toHaveLength(2);
  await page.getByRole('button', { name: 'All events' }).click();

  // 2. Editing: the limit cannot go below the roster; another device's change keeps the draft.
  await page.getByRole('button', { name: /Spring After-Prom/ }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const card = page.getByRole('region', { name: 'Event details' });
  await card.getByRole('button', { name: 'Edit event details' }).click();
  await card.getByLabel('Attendee limit').fill('2');
  await card.getByRole('button', { name: 'Save event details' }).click();
  // The browser's own range check stops the save; the note says why.
  await expect(
    card.getByText(/3 attendees are on the roster, so the limit cannot go below/),
  ).toBeVisible();
  expect(
    await card
      .getByLabel('Attendee limit')
      .evaluate((i: HTMLInputElement) => i.validity.rangeUnderflow),
  ).toBe(true);
  expect(events[0].version).toBe(0);
  await card.getByLabel('Attendee limit').fill('150');
  await card.getByLabel('Venue').fill('North Gym');
  await card.getByLabel('Note (optional)').fill('Venue moved');
  await page.screenshot({ path: test.info().outputPath('event-settings.png'), fullPage: true });
  otherDeviceNextEdit = true;
  await card.getByRole('button', { name: 'Save event details' }).click();
  await expect(card.getByText(/Someone else changed this event/)).toBeVisible();
  await expect(card.getByLabel('Venue')).toHaveValue('North Gym');
  await card.getByRole('button', { name: 'Save event details' }).click();
  await expect(card.getByText(/Event details saved/)).toBeVisible();
  await expect(card).toContainText('North Gym');
  expect(events[0]).toMatchObject({ venue: 'North Gym', capacity: 150, version: 2 });

  // 3. Archiving: refused while the public page invites families, then read-only.
  await card.getByRole('button', { name: 'Archive event' }).click();
  await card.getByRole('button', { name: 'Confirm archive' }).click();
  await expect(card.getByText(/public event page still invites families/)).toBeVisible();
  publicPagePublished = false;
  await card.getByRole('button', { name: 'Confirm archive' }).click();
  await expect(card.getByText(/Event archived. 1 volunteer link was turned off/)).toBeVisible();
  await expect(page.getByText(/This event is archived. Scanning, tickets/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open scanner' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add attendee', exact: true })).toBeDisabled();
  await expect(page.getByRole('region', { name: 'Ticket distribution' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Team', exact: true }).click();
  await expect(page.getByText(/volunteer links are off/)).toBeVisible();

  // 4. The event list keeps archived events out of the way; restoring reopens the event.
  await page.getByRole('button', { name: 'All events' }).click();
  await expect(page.getByRole('button', { name: /Spring After-Prom/ })).toBeHidden();
  await page.getByText('Archived events').click();
  await page.getByRole('button', { name: /Spring After-Prom.*Archived/ }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await card.getByRole('button', { name: 'Restore event' }).click();
  await expect(card.getByText(/Event restored/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open scanner' })).toBeVisible();
  await card.getByText('Event history (4)').click();
  await expect(card).toContainText('venue Test hall → North Gym; limit 10 → 150 (Venue moved)');
  await expect(card).toContainText('Archived, 1 volunteer links turned off');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

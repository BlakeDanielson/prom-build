import { test, expect, type Page, type Route } from '@playwright/test';
const user = '00000000-0000-0000-0000-000000000001',
  event = '20000000-0000-0000-0000-000000000001';
const id = (n: number) => `30000000-0000-0000-0000-00000000000${n}`;
const tid = (n: number) => `50000000-0000-4000-8000-00000000000${n}`;

type Person = {
  id: string;
  name: string;
  external_id: string;
  email: string | null;
  withdrawn: boolean;
  ticket: { id: string; recoverable: boolean } | null;
};
type Delivery = {
  id: string;
  attendeeId: string;
  key: string;
  recipient: string;
  ticketId: string;
  status: 'queued' | 'accepted' | 'uncertain';
  created_at: string;
};
// Fictional roster: a sibling pair shares one address, and every skip reason is represented.
const roster = (): Person[] => [
  {
    id: id(1),
    name: 'Avery Fictional',
    external_id: 'B-1',
    email: 'avery.family@example.test',
    withdrawn: false,
    ticket: null,
  },
  {
    id: id(2),
    name: 'Blair Sibling',
    external_id: 'B-2',
    email: 'shared.family@example.test',
    withdrawn: false,
    ticket: { id: tid(2), recoverable: true },
  },
  {
    id: id(3),
    name: 'Casey Sibling',
    external_id: 'B-3',
    email: 'shared.family@example.test',
    withdrawn: false,
    ticket: null,
  },
  {
    id: id(4),
    name: 'Devon Noemail',
    external_id: 'B-4',
    email: null,
    withdrawn: false,
    ticket: null,
  },
  {
    id: id(5),
    name: 'Emery Withdrawn',
    external_id: 'B-5',
    email: 'emery@example.test',
    withdrawn: true,
    ticket: null,
  },
  {
    id: id(6),
    name: 'Finley Older',
    external_id: 'B-6',
    email: 'finley@example.test',
    withdrawn: false,
    ticket: { id: tid(6), recoverable: false },
  },
  {
    id: id(7),
    name: 'Gray Emailed',
    external_id: 'B-7',
    email: 'gray@example.test',
    withdrawn: false,
    ticket: { id: tid(7), recoverable: true },
  },
];

/** A stand-in for the delivery pipeline holding real state, with scripted network faults. */
async function backend(page: Page) {
  const state = {
    people: roster(),
    deliveries: [] as Delivery[],
    // Delivery IDs the email service accepted; a repeat with the same key is not a new email.
    provider: [] as string[],
    queueCalls: 0,
    sendCalls: 0,
    // Scripted faults for upcoming send requests.
    sendFaults: [] as ('drop' | 'lose' | 'limit')[],
  };
  state.deliveries.push({
    id: '70000000-0000-4000-8000-000000000007',
    attendeeId: id(7),
    key: 'earlier',
    recipient: 'gray@example.test',
    ticketId: tid(7),
    status: 'accepted',
    created_at: '2026-12-01T12:00:00Z',
  });
  const overview = () => ({
    used: state.deliveries.length,
    limit: 1000,
    archived: false,
    attendees: state.people.map((p) => {
      const mine = state.deliveries.filter((d) => d.attendeeId === p.id);
      const last = mine[mine.length - 1];
      return {
        id: p.id,
        name: p.name,
        external_id: p.external_id,
        email: p.email,
        withdrawn: p.withdrawn,
        departed: false,
        ticket: p.ticket,
        emailed: mine.some((d) => d.status === 'accepted' && d.ticketId === p.ticket?.id),
        delivery: last
          ? {
              id: last.id,
              ticket_id: last.ticketId,
              recipient: last.recipient,
              status: last.status,
              expired: false,
              attempts: 1,
              last_error: null,
              created_at: last.created_at,
              accepted_at: last.status === 'accepted' ? last.created_at : null,
              current: last.ticketId === p.ticket?.id,
            }
          : null,
      };
    }),
  });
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
          user: { id: user, aud: 'authenticated', email: 'organizer@example.test' },
        }),
      ),
    { storageKey, token, exp, user },
  );
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ json: { id: user, aud: 'authenticated', email: 'organizer@example.test' } }),
  );
  await page.route('**/api/tickets/issue', (r) => r.fulfill({ json: { available: true } }));
  await page.route('**/rest/v1/**', async (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop()!;
    if (name === 'organizations')
      return r.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    if (name === 'events')
      return r.fulfill({
        json: [
          {
            id: event,
            organization_id: 'org',
            name: 'Bulk rehearsal',
            venue: 'Fictional hall',
            event_date: '2027-04-30',
            capacity: 200,
          },
        ],
      });
    if (name === 'attendees')
      return r.fulfill({
        json: state.people.map((p) => ({
          id: p.id,
          name: p.name,
          external_id: p.external_id,
          email: p.email,
          withdrawn_at: p.withdrawn ? '2026-12-01T00:00:00Z' : null,
        })),
      });
    if (name === 'ticket_delivery_overview') return r.fulfill({ json: overview() });
    if (name === 'door_snapshot')
      return r.fulfill({
        json: {
          event: { name: 'Bulk rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [],
        },
      });
    return r.fulfill({ json: [] });
  });
  await page.route('**/api/tickets/email', async (r: Route) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { available: true } });
    const body = r.request().postDataJSON();
    expect(r.request().headers().authorization).toMatch(/^Bearer /);
    expect(JSON.stringify(body)).not.toContain('nightlight:v1:');
    if (body.action === 'queue') {
      state.queueCalls++;
      expect(body.confirmed).toBe(true);
      const results = body.items.map((item: any) => {
        const existing = state.deliveries.find(
          (d) => d.key === item.idempotencyKey && d.attendeeId === item.attendeeId,
        );
        if (existing)
          return {
            attendeeId: item.attendeeId,
            outcome: 'existing',
            deliveryId: existing.id,
            status: existing.status,
          };
        const person = state.people.find((p) => p.id === item.attendeeId)!;
        if (!person.ticket) person.ticket = { id: crypto.randomUUID(), recoverable: true };
        const d: Delivery = {
          id: crypto.randomUUID(),
          attendeeId: person.id,
          key: item.idempotencyKey,
          recipient: item.recipient,
          ticketId: person.ticket.id,
          status: 'queued',
          created_at: new Date().toISOString(),
        };
        state.deliveries.push(d);
        return {
          attendeeId: person.id,
          outcome: 'queued',
          deliveryId: d.id,
          status: 'queued',
          issued: true,
        };
      });
      return r.fulfill({ json: { results } });
    }
    expect(body.action).toBe('send');
    state.sendCalls++;
    const fault = state.sendFaults.shift();
    if (fault === 'drop') return r.abort('failed');
    let limited = false;
    const results = body.deliveryIds.map((deliveryId: string, i: number) => {
      const d = state.deliveries.find((x) => x.id === deliveryId)!;
      if (limited) return { deliveryId, status: 'not_started' };
      if (fault === 'limit' && i === 1) {
        limited = true;
        return { deliveryId, status: 'paused', reason: 'daily_quota' };
      }
      if (d.status !== 'accepted') {
        state.provider.push(d.id);
        d.status = 'accepted';
      }
      return { deliveryId, status: 'accepted' };
    });
    if (fault === 'lose') return r.abort('failed');
    return r.fulfill({ json: { results } });
  });
  page.on('dialog', (d) => void d.accept());
  return state;
}

async function openPanel(page: Page) {
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Bulk rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Email tickets' });
  await panel.getByRole('button', { name: 'Email tickets…', exact: true }).click();
  return panel;
}

test('bulk email previews groups and shared addresses, then survives a lost response with one retry', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  const state = await backend(page);
  const panel = await openPanel(page);
  await expect(panel.getByText('Will get a new ticket by email (2)')).toBeVisible();
  await expect(panel.getByText('Will get their existing ticket again (1)')).toBeVisible();
  await expect(panel.getByText('Skipped (4)')).toBeVisible();
  await panel.getByText('Skipped (4)').click();
  for (const text of [
    /Devon Noemail[\s\S]*No email saved/,
    /Emery Withdrawn[\s\S]*Withdrawn/,
    /Finley Older[\s\S]*Older ticket: replace it/,
    /Gray Emailed[\s\S]*Already emailed/,
  ])
    await expect(panel.locator('li', { hasText: text })).toHaveCount(1);
  await expect(panel.getByLabel('Shared addresses')).toContainText(
    'shared.family@example.test: Blair Sibling, Casey Sibling',
  );
  // Re-sending moves the already emailed attendee into the existing-ticket group.
  await panel.getByRole('checkbox', { name: /Re-send to people/ }).check();
  await expect(panel.getByText('Will get their existing ticket again (2)')).toBeVisible();
  await panel.getByRole('checkbox', { name: /Re-send to people/ }).uncheck();
  // Choosing attendees narrows the preview.
  await panel.getByRole('radio', { name: 'Choose attendees' }).check();
  await panel.getByRole('checkbox', { name: 'Avery Fictional · B-1' }).check();
  await expect(panel.getByText('Will get a new ticket by email (1)')).toBeVisible();
  await expect(panel.getByText('Will get their existing ticket again (0)')).toBeVisible();
  await panel.getByRole('radio', { name: 'All attendees' }).check();

  const send = panel.getByRole('button', { name: 'Send 3 emails', exact: true });
  await expect(send).toBeDisabled();
  expect(state.queueCalls).toBe(0);
  await panel.getByRole('checkbox', { name: /I checked these addresses/ }).check();
  // The send is processed but its response is lost.
  state.sendFaults.push('lose');
  await send.click();
  await expect(
    panel.getByRole('button', { name: 'Retry this same send', exact: true }),
  ).toBeVisible();
  await expect(panel.getByText(/connection was lost while sending/)).toBeVisible();
  await expect(panel.getByText(/0 accepted · 3 unconfirmed/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Overview', exact: true })).toBeDisabled();
  const recorded = state.deliveries.map((d) => d.id);
  await panel.getByRole('button', { name: 'Retry this same send', exact: true }).click();
  await expect(panel.getByText(/3 accepted · 0 unconfirmed · 0 not sent/)).toBeVisible();
  // The retry reused the saved deliveries: nobody was emailed twice and nothing new was recorded.
  expect(state.deliveries.map((d) => d.id)).toEqual(recorded);
  expect(state.provider.length).toBe(3);
  expect(new Set(state.provider).size).toBe(3);
  expect(state.queueCalls).toBe(1);
  await expect(panel.locator('li', { hasText: 'Casey Sibling' })).toContainText(
    'Accepted by the email service',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('bulk-email.png'), fullPage: true });
  await panel.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Overview', exact: true })).toBeEnabled();
  // Everyone emailed now shows in the skipped group with their latest status.
  await expect(panel.getByText('Will get a new ticket by email (0)')).toBeVisible();
  await expect(panel.getByText('Skipped (7)')).toBeVisible();
});

test('an interrupted bulk send resumes after reload with the same saved deliveries', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  const state = await backend(page);
  let panel = await openPanel(page);
  await panel.getByRole('checkbox', { name: /I checked these addresses/ }).check();
  // Deliveries are saved, then the connection drops before anything is sent.
  state.sendFaults.push('drop');
  await panel.getByRole('button', { name: 'Send 3 emails', exact: true }).click();
  await expect(
    panel.getByRole('button', { name: 'Retry this same send', exact: true }),
  ).toBeVisible();
  expect(state.provider.length).toBe(0);
  const recorded = state.deliveries.filter((d) => d.status === 'queued').map((d) => d.id);
  expect(recorded).toHaveLength(3);

  // The tab is reloaded: the browser keeps nothing, the saved records drive the resume.
  await page.reload();
  panel = await openPanel(page);
  await expect(panel.getByText(/3 emails from an earlier send are not finished/)).toBeVisible();
  await expect(panel.getByText('Will get a new ticket by email (0)')).toBeVisible();
  await expect(panel.getByText(/Skipped \(7\)/)).toBeVisible();
  await panel.getByRole('button', { name: 'Resume unfinished sends', exact: true }).click();
  await expect(panel.getByText(/3 accepted · 0 unconfirmed/)).toBeVisible();
  expect(state.provider.sort()).toEqual([...recorded].sort());
  expect(state.queueCalls).toBe(1);
  await panel.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(panel.getByText(/not finished/)).toHaveCount(0);
});

test('the email service rate limit pauses the send and it resumes later', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  const state = await backend(page);
  const panel = await openPanel(page);
  await panel.getByRole('checkbox', { name: /Re-send to people/ }).check();
  await panel.getByRole('checkbox', { name: /I checked these addresses/ }).check();
  state.sendFaults.push('limit');
  await panel.getByRole('button', { name: 'Send 4 emails', exact: true }).click();
  await expect(
    panel.getByText(/Paused: the email service’s sending limit was reached/),
  ).toBeVisible();
  await expect(
    panel.getByText(/1 accepted · 0 unconfirmed · 0 not sent · 0 skipped · 3 waiting/),
  ).toBeVisible();
  // A pause is not a failure and does not lock the workspace.
  await expect(page.getByRole('button', { name: 'Overview', exact: true })).toBeEnabled();
  await panel.getByRole('button', { name: 'Resume sending', exact: true }).click();
  await expect(panel.getByText(/4 accepted · 0 unconfirmed/)).toBeVisible();
  expect(new Set(state.provider).size).toBe(4);
  expect(state.provider.length).toBe(4);
});

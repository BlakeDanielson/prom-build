import { test, expect, type Page } from '@playwright/test';
const user = '00000000-0000-0000-0000-000000000001',
  event = '20000000-0000-0000-0000-000000000001',
  person = '30000000-0000-0000-0000-000000000001',
  delivery = '40000000-0000-0000-0000-000000000001';
async function organizer(page: Page) {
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
  await page.route('**/rest/v1/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    return r.fulfill({
      json: path.endsWith('/organizations')
        ? [{ id: 'org', name: 'Fictional org' }]
        : path.endsWith('/events')
          ? [
              {
                id: event,
                organization_id: 'org',
                name: 'Messaging rehearsal',
                venue: 'Hall',
                event_date: '2027-04-25',
                capacity: 200,
              },
            ]
          : path.endsWith('/attendees')
            ? [{ id: person, name: 'Fictional Alex', external_id: 'A' }]
            : path.endsWith('/door_snapshot')
              ? {
                  event: { name: 'Messaging rehearsal' },
                  operator: 'Organizer',
                  as_of: new Date().toISOString(),
                  attendees: [],
                }
              : [],
    });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Messaging rehearsal/ }).click();
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
}
test('organizer sees masked coverage and resolves an interrupted correction approval after reload', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires synthetic build');
  let committed = false,
    denied = false;
  const requests: any[] = [];
  const snapshot = () => ({
    settings: {
      mode: 'shadow',
      timezone: 'America/Phoenix',
      starts_at: '2027-04-25T05:00:00Z',
      ends_at: '2027-04-25T10:00:00Z',
      display_name: 'Fictional event',
      support_contact: 'Organizer',
      closed_at: null,
    },
    can_review: true,
    contacts: [
      {
        id: 'contact',
        attendee_id: person,
        display_name: 'Fictional Alex',
        suffix: '0123',
        verified: true,
        revoked: false,
        eligible: true,
        consent: 'opt_in',
      },
    ],
    deliveries: [
      {
        id: delivery,
        attendee_id: person,
        kind: 'correction',
        state: committed ? 'pending' : 'review',
        reason: committed ? 'lead_approved' : 'lead_review_required',
        deadline: '2027-04-25T10:00:00Z',
        suffix: '0123',
        student_name: 'Fictional Alex',
        event_name: 'Fictional event',
        timezone: 'America/Phoenix',
        checked_in_at: '2027-04-25T06:00:00Z',
        checked_out_at: null,
        approval_request: committed ? requests[0]?.requestId : null,
      },
    ],
    intents: [{ id: 'source', disposition: 'review' }],
  });
  await page.route('**/api/sms/organizer', async (r) => {
    const data = r.request().postDataJSON();
    if (denied) return r.fulfill({ status: 403, json: { message: 'Access unavailable' } });
    if (data.action === 'snapshot') return r.fulfill({ json: { snapshot: snapshot() } });
    if (data.action === 'review') {
      requests.push(data);
      committed = true;
      return r.abort();
    }
    if (data.action === 'recover_review') {
      expect(data.requestId).toBe(requests[0].requestId);
      return r.fulfill({ json: { message: 'Review saved.' } });
    }
    return r.fulfill({ json: { message: 'Saved.' } });
  });
  await organizer(page);
  await expect(page.getByText(/Relationship approved · phone verified/)).toBeVisible();
  await expect(page.getByText(/does not confirm pickup or arrival home/).last()).toBeVisible();
  await page.getByRole('button', { name: 'Approve this notice' }).click();
  await expect(
    page.getByRole('button', { name: 'Resolve interrupted notice review' }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Messaging rehearsal/ }).click();
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
  await page.getByRole('button', { name: 'Resolve interrupted notice review' }).click();
  await expect(page.getByText('Review saved.', { exact: true })).toBeVisible();
  expect(requests.length).toBe(1);
  await page.setViewportSize({ width: 320, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('messaging.png'), fullPage: true });
  denied = true;
  await page.getByRole('button', { name: 'Refresh messaging status' }).click();
  await expect(page.getByText(/Relationship approved · phone verified/)).toHaveCount(0);
});

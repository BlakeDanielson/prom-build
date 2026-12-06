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
test('organizer clears several attendees through a lost response without overriding a newer hold', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  const people = ['Alpha', 'Beta', 'Gamma', 'Delta'].map((name, i) => ({
    id: `30000000-0000-0000-0000-00000000000${i + 1}`,
    name: `Fictional ${name}`,
    external_id: `CL-${i + 1}`,
    withdrawn_at: null,
  }));
  const [alpha, beta, gamma, delta] = people.map((p) => p.id);
  // A small stand-in for the database, holding real review state and replaying requests.
  const reviews: { attendee_id: string; status: string; version: number }[] = [
    { attendee_id: gamma, status: 'hold', version: 1 },
  ];
  const batches = new Map<string, unknown>();
  const requests: { p_request: string; p_attendees: string[]; p_expected: number[] }[] = [];
  let dropNext = false;
  const latest = (id: string) =>
    reviews
      .filter((r) => r.attendee_id === id)
      .reduce((a, b) => (b.version > a.version ? b : a), { status: 'pending', version: 0 });
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/organizations'))
      await r.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    else if (path.endsWith('/events'))
      await r.fulfill({
        json: [
          {
            id: event,
            name: 'Clearance rehearsal',
            venue: 'Test hall',
            event_date: '2027-04-30',
            capacity: 10,
            organization_id: 'org',
            version: 0,
            archived_at: null,
          },
        ],
      });
    else if (path.endsWith('/attendees')) await r.fulfill({ json: people });
    else if (path.endsWith('/admission_reviews')) await r.fulfill({ json: reviews });
    else if (path.endsWith('/rpc/clear_admission_batch')) {
      const body = r.request().postDataJSON();
      requests.push(body);
      if (batches.has(body.p_request)) {
        await r.fulfill({
          json: { ...(batches.get(body.p_request) as object), outcome: 'replayed' },
        });
        return;
      }
      const cleared: { id: string; version: number }[] = [],
        skipped: { id: string; reason: string }[] = [];
      body.p_attendees.forEach((id: string, i: number) => {
        const current = latest(id);
        if (current.version !== body.p_expected[i]) skipped.push({ id, reason: 'changed' });
        else if (current.status === 'hold') skipped.push({ id, reason: 'on_hold' });
        else if (current.status === 'cleared') skipped.push({ id, reason: 'already_cleared' });
        else {
          reviews.push({ attendee_id: id, status: 'cleared', version: current.version + 1 });
          cleared.push({ id, version: current.version + 1 });
        }
      });
      batches.set(body.p_request, { cleared, skipped });
      if (dropNext) {
        dropNext = false;
        await r.abort();
      } else await r.fulfill({ json: { cleared, skipped, outcome: 'saved' } });
    } else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Clearance rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  const card = page.getByRole('region', { name: 'Admission clearance' });
  await expect(card).toContainText('3 need review · 0 cleared · 1 on hold');

  await card.getByRole('button', { name: 'Clear several attendees' }).click();
  const list = card.getByRole('list', { name: 'Attendees needing review' });
  // People on hold are not offered.
  await expect(list.getByText('Fictional Gamma')).toHaveCount(0);
  await card.getByLabel('Find attendees').fill('beta');
  await card.getByRole('button', { name: 'Select all shown (1)' }).click();
  await card.getByLabel('Find attendees').fill('');
  await list.getByLabel(/Fictional Delta/).check();
  const save = card.getByRole('button', { name: 'Clear 2 for admission' });
  await expect(save).toBeDisabled();
  await card.getByLabel('Review note').fill('Permission slips received');
  await card.getByLabel(/I have verified the required permissions/).check();
  await expect(save).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('admission-batch.png'), fullPage: true });

  // Another organizer puts Delta on hold after this list loaded; the save's response is lost.
  reviews.push({ attendee_id: delta, status: 'hold', version: 1 });
  dropNext = true;
  await save.click();
  await expect(card.getByText(/Clearance not confirmed/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Attendees', exact: true })).toBeDisabled();
  await card.getByRole('button', { name: 'Retry this same batch' }).click();
  await expect(card.getByRole('status')).toContainText(
    '1 cleared for admission. Not changed: Fictional Delta (changed on another device; check them individually).',
  );
  expect(requests.map((q) => q.p_request)).toEqual([requests[0].p_request, requests[0].p_request]);
  expect(requests[0].p_attendees).toEqual([beta, delta]);
  expect(requests[0].p_expected).toEqual([0, 0]);
  expect(latest(beta).status).toBe('cleared');
  expect(latest(delta).status).toBe('hold');
  expect(latest(alpha).status).toBe('pending');
  await expect(card).toContainText('1 need review · 1 cleared · 2 on hold');
  await expect(page.getByRole('button', { name: 'Attendees', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

import { test, expect, type Page } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  user = '00000000-0000-0000-0000-000000000001',
  id = '30000000-0000-0000-0000-000000000001',
  other = '30000000-0000-0000-0000-000000000002';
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
test('organizer corrects a name and roster ID through lost responses, conflicts and duplicates', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page);
  // A small stand-in for the database function, holding real state.
  const people = [
    { id, name: 'Fictinal Guest', external_id: 'EDIT-001' },
    { id: other, name: 'Second Fictional', external_id: 'EDIT-002' },
  ];
  const changes: Record<string, unknown>[] = [];
  const requests: { p_request: string; p_expected_version: number; p_name: string }[] = [];
  let script: ('commit-then-drop' | 'other-device' | 'normal')[] = [];
  const commit = (body: any) => {
    const person = people.find((p) => p.id === body.p_attendee)!;
    changes.unshift({
      version: changes.length + 1,
      previous_name: person.name,
      previous_external_id: person.external_id,
      name: body.p_name,
      external_id: body.p_external_id,
      reason: body.p_reason,
      recorded_at: new Date().toISOString(),
      request_id: body.p_request,
    });
    person.name = body.p_name;
    person.external_id = body.p_external_id;
  };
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
            name: 'Edit rehearsal',
            venue: 'Test hall',
            event_date: '2027-04-30',
            capacity: 5,
            organization_id: 'org',
          },
        ],
      });
    else if (path.endsWith('/attendees')) {
      const only = url.searchParams.get('id')?.replace('eq.', '');
      await r.fulfill({ json: people.filter((p) => !only || p.id === only) });
    } else if (path.endsWith('/attendee_changes')) {
      const request = url.searchParams.get('request_id')?.replace('eq.', '');
      await r.fulfill({
        json: request ? changes.filter((c) => c.request_id === request) : changes,
      });
    } else if (path.endsWith('/rpc/edit_attendee')) {
      const body = r.request().postDataJSON();
      requests.push(body);
      const step = script.shift() ?? 'normal';
      // As in the database, a repeated request returns its original result.
      const earlier = changes.find((c) => c.request_id === body.p_request);
      if (earlier) {
        await r.fulfill({
          json: {
            outcome: 'replayed',
            version: earlier.version,
            name: earlier.name,
            external_id: earlier.external_id,
          },
        });
        return;
      }
      if (step === 'other-device') {
        commit({
          p_attendee: id,
          p_name: 'Fictional Guest (other device)',
          p_external_id: 'EDIT-001',
          p_reason: null,
          p_request: crypto.randomUUID(),
        });
        await r.fulfill({ status: 409, json: { code: '40001', message: 'changed' } });
        return;
      }
      if (body.p_expected_version !== changes.length) {
        await r.fulfill({ status: 409, json: { code: '40001', message: 'changed' } });
        return;
      }
      if (people.some((p) => p.id !== body.p_attendee && p.external_id === body.p_external_id)) {
        await r.fulfill({ status: 409, json: { code: '23505', message: 'duplicate' } });
        return;
      }
      commit(body);
      if (step === 'commit-then-drop') await r.abort();
      else
        await r.fulfill({
          json: {
            outcome: 'saved',
            version: changes.length,
            name: body.p_name,
            external_id: body.p_external_id,
          },
        });
    } else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Edit rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('button', { name: 'View Fictinal Guest', exact: true }).click();
  const details = page.getByRole('region', { name: 'Attendee details' });
  await expect(details).toContainText('Fictinal Guest · Roster ID EDIT-001');

  // 1. The save commits but its response is lost. Navigation stays locked until it is settled.
  script = ['commit-then-drop'];
  await details.getByRole('button', { name: 'Edit name, roster ID or email' }).click();
  await details.getByLabel('Name').fill('Fictional Guest');
  await details.getByLabel('Note (optional)').fill('Spelling corrected');
  await page.screenshot({ path: test.info().outputPath('attendee-edit.png'), fullPage: true });
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByText('Save not confirmed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to attendees' })).toBeDisabled();
  await expect(details.getByLabel('Name')).toBeDisabled();
  await details.getByRole('button', { name: 'Check whether it saved' }).click();
  await expect(details.getByText('Your change was saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fictional Guest', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to attendees' })).toBeEnabled();
  expect(changes).toHaveLength(1);

  // 2. Retrying a lost response reuses the same request, so it cannot apply twice.
  script = ['commit-then-drop'];
  await details.getByRole('button', { name: 'Edit name, roster ID or email' }).click();
  await details.getByLabel('Roster ID').fill('EDIT-101');
  await expect(details.getByText(/Roster imports match people by roster ID/)).toBeVisible();
  await details.getByRole('button', { name: 'Save changes' }).click();
  await details.getByRole('button', { name: 'Retry this same change' }).click();
  await expect(details.getByText(/Changes saved/)).toBeVisible();
  expect(requests.at(-1)!.p_request).toBe(requests.at(-2)!.p_request);
  expect(changes).toHaveLength(2);
  await expect(details).toContainText('Roster ID EDIT-101');

  // 3. Another device saves first: the draft is kept and the current values are shown.
  script = ['other-device'];
  await details.getByRole('button', { name: 'Edit name, roster ID or email' }).click();
  await details.getByLabel('Name').fill('Fictional Guest Final');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    details.getByText(/changed this attendee to "Fictional Guest \(other device\)"/),
  ).toBeVisible();
  await expect(details.getByLabel('Name')).toHaveValue('Fictional Guest Final');
  await expect(
    page.getByRole('heading', { name: 'Fictional Guest (other device)', level: 1 }),
  ).toBeVisible();
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByText(/Changes saved/)).toBeVisible();
  expect(requests.at(-1)!.p_expected_version).toBe(3);

  // 4. A roster ID already used by someone else is refused in plain words.
  await details.getByRole('button', { name: 'Edit name, roster ID or email' }).click();
  await details.getByLabel('Roster ID').fill('EDIT-002');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    details.getByText('Another attendee already uses this roster ID. Choose a different one.'),
  ).toBeVisible();
  await details.getByRole('button', { name: 'Cancel' }).click();

  await details.getByText('Edit history (4)').click();
  await expect(details).toContainText(
    'name "Fictinal Guest" → "Fictional Guest" (Spelling corrected)',
  );
  await expect(details).toContainText('roster ID EDIT-001 → EDIT-101');
  await page.getByRole('button', { name: 'Back to attendees' }).click();
  await expect(
    page.getByRole('button', { name: 'View Fictional Guest Final', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

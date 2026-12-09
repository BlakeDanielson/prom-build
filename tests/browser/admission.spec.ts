import { test, expect, type Page } from '@playwright/test';
const event = '20000000-0000-0000-0000-000000000001',
  attendee = '30000000-0000-0000-0000-000000000001',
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
test('organizer clears admission explicitly, safely retries, handles conflicts and clears inaccessible history', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured synthetic build');
  await signIn(page);
  let version = 0,
    status = 'pending',
    first = true,
    conflict = false,
    revoked = false;
  const history: {
      version: number;
      status: string;
      note: string;
      actor_user_id: string;
      recorded_at: string;
    }[] = [],
    requests: any[] = [];
  function record(next: string, note: string) {
    status = next;
    version++;
    history.unshift({
      version,
      status,
      note,
      actor_user_id: user,
      recorded_at: new Date().toISOString(),
    });
  }
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/organizations'))
      await r.fulfill({ json: [{ id: 'org', name: 'Test org' }] });
    else if (path.endsWith('/events'))
      await r.fulfill({
        json: [
          {
            id: event,
            name: 'Readiness rehearsal',
            venue: 'Hall',
            event_date: '2027-04-30',
            capacity: 200,
          },
        ],
      });
    else if (path.endsWith('/attendees'))
      await r.fulfill({
        json: [{ id: attendee, name: 'Fictional Pilot Guest', external_id: 'PILOT-001' }],
      });
    else if (path.endsWith('/rpc/door_snapshot'))
      await r.fulfill({
        json: {
          event: { name: 'Readiness rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: [{ id: attendee, status: 'not_arrived', admission_status: status }],
        },
      });
    else if (path.endsWith('/rpc/admission_review'))
      await r.fulfill(
        revoked
          ? { status: 403, json: { code: '42501', message: 'Access unavailable' } }
          : { json: { version, status, history } },
      );
    else if (path.endsWith('/rpc/set_admission_review')) {
      const args = r.request().postDataJSON();
      requests.push(args);
      if (conflict) {
        conflict = false;
        record('hold', 'Changed on a second device');
        await r.fulfill({ status: 409, json: { code: '40001', message: 'Changed' } });
      } else if (first) {
        first = false;
        record(args.p_status, args.p_note);
        await r.abort();
      } else await r.fulfill({ json: { outcome: 'replayed', version } });
    } else await r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Readiness rehearsal/ }).click();
  await expect(page.getByText('1 not-yet-arrived attendees need clearance')).toBeVisible();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  await page.getByRole('button', { name: 'View Fictional Pilot Guest', exact: true }).click();
  const review = page.getByRole('region', { name: 'Admission readiness' });
  await expect(review.getByText('Current status: Needs review')).toBeVisible();
  await review.getByRole('button', { name: 'Review admission', exact: true }).click();
  await review.getByLabel('Admission decision').selectOption('cleared');
  await review
    .getByLabel('Review reason or external reference')
    .fill('External checklist reference TEST-1');
  await expect(
    review.getByRole('button', { name: 'Save admission review', exact: true }),
  ).toBeDisabled();
  await review.getByRole('checkbox').check();
  await review.getByRole('button', { name: 'Save admission review', exact: true }).click();
  await expect(review.getByRole('button', { name: 'Retry admission review' })).toBeEnabled();
  for (const name of ['Account', 'Back to attendees', 'All events', 'Open scanner', 'Overview'])
    await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
  await review.getByRole('button', { name: 'Retry admission review' }).click();
  await expect(review.getByText('Current status: Cleared')).toBeVisible();
  expect(requests[0]).toEqual(requests[1]);
  expect(history).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Back to attendees', exact: true })).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('admission-cleared.png'), fullPage: true });
  conflict = true;
  await review.getByRole('button', { name: 'Review admission', exact: true }).click();
  await review.getByLabel('Admission decision').selectOption('pending');
  await review.getByLabel('Review reason or external reference').fill('Review again');
  await review.getByRole('button', { name: 'Save admission review', exact: true }).click();
  await expect(review.getByText(/Another organizer changed this review/)).toBeVisible();
  await expect(review.getByText('Current status: On hold')).toBeVisible();
  await expect(review.getByLabel('Review reason or external reference')).toHaveValue('');
  expect(history).toHaveLength(2);
  expect(requests[2].p_expected_version).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  revoked = true;
  await review.getByRole('button', { name: 'Refresh admission review', exact: true }).click();
  await review.getByText('Review history', { exact: true }).click();
  await expect(review.getByText('History unavailable.')).toBeVisible();
  await expect(review.getByText('External checklist reference TEST-1')).toHaveCount(0);
  await expect(
    review.getByRole('button', { name: 'Save admission review', exact: true }),
  ).toHaveCount(0);
});

test('door blocks uncleared QR and roster admission, handles changed clearance and still permits checkout', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured synthetic build');
  const pass = 'a'.repeat(64),
    credential = 'nightlight:v1:' + 'b'.repeat(64);
  let status: string | undefined = 'pending',
    version = 0,
    saves = 0;
  const person = () => ({
    id: attendee,
    name: 'Fictional Door Guest',
    external_id: 'PILOT-002',
    version,
    status: version ? 'inside' : 'not_arrived',
    admission_status: status,
    checked_in_at: null,
    checked_out_at: null,
  });
  await page.route('**/rest/v1/rpc/*', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/door_snapshot'))
      await r.fulfill({
        json: {
          event: { name: 'Readiness rehearsal' },
          operator: 'Door volunteer',
          as_of: new Date().toISOString(),
          attendees: [person()],
        },
      });
    else if (path.endsWith('/resolve_ticket')) await r.fulfill({ json: person() });
    else {
      saves++;
      const args = r.request().postDataJSON();
      if (args.p_action === 'check_in') {
        status = 'hold';
        await r.fulfill({
          status: 400,
          json: { code: 'P0001', message: 'Admission is not cleared' },
        });
      } else {
        version = 2;
        await r.fulfill({ json: { outcome: 'saved', action: 'check_out' } });
      }
    }
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Check in Fictional Door Guest', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Back to scanner', exact: true }).click();
  async function lookup() {
    if (!(await page.getByLabel('Scan or paste ticket code', { exact: true }).isVisible()))
      await page.getByText('More options', { exact: true }).click();
    await page.getByLabel('Scan or paste ticket code', { exact: true }).fill(credential);
    await page.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
  }
  // A blocked scan is a loud refusal that names the person, with nothing to confirm.
  const refusal = page.getByRole('alert');
  await lookup();
  await expect(refusal.getByRole('heading', { name: 'Not cleared to enter' })).toBeVisible();
  await expect(refusal.getByText(/^Do not admit Fictional Door Guest yet\./)).toBeVisible();
  await expect(refusal.getByText('Roster ID: PILOT-002', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm check-in', exact: true })).toHaveCount(0);
  await expect(page.getByText(/Ticket found/)).toHaveCount(0);
  expect(saves).toBe(0);
  await page.getByRole('button', { name: 'Clear and scan next', exact: true }).click();
  await expect(refusal.getByRole('heading', { name: 'Not cleared to enter' })).toHaveCount(0);
  status = undefined;
  await lookup();
  // Older/unavailable schema must fail closed.
  await expect(refusal.getByRole('heading', { name: 'Not cleared to enter' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm check-in', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear and scan next', exact: true }).click();
  status = 'cleared';
  await lookup();
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  // Clearance withdrawn between scan and save: the database refuses and the door says so loudly.
  await expect(refusal.getByRole('heading', { name: 'Not cleared to enter' })).toBeVisible();
  await expect(refusal.getByText(/^Do not admit Fictional Door Guest yet\./)).toBeVisible();
  expect(saves).toBe(1);
  await expect(page.getByRole('button', { name: 'Retry unconfirmed action' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Scan next ticket' })).toHaveCount(0);
  // A hold after an earlier arrival must not block departure.
  version = 1;
  await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click();
  await page.getByRole('button', { name: 'Find attendee', exact: true }).click();
  await page.getByRole('button', { name: 'Check out Fictional Door Guest', exact: true }).click();
  await expect(page.getByText('Admission: On hold', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm check-out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Scan next ticket', exact: true })).toBeVisible();
  expect(saves).toBe(2);
});

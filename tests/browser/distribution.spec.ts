import { test, expect, type Page } from '@playwright/test';
import jsQR from 'jsqr';
const user = '00000000-0000-0000-0000-000000000001',
  event = '20000000-0000-0000-0000-000000000001';
const people = [1, 2, 3].map((n) => ({
  id: `30000000-0000-0000-0000-00000000000${n}`,
  name: `Fictional Guest ${n}`,
  external_id: `PRINT-00${n}`,
}));
const ticketIds = ['50000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002'];
const credential = 'nightlight:v1:' + 'a'.repeat(64),
  second = 'nightlight:v1:' + 'b'.repeat(64);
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
async function workspace(page: Page, extra: (name: string) => unknown, roster = people) {
  await signIn(page);
  // Issuance goes through the server, which derives recoverable credentials.
  await page.route('**/api/tickets/issue', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { available: true } });
    const body = r.request().postDataJSON();
    await r.fulfill({ json: extra(body.action === 'batch' ? 'issue_batch' : 'issue_single') });
  });
  await page.route('**/rest/v1/**', async (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop()!;
    let data: unknown;
    if (name === 'organizations') data = [{ id: 'org', name: 'Test organization' }];
    else if (name === 'events')
      data = [
        {
          id: event,
          organization_id: 'org',
          name: 'Distribution rehearsal',
          venue: 'Fictional hall',
          event_date: '2027-04-30',
          capacity: 200,
        },
      ];
    else if (name === 'attendees') data = roster;
    else if (name === 'door_snapshot')
      data = {
        event: { name: 'Distribution rehearsal' },
        operator: 'Organizer',
        as_of: new Date().toISOString(),
        attendees: roster.map((p) => ({ ...p, status: 'not_arrived', version: 0 })),
      };
    else data = extra(name) ?? [];
    await r.fulfill({ json: data });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Distribution rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
}

test('batch creates missing tickets once, protects unsaved codes and prints every ticket without sharing controls', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  let calls = 0;
  await page.route('**/api/tickets/email', (r) => r.fulfill({ json: { available: false } }));
  await workspace(page, (name) => {
    if (name === 'issue_batch') {
      calls++;
      return {
        issued: [
          { ...people[0], ticket: ticketIds[0], credential },
          { ...people[1], ticket: ticketIds[1], credential: second },
        ],
        skipped: [{ id: people[2].id, reason: 'active_ticket' }],
      };
    }
  });
  await page.getByRole('button', { name: 'Prepare ticket batch', exact: true }).click();
  await page.getByRole('button', { name: 'Generate missing tickets', exact: true }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(2);
  expect(calls).toBe(1);
  await expect(page.getByRole('button', { name: 'Overview', exact: true })).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'View Fictional Guest 1', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Close ticket batch', exact: true }),
  ).toBeDisabled();
  const pixels = await page.locator('.ticket-card canvas').evaluateAll((nodes) =>
    nodes.map((node) => {
      const source = node as HTMLCanvasElement;
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 320;
      const context = canvas.getContext('2d')!;
      context.drawImage(source, 0, 0, 320, 320);
      return {
        data: Array.from(context.getImageData(0, 0, 320, 320).data),
        width: 320,
        height: 320,
      };
    }),
  );
  expect(pixels.map((p) => jsQR(new Uint8ClampedArray(p.data), p.width, p.height)?.data)).toEqual([
    credential,
    second,
  ]);
  await page
    .getByRole('button', { name: 'Share ticket for Fictional Guest 1', exact: true })
    .click();
  await expect(
    page.getByText(
      'Email delivery is not set up on this server. Copy the link or print the ticket.',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Copy private ticket link', exact: true }),
  ).toBeEnabled();
  const link = await page.getByLabel('Private mobile ticket link').inputValue();
  expect(new URL(link).hash).toContain('code=');
  expect(new URL(link).search).toBe('');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.ticket-card').nth(0)).toBeVisible();
  await expect(page.locator('.ticket-card').nth(1)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy private ticket link' })).not.toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ticket distribution' })).not.toBeVisible();
  // Count Chromium PDF page objects, excluding the /Pages tree. This catches a trailing blank sheet.
  const pdf = await page.pdf({ format: 'Letter' });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
  await page.emulateMedia({ media: 'screen' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: test.info().outputPath('distribution.png'), fullPage: true });
  await page.getByRole('checkbox', { name: /I saved or distributed/ }).check();
  await page.getByRole('button', { name: 'Close ticket batch', exact: true }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Overview', exact: true })).toBeEnabled();
});

test('single and twenty-ticket PDFs have one sheet per ticket on Letter and A4', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  const roster = Array.from({ length: 20 }, (_, i) => ({
    id: `30000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
    name: `Fictional Print Guest ${i + 1}`,
    external_id: `PRINT-${i + 1}`,
  }));
  let count = 1;
  await workspace(
    page,
    (name) =>
      name === 'issue_batch'
        ? {
            issued: roster.slice(0, count).map((p) => ({ ...p, ticket: ticketIds[0], credential })),
            skipped: roster.slice(count).map((p) => ({ id: p.id, reason: 'active_ticket' })),
          }
        : undefined,
    roster,
  );
  for (count of [1, 20]) {
    await page.getByRole('button', { name: 'Prepare ticket batch', exact: true }).click();
    await page.getByRole('button', { name: 'Generate missing tickets', exact: true }).click();
    await expect(page.locator('.ticket-card')).toHaveCount(count);
    await page.emulateMedia({ media: 'print' });
    for (const format of ['Letter', 'A4'] as const) {
      const pdf = await page.pdf({
        format,
        displayHeaderFooter: true,
        margin: { top: '0.4in', bottom: '0.4in', left: '0.4in', right: '0.4in' },
      });
      expect(
        pdf.toString('latin1').match(/\/Type\s*\/Page\b/g),
        `${count} tickets on ${format}`,
      ).toHaveLength(count);
    }
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('checkbox', { name: /I saved or distributed/ }).check();
    await page.getByRole('button', { name: 'Close ticket batch', exact: true }).click();
  }
});

test('mobile link displays one ticket, downloads QR and removes revoked card on refresh', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  let revoked = false;
  await page.route('**/rest/v1/rpc/mobile_ticket', (r) => {
    expect(r.request().postDataJSON().p_credential).toBe(credential);
    return r.fulfill(
      revoked
        ? { status: 400, json: { code: '22023', message: 'Unavailable' } }
        : {
            json: {
              name: 'Fictional Guest',
              external_id: 'PHONE-001',
              event_name: 'Phone rehearsal',
              event_date: '2027-04-30',
              venue: 'Test hall',
            },
          },
    );
  });
  const response = await page.goto('/ticket#' + new URLSearchParams({ code: credential }));
  expect(response?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(page.getByRole('heading', { name: 'Phone rehearsal' })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save QR image', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('schoolstub-private-ticket.png');
  await page.screenshot({ path: test.info().outputPath('mobile-ticket.png'), fullPage: true });
  revoked = true;
  await page.getByRole('button', { name: 'Refresh ticket', exact: true }).click();
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.getByText(/may have been replaced or revoked/)).toBeVisible();
  await page.goto('/ticket');
  await expect(page.getByText(/Open the full private link/)).toBeVisible();
});

test('mobile ticket still shows its QR without a connection, unverified and without card details', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  let mode: 'ok' | 'down' | 'revoked' = 'ok',
    calls = 0;
  await page.route('**/rest/v1/rpc/mobile_ticket', (r) => {
    calls++;
    if (mode === 'down') return r.abort();
    return r.fulfill(
      mode === 'revoked'
        ? { status: 400, json: { code: '22023', message: 'Unavailable' } }
        : {
            json: {
              name: 'Fictional Guest',
              external_id: 'PHONE-001',
              event_name: 'Phone rehearsal',
              event_date: '2027-04-30',
              venue: 'Test hall',
            },
          },
    );
  });
  const refresh = () => page.getByRole('button', { name: 'Refresh ticket', exact: true }).click();
  const decoded = () =>
    page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL('image/png'));
  await page.goto('/ticket#' + new URLSearchParams({ code: credential }));
  await expect(page.getByRole('heading', { name: 'Phone rehearsal' })).toBeVisible();
  const verifiedPixels = await decoded();

  // Browser reports offline: no request is attempted, the same code stays on screen.
  await page.context().setOffline(true);
  await expect(page.getByText(/has not been re-checked/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Not re-checked' })).toBeVisible();
  await expect(page.getByText('Fictional Guest')).toHaveCount(0);
  await expect(page.getByText('Phone rehearsal')).toHaveCount(0);
  expect(await decoded()).toEqual(verifiedPixels);
  const before = calls;
  await refresh();
  expect(calls).toBe(before);

  // "Online" but the request fails (venue Wi-Fi): still unverified, never reported as revoked.
  mode = 'down';
  await page.context().setOffline(false);
  await expect(page.getByText(/has not been re-checked/)).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByText(/may have been replaced or revoked/)).toHaveCount(0);

  // Reconnecting restores the verified card.
  mode = 'ok';
  await refresh();
  await expect(page.getByRole('heading', { name: 'Phone rehearsal' })).toBeVisible();

  // A revoked ticket is withdrawn as soon as the database says so.
  mode = 'revoked';
  await refresh();
  await expect(page.getByText(/may have been replaced or revoked/)).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  // Losing the connection afterwards does not bring a rejected code back unlabelled.
  await page.context().setOffline(true);
  await expect(page.getByRole('heading', { name: 'Not re-checked' })).toBeVisible();
  await expect(page.getByText('Fictional Guest')).toHaveCount(0);
});

test('email requires confirmed recipient and preserves request/recipient on an uncertain retry', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured build');
  const requests: any[] = [];
  await page.route('**/api/tickets/email', async (r) => {
    if (r.request().method() === 'GET') {
      await r.fulfill({ json: { available: true } });
      return;
    }
    requests.push(r.request().postDataJSON());
    await r.fulfill(
      requests.length === 1
        ? {
            status: 502,
            json: { code: 'uncertain', message: 'Email not confirmed. Retry the same request.' },
          }
        : {
            json: {
              result: {
                attendeeId: people[0].id,
                outcome: 'existing',
                deliveryId: ticketIds[1],
                status: 'accepted',
              },
            },
          },
    );
  });
  await workspace(page, (name) =>
    name === 'issue_single'
      ? { ticketId: ticketIds[0], credential }
      : name === 'ticket_deliveries' && requests.length > 0
        ? [
            {
              id: ticketIds[1],
              recipient: 'fictional@example.test',
              created_at: '2026-12-02T23:00:00Z',
              accepted_at: requests.length > 1 ? '2026-12-02T23:00:01Z' : null,
              status: requests.length > 1 ? 'accepted' : 'uncertain',
              last_attempt_at: '2026-12-02T23:00:00Z',
              last_error: null,
              source: 'organizer_single',
            },
          ]
        : undefined,
  );
  await page.getByRole('button', { name: 'View Fictional Guest 1', exact: true }).click();
  await page.getByRole('button', { name: 'Issue QR ticket', exact: true }).click();
  await page.getByLabel('Ticket recipient email').fill('fictional@example.test');
  await expect(page.getByRole('button', { name: 'Email ticket', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: /I checked this address/ }).check();
  await page.getByRole('button', { name: 'Email ticket', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry same email', exact: true })).toBeVisible();
  await expect(page.getByLabel('Ticket recipient email')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Back to attendees', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Retry same email', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Email accepted', exact: true })).toBeDisabled();
  expect(requests.length).toBe(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0]).toMatchObject({
    action: 'deliver',
    confirmed: true,
    item: { attendeeId: people[0].id, ticketId: ticketIds[0], recipient: 'fictional@example.test' },
  });
  // The browser never sends a ticket credential; the server re-derives it.
  expect(JSON.stringify(requests[0])).not.toContain('nightlight:v1:');
  await page.getByText('Email attempts', { exact: true }).click();
  await page.getByRole('button', { name: 'Refresh email history', exact: true }).click();
  await expect(page.getByText(/Accepted by the email service ·/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to attendees', exact: true })).toBeEnabled();
  await expect(
    page.getByText('Email accepted by the email service. Inbox delivery is not confirmed.'),
  ).toBeVisible();
});

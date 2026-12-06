import { test, expect, type Page } from '@playwright/test';
const user = '00000000-0000-0000-0000-000000000001',
  event = '20000000-0000-0000-0000-000000000001';
const credential = 'nightlight:v1:' + 'c'.repeat(64);
type Person = {
  id: string;
  event_id: string;
  external_id: string;
  name: string;
  email: string | null;
  withdrawn_at: string | null;
};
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
          user: { id: user, aud: 'authenticated', email: 'organizer@example.test' },
        }),
      ),
    { storageKey, token, exp, user },
  );
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ json: { id: user, aud: 'authenticated', email: 'organizer@example.test' } }),
  );
}

/** A small stand-in for the attendees table and edit function, holding real state. */
async function workspace(page: Page, people: Person[]) {
  await signIn(page);
  const state = {
    inserts: [] as Record<string, unknown>[][],
    edits: [] as Record<string, any>[],
    changes: [] as Record<string, unknown>[],
    dropNextInsert: false,
  };
  const columns = (row: Person, select: string | null) =>
    Object.fromEntries(
      (select ?? 'id,name,external_id,withdrawn_at,email')
        .split(',')
        .map((key) => [key, row[key as keyof Person]]),
    );
  await page.route('**/api/tickets/email', (r) => r.fulfill({ json: { available: true } }));
  await page.route('**/api/tickets/issue', (r) =>
    r.fulfill({
      json:
        r.request().method() === 'GET'
          ? { available: true }
          : { ticketId: '50000000-0000-4000-8000-000000000001', credential },
    }),
  );
  await page.route('**/rest/v1/**', async (r) => {
    const url = new URL(r.request().url()),
      name = url.pathname.split('/').pop()!;
    if (name === 'organizations')
      return r.fulfill({ json: [{ id: 'org', name: 'Test organization' }] });
    if (name === 'events')
      return r.fulfill({
        json: [
          {
            id: event,
            organization_id: 'org',
            name: 'Import rehearsal',
            venue: 'Fictional hall',
            event_date: '2027-04-30',
            capacity: 6,
          },
        ],
      });
    if (name === 'attendees') {
      if (r.request().method() === 'POST') {
        const body = r.request().postDataJSON();
        const rows = (Array.isArray(body) ? body : [body]) as Record<string, string>[];
        state.inserts.push(rows);
        // Like the database: roster IDs are unique per event and the whole insert is atomic.
        if (rows.some((row) => people.some((p) => p.external_id === row.external_id)))
          return r.fulfill({ status: 409, json: { code: '23505', message: 'duplicate' } });
        const added = rows.map((row, i) => ({
          id: `30000000-0000-0000-0000-0000000001${String(people.length + i).padStart(2, '0')}`,
          event_id: row.event_id,
          external_id: row.external_id,
          name: row.name,
          email: row.email ?? null,
          withdrawn_at: null,
        }));
        people.push(...added);
        if (state.dropNextInsert) {
          state.dropNextInsert = false;
          return r.abort();
        }
        const select = url.searchParams.get('select');
        const json = added.map((p) => columns(p, select));
        return r.fulfill({ json: Array.isArray(body) ? json : json[0] });
      }
      const only = url.searchParams.get('id')?.replace('eq.', '');
      return r.fulfill({
        json: people
          .filter((p) => !only || p.id === only)
          .map((p) => columns(p, url.searchParams.get('select'))),
      });
    }
    if (name === 'attendee_changes') {
      const request = url.searchParams.get('request_id')?.replace('eq.', '');
      return r.fulfill({
        json: request ? state.changes.filter((c) => c.request_id === request) : state.changes,
      });
    }
    if (name === 'edit_attendee') {
      const body = r.request().postDataJSON();
      state.edits.push(body);
      const person = people.find((p) => p.id === body.p_attendee)!;
      const email = body.p_set_email ? body.p_email : person.email;
      state.changes.unshift({
        version: state.changes.length + 1,
        previous_name: person.name,
        previous_external_id: person.external_id,
        previous_email: person.email,
        name: body.p_name,
        external_id: body.p_external_id,
        email,
        reason: body.p_reason,
        recorded_at: new Date().toISOString(),
        request_id: body.p_request,
      });
      Object.assign(person, { name: body.p_name, external_id: body.p_external_id, email });
      return r.fulfill({
        json: {
          outcome: 'saved',
          version: state.changes.length,
          name: person.name,
          external_id: person.external_id,
          email,
        },
      });
    }
    if (name === 'door_snapshot')
      return r.fulfill({
        json: {
          event: { name: 'Import rehearsal' },
          operator: 'Organizer',
          as_of: new Date().toISOString(),
          attendees: people
            .filter((p) => !p.withdrawn_at)
            .map((p) => ({
              id: p.id,
              name: p.name,
              external_id: p.external_id,
              status: 'not_arrived',
              version: 0,
            })),
        },
      });
    return r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.getByRole('button', { name: /Import rehearsal/ }).click();
  await page.getByRole('button', { name: 'Attendees', exact: true }).click();
  return state;
}
const csvFile = (name: string, text: string) => ({
  name,
  mimeType: 'text/csv',
  buffer: Buffer.from(text, 'utf8'),
});

test('organizer maps a school export, fixes reported rows and imports new attendees with emails once', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const people: Person[] = [
    {
      id: '30000000-0000-0000-0000-000000000001',
      event_id: event,
      external_id: 'S-100',
      name: 'Ana Rivera',
      email: 'saved.parent@example.test',
      withdrawn_at: null,
    },
    {
      id: '30000000-0000-0000-0000-000000000002',
      event_id: event,
      external_id: 'S-200',
      name: 'Wren Withdrawn',
      email: null,
      withdrawn_at: '2027-01-01T00:00:00Z',
    },
  ];
  const state = await workspace(page, people);
  await page.getByRole('button', { name: 'Import roster', exact: true }).click();
  const importer = page.getByRole('region', { name: 'Import a roster' });

  // A workbook is refused with advice instead of being misread.
  await importer.getByLabel('Roster file (.csv)').setInputFiles({
    name: 'roster.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]),
  });
  await expect(importer.getByText(/looks like an Excel or Numbers workbook/)).toBeVisible();

  // A school-system export: BOM, CRLF, extra and repeated columns, a blank row, a formula prefix.
  const rows = [
    'Grade,Student ID,First Name,Last Name,Parent Email,Notes,Notes',
    '12,S-100,Ana,Rivera,different.parent@example.test,,',
    '12,S-101,Bo,Lee, Bo.Parent@Example.TEST ,"=HYPERLINK(""x"")",',
    '',
    '11,S-102,Cy,"Dee, Jr",,,',
    '11,S-103,Di,Ek,one@example.test; two@example.test,,',
    '11,S-200,Wren,Withdrawn,,,',
  ];
  await importer
    .getByLabel('Roster file (.csv)')
    .setInputFiles(csvFile('roster.csv', '﻿' + rows.join('\r\n') + '\r\n'));
  await expect(importer.getByText(/roster\.csv: 5 rows and 7 columns found/)).toBeVisible();
  await expect(importer.getByText('Column 6: Notes (repeated name)')).toBeVisible();
  await expect(importer.getByText('S-100 · S-101 · S-102')).toBeVisible();
  // Suggested from the headers, but shown for the organizer to confirm.
  await expect(importer.getByLabel('Roster ID', { exact: true })).toHaveValue('1');
  await expect(importer.getByLabel('Names are in')).toHaveValue('split');
  await expect(importer.getByLabel('First name', { exact: true })).toHaveValue('2');
  await expect(importer.getByLabel('Last name', { exact: true })).toHaveValue('3');
  await expect(importer.getByLabel('Contact email (optional)')).toHaveValue('4');
  await expect(importer.getByText(/not a verified guardian contact/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('roster-mapping.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // A mapping mistake is caught before any row is read.
  await importer.getByLabel('Roster ID', { exact: true }).selectOption('2');
  await importer.getByRole('button', { name: 'Preview import', exact: true }).click();
  await expect(importer.getByText(/Each column can be used for only one field/)).toBeVisible();
  await importer.getByLabel('Roster ID', { exact: true }).selectOption('1');
  await importer.getByRole('button', { name: 'Preview import', exact: true }).click();

  // Every problem is listed with its spreadsheet row, and nothing can be imported yet.
  const problems = importer.getByRole('alert');
  await expect(problems).toContainText('Row 6: "one@example.test; two@example.test" is not one');
  await expect(problems).toContainText('Row 7: roster ID "S-200" belongs to Wren Withdrawn');
  await expect(importer.getByRole('button', { name: /^Import 2 new attendees$/ })).toBeDisabled();
  await expect(importer.getByText(/1 already saved attendee has a different email/)).toBeVisible();
  expect(state.inserts).toHaveLength(0);

  // The corrected file keeps the same columns; the first insert commits but its response is lost.
  await importer.getByRole('button', { name: 'Choose a different file', exact: true }).click();
  await importer
    .getByLabel('Roster file (.csv)')
    .setInputFiles(csvFile('roster-fixed.csv', rows.slice(0, 5).join('\n')));
  await importer.getByRole('button', { name: 'Preview import', exact: true }).click();
  await expect(importer.getByText('2 new · 1 already saved and skipped')).toBeVisible();
  await expect(importer.getByText('Contact email: bo.parent@example.test')).toBeVisible();
  await expect(
    importer.getByText(
      'File email different.parent@example.test differs from saved saved.parent@example.test; saved email kept',
    ),
  ).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('roster-preview.png'), fullPage: true });
  state.dropNextInsert = true;
  await importer.getByRole('button', { name: 'Import 2 new attendees', exact: true }).click();
  await expect(importer.getByText(/Import was not confirmed. Preview again/)).toBeVisible();
  expect(state.inserts[0]).toEqual([
    {
      event_id: event,
      external_id: 'S-101',
      name: 'Bo Lee',
      email: 'bo.parent@example.test',
    },
    { event_id: event, external_id: 'S-102', name: 'Cy Dee, Jr' },
  ]);
  // Previewing again finds them saved, so a retry cannot add anyone twice.
  await importer.getByRole('button', { name: 'Preview import', exact: true }).click();
  await expect(importer.getByText('0 new · 3 already saved and skipped')).toBeVisible();
  await importer.getByRole('button', { name: 'Nothing new to import', exact: true }).click();
  await expect(
    page.getByText('All these attendees are already saved. Nothing was changed.'),
  ).toBeVisible();
  expect(state.inserts).toHaveLength(1);
  expect(people.filter((p) => p.external_id === 'S-101')).toHaveLength(1);
  // The saved attendee's email was reported, never overwritten.
  expect(people[0].email).toBe('saved.parent@example.test');
  await expect(page.getByRole('button', { name: 'View Cy Dee, Jr', exact: true })).toBeVisible();

  // The email is organizer-only, editable with history, and prefills (but never sends) ticket email.
  await page.getByRole('button', { name: 'View Bo Lee', exact: true }).click();
  const details = page.getByRole('region', { name: 'Attendee details' });
  await expect(details).toContainText('Contact email (organizers only): bo.parent@example.test');
  await details.getByRole('button', { name: 'Edit name, roster ID or email' }).click();
  await details
    .getByLabel('Contact email (optional)')
    .fill('bo.parent@example.test, other@example.test');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByText('Enter only one email address.')).toBeVisible();
  expect(state.edits).toHaveLength(0);
  await details.getByLabel('Contact email (optional)').fill('  Guardian.Lee@Example.TEST ');
  await details.getByLabel('Note (optional)').fill('Family asked for a different address');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByText(/Changes saved/)).toBeVisible();
  expect(state.edits[0]).toMatchObject({
    p_email: 'guardian.lee@example.test',
    p_set_email: true,
    p_expected_version: 0,
  });
  await expect(details).toContainText('Contact email (organizers only): guardian.lee@example.test');
  await details.getByText('Edit history (1)').click();
  await expect(details).toContainText(
    'email bo.parent@example.test → guardian.lee@example.test (Family asked for a different address)',
  );

  await page.getByRole('button', { name: 'Issue QR ticket', exact: true }).click();
  const recipient = page.getByLabel('Ticket recipient email');
  await expect(recipient).toHaveValue('guardian.lee@example.test');
  await expect(page.getByText(/Filled in from the contact email saved/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /I checked this address/ })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Email ticket', exact: true })).toBeDisabled();
  await recipient.fill('someone.else@example.test');
  await expect(
    page.getByText(
      'The saved contact email is guardian.lee@example.test. You are sending to a different address.',
    ),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('semicolon export with a single name column and no email imports without a mapping surprise', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  const people: Person[] = [];
  const state = await workspace(page, people);
  await page.getByRole('button', { name: 'Import roster', exact: true }).click();
  const importer = page.getByRole('region', { name: 'Import a roster' });
  await importer.getByText('Or paste CSV text', { exact: true }).click();
  await importer
    .getByLabel('Roster CSV', { exact: true })
    .fill('ID;Full Name;Email;Email\nT-1;Fictional One;;\nT-2;"Fictional; Two";;');
  await importer.getByRole('button', { name: 'Continue with pasted text', exact: true }).click();
  // Two columns are called Email, so the app asks rather than guessing.
  await expect(importer.getByText(/More than one column could be the contact email/)).toBeVisible();
  await expect(importer.getByLabel('Contact email (optional)')).toHaveValue('');
  await expect(importer.getByLabel('Full name', { exact: true })).toHaveValue('1');
  await importer.getByRole('button', { name: 'Preview import', exact: true }).click();
  await importer.getByRole('button', { name: 'Import 2 new attendees', exact: true }).click();
  await expect(
    page.getByText('2 attendees imported. 0 already saved attendees skipped.'),
  ).toBeVisible();
  expect(state.inserts[0].map((row) => row.name)).toEqual(['Fictional One', 'Fictional; Two']);
  expect(state.inserts[0].every((row) => !('email' in row))).toBe(true);

  // A file that would exceed the event limit is stopped at the preview.
  await page.getByRole('button', { name: 'Import roster', exact: true }).click();
  await importer.getByText('Or paste CSV text', { exact: true }).click();
  await importer
    .getByLabel('Roster CSV', { exact: true })
    .fill(
      'external_id,name\n' + Array.from({ length: 5 }, (_, i) => `X-${i},Extra ${i}`).join('\n'),
    );
  await importer.getByRole('button', { name: 'Continue with pasted text', exact: true }).click();
  await expect(importer.getByRole('alert')).toContainText('the event limit of 6 leaves 4 places');
  await expect(importer.getByRole('button', { name: 'Import 5 new attendees' })).toBeDisabled();
  expect(state.inserts).toHaveLength(1);
});

test('a confirmed, no-op or closed import always removes the panel and leaves nothing busy', async ({
  page,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  // Regression: the import panel once stayed on screen, disabled and reading "Importing…",
  // after the workspace had already shown the import result.
  const people: Person[] = [
    {
      id: '30000000-0000-0000-0000-000000000001',
      event_id: event,
      external_id: 'S-100',
      name: 'Ana Rivera',
      email: null,
      withdrawn_at: null,
    },
  ];
  const state = await workspace(page, people);
  const importer = page.getByRole('region', { name: 'Import a roster' });
  const open = () => page.getByRole('button', { name: 'Import roster', exact: true }).click();
  const paste = async (text: string) => {
    await importer.getByText('Or paste CSV text', { exact: true }).click();
    await importer.getByLabel('Roster CSV', { exact: true }).fill(text);
    await importer.getByRole('button', { name: 'Continue with pasted text', exact: true }).click();
  };
  const expectClosed = async () => {
    await expect(importer).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Importing…' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close import' })).toHaveCount(0);
  };
  const mapped = 'Student ID,First Name,Last Name\nS-100,Ana,Rivera\nS-101,Bo,Lee\nS-102,Cy,Dee';

  // Column-mapping path: a real insert.
  await open();
  await paste(mapped);
  await importer.getByRole('button', { name: 'Preview import', exact: true }).click();
  await importer.getByRole('button', { name: 'Import 2 new attendees', exact: true }).click();
  await expect(
    page.getByText('2 attendees imported. 1 already saved attendees skipped.'),
  ).toBeVisible();
  await expectClosed();
  await expect(page.getByText('3 of 6 places used')).toBeVisible();

  // The same file again: nothing new, and the panel still closes.
  await open();
  await expect(importer).toHaveCount(1);
  await paste(mapped);
  await importer.getByRole('button', { name: 'Preview import', exact: true }).click();
  await importer.getByRole('button', { name: 'Nothing new to import', exact: true }).click();
  await expect(
    page.getByText('All these attendees are already saved. Nothing was changed.'),
  ).toBeVisible();
  await expectClosed();

  // Legacy two-column path.
  await open();
  await expect(importer).toHaveCount(1);
  await paste('external_id,name\nS-103,Di Ek');
  await importer.getByRole('button', { name: 'Import 1 new attendee', exact: true }).click();
  await expect(
    page.getByText('1 attendees imported. 0 already saved attendees skipped.'),
  ).toBeVisible();
  await expectClosed();
  expect(state.inserts).toHaveLength(2);
  expect(people.map((p) => p.external_id)).toEqual(['S-100', 'S-101', 'S-102', 'S-103']);

  // Closing, or toggling the toolbar button, also removes the panel.
  await open();
  await importer.getByRole('button', { name: 'Close import', exact: true }).click();
  await expectClosed();
  await open();
  await open();
  await expectClosed();

  // The ticket batch beside the importer keeps working after all of this.
  await expect(page.getByText('4 of 6 places used')).toBeVisible();
});

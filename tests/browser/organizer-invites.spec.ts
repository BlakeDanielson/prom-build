import { test, expect, type Page } from '@playwright/test';
const ann = '00000000-0000-0000-0000-000000000001',
  cal = '00000000-0000-0000-0000-000000000003';
const org = '10000000-0000-0000-0000-000000000001';
async function signIn(page: Page, email: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600,
    token = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: ann, exp, role: 'authenticated' })).toString('base64url'),
      'test',
    ].join('.');
  const storageKey = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0]}-auth-token`;
  await page.addInitScript(
    ({ storageKey, token, exp, ann, email }) =>
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          access_token: token,
          refresh_token: 'test',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: exp,
          user: { id: ann, aud: 'authenticated', email },
        }),
      ),
    { storageKey, token, exp, ann, email },
  );
  await page.route('**/auth/v1/**', (r) =>
    r.fulfill({ json: { id: ann, aud: 'authenticated', email } }),
  );
}

test('a manager invites, emails, removes and cannot strand the organization', async ({
  page,
  context,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signIn(page, 'ann@example.test');
  // A small stand-in for the team functions, holding real state.
  const members = [
    { user_id: ann, email: 'ann@example.test', manager: true, joined_at: '2026-12-01T00:00:00Z' },
    { user_id: cal, email: 'cal@example.test', manager: false, joined_at: '2026-12-02T00:00:00Z' },
  ];
  const invites: Record<string, unknown>[] = [];
  const history: Record<string, unknown>[] = [
    {
      action: 'create',
      subject: 'ann@example.test',
      actor: 'ann@example.test',
      recorded_at: '2026-12-01T00:00:00Z',
    },
  ];
  const emails: { requestId: string; inviteId: string; auth: string | null }[] = [];
  let dropEmail = true;
  await page.route('**/api/organizers/invite-email', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { available: true } });
    const body = r.request().postDataJSON();
    emails.push({ ...body, auth: r.request().headers().authorization ?? null });
    if (dropEmail) {
      dropEmail = false;
      return r.fulfill({ status: 502, json: { message: 'Email not confirmed.', uncertain: true } });
    }
    const invite = invites.find((i) => i.id === body.inviteId);
    if (invite) invite.emailed_at = new Date().toISOString();
    return r.fulfill({ json: { message: 'accepted', accepted: true } });
  });
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    const body = r.request().method() === 'POST' ? r.request().postDataJSON() : null;
    if (path.endsWith('/organizations'))
      return r.fulfill({ json: [{ id: org, name: 'Fictional PTSA' }] });
    if (path.endsWith('/rpc/organization_team'))
      return r.fulfill({ json: { manager: true, members, invites, history } });
    if (path.endsWith('/rpc/invite_organizer')) {
      const invite = {
        id: '50000000-0000-0000-0000-000000000001',
        email: body.p_email.trim().toLowerCase(),
        manager: body.p_manager,
        expires_at: '2026-12-19T00:00:00Z',
        expired: false,
        invited_by: 'ann@example.test',
        emailed_at: null,
      };
      invites.push(invite);
      history.unshift({
        action: 'invite',
        subject: invite.email,
        actor: 'ann@example.test',
        recorded_at: new Date().toISOString(),
      });
      return r.fulfill({ json: { outcome: 'saved', invite } });
    }
    if (path.endsWith('/rpc/remove_organizer')) {
      const managers = members.filter((m) => m.manager && m.user_id !== body.p_user);
      if (!managers.length)
        return r.fulfill({ status: 400, json: { code: '55000', message: 'keep a manager' } });
      members.splice(
        members.findIndex((m) => m.user_id === body.p_user),
        1,
      );
      return r.fulfill({ json: { outcome: 'saved' } });
    }
    if (path.endsWith('/rpc/cancel_organizer_invite')) {
      invites.splice(
        invites.findIndex((i) => i.id === body.p_invite),
        1,
      );
      return r.fulfill({ json: { outcome: 'saved' } });
    }
    if (path.endsWith('/rpc/my_organizer_invites')) return r.fulfill({ json: [] });
    return r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  await page.locator('summary', { hasText: 'Organizers for Fictional PTSA' }).click();
  const panel = page.getByRole('region', { name: 'Organizers' });
  const current = panel.getByRole('list', { name: 'Current organizers' });
  await expect(current.getByRole('listitem')).toHaveCount(2);
  await expect(current.getByRole('listitem').first()).toContainText('Manager · You');
  // The only manager cannot leave.
  await expect(current.getByRole('button', { name: 'Leave' })).toBeDisabled();

  await panel.getByLabel('Email', { exact: true }).fill(' Ben@Example.test ');
  await panel.getByRole('button', { name: 'Invite and email' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'Email not confirmed. Retry this same email so it is not sent twice.',
  );
  // While the email is unresolved, nothing else changes and no new invitation can start.
  await expect(panel.getByLabel('Email', { exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Retry this same email' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'Invitation emailed to ben@example.test. The provider accepted it; inbox delivery is not confirmed.',
  );
  expect(emails.map((e) => e.requestId)).toEqual([emails[0].requestId, emails[0].requestId]);
  expect(emails[0].auth).toMatch(/^Bearer /);
  const open = panel.getByRole('list', { name: 'Open invitations' });
  await expect(open).toContainText('ben@example.test');
  await expect(open).toContainText('Emailed');
  await page.screenshot({ path: test.info().outputPath('organizers.png'), fullPage: true });

  await open.getByRole('button', { name: 'Copy message' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('ann@example.test invited you to help organize Fictional PTSA');
  expect(copied).toContain('using this email address: ben@example.test');

  await current.getByRole('button', { name: 'Remove' }).click();
  await expect(panel.getByText(/Remove cal@example.test\? They lose access/)).toBeVisible();
  await panel.getByRole('button', { name: 'Remove organizer' }).click();
  await expect(panel.getByRole('status')).toHaveText('cal@example.test was removed.');
  await expect(current.getByRole('listitem')).toHaveCount(1);

  await open.getByRole('button', { name: 'Cancel invitation' }).click();
  await expect(panel.getByRole('status')).toHaveText('Invitation for ben@example.test cancelled.');
  await expect(open).toHaveCount(0);
  await panel.getByText('Team history').click();
  await expect(panel.getByText(/ann@example.test invited ben@example.test/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('an invited organizer joins from the workspace after signing in', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build');
  await signIn(page, 'ben@example.test');
  let joined = false;
  const answers: unknown[] = [];
  await page.route('**/rest/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/rpc/my_organizer_invites'))
      return r.fulfill({
        json: joined
          ? []
          : [
              {
                id: '50000000-0000-0000-0000-000000000001',
                organization_id: org,
                organization_name: 'Fictional PTSA',
                invited_by: 'ann@example.test',
                manager: false,
                expires_at: '2026-12-19T00:00:00Z',
              },
            ],
      });
    if (path.endsWith('/rpc/answer_organizer_invite')) {
      answers.push(r.request().postDataJSON());
      joined = true;
      return r.fulfill({
        json: { outcome: 'saved', organization: { id: org, name: 'Fictional PTSA' } },
      });
    }
    if (path.endsWith('/organizations'))
      return r.fulfill({ json: joined ? [{ id: org, name: 'Fictional PTSA' }] : [] });
    if (path.endsWith('/events'))
      return r.fulfill({
        json: joined
          ? [
              {
                id: '20000000-0000-0000-0000-000000000001',
                organization_id: org,
                name: 'Spring After-Prom',
                venue: 'Gym',
                event_date: '2027-04-30',
                capacity: 50,
                version: 0,
                archived_at: null,
              },
            ]
          : [],
      });
    return r.fulfill({ json: [] });
  });
  await page.goto('/organizer');
  const invitations = page.getByRole('region', { name: 'Your invitations' });
  await expect(invitations).toContainText('ann@example.test invited you');
  // Joining a team is offered alongside starting a new one.
  await expect(page.getByRole('region', { name: 'Set up your school or group' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('invitation.png'), fullPage: true });
  await invitations.getByRole('button', { name: 'Join Fictional PTSA' }).click();
  await expect(page.getByRole('status').first()).toHaveText(
    'You joined Fictional PTSA. Its events are listed below.',
  );
  await expect(page.getByRole('button', { name: /Spring After-Prom/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Set up your school or group' })).toHaveCount(0);
  expect(answers).toEqual([{ p_invite: '50000000-0000-0000-0000-000000000001', p_accept: true }]);
});

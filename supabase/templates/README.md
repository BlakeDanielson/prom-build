# Supabase Auth email templates

These templates make Supabase Auth emails link straight to the organizer app (`app.schoolstub.com`) instead of the Supabase project address (`<project-ref>.supabase.co/auth/v1/verify`). The organizer page reads the one-time `token_hash`, removes it from the address bar and verifies it itself with `supabase.auth.verifyOtp({ token_hash, type })`. See [live workspace](../../docs/live-workspace.md#auth-email-links-on-the-app-domain--december-6-2026).

They are **not applied automatically**. Migrations and deployments do not change them. Paste each one into the hosted dashboard by hand: Authentication → Emails → Templates.

| Dashboard template | File                  | Subject                           | Link `type` |
| ------------------ | --------------------- | --------------------------------- | ----------- |
| Confirm signup     | `confirm-signup.html` | Confirm your Schoolstub account   | `email`     |
| Reset password     | `reset-password.html` | Reset your Schoolstub password    | `recovery`  |
| Invite user        | `invite.html`         | You're invited to Schoolstub      | `invite`    |

The app does not use magic links or email change. Leave those templates as they are. If either is turned on later, link it the same way (magic link with `type=email`, change email with `type=email_change`) and add the type to `emailLinkTypes` in `lib/live/account.ts` first.

## Before pasting

- **Site URL must stay `https://app.schoolstub.com/organizer`** (Authentication → URL Configuration). The templates link to `{{ .SiteURL }}#token_hash=…`, so the Site URL is the full organizer route. Do not add `/organizer` to the templates: with today's Site URL that would produce `/organizer/organizer`. If the Site URL is ever changed to the bare origin, change every template to `{{ .SiteURL }}/organizer#token_hash=…` in the same sitting.
- Deploy the app version that understands these links **first**. An older deployment ignores `token_hash` and shows the plain sign-in card, so emails sent in between would not work.
- Keep custom SMTP (Resend, `Schoolstub <auth@schoolstub.com>`) and "Confirm email" on.

## Why the token is in the fragment

The token hash goes after `#`, not `?`. Browsers never send the fragment to the server, so the one-time token stays out of Vercel request logs, CDN logs and `Referer` headers. This is the same approach as the mobile ticket links. The page also accepts the query-string form (`/organizer?token_hash=…&type=…`) for compatibility, but the templates should use the fragment.

A link scanner that only fetches the page cannot use the token up, because verification happens in page JavaScript. A scanner that runs JavaScript still could. If people report links that are "already used" on first click, the next step is a "Continue" button before verifying.

## After pasting

1. Send a password reset from `https://app.schoolstub.com/organizer` to a real Gmail test address you control. Check that it lands in the Inbox, not Spam, and that every link in the email (hover, or "Show original") points to `app.schoolstub.com`.
2. Open the link and check that "Choose a new password" appears and the address bar shows only `/organizer`. Open the same link again and check that it says the link has expired or was already used.
3. Repeat with a fictional sign-up confirmation.
4. Record the results, including the Gmail placement, in the rehearsal or live-workspace notes. Until this is done, inbox placement has not been verified.

# Current state

Resume hands-on acceptance from [the rehearsal test checklist](rehearsal-test-checklist.md), which records completed phone tests, the current fictional event state and remaining pilot/full-platform acceptance.

Deployment note, December 6, 2026: production serves `dfedd58` (PR #24, Vercel `dpl_BsEowy5Qysw7WZ1CcKgsrRxvNHjL`), so the sections below marked "UI not deployed" are now deployed. The [Cedar Ridge mock prom](rehearsals/cedar-ridge-mock-prom/README.md) is the hosted, physical-device run for the December 4–5 features; it is complete and matched the database at every checkpoint. Its findings are in its results.csv; the most serious is an iPhone door screen that twice lost its volunteer link mid-event. During that run production moved to `a094de8` (PR #27) and hosted Auth sign-ups were turned on with custom SMTP.

Updated December 2, 2026. Application release: `1a4a92b2cb7821aae2c2060e452277c5ac08f37a` (PR #13). This page describes implementation; deployment and device evidence are labeled separately.

## Working application

- `/`: synthetic family registration, agreements, messages and demo attendance; resets on refresh.
- `/organizer`: Supabase password authentication, organization membership, saved events (1–200 attendees), validated CSV import, Overview/Attendees/Team/Activity/read-only Settings navigation.
- Attendee details group ticket issuance, PNG/print, replacement/revocation, ticket email and attendance history. New tickets are issued by the server and can be emailed again; older tickets (before the December 6 change) are shown once and must be replaced to be emailed.
- `/door`: named expiring event-scoped volunteer passes; focused scan → confirm → saved → next flow. Camera, local image decoding, pasted credential and roster lookup are supported.
- Attendance writes enforce authorization, locking, expected versions and idempotency. Checkout is final; offline writes are blocked. Retry state does not survive a forced tab close.

## Evidence and remaining checks

The PR #6 delivery report records 14 unit/database and 26 desktop/mobile browser tests passing, plus a hosted synthetic rehearsal of event/attendee creation, issuance, pasted-code check-in/checkout, history and revocation. This is prior release evidence, not a new test performed by reading this document. See [PR #6](https://github.com/BlakeDanielson/prom-build/pull/6).

The user confirmed physical iPhone scanning/check-in/checkout on the previous layout. Repeat this on the redesigned layout, including camera permissions, scan-next, printing and focus under event lighting. Mobile Chromium emulation is not physical Safari acceptance.

## Not yet implemented

Live guardian agreements, verified parent contacts, messaging consent, notification outbox/SMS, automated ticket delivery, payment processing, retention jobs, attendance corrections and re-entry. Demo versions do not establish live support. An 800-person/four-device pilot remains a future performance and operational target; current live capacity is 200.

## Admission readiness — deployed

The `codex/pilot-admission-readiness` change adds organizer-recorded Needs review / Cleared / On hold status, a reason/reference and append-only review history. Volunteers receive only the current status. All new check-ins, including manual roster lookup and QR confirmation, require clearance enforced under the attendee row lock. Changes do not undo arrival history or block checkout. Unreviewed existing attendees also start pending when the migration is applied.

Local validation passes typecheck, production build, 16 unit/database tests and 30 desktop/mobile browser tests. This is an organizer attestation of an external process, not a captured signature, verified contact or payment. The migration and matching UI are deployed; see the December 2 release evidence in the live workspace. See [pilot readiness](pilot-readiness.md) for sequence and acceptance.

## Next work

1. **Ticket delivery pipeline and bulk ticket email (built; migration applied; needs `TICKET_CREDENTIAL_SECRET` in Vercel, then deploy):** one server-side issue-and-email path with server-recoverable ticket credentials, used by single and bulk email now and by online checkout later.
2. **Apple and Google Wallet passes:** "Add to Wallet" in the ticket email and on the mobile ticket page, built on that delivery path. Needs an Apple Pass Type ID certificate and a Google Wallet issuer account as server-only configuration.
3. **Online checkout (Stripe):** a buyer pays and their ticket is emailed immediately through the same delivery path.
4. **Auth emails on the app domain:** deploy the `token_hash` link handling, paste `supabase/templates/` into the hosted dashboard, then send a real reset to a Gmail address to check inbox placement (the December 5 reset landed in Spam). Consider tightening DMARC from `p=none` once delivery is stable. Also confirm the remaining hosted Auth settings (sign-ups allowed, email confirmation on, custom SMTP, `/organizer` redirect URL) with a fresh sign-up test against production.
5. **Physical rehearsal** on iPhone and Android: door scanning (including ending a session during a scan lookup), ticket email and printing, with the pilot organizer where possible.
6. **Before a real event:** operational readiness, retention, realistic multi-device venue testing and a Supabase plan that does not pause when idle. Parent texts, if ever in scope, need verified contacts, consent and a notification outbox.

Use the [roadmap](platform-plan.md) for scope, [decisions](decisions.md) for constraints, [live workspace](live-workspace.md) for implementation details, and [development guide](development.md) to start a new checkout.

Blake wants a free first pilot and has no organizer selected yet. April 2027 is a planning target only; current scope is at most 200 attendees with external ticket sales. The future $1-per-paid-ticket fee remains a proposal.

## Attendance recovery and closeout — deployed

PR #9 builds on admission readiness (PR #8); both are merged and deployed. Before sending attendance, the scanner stores a minimal request marker in tab session storage, scoped to the event and operator. A reload blocks further attendance until explicit recovery confirms the original save or atomically cancels an absent request. Delayed writes for cancelled requests are rejected. Recovery uses the original operator's still-valid access, without retaining the QR credential. Unavailable or corrupt storage blocks new saves.

Activity now offers an organizer-only CSV snapshot of the complete roster, including no-shows, admission status, arrival/departure UTC timestamps and operator labels. It excludes private review notes and credentials and escapes spreadsheet formulas.

This is same-tab reload recovery, not offline queuing or guaranteed recovery after closing a tab/browser or clearing storage. Revoked access still requires event-lead reconciliation; audited corrections and paper reconciliation remain open. Admission-review drafts/retries remain in memory. Both migrations are applied. Hosted database and browser acceptance passed as described below; physical-device and venue acceptance remain pending.

Local verification: Node 22 typecheck and production build passed, with 19 unit/database tests and 38 desktop/mobile browser tests (57 total). Mobile export screenshot inspected. These results use embedded PostgreSQL and mocked browser traffic; subsequent hosted results are recorded below; no physical-device test was performed for this release.

## Hosted release acceptance — December 2, 2026

Production [organizer](https://prom-build.vercel.app/organizer) serves application SHA `5fb2aed`, Vercel deployment `dpl_BndbGc6ppABZYP36N7jQXpja3Ph7`. Both PR heads passed before merge; exact merged-commit CI also passed. All 38 desktop/mobile browser journeys passed against the production bundle using synthetic API mocks. Separate real hosted checks passed for admission review/hold/clearance, confirmed check-in/out, downloaded five-row CSV, authorization boundaries and recovery/write contention in both orders. No captured browser errors or matching Vercel error/fatal logs were found.

See [release evidence](live-workspace.md#release-acceptance--december-2-2026) for migration IDs, test scope and limitations. This is engineering acceptance, not approval for a real event.

## Ticket distribution — deployed December 2, 2026

Printable missing-ticket batches, private mobile pages and copyable links are deployed through PR #11. Existing active tickets are preserved; replacing or revoking invalidates the old QR and link. Organizer-triggered email uses a server-side Resend adapter with authenticated requests, recipient confirmation, bounded retries and provider-acceptance receipts. Email fails closed without server credentials and a verified sender; the later Schoolstub sender setup and real fictional-ticket send are recorded below. See [ticket distribution](ticket-distribution.md) for setup and limitations.

Local verification: Node 22 typecheck and production build, 22 unit/database tests and 44 desktop/mobile browser journeys passed (66 total). Browser coverage includes decoded batch QR pixels, print-only card visibility, unsaved-ticket navigation protection, mobile download/revocation and stable email retry requests/history. Desktop batch and mobile-ticket screenshots inspected. Provider requests were mocked; no hosted migration, real email, physical phone or printer verification was performed.

PR #11 is merged and deployed. Exact-commit CI and all 44 production-bundle browser journeys passed; the latter use synthetic API mocks. Separate hosted SQL and existing-session UI checks passed for batch generation/preservation, mobile privacy/access and revocation. Email was unconfigured at that release. See the [distribution release evidence](live-workspace.md#ticket-distribution-release--december-2-2026).

## Schoolstub migration — deployed December 2, 2026

The platform now has Schoolstub branding, mark, metadata and download names in PR #13. New production ticket and volunteer links target `https://app.schoolstub.com`; local and preview origins remain local. Existing tickets, private database identifiers, browser recovery markers and email idempotency keys retain their original formats. No schema migration is required.

Local verification passed: Node 22 typecheck, production build, 23 unit/database tests and all 44 desktop/mobile browser journeys (67 total). PR #13 merged after both GitHub verification jobs and both Vercel project builds passed. The public marketing apex belongs to the separate Schoolstub site. Resend sender replacement is active and a fictional email was reported delivered; its app-host link resolved correctly. Production deployment `dpl_FedEQxi6Fs8gAZ3BgnUcs1KeUJpP` serves this SHA on app.schoolstub.com. All 44 production-bundle browser journeys passed with synthetic API mocks; separate real checks confirmed the emailed mobile card, existing organizer session and public apex. No captured browser errors. The older release sections above describe evidence at those release times.

## Branded school pages — released December 2

PR #14 is merged at bbd521a and deployed with approved wildcard routing. School/event publication and central staff context are implemented; hosted isolation and real public-page checks passed. Local suite: 25 unit/database + 54 browser tests; production mocked suite: 50 passed, 4 local-only skips. Fresh real password login and physical-device acceptance remain pending. Nightlight website alias retired at Blake’s request; internal credential/audit identifiers remain compatible. See the dated live-workspace release evidence.

## Audited corrections and paper reconciliation — released December 2

Designated event leads can append corrections or numbered paper entries with before/after state, actual action times, recording time, actor and reason. Original scans remain preserved. Current headcounts, QR lookup, ticket eligibility and closeout use one effective attendance projection. Scanner revisions now include adjustments; checkout remains final and a correction is not authorization for actual re-entry. Minimal same-tab recovery confirms or cancels interrupted adjustments; no offline queue. Activity adds a printable paper-roster CSV and closeout adds adjustment metadata. See [reconciliation runbook](attendance-reconciliation.md). PR #16 is merged at d8a95a3; hosted migration is applied and matching production is READY. Lead access is provisioned only for the fictional reconciliation rehearsal.

Local verification: Node 22 typecheck/build, 27 unit/database tests and 60 desktop/mobile browser journeys passed. The mobile reconciliation screenshot was inspected. Browser API responses are synthetic. Separate hosted PostgreSQL checks passed preserved-state backfill, both save/recovery race orders, stale scans, QR/export agreement and authority. Fresh real password login and physical paper/device acceptance remain pending. See the release evidence in live-workspace.md.

Phone rehearsal follow-up: the correction form now provides explicit Clear arrival time and Clear departure time buttons because the phone's native date/time picker did not make clearing a saved time practical. Clearing changes only the form; review and confirmation still precede any write. Regression coverage checks departure removal, unchanged arrival precision and no premature submission. Physical-phone retest remains pending deployment and Blake's confirmation.

## Continuous camera scanning

Camera capture now stays connected through ticket lookup, explicit confirmation, cancel and a confirmed save. QR decoding pauses while reviewing/saving; presenting the next ticket resumes the flow without Start camera or Scan next ticket. The same QR held in view is suppressed until removed or replaced by a different code. Check-in/out mode remains explicit, and every attendance change still requires confirmation. Camera stops on Stop camera, backgrounding, offline/lost authorized snapshot, roster search, recovery block or leaving the scanner. Reloading or returning from those stops requires Start camera; browser permission prompts remain browser-controlled. No schema change. Physical-phone acceptance of this new camera lifecycle remains open.

## SSS core rehearsal and presentation fixes — December 3, 2026

The separate fictional 20-person SSS event is prepared: roster imported, 18 cleared / one pending / one held, 20 active tickets saved privately and baseline/paper CSVs downloaded. Agent-observed iPhone Mirroring checks covered the admission gate, explicit confirmation, cancel and camera-denial guidance. Mirroring cannot use the iPhone camera; Blake directly confirmed Avery’s scan/cancel and a consecutive Charlotte scan with the camera still running. Post-Avery hosted verification showed all 20 Not arrived. See the [SSS checkpoint](rehearsals/sss-junior-prom/checkpoint-2026-12-03.md). Full arrival/departure and physical printing remain open.

The rehearsal exposed small form text and a trailing blank print page. The follow-up puts mobile roster actions below search so labels remain readable, uses 16px organizer/scanner fields (including readonly links) and page breaks only between ticket sections. Local PDF coverage checks 1, 2 and 20 tickets, Letter/A4 and hidden sharing controls. Physical Safari focus/zoom and native print retests remain required after deployment. No database or attendance behavior changes.

Verification: Node 22 typecheck, production build, all 27 unit/database tests and all 66 desktop/mobile Chromium journeys passed. Browser responses and camera sources are synthetic. Changes are locally verified; production release evidence is recorded separately.

## Scanner connection resilience and offline ticket display — December 4, 2026

Not deployed; changes are on branch `claude/jolly-cannon-xu2erm`.

- A failed attendance refresh no longer clears the scanner. The roster, an open confirmation and the camera stay, a Reconnecting banner shows the time of the displayed data, and retries back off (2/4/8 seconds, then every 10). After two minutes without a successful refresh the roster is withdrawn as before. Ended access and browser-reported offline still stop everything at once. The connection-failure notice clears on the next successful refresh.
- The mobile ticket page shows the QR when offline or when its check fails, labelled as not re-checked and without card details. A database rejection still removes it.
- Source is formatted with Prettier; ESLint runs with pre-existing findings as warnings. No behavior change from formatting.
- No schema change.

Local verification on Node 22: formatting check, lint (0 errors; 31 pre-existing warnings), typecheck, production build, all 27 unit/database tests and all 72 desktop/mobile Chromium journeys passed. New journeys cover a refresh failure with the camera running and a confirmation open, retry backoff, recovery, ended access, the two-minute withdrawal, and the ticket page offline, with a failed request, restored and revoked. Browser responses and camera sources are synthetic. No hosted, physical-phone or venue-network test was performed; the physical checklist item "go offline: camera must stop" still applies to Airplane Mode, and a new check for a weak-signal refresh failure is needed.

## Problem reporting — December 4, 2026

Not deployed; on branch `claude/jolly-cannon-xu2erm`. Scanner refresh, ticket lookup, save, recovery and recovery-storage failures, mobile-ticket check failures, email reservation/provider failures and unhandled script errors now produce a redacted `schoolstub_problem` log line through `/api/diagnostics` (client) or directly (email route). See [decisions](decisions.md) for exactly what is and is not recorded, and [testing and release](testing-and-release.md#problem-reports) for how to read them.

Organizer workspace requests are covered at the database client: any failed call from roster import, admission review, tickets, reconciliation, publication, export or volunteer access is reported as `organizer.api` with the call name (for example `rpc.issue_ticket`). Wrong passwords and expired sign-ins are not reported; auth service failures are.

Limits: there is no alerting; someone must search the logs or configure a log alert in the hosting account. The anonymous endpoint has no server-side rate limit beyond size and vocabulary checks. A device that never reconnects cannot deliver its reports.

Local verification on Node 22: formatting, lint (0 errors), typecheck, build, all 31 unit/database tests and all 72 desktop/mobile Chromium journeys passed. Tests assert the logged line and the browser payload exclude the pass, credential and attendee details. No hosted log search was performed.

## Attendee corrections — December 4, 2026

UI deployed December 6, 2026 (PR #24; [live workspace](live-workspace.md#december-6-2026-release--pr-24)). The migration is applied to the hosted database (see [live workspace](live-workspace.md)). Migration `20261206000000_attendee_corrections.sql` adds `attendee_changes` and `edit_attendee`. The attendee page has an Attendee details card with "Edit name or roster ID", an optional note and an edit history. A lost response can be retried with the same request or settled by "Check whether it saved"; navigation stays locked until it is. A change from another device keeps the organizer's draft and shows the saved values. See [decisions](decisions.md).

Rollout: apply the migration before or with the UI. Without it, the card shows "Edit history unavailable" and editing stays disabled; nothing else is affected. The migration only adds objects, so it does not need a scanner pause.

Not included: deleting attendees and matching re-imports against previous roster IDs. Withdrawal and event editing are covered below.

Local verification on Node 22: formatting, lint (0 errors), typecheck, build, all 34 unit/database tests (including the new embedded-PostgreSQL edit test for authorization, replay, conflicts, duplicates, validation, append-only history and linked tickets/attendance) and all 74 desktop/mobile Chromium journeys passed. Browser responses are synthetic. No hosted migration or physical-device test was performed.

## Attendee withdrawal — December 4, 2026

UI deployed December 6, 2026 (PR #24; [live workspace](live-workspace.md#december-6-2026-release--pr-24)). The migration is applied to the hosted database. Migration `20261207000000_attendee_withdrawal.sql` adds `attendees.withdrawn_at`, the append-only `attendee_withdrawals` history and `set_attendee_withdrawn`. The attendee page has a Withdraw card: confirm with an optional note, and the person's active ticket is revoked, they leave the door list and their place is freed. "Restore attendee" brings them back if there is room; their old ticket stays revoked and a new one must be issued. People who have checked in (inside or departed) cannot be withdrawn. The roster shows "N of capacity places used · M withdrawn" and lists withdrawn people in a collapsed Withdrawn section. Ticket batches skip them, the overview and closeout export leave them out, and the door, ticket and correction screens explain a refusal in plain words. Adding or importing a withdrawn person's roster ID is refused with advice to restore them. See [decisions](decisions.md).

Rollout: apply the migration before deploying the UI. The new workspace reads `withdrawn_at`, so against an unmigrated database the roster fails to load. The old UI keeps working against the migrated database. The migration replaces `door_snapshot`, `issue_ticket_batch`, `export_attendance` and the capacity trigger in place and adds insert triggers; no scanner pause is needed.

Not included: deleting attendees, notifying the family, refunds, and withdrawing someone with attendance (use an attendance correction first if a check-in was a mistake).

Local verification on Node 22: formatting, lint (0 errors), typecheck, build, all 36 unit/database tests (including the new embedded-PostgreSQL withdrawal test for checked-in refusal, replay, ticket revocation, door list, check-in/ticket/adjustment refusal, batch skip, export, capacity release and restore, roster-ID reuse, append-only history and organization isolation) and all 76 desktop/mobile Chromium journeys passed. The reconciliation upgrade test now applies later migrations after the reconciliation one, in order. Browser responses are synthetic. No hosted migration or physical-device test was performed.

## Event editing, archiving and retry-safe creation — December 4, 2026

UI deployed December 6, 2026 (PR #24; [live workspace](live-workspace.md#december-6-2026-release--pr-24)). The migration is applied to the hosted database. Migration `20261208000000_event_management.sql` adds `events.version`, `events.archived_at`, `events.create_request`, the append-only `event_changes` history, and `create_event`, `update_event` and `set_event_archived`.

- **Creating:** the form calls `create_event` with a request ID. If the response is lost, the form locks and offers "Retry saving this event", which returns the event already made instead of a second one. Cancelling after an unconfirmed save reloads the event list.
- **Editing:** Settings → Event details edits the name, date, venue and attendee limit with an optional note. A stale form is refused and the draft kept, showing what another device saved. The limit cannot go below the attendees on the roster (withdrawn people excluded). Scanners and tickets show changes at their next read. Ticket emails already sent keep the old date.
- **Archiving:** confirm with an optional note. Active volunteer links are turned off at once. Archived events take no new attendees, tickets, scans, adjustments, reviews, corrections, withdrawals, volunteer links or ticket emails; the database refuses them (`P0004`). Records, attendance history and the closeout export stay available, revoking a ticket stays possible, and interrupted requests can still be cancelled. Archiving is refused while the public event page is Published or Sold out. Archived events move to a collapsed "Archived events" list, and the workspace shows a banner and hides the scanner, roster changes, ticket controls and volunteer links. "Restore event" reopens it; earlier volunteer links stay off.
- Direct updates to `events` by signed-in users are now refused. The existing column grant remains only so the capacity trigger can lock the row.

Rollout: apply the migration before deploying the UI. Against an unmigrated database the new create form cannot save and Settings shows "Event history unavailable" with editing disabled. The old UI keeps working against the migrated database, including its direct event insert. No scanner pause is needed.

Not included: deleting events, copying an event, changing an event's organization, or automatically changing the public page when archiving.

Local verification on Node 22: formatting, lint (0 errors), typecheck, build, all 37 unit/database tests (including the new embedded-PostgreSQL event test for replayed creation, validation, organization access, audited edits, stale forms, the roster-based limit, direct-update refusal, the public-page check, volunteer link revocation, read-only archives across nine writers, revocation and export after archiving, restore, append-only history and isolation) and all 78 desktop/mobile Chromium journeys passed. Changing an event's details no longer reloads its roster. Browser responses are synthetic. No hosted migration or physical-device test was performed.

## Bulk admission clearance — December 4, 2026

UI deployed December 6, 2026 (PR #24; [live workspace](live-workspace.md#december-6-2026-release--pr-24)). The migration is applied to the hosted database. Migration `20261209000000_admission_batches.sql` adds the append-only `admission_batches` table, `admission_reviews.batch_id` and `clear_admission_batch`.

The Attendees tab has an Admission clearance card showing how many people need review, are cleared or are on hold. "Clear several attendees" lists only active people who still need review, with a search box, "Select all shown" and "Clear selection". The organizer must enter a review note and tick "I have verified the required permissions for each selected attendee through our event's process." Saving gives each person their own cleared review with that note. Anyone whose review changed after the list loaded, who was put on hold or cleared elsewhere, or who was withdrawn is skipped and named in the result; nobody's hold is overridden. If the response is lost the card locks the workspace tabs and offers "Retry this same batch", which returns the original result instead of reviewing anyone twice. People on hold must be reviewed individually. Archived events refuse batches (`P0004`).

Not included: holding or resetting several people at once, uploading a list of cleared roster IDs, or showing each person's status in the roster list.

Local verification on Node 22: formatting, lint (0 errors), typecheck, build, all 39 unit/database tests (including the new embedded-PostgreSQL batch test for skips by reason, note trimming, replay and request-ID reuse, check-in after clearance, stale single reviews, validation, organization isolation, append-only history and archived events) and all 80 desktop/mobile Chromium journeys passed. Browser responses are synthetic. The hosted check was a rolled-back transaction; no physical-device test was performed.

## Organizer accounts: password reset, sign-up and co-organizer invitations — December 5, 2026

UI deployed December 6, 2026 (PR #24; [live workspace](live-workspace.md#december-6-2026-release--pr-24)). Migrations `20261210000000_organization_signup.sql` and `20261211000000_organizer_invites.sql` are applied to the hosted database; see the live workspace for evidence.

- **Password reset:** "Forgot your password?" on the sign-in card sends a Supabase reset link back to `/organizer`. The answer is the same whether or not the account exists, and the button waits 60 seconds before another send. The link opens "Choose a new password" before the workspace; "Not now" leaves the organizer signed in. Expired or used links show a plain message and the reset form, and the error is removed from the address. Dashboard invitation links (`type=invite`) also ask for a password first. Since December 6 (not yet deployed), the app also verifies direct app-domain links (`#token_hash=…&type=…`) itself; the matching email templates in `supabase/templates/` still have to be pasted into the hosted dashboard ([details](live-workspace.md#auth-email-links-on-the-app-domain--december-6-2026)). Rate limits, weak or reused passwords and expired sign-ins have plain messages.
- **Sign-up:** "Create an organizer account" asks for an email and a 12-character password, then shows "Check your email" with a resend button (60-second wait). Signing in before confirming offers a fresh confirmation link. If public sign-up is turned off in Supabase Auth, the form says new accounts are not open. Families and door volunteers still never need accounts.
- **First organization:** a signed-in organizer with no organization sees "Set up your school or group" (and any invitations waiting for them). `create_organization` requires a confirmed email, makes the creator a manager, records the change, replays a lost request and allows 3 organizations per person. The event form opens afterwards. "Add another school or group" stays available.
- **Co-organizers:** Team tab, and "Organizers for …" on the event list. Managers invite by email (optionally as manager), cancel, re-invite expired invitations, make or remove managers and remove organizers; anyone can leave. An organization always keeps an active manager. Invitations carry no secret: the invitee signs in or creates an account with that exact confirmed email and chooses Join or Decline on the event list. Invitations expire after 14 days. Limits: 25 active organizers, 20 open invitations and 30 new invitations a day per organization. A history lists the last 20 team changes.
- **Invitation email:** when Resend is configured, saving an invitation emails it through `/api/organizers/invite-email`, which runs every check as the signed-in manager (no service-role key) and retries a lost send with the same provider idempotency key. Otherwise, or at any time, "Copy message" gives the same text. Limits: 3 emails per invitation and 30 per organization a day.
- **Ticket email:** now also limited to 1,000 per organization per 24 hours, because anyone can create an organization.

Removed organizers lose access at their next request. Volunteer links they created keep working until they expire or another organizer turns them off. Event leads are now assigned in the app; see below.

Hosted Auth settings this needs (Supabase dashboard; not changed by migrations): allow new sign-ups, keep "Confirm email" on (invitations depend on confirmed addresses), set a custom SMTP sender (the built-in sender only reaches the project's team and is heavily rate-limited), and list `https://app.schoolstub.com/organizer` in the redirect URLs. Until then, reset and confirmation emails may not arrive and sign-up shows "New accounts are not open right now."

Not included: changing your email address, deleting accounts, renaming organizations, per-event organizer access and single sign-on.

Local verification on Node 22: formatting, lint (0 errors), typecheck, build, all 45 unit/database tests (including new embedded-PostgreSQL tests for organization creation, legacy manager backfill, the organization email limit, invitations, joining, declining, cancellation, expiry, manager rules, removal, re-joining, invitation email reservation, limits and isolation, and unit tests for the invitation email route and link handling) and all 98 desktop/mobile Chromium journeys passed. Browser and Auth responses are synthetic; no real email was sent and no physical-device test was performed.

## Event lead assignment — December 5, 2026

UI deployed December 6, 2026 (PR #24; [live workspace](live-workspace.md#december-6-2026-release--pr-24)). Migration `20261212000000_event_leads.sql` is applied to the hosted database (December 5, 2026; see [live workspace](live-workspace.md#event-lead-and-attendee-email-migrations--december-5-2026)).

- **Team tab → "Event leads for …":** lists the organization's active organizers with "Event lead" or "Not a lead", names the current leads, and warns when an event has none. Managers choose "Make lead" or "Remove lead" and confirm in a short prompt that says what a lead can do. An unanswered save keeps the change pending with "Retry this same change"; assigning or removing twice is safe, so the retry cannot double-apply. Other team and attendee changes wait while a save is unresolved. Organizers who do not manage see the leads and "Ask a manager to add or remove a lead." The last 20 lead changes are listed under "Event lead history".
- **Database:** `event_leads(p_event)` (any active organizer of the event's organization) and `set_event_lead(p_event, p_user, p_lead)` (managers only), with `saved`/`unchanged` outcomes. Only active organizers of that organization can be leads. Changes lock the organization row like other team changes, and every change is appended to `event_lead_changes` (who, whom, when, why). Lead rows and history are not readable directly.
- **Leaving the organization ends lead rights.** When an organizer is removed, leaves, or is deactivated by an administrator, their lead rows for every event of that organization are removed in the same transaction and recorded as "membership ended". Re-joining restores nothing; a manager assigns the lead again. The migration also removes existing lead rows for people who are no longer active organizers (they already granted nothing, because every lead check also requires an active membership).
- **Archived events:** no new leads (plain message; database code P0004). Removing a lead stays possible. Corrections stay refused on archived events as before; recovering or cancelling an interrupted correction is unchanged and stays open to its original organizer.
- **Correction screen:** organizers who are not leads are told whom to ask ("Ask … to make the change, or ask a manager to make you a lead on the Team tab") instead of being sent to a platform administrator. A save refused because lead rights were removed meanwhile says so and keeps the request for resolution.

Rollout: apply the migration before or with the UI. It only adds objects, a trigger on membership deactivation and a cleanup of stale lead rows, so no scanner pause is needed. Before applying, list current `event_leads` rows; afterward, confirm the intended leads in the Team tab. Without the migration, the Event leads card shows "Event leads unavailable" and the rest of the Team tab works.

Local verification on Node 22: formatting, lint (0 errors), typecheck, build, all 47 unit/database tests (including a new embedded-PostgreSQL test for manager-only assignment, organization isolation, unknown events, non-member and inactive targets, idempotent outcomes, archived events, removal/leaving/administrator deactivation ending lead rights, no restoration on re-joining, a lead's saved correction, append-only history and denied direct access) and all 104 desktop/mobile Chromium journeys passed. Browser responses are synthetic. No hosted migration or physical-device test was performed.

## Roster import with column mapping and attendee email — December 5, 2026

UI deployed December 6, 2026 (PR #24; [live workspace](live-workspace.md#december-6-2026-release--pr-24)). Migration `20261213000000_attendee_email.sql` is applied to the hosted database (December 5, 2026).

- **Import:** "Import roster" now takes a CSV file (or pasted text) from any spreadsheet or school system. The organizer sees each column with sample values, confirms the suggested Roster ID, Name (or First plus Last name) and optional Contact email columns, then reviews a preview showing new, already saved and skipped rows and every problem with its spreadsheet row number. Semicolon and tab files, BOM, CRLF, blank rows, duplicate headers, UTF-16 and older Windows exports are handled; workbooks are refused with advice. The old `external_id,name` format skips the column step. See [live workspace](live-workspace.md#csv-column-mapping-and-attendee-email--december-5-2026).
- **Attendee email:** an optional, organizer-only contact email, set by import, Add attendee or "Edit name, roster ID or email" (audited in the edit history). Re-imports never change a saved attendee; a different email in the file is reported. Ticket email prefills the recipient from it and still needs explicit confirmation. It is labelled as an address an organizer entered, not a verified guardian contact; there is no SMS, messaging consent or automatic sending. It is not in door, scanner, mobile-ticket or problem-report data, nor in the closeout CSV.

Not included: choosing a header row below title rows, importing .xlsx directly, and updating saved attendees from a file.

**Fix (December 6, 2026, not yet deployed): import panel stuck after a successful import.** In the Cedar Ridge rehearsal on December 5 (hosted, production commit `a094de8`; results row 1.2), a confirmed 39-row import and a "Nothing new to import" re-import both showed the result banner and saved correctly, but the import panel stayed on screen with "Importing…" and "Close import" disabled until reload. Cause: the importer and the ticket batch card were sibling components with the same React key (the event ID). When the workspace closed the importer, React's keyed reconciliation lost track of it, so its last (busy) render stayed in the page, detached from the app. The importer, ticket batch, event settings and publication editor now have distinct keys. No import logic changed: the re-check before insert, duplicate refusal and problem blocking are as before. A new desktop/mobile browser journey imports through column mapping, re-imports the same file, imports the legacy format, closes and toggles the panel, and asserts each time that the panel is gone and nothing reads "Importing…". It failed before the fix with the same stuck state seen on hosted.

Local verification on Node 22 (`bash scripts/development.sh verify`): formatting, lint (0 errors, 31 existing warnings), typecheck, production build, all 62 unit/database tests and all 116 desktop/mobile Chromium journeys passed. Browser responses are synthetic; the fix has not been checked on the hosted app or in the Cedar Ridge rehearsal yet.

Local verification on Node 22: formatting, lint (0 errors, 31 existing warnings), typecheck, build, all 54 unit/database tests (including new parser/mapping tests for odd and hostile files and a new embedded-PostgreSQL email test for validation, audit history, replay, stale forms, isolation, archived events and absence from door, ticket, mobile, batch and export responses) and all 102 desktop/mobile Chromium journeys passed. Browser responses are synthetic. No hosted migration, real email or physical-device test was performed.

After merging event lead assignment and roster column mapping into one branch, the combined tree passed formatting, lint (0 errors), typecheck, build, all 56 unit/database tests (the migrations apply in order on embedded PostgreSQL) and all 108 desktop/mobile Chromium journeys. Both migrations were then applied to the hosted database in that order and checked with a rolled-back transaction; the UI shipped in PR #24 on December 6, 2026.

## Ticket delivery pipeline and bulk ticket email — December 6, 2026

Not deployed. Migration `20261214000000_ticket_delivery.sql` is applied to the hosted database (December 6, 2026); the new server variable `TICKET_CREDENTIAL_SECRET` is **not yet set** in Vercel. See [live workspace](live-workspace.md#ticket-delivery-pipeline--december-6-2026) for the rollout order.

- **Recoverable tickets:** new tickets (single, replacement, print batch, email) are issued by the server through `/api/tickets/issue` or the delivery pipeline. Their credential is derived from a server-only secret and the ticket id, so the server can rebuild it; the database still stores only the hash. A lost issue or batch response is retried with the same request and returns the same ticket. Older tickets keep working and are labelled as older; to email one, replace it. Without the secret, issuing shows "Ticket issuing is not set up on this server yet." and existing tickets keep working.
- **One delivery pipeline:** single-ticket email and bulk email both go through `/api/tickets/email`, which records each delivery before calling Resend, uses the delivery ID as the provider idempotency key and re-sends an identical message on retry. Attendee details can email the current ticket again without replacing it. "Email attempts" shows each delivery's latest status (accepted by the email service, unconfirmed, not sent with the reason, waiting) alongside older receipts.
- **Bulk email:** Attendees → "Email tickets…". All attendees or a chosen set; a preview of new-ticket, existing-ticket and skipped groups with reasons and each attendee's latest email status; shared addresses (siblings) flagged; an optional "Re-send" choice; one confirmation; live per-attendee progress. Lost responses offer "Retry this same send"; provider rate limits pause the send ("Resume sending"); after a reload, "Resume unfinished sends" continues from the saved deliveries. Never-sent queued emails can be discarded. The 1,000-per-organization daily limit is shown and enforced.
- **Checkout readiness:** the pipeline takes a source and an idempotency key and runs every check in the database, so a future payment webhook can call it with its own authority; see "How checkout will plug in" in [decisions](decisions.md). No payment, order or checkout feature exists.

Not included: delivery/bounce webhooks (acceptance is still the only positive status), automatic background sending or scheduling across days, an account-wide provider budget, retention of delivery records, and showing an emailed ticket's QR again in the workspace.

Limits to know: Resend's free plan allows 100 emails a day (3,000 a month) and about 5 API requests a second, shared across every app using that Resend team (checked December 6, 2026). A 200-attendee send needs a paid plan or several days; the pause/resume flow handles the daily cap.

Local verification on Node 22 (v22.23.5): formatting, lint (0 errors, 31 existing warnings), typecheck, production build, all 62 unit/database tests (new: credential derivation and rotation, message escaping and optional extra links, the delivery and issue routes with authorization, idempotent replay, identical retry payloads, uncertain, refused and 429 handling, the bulk preview planner, and an embedded-PostgreSQL test for recoverable issuance, delivery records, replay, isolation, withdrawn, departed, archived and revoked refusals, the retry window, limits and absence of email/delivery data from volunteer, door and bearer responses) and all 114 desktop/mobile Chromium journeys (new: bulk preview with shared addresses and skip reasons, a lost send response with one retry, resume after reload, and a 429 pause and resume). Browser responses and the email provider are mocked; no hosted migration, real email or physical-device test was performed.

## Account switches in another tab — December 6, 2026

Not deployed. Fixes the Cedar Ridge rehearsal finding of December 5, 2026 (results row 0.4): Supabase keeps one sign-in per browser and shares it with every tab, so an open organizer tab silently became a co-organizer's account after they signed out and opened their own reset link in another tab, and any further action would have been recorded as them.

- **The tab stops instead.** The workspace binds to the account it loaded for. When Supabase's cross-tab auth event, the browser `storage` event for the session key, or a request's own token shows a different account (or no sign-in), the tab replaces the workspace with "This browser is now signed in as …. Reload to continue as that account." (or "This browser is no longer signed in.") and a Reload button. Loaded events, roster and attendee views leave the screen; Account and another tab's password-reset form are not offered. Signing out or in from the tab itself works as before.
- **Nothing more is sent as the wrong account.** Every request from the workspace client, plus the ticket-email/issue and invitation-email server calls, is checked before sending: once the tab is bound, a request carrying another account's token, or none, is refused unsent and stops the tab. Session refresh is never blocked, so the other tab's sign-in is not disturbed. A refused save is treated as unconfirmed, the same as a lost response.
- **Unresolved attendance saves are kept for their own operator.** Recovery markers are never cleared or cancelled by a switch. If the tab holds one for the original organizer, the stop screen says so and warns before the tab is closed (Reload keeps it). After reloading as another account, a note says the tab holds another organizer's unconfirmed save; it stays blocked until that organizer signs in on this tab again and resolves it from the scanner. Recovery markers stay per tab and per operator, so the new account is not blocked by them.
- **Signed-in email in the header.** The workspace header always shows "Signed in as …" (just the email on narrow screens).

- **An email link the tab opens itself is not a switch.** This branch now includes the app-domain Auth email links (PR #29). Combined without this rule, a co-organizer who opened their own reset link in a browser where someone else was signed in got the stop screen instead of "Choose a new password", and after reloading the one-time link was already used. The tab that verifies a link now becomes that link's account and shows the password form; every other open tab still stops. A sign-in check that started as the earlier account and answers late is ignored. Covered by a new two-tab journey in `tests/browser/email-link.spec.ts`. Merge PR #29 before this one.

Not included: switching accounts in place without a reload, per-tab sessions (one browser still holds one sign-in at a time), and warning before a sign-in in another tab replaces this one.

Local verification on Node 22 (v22.23.5), `bash scripts/development.sh verify`: formatting, lint (0 errors, 31 existing warnings), typecheck, production build, all 70 unit/database tests (new: token and stored-session parsing, binding, refusal before sending, refresh exemption, recovery markers left in place) and all 118 desktop/mobile Chromium journeys. The new journeys use two pages in one browser context: a co-organizer's reset link stops the first tab with no request sent as the new account, and an unresolved check-in survives the switch and a reload and is resolved only after the original organizer signs in again. Both fail against the previous code. Browser responses are synthetic; no hosted or physical shared-laptop test was performed.

### Marketing homepage — December 6, 2026

The approved homepage presents the existing door workflow using actual fictional-data screenshots, an enlargement dialog, plain before/during/after copy and a direct link to the pilot enquiry form. Future sales/texts/forms remain labeled in development. See `public-site-hosting.md` for verification and release evidence.

## Volunteer door access survives a discarded tab — December 6, 2026

Merged to main on December 8, 2026. Awaits a physical iPhone retest. Addresses the most serious Cedar Ridge rehearsal finding of December 5, 2026 (results rows CR-039 and 3.1): the iPhone door page twice fell back to "Open your private volunteer link" while its pass was unexpired and unrevoked.

Cause, not proven: the pass lived only in the tab's session storage and was removed from the address, so nothing could reopen the door once that tab's storage was gone. Nobody has reproduced the loss on an iPhone. Storage that refuses writes is ruled out for these two occurrences, because both passes had already saved attendance, and every save first writes and re-reads a recovery marker in the same storage.

- **The pass is kept for the device.** `/door` stores the pass in `localStorage` under the event, so a reload, a discarded and restored tab, or a new tab at the same door address reconnects. The fragment is still removed from the address. See [decisions](decisions.md) for the shared-phone trade-off.
- **"End this device session" removes it** and closes other open door pages in that browser (a page with an unresolved save closes once the save is resolved). A reload then asks for the link.
- **The recovery marker moves with the pass.** For volunteer passes the unresolved-save marker is also in `localStorage`, so a reopened door still blocks on "Resolve interrupted attendance". Organizer markers stay in the tab's session storage. Because tabs sharing a pass now share one marker, a finished request clears the marker only when it is its own.
- **Storage unavailable is said out loud.** If the browser cannot store the pass, the door works in that page and shows "This device cannot keep your volunteer link…"; a reload asks for the link. Saving attendance stays blocked on such a device, as before.
- **Unchanged:** an expired or revoked pass closes the door screen and nothing is written; passes are event-scoped; the pass and ticket codes are not in problem reports.

Not included: moving a pass that an already-open page holds in session storage (no live passes existed when this was written), and any server-side session for volunteers.

Local verification on Node 22, `bash scripts/development.sh verify`: formatting, lint (0 errors, 31 existing warnings), typecheck, production build, all 74 unit/database tests (new: a finished request does not clear another request's marker) and all 140 desktop/mobile Chromium journeys passed. `setup` was run as `npm ci` only, because this container's Chromium is pre-installed. New journeys in `tests/browser/door-session.spec.ts` (each failed on main before the change): the door reopened in a new page of the same browser context after the first page is closed, then reloaded, then ended; an unresolved save found again from a new page; and storage that throws. These run in desktop and mobile Chromium, which cannot discard a tab the way iOS Safari does. They prove the door no longer depends on the tab's session storage, not that the iPhone problem is gone. No hosted or physical-device test was run.

Physical retest (iPhone Safari, fictional data): open the volunteer link; check one attendee in; lock the phone for ten minutes; unlock and confirm the door screen is still connected; reload and confirm again; tap "End this device session" and confirm a reload asks for the link.

## Door polish — December 9, 2026

Pull request, not merged or deployed. Addresses the Cedar Ridge rehearsal findings (December 5, 2026) that door messages did not say whose ticket it was, rejections were easy to miss, the phone ticket page could wait forever on a weak connection, and the backup roster could not be printed. The new migration `20261216000000_door_ticket_refusals.sql` has **not** been applied to the hosted database.

- **The person's name is in every door message.** Duplicate scans, a scan after checkout, a checkout before arrival, a blocked admission, a withdrawn attendee and failed saves all name the attendee and their roster ID, and say that no attendance changed.
- **Rejections are loud.** A refused scan replaces the scanner result with a large red card (`role="alert"`, an X, the title, the name and roster ID, and what to do next), outlines the camera frame in red and buzzes where the phone supports vibration. "Clear and scan next" or the next scan dismisses it. Rejections never write attendance.
- **Blocked admission no longer opens a confirmation card.** A scan of an attendee who is not cleared now shows the "Not cleared to enter" refusal instead of "Ticket found" above a disabled Confirm button. A schema that does not report clearance still fails closed.
- **Old, cancelled and withdrawn tickets name their holder.** After `resolve_ticket` refuses a credential, the door calls the read-only `explain_ticket_refusal`, which uses the same door pass. For a ticket issued for this event it returns the holder's name and roster ID (which `door_snapshot` already gives the same caller) and whether the ticket was replaced, cancelled or belongs to a withdrawn attendee. Another event's ticket or an unknown code returns only `unknown`. It writes nothing and returns no review notes, contacts or ticket data. `resolve_ticket` and every attendance function are unchanged. Until the migration is applied the call fails and the door shows the generic "Ticket not accepted" refusal.
- **Phone ticket check times out.** `/ticket` stops re-checking after 8 seconds, keeps showing the code with "The connection is slow…", and reports a `timeout` problem. Only the database's own refusal hides a code, as before.
- **Printable paper roster.** Activity → "Prepare printable paper roster" fetches a fresh attendance export and shows a table (row, name, roster ID, readiness, attendance at print, arrived and left columns for time and initials) that prints on its own. Students who share a name (ignoring case, accents and punctuation) are flagged on each row with the other row numbers, and their roster IDs are bold. The row numbers and the "snapshot time / row N" reference match the backup roster CSV, which gains a "Name check" column.

Not included: camera-blocked help, revoking tickets from archived events, local-time file names, a redesign against accidental admissions at speed, and refreshing a confirmation left open while the phone was locked.

Checks: the new and updated tests are `tests/door-polish.test.ts`, `tests/door-refusals.test.ts` (PGlite: replaced, cancelled, withdrawn, other-event, unknown, no-access, and nothing written), `tests/browser/door-polish.spec.ts` (named refusal, red frame and buzz, other-event and non-ticket codes, slow ticket check, printed roster with same-name flags and print-only layout) and updated wording in `qr.spec.ts` and `admission.spec.ts`. They were run in the pull request's CI, not locally; prettier was run locally on the changed files. No hosted or physical-device test was run.

## Parent texting development candidate — December 3, 2026

The isolated `codex/parent-texting` branch adds endpoint-bound invitations/Verify/consent, organizer Messages and guardian enrollment, reconciliation-aware atomic notices, default-disabled Twilio dispatch, authenticated STOP/status handling, conservative unknown acceptance, reviewed correction recovery and retention/restore controls. On December 8, 2026 the branch was merged onto current main for review (PR branch `claude/parent-texting-merge`), with its migrations renumbered to `20261215000000`–`20261215070000` and withdrawal/archive guards added. It is still switched off and not deployed or applied to the hosted database. Attendance/correction production behavior remains the current-main baseline. See [implementation progress and gates](parent-texting-progress.md) and the [reviewed plan](parent-texting-plan.md). No real SMS or hosted migration has been performed for this candidate.

## Pilot messaging offer — December 8, 2026

Owner direction: parent arrival/departure texting is included in the pilot and marketed as “built for the pilot.” PR #34 contains the implementation; verification/dispatch remain gated and launch acceptance is still open. Marketing copy changes do not activate SMS. See [pilot readiness](pilot-readiness.md) and [implementation gates](parent-texting-progress.md).

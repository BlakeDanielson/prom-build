# Organizer workspace: first live-platform slice

The user authorized beginning implementation on November 29, 2026, superseding the earlier wait-for-commitments development gate. Pilot approval and operational acceptance remain separate from permission to build.

## Implemented

`/organizer` is separate from the synthetic demo at `/`. It uses Supabase Auth password sign-in, self-service sign-up and password reset, organization membership, saved events and attendee records. There is no service-role key in the app. Every database operation runs with the signed-in user's token and is checked by row-level security. Memberships are created only by the audited organization functions (creating an organization or accepting an email-bound invitation) or by an administrator, and revocation is checked on each database request. Organizers use accounts; volunteers use individually named, expiring event-specific bearer passes. Volunteers must not be provisioned as organizers.

Event capacity is 1–200. A database trigger locks the event before admitting another roster row. Duplicate organizer roster IDs are rejected per event. Roster creation records neither consent nor admission eligibility. Attendee editing/deletion and membership management are not exposed to clients. Event name is the only update-granted event column; ownership and capacity cannot be reassigned by a client.

## Connection and account setup

1. Create a dedicated Nightlight Supabase project after accepting its cost quote. Do not use another application's database.
2. Apply all checked-in `supabase/migrations/*.sql` in timestamp order to a new environment, then run Supabase security advisors. Existing environments must apply only pending migrations; do not replay migrations blindly.
3. Configure the two public environment variables documented in `.env.example` in Vercel, then rebuild. With credentials missing, the workspace fails closed to a setup message.
4. In Auth, keep email confirmation on, set a custom SMTP sender and add `/organizer` on the app origin to the redirect URLs. Allow sign-up to let organizers register themselves (December 5 accounts release); otherwise provision organizers through Supabase's invitation flow. The account holder sets their own password. Do not put a password in SQL, source control or chat.
5. Organizers create their organization in the app and invite co-organizers by email. An administrator can still create an organization and add a user's UUID to `memberships` with role `organizer` and `manager` true. Never authorize using user-editable metadata. Accounts without active membership have no event access.
6. Verify the hosted Auth and REST flows with two synthetic organizations, including revocation. Finish a desktop/mobile save → reload → sign out → sign in exercise before entering real records.

## Verification and limits

`npm test` runs the migration in embedded PostgreSQL (PGlite), with Supabase's auth UID function represented by a test fixture. It checks cross-organization reads/writes, membership self-escalation, ownership reassignment, revocation, anonymous access, capacity and duplicate IDs. This proves database-policy behavior locally, not hosted Auth integration or multi-connection concurrency. Hosted verification and a simultaneous-insert capacity test also passed; see rollout evidence below.

The browser suite covers the existing demo and the unconfigured organizer route on desktop/mobile. A build without hosted credentials cannot prove sign-in or durable hosted storage.

Not implemented: agreements, contact verification, notification outbox, SMS, closeout exports or retention jobs. Do not run a real event on this slice. The public demo continues to simulate those flows.

Next slice: agreements, ticket eligibility and delivery. SMS follows consent and outbox verification.

## Hosted rollout — November 30, 2026

Nightlight now has its own free Supabase project and production `/organizer` deployment. Public signup is disabled; the Auth site URL points to the production organizer route. Public connection credentials are configured in Vercel. The first organizer invitation has been issued and its organization membership provisioned.

Hosted PostgreSQL checks passed for organization isolation, denied anonymous access, membership revocation and capacity. Four concurrent insert requests into a one-person synthetic event produced one accepted row and three capacity rejections. Supabase security advisors returned no findings. The synthetic concurrency membership is deactivated; its fixture records remain isolated pending cleanup (the deletion confirmation expired).

The final release commit passes CI on Node 22. The deployed sign-in page was checked in Chrome. The account holder accepted their invitation and set a password. A signed-in browser test created a fictional event and attendee, reloaded successfully, and rejected a duplicate roster ID without changing the roster. A fresh password sign-in after sign-out remains untested. Database policy tests are not a substitute for this Auth/UI test. Real attendee entry and event-night operations remain gated by the unfinished features above.

## Roster import

Organizers choose a CSV file or paste CSV text, confirm which columns hold the roster ID, the name (one column, or first and last name combined) and an optional contact email, review a preview, then explicitly confirm. Column names, order and extra columns do not matter; suggestions from common headers (for example "Student ID", "ID", "First Name", "Last", "Parent Email", "E-mail") are pre-selected but always shown for confirmation, and a field matched by two columns of the same name is left for the organizer to choose. The original `external_id,name` format still goes straight to the preview. See [CSV column mapping](#csv-column-mapping-and-attendee-email--december-5-2026) below for limits and edge cases.

Confirmation refetches the saved roster before checking capacity and duplicates. New rows are inserted in one transaction; the database capacity lock and unique constraint protect against concurrent writers. A failed batch rolls back completely. After a connection interruption, previewing again reconciles already-saved rows without overwriting them. No schema change or additional paid service is required.

Unit tests cover CSV parsing and reconciliation. Embedded PostgreSQL verifies rollback of an oversized multi-row import. Auth refreshes preserve the selected event; loading states distinguish pending data from an empty workspace.

## Volunteer access and live attendance — November 30, 2026

Organizers create one named private bearer link per volunteer/device, valid for 1, 12 or 24 hours. Links grant only the selected event's roster read and attendance recording; they cannot create events, edit rosters or create other passes. No volunteer account or email provider is required. Share privately: a label identifies the pass, not a verified human identity. Create links on the event day. Revoke lost or unused links in the organizer workspace. Revoking the issuing organizer's membership also invalidates their passes.

Tokens contain two random UUIDs (244 random bits), are stored only as SHA-256 hashes in PostgreSQL, and are returned once. The browser receives the token in a URL fragment, removes it from the address bar, and keeps it in tab session storage until the volunteer ends the device session. That button clears local access; organizer revocation invalidates the link itself. The volunteer client does not inherit an organizer's browser login.

The `/door` screen offers name/roster-ID search and explicit confirmation of check-in or checkout. It refreshes every ten seconds and offers a manual refresh. The database locks the attendee, checks event/pass authorization, validates the expected attendance version and appends a timestamped log in one transaction. Transitions are not-arrived → inside → departed. Checkout is final; re-entry and record corrections are not supported. The record captures an organizer user ID or volunteer pass ID plus its label. Organizers can review the attendance history.

A request UUID makes a retry idempotent after an uncertain network response. Until resolved, the screen blocks other actions. Offline devices cannot confirm or queue attendance. Background data responses cannot overwrite a newer result. Failed refreshes clear the displayed roster. Revocation/expiry is checked on every database call; a device may display its previous snapshot until the next refresh, but cannot make a new authorized write. No attendance action sends a parent notification or proves ticket/waiver eligibility.

Public RPCs are invoker wrappers. Narrow private security-definer functions implement the intentional bearer-pass authorization boundary with a pinned empty search path; no service key is used in clients. Table writes are denied to clients, and table reads remain organizer-only under RLS. Private helpers that bypass RLS are not exposed through the Data API.

Verification: embedded PostgreSQL tests cover cross-event access, anonymous table denial, privilege escalation, token-hash secrecy, expired/revoked passes, issuer revocation, forged log writes, invalid transitions, stale versions and same-request replay. Desktop/mobile browser tests exercise confirmation, lost-response retry with the same request UUID, offline blocking, departure and revoked-access clearing. Four hosted requests for the same fictional check-in produced exactly one log row. The migration is applied to Nightlight.

Supabase advisors reported no new schema findings. An existing Auth warning remains: leaked-password protection is disabled. See [Supabase remediation](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). No paid plan change was made.

## QR tickets and scanning

Organizers can issue a ticket per attendee, download its QR as a PNG, or print the ticket card. Each QR contains only `nightlight:v1:` plus a random 244-bit credential, with no name, contact details or volunteer access. Only a hash is stored. The code is shown once; replacing a lost code revokes its predecessor. Revocation invalidates the QR, not the attendee's roster record. Authorized staff can still use roster lookup after independently verifying identity. Issuance does not attest payment or waiver completion.

Door staff choose check-in or checkout mode. Camera scanning (rear-camera preference), local PNG/JPEG/WebP decoding and pasted/USB scanner input all resolve through the same authorized database lookup. Cameras start only on a user click, stop after a detected code, and stop when the page is hidden, disabled or unmounted. Images are decoded locally and not uploaded. Camera permission denial leaves image and roster fallbacks available.

A successful scan opens confirmation; it never automatically changes attendance or toggles to checkout. Ticket validity is rechecked under the attendee lock when saving, so replacement or revocation between lookup and confirmation blocks the write. Duplicate QR requests use the existing request-ID and version protections. Ticket references are recorded in the audit log. Replacement preserves attendance; departed attendees cannot receive new tickets, and re-entry remains disabled.

Tests extend the PostgreSQL suite with ticket secrecy, cross-event authorization, replacement, revocation between lookup and save, QR replay, duplicate scans and retained attendance state. Desktop/mobile browser checks decode real QR pixels from synthetic camera frames and PNG uploads, verify camera denial fallback and prevent duplicate scans from switching direction. The user subsequently confirmed physical iPhone scanning/check-in/checkout on the old layout. Printed-ticket conditions and the redesigned layout still require their own device rehearsal; see the dated layout section below.

## Focused organizer and door layout — December 2, 2026

The live organizer workspace now separates event selection from Overview, Attendees, Team, Activity and read-only Settings. Add/import forms open only when requested. An attendee detail screen groups their QR controls and filtered attendance history. Previously issued credentials remain unrecoverable; a newly issued QR can be downloaded/printed until leaving the detail screen. Revocation requires explicit confirmation; new issuance is disabled when departure history is present and remains database-enforced.

Open scanner switches to a dedicated screen shared with the volunteer door flow. Check-in/out mode remains explicit across successive scans. Camera input, confirmation and saved result occupy the same area; roster search is a separate view, and image/pasted-code inputs live under More options. Confirmation/result headings receive focus. Camera decoding and lifecycle handling are unchanged.

Organizer exit/account actions and volunteer session-ending are disabled while a save, unresolved retry or confirmation is active. Unresolved writes still retry the same request UUID; a browser unload warning protects accidental reload/navigation, but retry state remains in memory and is not durable after a forced tab close. Offline attempts are not queued. Access refresh errors clear attendee details. No schema, permission or paid-service changes.

Validation: production build and type checking; 14 unit/database tests; 26 desktop/mobile browser tests covering the synthetic demo plus organizer navigation, add/import, ticket export/print/revocation, real QR-pixel camera/image decoding, denied camera access, interrupted-save replay, and revoked volunteer access. The user previously confirmed physical iPhone scanning/check-in/checkout on the old layout; a repeat on this layout remains a separate device acceptance check.

The PR #6 delivery report also records a hosted synthetic rehearsal after deployment: event and attendee creation, ticket issuance, pasted-credential check-in/checkout, history and revocation, ending at 0 inside / 1 departed. The test credential was revoked and no parent messages were sent. This hosted rehearsal did not retest physical camera scanning. Source: [PR #6](https://github.com/BlakeDanielson/prom-build/pull/6).

## Organizer admission readiness — deployed December 2

The next migration adds `admission_reviews`, an organizer-readable, append-only history of status, short reason/reference, version, request ID, organizer user ID and server timestamp. Clients cannot directly insert/update/delete review rows. The organizer-only `admission_review` and `set_admission_review` RPCs enforce active membership, event/attendee matching, optimistic versions and idempotent retries. Raw review notes and reviewer IDs are never included in volunteer snapshots or ticket resolution.

`door_snapshot` and `resolve_ticket` add `admission_status`. Existing/new attendees without a review default to pending. `record_attendance` checks for cleared status under the same attendee lock used by the review writer, after resolving already-committed retries. QR recording delegates to that check. A ticket or CSV import never grants clearance. Holds/pending status block new admission but never checkout; changing readiness does not correct prior attendance.

The attendee screen supports a review reason and explicit organizer attestation when clearing. Other navigation is disabled while an uncertain review write is awaiting replay. Refresh failure clears review details; changed versions invalidate the draft attestation. Review retries currently remain in memory and do not survive a forced reload. Volunteers see only status and an instruction to ask the organizer. The overview counts unarrived attendees without clearance.

This does not collect an agreement, verify its signer, verify a contact or payment, or send a parent notification. Existing rollout history above describes earlier releases. This migration and UI were subsequently deployed; see the dated release acceptance below. Follow [the coordinated rollout checklist](pilot-readiness.md#admission-readiness-rollout); all existing unarrived attendees require explicit review after migration.

Local validation for admission readiness: Node 22 typecheck and production build pass; 16 unit/database tests and 30 desktop/mobile browser tests pass. Coverage includes upgrading existing attendance, default-pending enforcement, cross-organization/volunteer denial, private-note isolation, stale review versions, same-request replay, clearance withdrawal between lookup and confirmation, checkout under a hold, and compact mobile layout. These are embedded PostgreSQL and mocked browser results, not hosted multi-connection or physical-device acceptance.

## Attendance recovery and CSV export — deployed December 2

The recovery/export branch follows admission readiness. It adds operator/event-scoped tab session markers before attendance requests and an explicit recovery RPC. Recovery and both attendance writers acquire the same transaction request lock before the attendee lock. Recovery returns a committed result for the exact operator/attendee/action or inserts a cancellation; cancelled UUIDs cannot subsequently write attendance. Cancellation rows have no direct client read/write privileges. Recovery still requires valid original access and works without the original QR credential, including after that ticket was revoked.

The Activity CSV uses an organizer-only fresh snapshot, including no-shows and server attendance timestamps/operator labels. Review notes and credentials are excluded. Spreadsheet-formula escaping and quoted fields apply to all values.

This migration and UI were subsequently deployed; see release acceptance below. See [rollout and race rehearsal](pilot-readiness.md#recovery-and-export-rollout). Same-tab reload is covered; closing tabs, clearing storage, access revocation reconciliation, admission-review reload recovery and audited corrections remain limitations. No offline actions are queued.

Local verification: Node 22 typecheck and production build passed, with 19 unit/database tests and 38 desktop/mobile browser tests (57 total). Mobile export screenshot inspected. These results use embedded PostgreSQL and mocked browser traffic; the hosted acceptance below followed these local checks; no physical-device test was performed for this release.

## Release acceptance — December 2, 2026

PR #8 merged as `2cbc64306271f242b22c5538a3907e850d52bf86`; PR #9 was rebased onto it, passed fresh checks, and merged as `5fb2aedbb28e2f004cdcfa2af194782057df6dcc`. Exact merged application commit CI passed (run `46989429150`). Production deployment `dpl_BndbGc6ppABZYP36N7jQXpja3Ph7` is READY for that SHA and serves [the production alias](https://prom-build.vercel.app/organizer). Immutable hostname: `prom-build-4grxnwegh-blakejdanielson-gmailcoms-projects.vercel.app`.

Previous deployment recorded before release: `dpl_4bHC5npnghb53T1PLZF8t4Sb1Jhq`, SHA `adcc05921832770d40fe70bf46d53a7bc28e8687`. It predates the new controls and is not an independently safe schema rollback. Preserve admission enforcement and cancellation records/checks; pause scanners and restore a compatible UI if necessary.

Nightlight Supabase project: `ktjpisfzvqwhgcssqbwt`. Only rehearsal events existed and no active attendance calls were observed before migration. Applied the reviewed SQL files in order through MCP; the hosted service assigned migration versions `20261202224948_admission_readiness` and `20261202225003_recovery_export`. These correspond to repository files `20261202230000_admission_readiness.sql` and `20261203000000_recovery_export.sql`; do not replay them because timestamps differ. Future CLI migration tooling must reconcile this existing hosted/repository naming convention.

Evidence:
- Local/CI: 19 unit/database plus 38 browser tests, typecheck and production build passed.
- Production bundle: all 38 desktop/mobile Chromium journeys passed with API mocks, including interrupted-save reload, blocked storage, revoked access and CSV downloads. These do not by themselves exercise live Auth/database traffic.
- Live existing organizer session: held a fictional attendee, saw blocked check-in, cleared with attestation, confirmed arrival and departure, and reviewed both history records. No credentials were extracted from the browser.
- Real CSV downloaded and parsed: five fictional rows, two departed, one inside, two not arrived; no-show rows and UTC timestamps included. The browser download-event observer timed out, but the actual files and application completion state confirmed successful downloads.
- Hosted PostgreSQL: independent requests with an eight-second held transaction exercised save-first recovery and cancellation-first late-write rejection. Confirmed one saved log for the first UUID and no attendance for the cancelled UUID. Additional assertions covered clearance enforcement, checkout under hold, QR revocation after save, exact recovery result, revoked pass denial, anonymous/cross-organization export denial, cancellation table denial and private-note exclusion.
- No captured browser console errors; Vercel returned no error/fatal runtime logs for this deployment in the checked window. This static application has no comprehensive browser monitoring; empty server logs alone are not health proof.

The synthetic “Release rehearsal — fictional test” event and audit trail remain available for follow-up. Its temporary verifier pass and ticket were revoked. No real student records, parent messages or payments were involved.

Supabase advisors: cancellation-table RLS-without-policy is informational and intentional (all direct client privileges revoked; RPC-only access). Existing [leaked-password protection warning](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) remains; no plan/security setting was changed.

Limits: SQL role checks exercise hosted authorization, not fresh password sign-in or account recovery. The real UI used an existing session. Real network-loss UI recovery was simulated in the production browser suite; hosted settlement was tested separately through SQL. Physical iPhone/Android, venue lighting/connectivity and a realistic four-device/200-attendee rehearsal remain required. This release does not implement corrections, paper reconciliation, automated ticket delivery, guardian agreements, SMS, payments or retention.

## Ticket distribution — implementation pending release

The distribution branch adds an organizer-only missing-ticket batch RPC, a narrowly scoped public bearer-ticket RPC, mobile pages and a server-side email adapter. Email reservations/acceptance are service-only; organizer receipt reads remain protected by RLS. Existing hosted configuration has only public Supabase values, so email stays disabled until a sender and server secrets are configured. No hosted changes or real email sends were made for this feature. See [distribution setup and acceptance](ticket-distribution.md).


## Ticket distribution release — December 2, 2026

PR #11 merged as `c91a1172cf6beecbc4c8b5bb2b73110a6efb51a6`. Both PR verification runs passed after bounding QR pixel transfer in the browser test; merged-commit CI run `46996485345` also passed. Production deployment `dpl_HUHh6d1PqPi4ePQ1hVuj8MuXJDNt` is READY for that SHA; the production alias resolves to it. Immutable hostname: `prom-build-5lkuiseo5-blakejdanielson-gmailcoms-projects.vercel.app`. Previous production deployment: `dpl_BM9tJSi8kfA2D2Tg9eoW7RFPyBZz`, SHA `e09f8d818bb4ad14471171b2fe1307b0a8ba070d`.

Hosted migration `20261202233828_ticket_distribution` corresponds to repository `20261202230847_ticket_distribution.sql`. Do not replay it because of the timestamp difference. Email server secrets remain absent and the UI correctly shows email unavailable.

Evidence:
- CI: typecheck, build, 22 unit/database tests and 44 browser journeys passed.
- All 44 desktop/mobile Chromium journeys passed against the production bundle with synthetic API mocks. These verify UI behavior, not actual provider delivery.
- Separate hosted PostgreSQL assertions passed for batch preservation, minimal mobile response, anonymous batch/email denial, service-only email reservation/acknowledgment and idempotent replay, replacement and revocation. Fixtures and fictional provider receipts were rolled back; no email provider was contacted.
- Existing signed-in organizer UI generated three fictional tickets and skipped two departed attendees in the release rehearsal. Navigation stayed locked until acknowledgment. A private link opened the correct mobile card; organizer revocation then made that page unavailable. The other two issued fictional tickets remain in the rehearsal; their displayed credentials were discarded.
- No captured errors in the organizer or mobile-ticket browser logs; no Vercel error/fatal runtime logs in the checked release window.
- Security advisors reported only the previously recorded cancellation-table informational finding and leaked-password-protection warning.

No real recipient email, physical phone camera, printer, fresh sign-in or venue rehearsal was tested in this release. No domain was purchased or Resend account configured as part of these verification results. Preserve ticket/audit rows on rollback; the prior UI does not offer mobile distribution. Email can remain disabled independently of print/link delivery.

## Schoolstub platform and sender migration — December 2, 2026

Public marketing is hosted separately at `schoolstub.com`; this application uses `app.schoolstub.com`. PR #13 updates platform branding, download names and canonical ticket/volunteer links. Existing production aliases remain operational to avoid interrupting origin-bound sessions and pending attendance recovery. No schema change is needed.

Resend verified `schoolstub.com`; a sending-only domain-restricted key is stored in Vercel Production as a sensitive secret, alongside the existing server-only Supabase service-role key. Sender: `Schoolstub <tickets@schoolstub.com>`. Email link origin: `https://app.schoolstub.com`. The old Nightlight sender domain and key were removed with approval; its registered backup web domain remains. Receiving and click tracking are not enabled. The shared Resend Free account allowance includes other applications.

Before this replacement, production deployment `dpl_721H6ATxrb1vNPYAGJbjX7TaWJLx` at `c91a117` accepted one fictional test email through the old Nightlight sender after a credential correction and same-request retry. This proves provider acceptance, not inbox delivery. The subsequent documentation-only deployment `dpl_5VyRMAUaFo1J3RhKMaCt4GAMA5Fm` (`e04c8c05a337eeadf88d885525a11d4ecf3789b1`) activated the new Production settings. A fresh fictional attendee received a Schoolstub test ticket: the app recorded provider acceptance, Resend reported delivered, the visible email showed the Schoolstub sender and app-host fragment link, and that link resolved the correct fictional mobile card. This does not prove inbox placement or physical scanning. The test attendee remains pending admission with an active test ticket; no attendance was changed. Final branding deployment and acceptance are recorded below.

Supabase Auth Site URL is now `https://app.schoolstub.com/organizer`. No wildcard redirect allowlist was added. Existing signed-in sessions were used for hosted UI testing; fresh app-host login remains a separate check. The already-deployed standalone `public-site/` files are included in the platform branch so the connected public-site Vercel build also succeeds from main. Its production content and separate hosting are preserved.

### Schoolstub release acceptance

PR #13 merged as `1a4a92b2cb7821aae2c2060e452277c5ac08f37a` after all exact-head checks passed: GitHub runs `47000651893` and `47000659613`, plus both Vercel project builds. Platform deployment `dpl_FedEQxi6Fs8gAZ3BgnUcs1KeUJpP` is READY for this SHA and serves `app.schoolstub.com`, `nightlighttickets.com` and `prom-build.vercel.app`. Immutable hostname: `prom-build-ebhfixen9-blakejdanielson-gmailcoms-projects.vercel.app`. Public deployment `dpl_4bgSM2ftoWixL62DPGpEbA54smuM` is READY for the same SHA and serves the separate marketing apex and www redirect.

All 44 desktop/mobile Chromium journeys passed against app.schoolstub.com with synthetic API mocks. Separate real UI checks confirmed the Schoolstub-branded emailed ticket resolves its fictional attendee after release, the existing organizer session loads its events on the legacy host, and the marketing apex still serves the intended public site. Preview organizer and live ticket screenshots were inspected. No captured errors on those browser pages. No new schema migration or attendance change was made.

Rollback reference: `dpl_5VyRMAUaFo1J3RhKMaCt4GAMA5Fm` at `e04c8c05a337eeadf88d885525a11d4ecf3789b1` already uses the working Schoolstub sender. Earlier deployments captured a retired Nightlight key; do not restore them as an email rollback. Preserve active credentials, receipts and attendance recovery markers.

Fresh password sign-in on the app host, physical phone/scanner, printing, venue connectivity and a realistic 200-attendee/multi-device rehearsal remain pending. Resend delivery means the recipient mail server accepted the message, not verified inbox placement or reading. Guardian agreements, parent texts, payments, audited attendance corrections and retention remain separate work.


## Branded school pages release — December 2, 2026

PR #14 merged as bbd521ab988f944e8ef8aadfdc050e89866a3e00 after final-head b87d21d passed both GitHub runs and both Vercel builds. Exact merged CI run 47004353720 also passed. Production dpl_2v1xP73aFB5j3YQYXgnjpAbp2u9C is READY and serves app.schoolstub.com. Previous deployment: dpl_5DaKkugL1vfRmMpu2x7CafZJ9jQ4 at db08b44.

Hosted migration 20261203003024_public_sites corresponds to repository 20261204000000_public_sites.sql; do not replay it because timestamps differ. Hosted transactional assertions passed for publication, drafts, aliases, cross-organization write/context denial and anonymous direct-table denial. Fixtures were rolled back. Two separately provisioned fictional public rehearsal sites remain for repeatable UI verification; no real school affiliation is claimed.

The user explicitly approved wildcard routing after automatic review requested specific approval. *.schoolstub.com is verified on prom-build. The temporary exact preview-host override was removed after preview acceptance. HTTPS real-server responses for both rehearsal schools returned the correct isolated content and no-store headers; unknown hosts, school-host organizer routes and direct internal app routes returned 404. Marketing apex remained 200. The staff link opened the central app sign-in page with school/event context.

Local verification: 25 unit/database and 54 browser tests, typecheck and build passed. Production-bundle browser suite: 50 passed, four local-only cases skipped. These browser suites use synthetic API mocks. Actual hosted SQL and public HTTP checks are separate evidence. Fresh real password login, physical phones/printer and venue rehearsal remain pending; no email was sent in this release.

Nightlight website binding was disconnected at Blake's request; the backup registration remains. Existing credential formats and audit/recovery keys are preserved. The organizer's display name is now Schoolstub. Security advisors show intentional RLS/no-policy informational findings for RPC-only cancellation/path tables plus the previously recorded leaked-password warning.

Rollback: disable public sites/domains or wildcard routing and restore a compatible UI. Preserve identity/path ownership, attendance, cancellation and admission controls. Never replay older migrations or delete audit records as rollback.

## Audited corrections and paper reconciliation release — December 2, 2026

PR #16 merged as `d8a95a36849c9470a0fba4af95e96b4a47b5d6c0` after final-head `c6e07c9` passed GitHub runs `47006110779` and `47006115830` plus both Vercel builds. Production `dpl_9itZWU194TnQAVHqoMVEsc58zd3b` is READY for this SHA, with app.schoolstub.com and the approved school wildcard. Immutable host: `prom-build-412dl9y3n-blakejdanielson-gmailcoms-projects.vercel.app`.

Hosted migration `20261203004930_attendance_reconciliation` corresponds to repository `20261205000000_attendance_reconciliation.sql`; do not replay it because timestamps differ. Only fictional rehearsal events were present, with no active attendance transactions. The migration locks the original log while backfilling/installing the projection trigger. All 12 existing attendees retained the same complete state checksum before/after migration: `9b5f538c802b9b676df4e574ffa5c614`.

Separate hosted connections passed save-first recovery (backend PIDs 331360/331370), cancellation-first delayed-writer rejection with P0002 (331371/331390), and adjustment-first stale-scan rejection with 40001 (331393/331394). Each first transaction held its write for five seconds while the second request ran. Persistent fixtures are confined to Reconciliation rehearsal — fictional test; the existing organizer is explicitly designated lead only for that event. No other event receives lead authority automatically.

Additional hosted transactional assertions passed QR/effective-state agreement, correction preserving original scans, legitimate checkout after repairing a mistaken departure, duplicate paper reference rejection, current export counts, cross-organization/anonymous/nonlead denial, self-grant denial, immutable audit grants, and recovery after lead designation removal. These additional mutations were rolled back. No bearer credential or contact data is stored in the evidence.

Final local release suite: Node 22 typecheck/build, 27 unit/database tests and 60 desktop/mobile Chromium journeys passed. Mobile reconciliation screenshot inspected. Production-bundle browser suite: 56 passed, four local-only cases skipped. An initial hosted invocation omitted the public project URL and therefore skipped configured-workspace cases; it was rerun with the correct public URL and the results above are from that complete run. All browser API fixtures remain mocked; hosted SQL checks are independent evidence, not fresh password-Auth coverage.

Security advisors retain the existing leaked-password-protection warning and informational no-policy findings for deliberately RPC-only/admin-only tables, including the new projection, lead designation and cancellation tables. See [password protection remediation](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

Fresh real password sign-in, physical iPhone/Android, printing, venue connectivity, realistic multi-device load and organizer paper closeout remain pending. Lead assignment is currently administrator-managed. Parent permissions, verified contacts, messaging, payments and retention/restore operations remain separate work. No real student records or email sends were used in this release.

Rollback: prior deployment `dpl_2v1xP73aFB5j3YQYXgnjpAbp2u9C` is recorded for reference, but its scanner assumes scan-only revisions and is not a safe active-operations rollback after adjustments. Pause operations and restore a reconciliation-compatible UI/functions. Never delete original or adjustment history, remove cancellation checks, restore raw-log counting, or reinstate the old action uniqueness constraint after corrections.

## Phone rehearsal progress — December 2, 2026

Blake reported signing in on his phone and seeing the event list. The fictional reconciliation event showed 1 not arrived, 2 inside and 0 departed. Blake then reported successful backup-roster arrival entry for RECON-002. This is user-reported physical-phone evidence; the desktop browser remained signed out. Final totals, camera scanning, printing, corrections and closeout remain to be checked. Confusion between printed QR tickets and handwritten attendance prompted clearer backup-roster wording.

Blake subsequently confirmed the fictional checkout of RECON-002, with 2 inside, 1 departed and 0 not arrived. The correction attempt then exposed difficulty clearing the departure using the phone's native datetime picker. Explicit field-clearing controls are the follow-up fix; the correction itself has not yet been confirmed on the physical phone.

## Physical rehearsal checkpoint — December 2, 2026

Blake confirmed the mobile clear-departure fix, preserved original checkout/correction history, a phone-opened CSV with matching corrected values, camera QR checkout, duplicate-departure rejection, cancel-without-write, offline blocking and scanning after reconnect. The agent observed fresh Mac sign-in and the matching real attendee history/issued QR cards. A read-only database check confirmed the final checkpoint: RECON-001 Inside revision 1, RECON-002 Departed revision 4 (two adjustments/two original scans), RECON-003 Inside revision 1; RECON-004 has not been created. Phone model/OS/browser version still need recording. See [the resumable checklist](rehearsal-test-checklist.md) for evidence distinctions and every remaining acceptance category. No actual printing, new QR arrival, real volunteer-device run or venue/load rehearsal is claimed.

## Continuous camera follow-up — December 2, 2026

The scanner keeps one camera stream mounted through lookup, confirmation, cancellation and successful saving. QR decoding pauses until review/save settles, then resumes automatically for the next distinct ticket. A stationary code does not repeatedly open confirmation; removing it for three empty decode frames allows an intentional rescan. Every attendance change still requires explicit identity/direction confirmation. Camera shuts down when stopped, backgrounded, offline, without an authorized snapshot, recovery-blocked or leaving the scanner. No database migration or recovery-protocol change.

Local release verification: Node 22 typecheck/build, 27 unit/database tests and 64 desktop/mobile Chromium browser journeys passed. Actual synthetic QR pixels verify one media request across cancel/save/next-ticket, no reads during delayed saves, stationary-code suppression, mode changes and track shutdown on offline/background/session exit. These are mocked API/emulated camera results; physical Safari/Android and venue throughput remain unverified. Production baseline before this change: PR #19 merge `eead7854d33c72265b7013826ee8fc261d28a589`, READY deployment `dpl_5is3Dp1ugmrPC7stGrmEGV7Xh4Y3`. PR #21 merged as `e21be48cd7cf93ad7bf5debb9ae74a59cc4d8528`. Production deployment `dpl_G6b6jFRRbnWmLrbYgHzru7C4pZma` is READY for that exact commit and maps app.schoolstub.com; immutable hostname is `prom-build-69qs62ggr-blakejdanielson-gmailcoms-projects.vercel.app`. Final-head GitHub runs `47028443946` and `47028450018` passed. All 18 production-bundle QR/admission/recovery journeys passed with mocked APIs, without changing real attendance. An earlier CI run exposed unreliable one-shot canvas frame delivery in the new fixture; it now paints continuously like a camera, and 24 repeated QR tests passed before the final full CI runs. Physical-device continuous-camera acceptance remains P00 in the checklist.

## Attendee corrections, withdrawal and event management migrations — December 4, 2026

Applied through MCP to Nightlight project `ktjpisfzvqwhgcssqbwt` ahead of the UI, which is still unmerged on `claude/jolly-cannon-xu2erm`. Hosted versions: `20261204233856_attendee_corrections`, `20261204233934_attendee_withdrawal` and `20261204234019_event_management`, corresponding to repository files `20261206000000_attendee_corrections.sql`, `20261207000000_attendee_withdrawal.sql` and `20261208000000_event_management.sql`. Do not replay them; timestamps differ.

Before applying: 9 fictional rehearsal events and 35 attendees, last scan December 3, no active volunteer passes, two live public pages. The attendee state checksum (name, roster ID, attendance projection, admission status and active-ticket count) was `65b757c676b470524aa61fe2f844bedd` before and after, with no withdrawn attendees and no event version changes.

A rolled-back hosted transaction, run as an active organizer, confirmed: an unchanged event edit writes nothing; an edit saves version 1; a stale edit is refused (`40001`); a direct event update is refused (`42501`); withdrawal removes the attendee from the door snapshot and blocks a ticket (`P0003`) and restore succeeds; an unchanged attendee correction writes nothing; archiving blocks a new volunteer pass (`P0004`) while export still works, and restore succeeds; a live public page blocks archiving (`55000`); and a repeated create request returns the same event. Afterwards the event count, all three new history tables and the checksum were unchanged.

Security advisors show no new findings: the existing leaked-password-protection warning and the informational no-policy findings for the deliberately RPC-only tables.

The deployed UI predates these features and keeps working: it does not update events, its direct event insert remains allowed, and withdrawn attendees cannot exist until the new UI ships.

## Bulk admission clearance migration — December 4, 2026

Applied through MCP to the same project as `20261204235110_admission_batches`, corresponding to repository file `20261209000000_admission_batches.sql`. Do not replay it. Before applying there were 29 admission reviews, the last at 02:07 on December 4, and the attendee state checksum was `65b757c676b470524aa61fe2f844bedd`.

A rolled-back hosted transaction, run as an active organizer, confirmed: a batch clears people still needing review; a person whose review changed after the expected version is skipped as `changed`; a repeated request returns the stored result as `replayed` without a second review; and a single review loaded before the batch is refused as stale (`40001`). Afterwards there were still 29 reviews and no batches, and the checksum was unchanged. Security advisors show no new findings; `admission_batches` has an organizer select policy.

The migration only adds a table, a nullable `admission_reviews.batch_id` column and a function, so the deployed UI keeps working. The new UI needs the migration: without it the clearance card would report an unconfirmed save.

## Organizer accounts migrations — December 5, 2026

Applied through MCP to the same project as `20261205002933_organization_signup` and `20261205003114_organizer_invites`, corresponding to repository files `20261210000000_organization_signup.sql` and `20261211000000_organizer_invites.sql`. Do not replay them. Before applying: 3 organizations, 2 memberships (1 active), 2 Auth users (1 unconfirmed), no ticket email in the previous 24 hours, last scan December 3 and no active volunteer passes. The attendee state checksum was `65b757c676b470524aa61fe2f844bedd`.

The migration made the one active organizer a manager. A rolled-back hosted transaction, run as that organizer, confirmed: the team view lists them as manager; creating an organization saves, trims the name and replays a repeated request; an invitation lower-cases the address and a second one returns the open invitation; the last manager can neither leave nor lose the manager role (`55000`); an invitation email can be reserved while open and not after cancellation (`55000`); history records create, invite and cancel; the new organization can create an event; and the unconfirmed account cannot create an organization or see invitations, and cannot read another organization's team (`42501`). Afterwards the organization, membership, event and history counts and both the attendee and membership checksums were unchanged.

Security advisors add only informational no-policy findings for `organizer_invites` and `organizer_invite_emails`, which are reachable only through the functions, alongside the existing leaked-password-protection warning.

Hosted Auth still needs the dashboard settings listed in the current-state document (sign-up allowed, email confirmation on, custom SMTP, `/organizer` redirect URL) before reset, confirmation and self-service sign-up work for real users. The deployed UI predates these features and keeps working.

## Event lead and attendee email migrations — December 5, 2026

Applied to the hosted project in order as `20261205012504_event_leads` and `20261205012939_attendee_email` (MCP-applied versions differ from the repository file names; do not replay the files). Neither needed a scanner pause. The deployed UI predates both and keeps working: its `edit_attendee` calls match the new function's defaults, and it never reads `attendees.email`.

Before applying: 2 `event_leads` rows, both held by active organizers (so the stale-lead cleanup removed nothing); 1 active manager; 9 events (none archived); 35 attendees; 0 attendee changes; 27 active tickets; 17 attendance log rows; `edit_attendee` had the seven-argument signature the email migration drops.

A rolled-back check as the organization's manager on a real event then confirmed: the Event leads view lists the organizers and manager status; assigning a lead saves, repeating it is `unchanged`, removing it saves, and both changes appear in history; `event_lead_changes` is not readable directly; an email edit normalizes `' Fictional.Parent@Example.TEST '` to `fictional.parent@example.test`; an older client's call without email arguments keeps the saved email; an invalid address is refused with 22023; and `anon` can neither run `set_event_lead` or `edit_attendee` nor select `attendees.email`. The check ended with `HOSTED_LEAD_EMAIL_CHECKS_PASSED` and rolled back.

Afterward every count and the membership and attendee checksums matched the before state, no attendee has an email, `event_lead_changes` is empty, and only the nine-argument `edit_attendee` exists. Security advisors show only the informational no-policy findings (now including `event_lead_changes`, reachable only through the functions) and the existing Auth warning that leaked-password protection is off. No browser, real email or physical-device test was run against hosted.

## Event lead assignment migration

`20261212000000_event_leads.sql` (hosted `20261205012504_event_leads`, applied December 5, 2026) adds `event_lead_changes`, `event_leads`/`set_event_lead`, a `refuse_archived` trigger on `event_leads` and a trigger that ends lead rows when a membership is deactivated, and deletes lead rows whose holder is no longer an active organizer (recording each in history). Before applying, record the current `event_leads` rows and active memberships; afterward, confirm the leads shown on the Team tab match. Expect an informational no-policy advisor finding for `event_lead_changes`, which is reachable only through the functions.

## CSV column mapping and attendee email — December 5, 2026

UI deployed December 6, 2026 (see below). Migration `20261213000000_attendee_email.sql` is applied to the hosted database as `20261205012939_attendee_email` (December 5, 2026).

**Reading files** (`lib/live/roster-import.ts`): UTF-8 with or without BOM, UTF-16 ("Unicode text") and older Windows-1252 exports are decoded; Excel/Numbers workbooks are refused with advice to save as CSV. The separator (comma, semicolon or tab) is taken from the header line. CRLF, quoted separators, escaped quotes, quoted line breaks, blank rows, leading blank lines and empty trailing columns are handled; values are trimmed. Limits: 2 MB file, 500,000 characters (raised from 100,000 because school exports carry many extra columns), 100 columns and 1–200 attendee rows. Row numbers in messages are spreadsheet row numbers (header is row 1; blank rows count). Broken quoting stops the read with its row number. Every other problem (blank or over-long ID or name, a roster ID repeated in the file, an email that is not exactly one address, a row with more values than headers) is collected and listed with its row number, and import stays disabled until the file is fixed. Unmapped columns stay in the browser and are never sent. Values are plain text: spreadsheet formula prefixes (`=`, `+`, `-`, `@`) and markup are stored as typed, React renders them as text, and the closeout and paper-roster CSVs escape them again.

**Preview**: each row is New, Already saved (skipped), Withdrawn (restore first) or Different saved name (fix first), plus the event-limit check. Saved attendees are never changed by an import; a different email in the file is reported ("saved email kept") and can be changed on the attendee page. Confirmation re-reads the roster and re-plans before inserting in one statement; after a lost response, previewing again shows the rows as already saved, so nobody is added twice.

**Attendee email**: optional, organizer-only `attendees.email`, stored trimmed, lower-case and as one ASCII address (checked by the database). Set by import, the Add attendee form or the attendee details card. Changes go through `edit_attendee`, which gains `p_email` and `p_set_email` (default false, so an older client never clears it), records `previous_email` and `email` in `attendee_changes`, compares the email on replay, and keeps expected-version, locking and archived-event refusal unchanged. Ticket email prefills the recipient from it, says it is unverified, and still needs the confirmation tick. Door snapshots, ticket lookups, attendance writes, the mobile ticket page, ticket batches, the closeout export and problem reports do not include it.

Rollout: apply the migration before deploying the UI. The new import reads `attendees.email` and fails with "Could not check the saved roster. Nothing was imported." against an unmigrated database, and the attendee details card shows "Edit history unavailable". The old UI keeps working against the migrated database: its `edit_attendee` calls match the new function's defaults. No scanner pause is needed.

## December 6, 2026 release — PR #24

PR #24 merged `claude/jolly-cannon-xu2erm` (head `96acde8`) into main as `dfedd5885285ac106623528dc0406e9febe3320b` after exact-head GitHub Actions `verify` (run `47590131080`) and both Vercel project builds passed. It ships every change since #22: connection-drop resilience and redacted problem reporting, attendee corrections and withdrawal, event editing and archiving, bulk admission clearance, organizer accounts and invitations, event lead assignment, and roster column mapping with organizer-only attendee email. All of their migrations were applied to the hosted project beforehand (sections above); the release itself ran no migration.

Production deployment `dpl_BsEowy5Qysw7WZ1CcKgsrRxvNHjL` is READY for that SHA and serves app.schoolstub.com, the approved `*.schoolstub.com` wildcard and prom-build.vercel.app. Immutable hostname: `prom-build-ld5d9gffd-blakejdanielson-gmailcoms-projects.vercel.app`. Previous production (rollback reference): `dpl_5TrVzTfbmMo6KtvPCdNeFQF4DKFd` at `30fe434`. The hosted schema remains compatible with that UI, so an instant rollback is safe; do not reverse the migrations.

Hosted regression: the full browser suite ran with `BASE_URL=https://app.schoolstub.com` against the production bundle with mocked database, auth and email traffic, so no real records changed. 103 passed and 4 skipped (the branded-site tests that need the local fictional host fixture). One desktop camera journey (`qr.spec.ts`, "one camera session pauses…") failed once at its final step under parallel load: the screen still showed a scan result after "End this device session" was clicked. Re-run alone it passed twice on desktop and mobile. Treat it as a test-timing weakness to harden, not a confirmed product fault, but recheck session ending during a scan lookup in the next physical rehearsal.

Runtime logs after the run contained only `schoolstub_problem` lines produced by the suite's deliberate failures, all for the fictional test event, tagged release `dfedd58` and free of personal data; this confirms production problem reporting. No server errors were logged. Not performed: fresh sign-up or password reset against hosted Auth (dashboard settings still pending), real invitation or ticket email, and physical-device scanning.

## Ticket delivery pipeline — December 6, 2026

Migration `20261214000000_ticket_delivery.sql` was applied to the hosted project on December 6, 2026 as `20261206013959_ticket_delivery` (MCP-applied version; do not replay the file). `TICKET_CREDENTIAL_SECRET` has **not** yet been added to Vercel; the owner adds it before the matching UI is deployed. The deployed UI keeps working against the migrated database: it uses the unchanged `issue_ticket`, `issue_ticket_batch` and `prepare/accept_ticket_email` functions.

Before applying: 32 tickets (27 active), 2 ticket email receipts, 35 attendees, 17 attendance log rows, 1 active organizer; every function the migration depends on (`organizer`, `attendance_state`, `refuse_archived`, `refuse_withdrawn`, `limit_organization_email`, `issue_ticket`) present; `service_role` has usage on `nightlight_private`.

A rolled-back check then confirmed: browsers (`authenticated`) cannot run `queue_ticket_deliveries` or `issue_recoverable_ticket`, `anon` cannot read the overview, organizers can, and `service_role` can run the delivery functions; the overview lists attendees and marks an existing ticket as not recoverable; the reserved `checkout` source is refused (0A000); a bulk queue as the manager issues a recoverable ticket (key version 1) for an attendee without one and skips an attendee with an older ticket as `legacy_ticket`; begin returns the stored hash, finish records acceptance, a second begin returns `accepted` instead of re-sending, re-queueing with the same key returns `existing`, and an unknown actor is refused (42501). Fictional recipient only; nothing was sent. The check ended with `HOSTED_TICKET_DELIVERY_CHECKS_PASSED` and rolled back.

Afterward the ticket checksum and every count matched the before state, no ticket is recoverable yet, `ticket_deliveries` is empty, and the older functions remain. Security advisors show only the existing informational no-policy findings and the leaked-password-protection warning (`ticket_deliveries` has an organizer select policy).

**Schema:** `tickets.key_version` (null for every existing ticket = not recoverable; selectable by organizers); `ticket_deliveries` (organizer-readable columns only: id, event, attendee, ticket, source, recipient, status, attempts, last attempt, last error, created and accepted times; idempotency key, sender, origin and message facts are server-only); service-only `issue_recoverable_ticket`, `issue_recoverable_ticket_batch`, `queue_ticket_deliveries`, `begin_ticket_delivery`, `finish_ticket_delivery`; organizer `ticket_delivery_overview` and `cancel_ticket_delivery`. Archived and withdrawn backstop triggers and the organization email limit (now counting `ticket_emails` plus `ticket_deliveries`) apply to deliveries. Existing functions, including `issue_ticket`, `issue_ticket_batch`, `prepare_ticket_email` and `accept_ticket_email`, are unchanged, so the deployed UI keeps working against the migrated database. No scanner pause is needed.

**Environment variables (server-only, Production):**

- `TICKET_CREDENTIAL_SECRET`: at least 32 random characters (for example `openssl rand -hex 32`). Required for issuing any new ticket and for ticket email. Mark it sensitive; never put it in the repository, chat or Preview/CI. Losing it makes recoverable tickets non-recoverable (they still scan), so keep a secure copy.
- `TICKET_CREDENTIAL_KEY_VERSION`: optional, defaults to 1. To rotate, set a new secret with the next version and keep the old one as `TICKET_CREDENTIAL_SECRET_V<old version>`. Never change the secret without changing the version: the server detects the mismatch and refuses to email those tickets.
- Existing `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `TICKET_EMAIL_FROM` and `TICKET_APP_ORIGIN` are still required for email; issuing needs the service-role key and the credential secret.

**Rollout:** (1) check the hosted migration history and apply the migration once; (2) add `TICKET_CREDENTIAL_SECRET` to Production; (3) deploy the UI. Against an unmigrated database, issuing returns "Ticket not confirmed" and email history is unavailable; without the secret, issuing and email show their setup states while existing tickets, printing of already-shown tickets and the door keep working. After deploying, issue a fictional ticket, scan it, email it to an authorized test recipient, re-send it and confirm the same link arrives; then run a small bulk send to fictional attendees.

**Rollback:** redeploying the previous UI works against the migrated database (it uses the old functions, which issue older-style tickets). Keep delivery records; remove email configuration to stop sending.

## Auth email links on the app domain — December 6, 2026

In the Cedar Ridge rehearsal on December 5 (results on branch `claude/friendly-bell-yvvebo`, `docs/rehearsals/cedar-ridge-mock-prom/results.csv`, row 0.4), the password-reset email to a Gmail address landed in Spam while the sign-up confirmation reached the Inbox. Its link went through `https://<project-ref>.supabase.co/auth/v1/verify?…` before redirecting to `https://app.schoolstub.com/organizer`. When the sender domain and the link domain differ, spam filters often count it against the email, and it also looks suspicious to families and organizers.

**App change:** `/organizer` now accepts Supabase's one-time token hash directly: `#token_hash=…&type=recovery|signup|email|invite` (the `?` query-string form also works). Before anything else is shown, the page removes the token from the address bar and history and calls `supabase.auth.verifyOtp({ token_hash, type })` once. It shows "Checking your email link…" meanwhile, and a ref guard stops React Strict Mode from sending the request twice. On success, `recovery` opens "Choose a new password", `invite` opens "Welcome to Schoolstub" and confirmations open the workspace with "Email confirmed. You are signed in." An expired or used link (`otp_expired`) shows the existing plain message with the reset form. If the organizer was already signed in, they get a note instead and stay signed in. A link that could not be checked because of a connection or Auth outage asks them to open it again. Malformed tokens and unknown types are refused without contacting Auth. The token is never stored, put in a problem report or logged: the report for a failed check names only `auth.verify`, and the fragment never reaches the server. The older Supabase-hosted links (implicit-flow fragments with `access_token` or `error_code`) still work, so emails already sent keep working. No migration, environment variable or route change.

**Templates:** `supabase/templates/` holds Confirm signup (`type=email`), Reset password (`type=recovery`) and Invite user (`type=invite`), with plain Schoolstub wording and links of the form `{{ .SiteURL }}#token_hash={{ .TokenHash }}&type=…`. They must be pasted into the hosted dashboard by hand (Authentication → Emails → Templates); this change did not alter any hosted setting. The hosted Site URL is already `https://app.schoolstub.com/organizer`, so the templates do not add `/organizer`. Deploy the app first, then paste the templates. Install steps, subjects and the post-install check are in [`supabase/templates/README.md`](../supabase/templates/README.md).

**Still to verify after installing:** inbox placement has not been re-tested. Send a real reset to a Gmail address you control and confirm that it reaches the Inbox and that every link points to `app.schoolstub.com`. Repeat with a sign-up confirmation. Once Auth and ticket email deliver reliably, consider tightening the `schoolstub.com` DMARC policy from `p=none` to `p=quarantine` (then `p=reject`) after checking the aggregate reports. Every legitimate sender (Resend for `auth@` and `tickets@`, plus any mailbox provider) must pass SPF or DKIM in alignment first, or their mail will be quarantined.

Not changed: the rehearsal finding that opening a reset link in a browser shared with another organizer switches that browser's Schoolstub tabs to the new account. Supabase keeps one session per browser. Organizers should use their own browser or profile.

Local verification on Node 22: formatting, lint (0 errors), typecheck, all 66 unit/database tests (new: link parsing, address cleaning, failure messages and the template links), the production build and all 126 desktop/mobile Chromium journeys. New desktop and mobile journeys in `tests/browser/email-link.spec.ts` cover a successful reset (verified once, token never in a request address, password saved), reuse while signed in, a sign-up confirmation in query-string form, an expired link, a link reused in a second browser, a connection failure and a malformed link. A one-off `next dev` (Strict Mode) check sent exactly one verify request. Auth responses are synthetic; no real email was sent and no hosted setting was changed.

## Parent texting local development — December 3, 2026

The `codex/parent-texting` candidate started from `origin/main` `e21be48cd7cf93ad7bf5debb9ae74a59cc4d8528`, including reconciliation and continuous camera. On December 8 it was merged onto main `307d88f` and its seven migrations were renumbered `20261215000000` to `20261215060000` so they apply after `20261214000000_ticket_delivery`. They have only been exercised locally. No production migration IDs, deployments, SMS credentials or sender services were changed. Existing release evidence above is historical and does not establish messaging capability. See [candidate evidence](parent-texting-progress.md); apply nothing hosted until separate review and authorization.

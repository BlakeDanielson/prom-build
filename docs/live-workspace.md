# Organizer workspace: first live-platform slice

The user authorized beginning implementation on November 29, 2026, superseding the earlier wait-for-commitments development gate. Pilot approval and operational acceptance remain separate from permission to build.

## Implemented

`/organizer` is separate from the synthetic demo at `/`. It uses Supabase Auth password sign-in for pre-provisioned accounts, organization membership, saved events and attendee records. There is no service-role key in the app. Every database operation runs with the signed-in user's token and is checked by row-level security. Memberships can only be provisioned by an administrator, and revocation is checked on each database request. The first slice supports organizer roles only; volunteers must not be provisioned as organizers.

Event capacity is 1–200. A database trigger locks the event before admitting another roster row. Duplicate organizer roster IDs are rejected per event. Roster creation records neither consent nor admission eligibility. Attendee editing/deletion and membership management are not exposed to clients. Event name is the only update-granted event column; ownership and capacity cannot be reassigned by a client.

## Connection and account setup

1. Create a dedicated Nightlight Supabase project after accepting its cost quote. Do not use another application's database.
2. Apply `supabase/migrations/20261130035635_organizer_workspace.sql` and run Supabase security advisors.
3. Configure the two public environment variables documented in `.env.example` in Vercel, then rebuild. With credentials missing, the workspace fails closed to a setup message.
4. Disable public signup in Auth. Provision the first organizer through Supabase's supported invitation/password setup flow. The account holder sets their own password. Do not put a password in SQL, source control or chat.
5. As an administrator, create an organization and add the invited user's UUID to `memberships` with role `organizer`. Never authorize using user-editable metadata. Accounts without active membership have no event access.
6. Verify the hosted Auth and REST flows with two synthetic organizations, including revocation. Finish a desktop/mobile save → reload → sign out → sign in exercise before entering real records.

## Verification and limits

`npm test` runs the migration in embedded PostgreSQL (PGlite), with Supabase's auth UID function represented by a test fixture. It checks cross-organization reads/writes, membership self-escalation, ownership reassignment, revocation, anonymous access, capacity and duplicate IDs. This proves database-policy behavior locally, not hosted Auth integration or multi-connection concurrency. Hosted verification and a simultaneous-insert capacity test also passed; see rollout evidence below.

The browser suite covers the existing demo and the unconfigured organizer route on desktop/mobile. A build without hosted credentials cannot prove sign-in or durable hosted storage.

Not implemented: event-scoped volunteers, agreements, contact verification, QR ticket issuance/revocation, transactional scans/audit/outbox, SMS, closeout exports or retention jobs. Do not run a real event on this slice. The public demo continues to simulate those flows.

Next slice: event-scoped volunteer authorization, followed by agreements and transactional attendance. SMS follows consent and outbox verification.

## Hosted rollout — November 30, 2026

Nightlight now has its own free Supabase project and production `/organizer` deployment. Public signup is disabled; the Auth site URL points to the production organizer route. Public connection credentials are configured in Vercel. The first organizer invitation has been issued and its organization membership provisioned.

Hosted PostgreSQL checks passed for organization isolation, denied anonymous access, membership revocation and capacity. Four concurrent insert requests into a one-person synthetic event produced one accepted row and three capacity rejections. Supabase security advisors returned no findings. The synthetic concurrency membership is deactivated; its fixture records remain isolated pending cleanup (the deletion confirmation expired).

The final release commit passes CI on Node 22. The deployed sign-in page was checked in Chrome. The account holder accepted their invitation and set a password. A signed-in browser test created a fictional event and attendee, reloaded successfully, and rejected a duplicate roster ID without changing the roster. A fresh password sign-in after sign-out remains untested. Database policy tests are not a substitute for this Auth/UI test. Real attendee entry and event-night operations remain gated by the unfinished features above.

## Roster import

Organizers can paste a spreadsheet CSV with exactly `external_id,name` headers (either order), review every record, then explicitly confirm the import. Limits are 200 records and 100,000 characters. Quoted fields, escaped quotes, CRLF and a UTF-8 BOM are supported. Blank required fields, malformed CSV and repeated IDs within a file are rejected. Matching existing records are skipped; a different name for an existing ID blocks the import.

Confirmation refetches the saved roster before checking capacity and duplicates. New rows are inserted in one transaction; the database capacity lock and unique constraint protect against concurrent writers. A failed batch rolls back completely. After a connection interruption, previewing again reconciles already-saved rows without overwriting them. No schema change or additional paid service is required.

Unit tests cover CSV parsing and reconciliation. Embedded PostgreSQL verifies rollback of an oversized multi-row import. Auth refreshes preserve the selected event; loading states distinguish pending data from an empty workspace.

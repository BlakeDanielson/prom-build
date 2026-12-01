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

`npm test` runs the migration in embedded PostgreSQL (PGlite), with Supabase's auth UID function represented by a test fixture. It checks cross-organization reads/writes, membership self-escalation, ownership reassignment, revocation, anonymous access, capacity and duplicate IDs. This proves database-policy behavior locally, not hosted Auth integration or multi-connection concurrency. The migration still needs hosted verification and a simultaneous-insert capacity test in real Postgres.

The browser suite covers the existing demo and the unconfigured organizer route on desktop/mobile. A build without hosted credentials cannot prove sign-in or durable hosted storage.

Not implemented: CSV import preview, event-scoped volunteers, agreements, contact verification, QR ticket issuance/revocation, transactional scans/audit/outbox, SMS, closeout exports or retention jobs. Do not run a real event on this slice. The public demo continues to simulate those flows.

Next slice: provision hosted infrastructure and verify persistence/access, then CSV preview and volunteer authorization, followed by agreements and transactional attendance. SMS follows consent and outbox verification.

## Hosted rollout — November 30, 2026

Nightlight now has its own free Supabase project and production `/organizer` deployment. Public signup is disabled; the Auth site URL points to the production organizer route. Public connection credentials are configured in Vercel. The first organizer invitation has been issued and its organization membership provisioned.

Hosted PostgreSQL checks passed for organization isolation, denied anonymous access, membership revocation and capacity. Four concurrent insert requests into a one-person synthetic event produced one accepted row and three capacity rejections. Supabase security advisors returned no findings. The synthetic concurrency membership is deactivated; its fixture records remain isolated pending cleanup (the deletion confirmation expired).

The final release commit passes CI on Node 22. The deployed sign-in page was checked in Chrome. Still pending: the account holder accepts their invitation and sets their own password, then a signed-in browser save/reload/sign-out/sign-in verification. Database policy tests are not a substitute for this Auth/UI test. Real attendee entry and event-night operations remain gated by the unfinished features above.

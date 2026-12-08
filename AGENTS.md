# Schoolstub contributor guide

## Start here

Read `docs/current-state.md` for implemented features, known limits and next work; `docs/pilot-readiness.md` for pilot scope and acceptance; `docs/decisions.md` for durable product decisions; and `docs/development.md` for local setup. Consult `docs/live-workspace.md` before changing hosted behavior and `docs/testing-and-release.md` before release. Keep these documents current when behavior or verification evidence changes.

Schoolstub serves after-prom organizers, door volunteers and families. The public repository is BlakeDanielson/prom-build. The synthetic demo and the hosted organizer application are separate experiences; do not infer live capabilities from demo screens.

## Code map

- `public-site/`: standalone Astro marketing site at schoolstub.com, separate Vercel deployment root with its own `package.json`. See `public-site/README.md` and `docs/public-site-plan.md`. The platform uses app.schoolstub.com.

- `app/page.tsx`, `lib/demo.ts`: synthetic family/organizer demo at `/`.
- `app/organizer/`: authenticated event workspace, attendee tickets/history, shared scanner.
- `app/door/page.tsx`: event-scoped volunteer entry.
- `lib/live/`: Supabase browser client, validation, roster import, bulk-email planning and ticket helpers.
- `lib/server/`: server-only code: ticket credential derivation, issuance and the ticket delivery pipeline (`/api/tickets/issue`, `/api/tickets/email`), invitation email and problem logging.
- `supabase/migrations/`: ordered schema, RLS and transactional attendance functions.
- `tests/*.test.ts`: unit and embedded PostgreSQL policy/transaction tests.
- `tests/browser/`: Playwright desktop and mobile Chromium journeys.

## Development and verification

Use Node 22 and the npm lockfile. `bash scripts/development.sh setup` installs dependencies and Chromium; `dev` starts the app; `check` runs formatting, lint, typecheck and unit/database tests; `verify` additionally builds and runs browser tests with CI's synthetic Supabase configuration. Run setup in a fresh checkout/worktree. Use separate worktrees for simultaneous coding and `codex/` feature branches.

Run checks appropriate to the change. Behavior changes need focused regression coverage and the release suite before shipping. Documentation-only edits need consistency/link checks; do not claim a hosted or physical-device test was run unless it actually was. Preserve the generated Next.js guidance below and consult bundled version-specific docs before Next.js code changes.

## Behavioral boundaries

- Preserve organization isolation and event-scoped, expiring/revocable volunteer access. Never expose service-role credentials in clients.
- Live events currently support 1–200 attendees. An 800-attendee pilot is a future target, not supported capacity.
- Attendance is not-arrived → inside → departed; checkout is final. A scan opens explicit confirmation and never silently changes direction.
- Preserve transactional authorization, expected versions, stable request UUIDs on uncertain retries, ticket revalidation and append-only attendance history.
- Offline attendance is blocked, not queued. Do not display success before a confirmed database write or discard an unresolved save to permit another action.
- Persist minimal operator/event-scoped attendance recovery identifiers before sending writes; block on unavailable storage. After reload, confirm the saved result or atomically cancel the absent request before new attendance. Never persist QR credentials for recovery or remove cancellation checks during rollback. CSV exports remain organizer-only.
- Ticket credentials keep the `nightlight:v1:` format. New tickets are issued only by the server, which derives the credential as HMAC-SHA256(server-only `TICKET_CREDENTIAL_SECRET`, ticket id + key version) and can re-derive it for retries, re-sends and resumed sends. The database stores only the sha256 hash and the key version, never a new raw credential or the secret; the secret never reaches the client or logs and has no default (missing → setup state). Tickets with no key version (issued before December 2026) keep working, cannot be re-derived and must be replaced explicitly to be emailed. Volunteer pass tokens are still returned once and stored as hashes. Replacing a ticket revokes the old credential. Issuance proves neither payment nor agreement completion.
- Admission readiness is an organizer-recorded review of external requirements, not a signature or payment. Every new check-in must require clearance at the database; checkout and replay of already committed attendance remain possible after a hold. Volunteer responses must never expose review notes. Coordinate migration/UI rollout; unreviewed existing attendees default pending. Bulk clearance must skip, never override, holds, withdrawn attendees and reviews changed since the organizer loaded them.
- Attendees are withdrawn, never deleted. Withdrawal is refused after check-in, revokes tickets and frees capacity; the database must keep refusing check-ins, adjustments and tickets for withdrawn attendees.
- Events are archived, never deleted. Archived events must stay read-only at the database while records, export, ticket revocation and request cancellation remain available; event changes go through the audited functions.
- Ticket batches must never replace active tickets implicitly. Mobile bearer pages expose only ticket-card fields; never roster, contacts, review notes or attendance history. Ticket email goes through the one server delivery pipeline (`lib/server/ticket-delivery.ts`): it must validate organizer access and the current ticket under the attendee lock, record the delivery before calling the provider, use the delivery ID as the provider idempotency key, bind retries to one immutable recipient/request/message, never start a second delivery while one may still be sent, treat provider rate limits as paused rather than failed, and distinguish provider acceptance from inbox delivery. Delivery records are organizer-only and never appear in door, scanner, mobile-ticket or problem-report data. Keep service/provider/credential secrets server-only. Payments and checkout are not implemented; the `checkout` source is refused by the database until it is.
- Organizer invitations are bound to a confirmed email address and carry no secret; keep Supabase Auth email confirmation on. An organization must always keep an active manager; memberships are deactivated, never deleted, and team changes go through the audited functions. Invitation email runs with the manager's own sign-in, never the service-role key.
- Event leads alone make attendance corrections and backup-roster entries. Only managers assign or remove them, through the audited functions; only active organizers of the event's organization can be leads; ending a membership removes its lead rights and re-joining restores none. Archived events take no new leads.
- Attendee email is an optional organizer-entered contact, not a verified guardian contact or messaging consent. Keep it organizer-only: never in door, scanner, mobile-ticket, batch or attendance responses, problem reports, logs or the closeout CSV. Change it only through audited `edit_attendee`; imports set it for new attendees and must never change saved attendees. Ticket email may prefill it but must still require explicit recipient confirmation.
- Roster import must show the column mapping for confirmation (except the legacy `external_id,name` format), keep size/row limits, treat every value as inert text and block on any row problem.
- Live agreements and payments are not implemented. Parent texting (guardian contacts, Verify and arrival/departure SMS) is in the code but switched off: it needs its server-only configuration, `SMS_VERIFICATION_ENABLED`/`SMS_DISPATCH_ENABLED`, an enabled sender scope and an event set to live by an administrator. Missing configuration must keep failing closed, and attendance must never wait on or roll back for texting. See `docs/parent-texting-progress.md` before changing it. Keep unavailable features out of working controls.
- Use fictional data for development and test artifacts. This repository is public: no private prospect lists, student records, passwords, bearer tokens or `.env.local` files.
- Missing hosted configuration must show the setup state, never fall back to synthetic storage.

## Scope and completion

Development was authorized on November 29, 2026; the earlier pilot-sales gate does not block implementation. Real-event readiness remains separate. Finish authorized work without repetitive permission prompts. Report changed behavior, checks actually run, and material limitations. Do not treat local changes as merged or deployed; verify exact commit and deployment when release is part of the task.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

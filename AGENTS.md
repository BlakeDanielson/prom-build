# Schoolstub contributor guide

## Start here

Read `docs/current-state.md` for implemented features, known limits and next work; `docs/pilot-readiness.md` for pilot scope and acceptance; `docs/decisions.md` for durable product decisions; and `docs/development.md` for local setup. Consult `docs/live-workspace.md` before changing hosted behavior and `docs/testing-and-release.md` before release. Keep these documents current when behavior or verification evidence changes.

Schoolstub serves after-prom organizers, door volunteers and families. The public repository is BlakeDanielson/prom-build. The synthetic demo and the hosted organizer application are separate experiences; do not infer live capabilities from demo screens.

## Code map

- `public-site/`: standalone marketing site at schoolstub.com, separate Vercel deployment root. The platform uses app.schoolstub.com.

- `app/page.tsx`, `lib/demo.ts`: synthetic family/organizer demo at `/`.
- `app/organizer/`: authenticated event workspace, attendee tickets/history, shared scanner.
- `app/door/page.tsx`: event-scoped volunteer entry.
- `lib/live/`: Supabase browser client, validation, roster import and ticket helpers.
- `supabase/migrations/`: ordered schema, RLS and transactional attendance functions.
- `tests/*.test.ts`: unit and embedded PostgreSQL policy/transaction tests.
- `tests/browser/`: Playwright desktop and mobile Chromium journeys.

## Development and verification

Use Node 22 and the npm lockfile. `bash scripts/development.sh setup` installs dependencies and Chromium; `dev` starts the app; `check` runs typecheck and unit/database tests; `verify` additionally builds and runs browser tests with CI's synthetic Supabase configuration. Run setup in a fresh checkout/worktree. Use separate worktrees for simultaneous coding and `codex/` feature branches.

Run checks appropriate to the change. Behavior changes need focused regression coverage and the release suite before shipping. Documentation-only edits need consistency/link checks; do not claim a hosted or physical-device test was run unless it actually was. Preserve the generated Next.js guidance below and consult bundled version-specific docs before Next.js code changes.

## Behavioral boundaries

- Preserve organization isolation and event-scoped, expiring/revocable volunteer access. Never expose service-role credentials in clients.
- Live events currently support 1–200 attendees. An 800-attendee pilot is a future target, not supported capacity.
- Attendance is not-arrived → inside → departed; checkout is final. A scan opens explicit confirmation and never silently changes direction.
- Preserve transactional authorization, expected versions, stable request UUIDs on uncertain retries, ticket revalidation and append-only attendance history.
- Offline attendance is blocked, not queued. Do not display success before a confirmed database write or discard an unresolved save to permit another action.
- Persist minimal operator/event-scoped attendance recovery identifiers before sending writes; block on unavailable storage. After reload, confirm the saved result or atomically cancel the absent request before new attendance. Never persist QR credentials for recovery or remove cancellation checks during rollback. CSV exports remain organizer-only.
- Raw QR/pass credentials are returned once and stored as hashes. Replacing a ticket revokes the old credential. Issuance proves neither payment nor agreement completion.
- Admission readiness is an organizer-recorded review of external requirements, not a signature or payment. Every new check-in must require clearance at the database; checkout and replay of already committed attendance remain possible after a hold. Volunteer responses must never expose review notes. Coordinate migration/UI rollout; unreviewed existing attendees default pending.
- Ticket batches must never replace active tickets implicitly. Mobile bearer pages expose only ticket-card fields; never roster, contacts, review notes or attendance history. Email sending must validate organizer access/current ticket, bind retries to one immutable recipient/request, and distinguish provider acceptance from delivery. Keep service/provider secrets server-only.
- Live agreements, verified guardian contacts, SMS and payments are not implemented. Keep unavailable features out of working controls.
- Use fictional data for development and test artifacts. This repository is public: no private prospect lists, student records, passwords, bearer tokens or `.env.local` files.
- Missing hosted configuration must show the setup state, never fall back to synthetic storage.

## Scope and completion

Development was authorized on November 29, 2026; the earlier pilot-sales gate does not block implementation. Real-event readiness remains separate. Finish authorized work without repetitive permission prompts. Report changed behavior, checks actually run, and material limitations. Do not treat local changes as merged or deployed; verify exact commit and deployment when release is part of the task.


## Backup completion rule

GitHub is the durable backup for project work. Read `docs/backup-and-restore.md`. At the end of a work session, save decisions, plans and verification evidence to files; commit and push safe work to a `codex/` branch even when unfinished, labeling its status. Verify the remote commit SHA before reporting it backed up. Backing up does not authorize merging, deploying, sending messages or activating saved automations. Preserve other working copies; never force-push to make a backup.

Private business material, project conversation exports and unpublished research belong only in the private Schoolstub work archive identified in the backup guide. Never copy credentials, bearer QR/ticket files, environment files or real student records into either repository. If something cannot be backed up, record the exact gap and report it. Chat-only plans are not a durable backup: record their decisions and outputs before finishing.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

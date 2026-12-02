# Current state

## Schoolstub public website — local branch

`public-site/` is a standalone static marketing website for the newly selected Schoolstub brand, with a Denver pilot invitation, founder story and FAQs. It is a separate deployment root and does not replace `/` or organizer routes. Parent notifications, emergency contact options and permission forms are labeled as development work. Contact links open email to Blake. No domain purchase or website deployment is recorded; see [site setup](../public-site/README.md).

Updated December 2, 2026. Application release: `5fb2aedbb28e2f004cdcfa2af194782057df6dcc` (PRs #8 and #9). This page describes implementation; deployment and device evidence are labeled separately.

## Working application

- `/`: synthetic family registration, agreements, messages and demo attendance; resets on refresh.
- `/organizer`: Supabase password authentication, organization membership, saved events (1–200 attendees), validated CSV import, Overview/Attendees/Team/Activity/read-only Settings navigation.
- Attendee details group ticket issuance, PNG/print, replacement/revocation and attendance history. Raw ticket credentials are shown once.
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

1. Rehearse the new layout on an iPhone and record outcomes; fix any observed usability defects.
2. Build ticket delivery and audited attendance corrections. Confirm whether the pilot can use the organizer’s existing agreements.
3. If parent texts are in scope, add verified contacts/consent and a transactional notification outbox with delivery/retry handling.
4. Complete operational readiness, audited corrections, paper reconciliation and retention and realistic multi-device venue testing before a real event.

Use the [roadmap](platform-plan.md) for scope, [decisions](decisions.md) for constraints, [live workspace](live-workspace.md) for implementation details, and [development guide](development.md) to start a new checkout.

Blake wants a free first pilot and has no organizer selected yet. April 2027 is a planning target only; current pilot planning range is 20–200 attendees. External ticket sales remain supported; optional integrated purchases are approved for development, with Stripe first and Square planned. Neither payment integration is available yet; see [payment plan](pilot-payments.md). The future $1-per-paid-ticket fee remains a proposal.

## Attendance recovery and closeout — deployed

PR #9 builds on admission readiness (PR #8); both are merged and deployed. Before sending attendance, the scanner stores a minimal request marker in tab session storage, scoped to the event and operator. A reload blocks further attendance until explicit recovery confirms the original save or atomically cancels an absent request. Delayed writes for cancelled requests are rejected. Recovery uses the original operator's still-valid access, without retaining the QR credential. Unavailable or corrupt storage blocks new saves.

Activity now offers an organizer-only CSV snapshot of the complete roster, including no-shows, admission status, arrival/departure UTC timestamps and operator labels. It excludes private review notes and credentials and escapes spreadsheet formulas.

This is same-tab reload recovery, not offline queuing or guaranteed recovery after closing a tab/browser or clearing storage. Revoked access still requires event-lead reconciliation; audited corrections and paper reconciliation remain open. Admission-review drafts/retries remain in memory. Both migrations are applied. Hosted database and browser acceptance passed as described below; physical-device and venue acceptance remain pending.

Local verification: Node 22 typecheck and production build passed, with 19 unit/database tests and 38 desktop/mobile browser tests (57 total). Mobile export screenshot inspected. These results use embedded PostgreSQL and mocked browser traffic; subsequent hosted results are recorded below; no physical-device test was performed for this release.

## Hosted release acceptance — December 2, 2026

Production [organizer](https://prom-build.vercel.app/organizer) serves application SHA `5fb2aed`, Vercel deployment `dpl_BndbGc6ppABZYP36N7jQXpja3Ph7`. Both PR heads passed before merge; exact merged-commit CI also passed. All 38 desktop/mobile browser journeys passed against the production bundle using synthetic API mocks. Separate real hosted checks passed for admission review/hold/clearance, confirmed check-in/out, downloaded five-row CSV, authorization boundaries and recovery/write contention in both orders. No captured browser errors or matching Vercel error/fatal logs were found.

See [release evidence](live-workspace.md#release-acceptance--december-2-2026) for migration IDs, test scope and limitations. This is engineering acceptance, not approval for a real event.

## Ticket distribution — implemented on feature branch, awaiting rollout

Printable missing-ticket batches, private mobile pages and copyable links are implemented in the distribution branch. Existing active tickets are preserved; replacing or revoking invalidates the old QR and link. Organizer-triggered email uses a server-side Resend adapter with authenticated requests, recipient confirmation, bounded retries and provider-acceptance receipts. Email remains disabled without server credentials and a verified sender; no real email has been sent. See [ticket distribution](ticket-distribution.md) for setup and limitations.

Local verification: Node 22 typecheck and production build, 22 unit/database tests and 44 desktop/mobile browser journeys passed (66 total). Browser coverage includes decoded batch QR pixels, print-only card visibility, unsaved-ticket navigation protection, mobile download/revocation and stable email retry requests/history. Desktop batch and mobile-ticket screenshots inspected. Provider requests were mocked; no hosted migration, real email, physical phone or printer verification was performed.

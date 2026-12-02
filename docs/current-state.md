# Current state

Updated December 2, 2026. Baseline: `1245cab` (PR #6, focused organizer/scanner redesign). This page describes implementation; deployment and device evidence are labeled separately.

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

Live guardian agreements, verified parent contacts, messaging consent, notification outbox/SMS, automated ticket delivery, payment processing, closeout exports, retention jobs, attendance corrections and re-entry. Demo versions do not establish live support. An 800-person/four-device pilot remains a future performance and operational target; current live capacity is 200.

## Admission readiness — implemented locally, awaiting hosted rollout

The `codex/pilot-admission-readiness` change adds organizer-recorded Needs review / Cleared / On hold status, a reason/reference and append-only review history. Volunteers receive only the current status. All new check-ins, including manual roster lookup and QR confirmation, require clearance enforced under the attendee row lock. Changes do not undo arrival history or block checkout. Unreviewed existing attendees also start pending when the migration is applied.

Local validation passes typecheck, production build, 16 unit/database tests and 30 desktop/mobile browser tests. This is an organizer attestation of an external process, not a captured signature, verified contact or payment. Applying `20261202230000_admission_readiness.sql` and deploying the matching UI are still required; no hosted rollout has been performed for this change. See [pilot readiness](pilot-readiness.md) for sequence and acceptance.

## Next work

1. Rehearse the new layout on an iPhone and record outcomes; fix any observed usability defects.
2. Review and roll out admission readiness, then build ticket delivery and operational recovery/export. Confirm whether the pilot can use the organizer’s existing agreements.
3. If parent texts are in scope, add verified contacts/consent and a transactional notification outbox with delivery/retry handling.
4. Complete operational readiness, recovery/export/retention and realistic multi-device venue testing before a real event.

Use the [roadmap](platform-plan.md) for scope, [decisions](decisions.md) for constraints, [live workspace](live-workspace.md) for implementation details, and [development guide](development.md) to start a new checkout.

Blake wants a free first pilot and has no organizer selected yet. April 2027 is a planning target only; current scope is at most 200 attendees with external ticket sales. The future $1-per-paid-ticket fee remains a proposal.

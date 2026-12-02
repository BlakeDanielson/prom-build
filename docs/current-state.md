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

## Next work

1. Rehearse the new layout on an iPhone and record outcomes; fix any observed usability defects.
2. Specify and implement versioned guardian agreements, verified contact/consent and admission eligibility.
3. Add ticket delivery, then a transactional notification outbox and delivery/retry handling.
4. Complete operational readiness, recovery/export/retention and realistic multi-device venue testing before a real event.

Use the [roadmap](platform-plan.md) for scope, [decisions](decisions.md) for constraints, [live workspace](live-workspace.md) for implementation details, and [development guide](development.md) to start a new checkout.

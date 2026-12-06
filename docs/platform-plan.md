# Platform plan

December 2 update: [the consolidated delivery plan](delivery-plan.md) reconciles this original roadmap with the latest chats. Pilot range is now 20–200; optional integrated purchasing (Stripe first, Square planned) supersedes external-payments-only as future scope. Neither integration is implemented.

## Product and current commitment

Nightlight helps parent-run after-prom organizers prepare attendees and record arrivals/departures, with live guardian agreements and notifications planned next. The buyer is the organizer; operators are volunteers; families use registration, agreement, and ticket flows.

The synthetic-data demo is deployed. On November 29, 2026, the user authorized beginning the live organizer platform; see [live workspace](live-workspace.md) for implementation and remaining deployment requirements. The hosted organizer workspace and scanner are implemented, including the December 2 redesign. See [current state](current-state.md) for the latest verified scope. Success requires repeatable CI and tested hosted workflows. No sales-contact lists or private business documents belong in the public repository.

## Release 0: demonstration

- Dashboard, search/filter roster, CSV export and print view.
- Fictional registration, sample guardian agreement, QR credential, guest approval.
- Separate admission/departure, duplicate prevention, agreement/guest gates, no re-entry.
- Simulated message delivery/failure/retry and offline rejection.
- Responsive UI and explicit simulation labels. No real data entry or external integrations.
- Node 22, Next.js App Router, React, TypeScript, local fonts, locked dependencies.

Hardening adds production-build browser tests, runtime and asset checks, keyboard reset behavior, fresh-session isolation, repository CI, diagnostics, and HTTP noindex/security headers. The demo's in-memory state is intentionally not production persistence.

## Release 1: organizer workspace and attendance — implemented foundation

Development was authorized on November 29, 2026, superseding the earlier two-commitment sales gate. Implementation can continue; real-event approval remains a separate milestone.

Implemented with Next.js UI, a Supabase browser client, Supabase Auth/Postgres and transactional database RPCs: password sign-in/sign-out, organizations, saved events, roster import preview/validation, volunteer passes, revocable QR tickets, camera/manual scanning and durable attendance history. Row-level security isolates organizations. Roles are organizer/event lead and event-scoped door volunteer. Volunteers cannot approve guests, change policies, export guardian contacts, or access unrelated events.

CSV imports match organizer attendee IDs, validate before committing, and never infer signatures from payment. Production QR credentials are opaque, random and revocable. The readable demo IDs must not become production credentials. Keep demo mode and sample tenants separate from live data.

## Release 2: pilot operations — future

Implement organizer-approved versioned agreements, expiring guardian links, verified contacts, messaging consent, ticket eligibility/delivery, and Twilio notifications. Camera scanning and manual lookup already exist; continue their device acceptance testing. Resolve actual organizer/school approvals and retention terms before real records enter the system.

Atomically record a scan and notification outbox entry. Database state checks and idempotent operation IDs prevent duplicate concurrent admissions. A failed text never rolls back attendance. Retries and delivery callbacks update the message independently. Corrections are append-only audited actions.

Initially require connectivity for digital scans. Paper fallback and event-lead reconciliation retain original action times and avoid sending stale records as immediate notifications. Staffed exits remain the organizer's responsibility. A scan does not continuously locate a student or confirm arrival at home.

## Pilot acceptance and scope

The original target of up to 800 attendees is not current supported capacity: live events are limited to 200. Raising this requires explicit schema/performance work and a successful 800-record/four-device rehearsal. For any real pilot, require an authorized owner, needed school/venue approvals, capacity within the implemented and rehearsed limit, a non-overlapping four-hour support window, approved terms, guardian verification/consent, retention agreement, trained volunteers, venue connectivity/fallback, and a passed rehearsal at the planned attendance with the intended devices.

The original $500 package is superseded by Blake’s December 2 direction: a free first pilot with a defined setup, training and support window. A later $1 per paid ticket platform fee is a proposal to validate, with payment processing separate. No pilot organizer is selected; April 2027 is a tentative target. See [pilot readiness](pilot-readiness.md). Ticket funds stay with the organizer's existing payment provider. No native apps (tickets use email, the mobile web page and, as planned, Apple/Google Wallet passes), custom school-system integrations, auctions, location tracking, or payment processing in v1.

Blake handles customers, business accounts, signatures, and onsite delivery. The assistant prepares and implements software, research, and tests. Software never replaces supervision.

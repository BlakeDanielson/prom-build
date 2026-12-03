# Schoolstub delivery plan

Resume hands-on acceptance from [the rehearsal test checklist](rehearsal-test-checklist.md), which records completed phone tests, the current fictional event state and remaining pilot/full-platform acceptance.

December 2, 2026. Consolidated from the three project chats and updated after PR #14 release and local reconciliation verification.

## Current position

Production includes organizer events/rosters, admission review, volunteer passes, confirmed arrivals/departures, same-tab recovery, CSV closeout, printable/mobile tickets and individually confirmed email. Schoolstub domains and sender are configured; one fictional email was reported delivered.

PR #14 is merged at bbd521a and deployed with approved wildcard routing. Two fictional schools passed actual public-host isolation checks. Nightlight’s public binding is retired. Fresh real password sign-in remains pending.

Audited corrections and paper reconciliation are deployed through PR #16 at d8a95a3. Local evidence: 27 unit/database and 60 browser tests, typecheck and build passed. Browser journeys use mocks; hosted database races passed and the exact production deployment is READY. Physical devices, printing and realistic multi-device acceptance remain open.

The latest approved pilot range is 20–200, free of Schoolstub platform fees, with no organizer/date committed. April 2027 is tentative. The GTM chat approved optional integrated purchasing, Stripe first and Square planned; external sales remain supported. This supersedes external-payments-only as a future constraint. Neither integration is implemented. Parent texts, permissions and emergency contacts remain intended full-platform capabilities.

## Recommended sequence

| Priority | Outcome | Completion evidence |
|---|---|---|
| 1 | Review and release PR #14 | Current-head checks; coordinated migration; wildcard/TLS; two fictional schools sharing slugs; draft/privacy/host isolation; aliases; fresh, expired, revoked and multi-organization sign-in; exact deployment and rollback recorded. |
| 2 | Rehearse the existing complete flow | Fresh login → roster → clearance → print/email → mobile ticket → volunteer arrival/departure → CSV on physical iPhone Safari and Android Chrome. Check camera denial/manual fallback, printed/displayed tickets and counts. |
| 3 | Audited corrections and paper reconciliation | Explicit event-lead authority; preserve original history, effective time, recording time, actor and reason; deny unauthorized/stale changes; handle concurrent/repeated requests; prevent duplicate paper entries; reconcile counts/export. No silent re-entry or bypass of unresolved saves. |
| 4 | Repeatable pilot operations | Organizer provisioning/access removal/password recovery; distribution progress and recipient review; uncertain-email handling; redacted monitoring; support/fallback runbook; agreed retention/deletion; fictional backup/restore drill. A second organizer can follow the runbook. |
| 5 | Contacts, consent and parent notifications | Verified guardian relationships; emergency-contact access rules; transactional outbox; retries, deduplication, delivery callbacks and opt-outs. One notice per qualifying committed action; none for cancelled writes. Provider failure never rolls back attendance. Paper/correction notices cannot imply an immediate departure. |
| 6 | Family registration and permissions | Multiple attendees per guardian; organizer-approved versioned agreements; expiring guardian links; completion history; review. Wrong/expired/reused links denied, agreement changes tracked, incomplete requirements block new admission while checkout and committed replay remain possible. |
| 7 | Integrated sales | Stripe first; Square when needed. Separate orders/buyers/attendees; capacity reservations; verified idempotent fulfillment; last-ticket contention; abandoned/delayed payments; ticket retrieval despite failed email; partial/full refunds; matching sales/fees/refunds/payout totals. Receiving organization connects its own account. |
| 8 | Repeatability and expansion | Second organization/event succeeds through onboarding and closeout. Add self-service administration, custom domains and increased capacity after dedicated acceptance. An 800-person target needs separate implementation and rehearsal. |

Priorities 1–4 plus final rehearsal form the core attendance-pilot path. Parent texts become a pilot blocker if promised; built-in permissions if the organizer needs Schoolstub to collect them; payments before integrated sales. These modules remain necessary to the intended full platform even if excluded from the first pilot.

Parent notifications deserve priority after operational correctness because they are central to the intended product. A confirmed organizer needing checkout can move payments earlier without relaxing acceptance. Payment, permission and admission clearance stay separate.

## Testing gates

1. Every behavior change: focused failure/authorization regressions, then Node 22 typecheck, unit/database tests, production build and desktop/mobile browser suite. Distinguish demo coverage from live features.
2. Every release: exact commit/deployment/migrations; real hosted Auth/RLS/RPC separately from mocks; separate-connection contention; redacted diagnostics and compatible rollback evidence.
3. Physical acceptance: iPhone Safari and Android Chrome, poor light, paper/screenshots/email tickets, camera denial, background/resume, offline-before-save, lost responses, reload recovery, unavailable storage and revoked passes. Tab closure is not guaranteed recovery; event-lead reconciliation must cover unresolved cases.
4. Dress rehearsal: four intended operator devices and 200 synthetic attendees, or actual smaller agreed load. Include simultaneous same-ticket scans, withdrawn clearance, replacements, network loss, corrections and paper fallback. Set scan-time/queue targets first and record observed latency/errors. Require no duplicate writes, unexplained count differences or unsettled uncertain actions.
5. Launch: named organizer/date/venue/support lead; agreed scope/data handling; trained volunteers; connectivity/fallback tested; no unresolved authorization, data-loss or attendance-correctness defects. All promised modules pass end-to-end acceptance. Record go/no-go.

Fully tested means evidence for the agreed scope and release, not a passing test count alone.

## Organizer work and schedule

Blake has up to 20 hours/week. Pursue three discovery conversations and one qualified pilot candidate alongside priorities 1–4. Confirm date/size, authority, existing sales/permissions, whether texts are essential, receiving organization, devices/connectivity and support expectations. Keep prospect details outside this public repository. This plan does not authorize outreach.

Suggested windows: December/January for pending release, core rehearsal, corrections and discovery; February for selected pilot modules and operations; March for complete acceptance before an April event. These are planning targets, not commitments or effort estimates. Replan once the organizer and scope are known.

Immediate next task: complete fresh production sign-in and a physical ticket/paper rehearsal, including the deployed correction workflow. Continue with repeatable pilot operations before adding guardian contacts, consent and notifications.

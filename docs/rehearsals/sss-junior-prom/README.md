# SuperSmartSchool junior prom: 20-student readiness rehearsal

Status: hosted preparation completed December 3; full physical rehearsal not executed. See [preparation checkpoint](checkpoint-2026-12-03.md). All people and school details below are fictional. This is a new event, separate from the existing reconciliation rehearsal. Do not reset that event or reuse its tickets.

## Purpose and scope

Run the real hosted workflow from school setup through printed tickets, volunteer arrivals, exceptions, departures and reconciled closeout. Blake physically prints and scans. Engineering prepares/checks hosted configuration and records evidence. Passing establishes evidence for this 20-person scope and tested devices, not 200-person capacity or approval for a real school event.

Event display name: **SSS Junior Prom — FICTIONAL REHEARSAL**. School: **SuperSmartSchool (SSS)**. Capacity: **20**. Scheduled rehearsal: **Saturday morning, December 5, 2026, Denver, Colorado** (interpreting Saturday as the upcoming Saturday). Exact start time is not yet set. Event timezone: **America/Denver — MST, UTC−07:00** on this date. Use Denver time for the run sheet and paper records, even if an operator device is configured to another timezone. Record actual observed arrival/departure times during the exercise, not scheduled or invented timestamps. Event-night admission rule: organizer clearance required; explicit departure confirmation; no re-entry after an actual departure.

The [rehearsal checklist](../../rehearsal-test-checklist.md) and [reconciliation runbook](../../attendance-reconciliation.md) describe the deployed correction and recovery controls. Before each session, verify current production SHA, migrations and controls; mark unavailable cases Blocked, never infer a pass from these instructions.

## Cast and equipment

| Persona | Role and job |
|---|---|
| Sally Morgan | SSS organizer and designated event lead; reviews external requirements, issues tickets, handles exceptions/corrections and signs closeout. Blake can act as Sally using his authorized organizer account; record this substitution. A role-play is not evidence of independent staff onboarding. |
| Jordan Lee | Entry volunteer, preferably iPhone Safari; unique named event pass, no organizer session. |
| Casey Rivera | Second door volunteer, preferably Android Chrome; a separate named event pass for concurrency and checkout. |
| Blake | Test director and student role-player; presents tickets, records timings and reports physical observations. |
| Engineering | Release verification, controlled failure injection, database/history reconciliation and defect tracking. |

Use a laptop for Sally, physical iPhone and Android for volunteers, printer, pens, stopwatch, charger/power bank, Wi-Fi and a tested cellular alternative. If only one phone is available, run its cases and mark Android/concurrency coverage Blocked. Four devices are required only if four are intended for the eventual pilot; test every intended operator configuration before that pilot.

Record device model, OS/browser version, connection, lighting and battery at start/end. Stage an entry desk, waiting line, Sally's exception desk and exit desk. Use ordinary room light then dim light and glare; test paper and phone-displayed QR. Never publish bearer links, QR images, passwords or private session traces in the repository.

## Twenty student personas

Import [roster.csv](roster.csv), which contains only the two supported fields. Scenario instructions are test-director notes, not private admission notes for volunteers. Fictional external payments/permissions are role-play evidence only; Schoolstub must not show them as collected or verified automatically.

| ID | Student | Initial clearance | Assigned scenario |
|---|---|---|---|
| SSS-001 | Avery Chen | Cleared | First ordinary paper arrival and departure; baseline timing. |
| SSS-002 | Noah Patel | Cleared | Present a phone-displayed ticket; also retain printed copy. |
| SSS-003 | Mia Rodriguez | Cleared | Dim-light paper scan. |
| SSS-004 | Liam Brooks | Cleared | Glare/creased paper; use intact spare if needed and record fallback. |
| SSS-005 | Emma Williams | Cleared | Repeated scan while Inside must not create another arrival. |
| SSS-006 | Oliver Kim | Cleared | Both phones resolve Not arrived before simultaneous confirmations. |
| SSS-007 | Sophia Davis | Needs review | Both QR and roster admission blocked; Sally reviews and clears, then normal arrival. |
| SSS-008 | Ethan Wilson | On hold | Ticket is valid but admission blocked; Sally resolves fictional external issue and clears. |
| SSS-009 | Isabella Nguyen | Cleared | Lost ticket: explicitly replace, reject old print/link, then scan replacement. |
| SSS-010 | Lucas Thompson | Cleared | Revoke ticket after phone lookup but before confirmation; stale save fails. Issue replacement and retry freshly. |
| SSS-011 | Alex Morgan | Cleared | Same displayed name as 012; verify roster ID before confirming. |
| SSS-012 | Alex Morgan | Cleared | Deny camera permission, identify by roster ID and use roster fallback; restore camera. |
| SSS-013 | Amelia Johnson | Cleared | Background/lock/resume before arrival; verify fresh state and restart camera. |
| SSS-014 | James Garcia | Cleared | Scan, cancel confirmation, verify unchanged counts, then rescan and confirm. |
| SSS-015 | Charlotte Brown | Cleared | Arrive normally; put On hold while Inside; checkout must remain possible. |
| SSS-016 | Benjamin Lewis | Cleared | Arrive normally; deliberately record a mistaken checkout, then audited correction to Inside. |
| SSS-017 | Harper Robinson | Cleared | Offline-before-save arrival blocked; record real simulated arrival on backup sheet, reconcile later. |
| SSS-018 | Henry Walker | Cleared | Simulated arrival and departure entirely on paper during outage; reconcile both actual times. |
| SSS-019 | Evelyn Hall | Cleared | Late arrival; remain Not arrived for mixed-state export, then scan normally. |
| SSS-020 | Daniel Young | Cleared | Last late arrival; wrong-direction checkout first must fail, then normal check-in. |

## Session 1: prepare and print (allow 45–60 minutes)

1. Record deployment SHA/ID, migration baseline and rehearsal date. Confirm SSS is fictional and event is new. Verify Sally's authorized organization and designated-lead status. Do not provision fictitious email recipients or share organizer credentials.
2. Exercise fresh organizer sign-in. If current school/event publishing is deployed, test SSS draft/publication, public event fields and staff-link routing. Mark this separately from attendance; public pages must not reveal the roster. Use a separate second-school fixture for isolation checks.
3. Create the 20-capacity event. Paste roster CSV, preview all 20, confirm and reload. Repeat preview: 20 skipped, zero new. Try conflicting-name and over-capacity import previews without leaving extra records; expect rejection and unchanged roster.
4. Verify all 20 default Needs review. Set the states above as Sally, using clearly fictional external-review reasons. Expect 18 Cleared, one Needs review, one On hold. Volunteer views must show statuses without review notes.
5. Generate the missing-ticket batch. Save the actual generated ticket output privately before leaving the once-only credential screen; print all 20 through the application. These CSV/plan files are not QR tickets. Check each paper card's name, event, ID and uncut QR. Repeat batch generation: active tickets preserved, not silently replaced.
6. Prepare replacements for 009 and 010 only at their test steps. Keep original cards labeled OLD for rejection tests; label replacements CURRENT. Do not accidentally scan an old card as the final valid version.
7. Download/print the application's backup attendance roster plus the result sheet. Record sheet ID **SSS-PAPER-01**, timezone/offset and volunteer initials. Printed clearance is a snapshot: during outage, only role-play admission with Sally's explicit confirmed clearance; unclear cases wait at the exception desk.
8. Create distinct Jordan and Casey event passes, long enough for the session; record expiry privately. Open on separate phone sessions without organizer access. Test cancellation/exit and pass reopening before attendance begins. Test revoked/expired passes using extra sacrificial passes, never the sole pass holding an unresolved write.
9. Optional real ticket-email case: obtain Blake's explicit approved recipient address and authorization to send first; send one fictional ticket, inspect receipt/inbox and open/scan the link. No invented student email addresses. Record provider acceptance, provider delivery and observed inbox arrival separately. If omitted, email acceptance remains Not run.

## Session 2: arrivals, exceptions and outage (allow 60–90 minutes)

Use Check in mode. Each successful action is scan/search → verify student + ID + status → explicit confirmation → confirmed saved result → next. A QR read alone is never admission. Time from presenting QR to saved result, and record retries/fallbacks. Agree targets before beginning: proposed normal-flow target at least 90% within 10 seconds, no ordinary case over 20 seconds without explanation. Exception handling is measured separately. These are rehearsal targets, not established performance claims.

Run 001–016 in order, applying each persona's scenario. For 006, both phones must have the same starting version before confirming; expect exactly one arrival. For 007/008, record blocked results before clearing. For 010, explicitly revoke on laptop while phone confirmation is open. For 016, record mistaken checkout and correction with reason `Fictional rehearsal: mistaken checkout; student never left`, preserve original arrival and original audit entries. This must not authorize real re-entry. After correction, verify current Inside and departure cleared.

At this point: **16 Inside / 0 Departed / 4 Not arrived**. Attendance history will contain the deliberate checkout/correction for 016; raw log counts alone cannot determine current attendance.

Disconnect both door phones (Airplane Mode plus Wi-Fi off); verify offline status. Attempt 017 arrival: no database success and no queue. On paper record 017 arrival and 018 arrival/departure, actual local times with offset, initials and separate stable references such as `SSS-PAPER-01/017` and `/018`. Keep 019/020 waiting as late arrivals. Do not pretend a paper mark is an app confirmation.

Reconnect. Settle any unresolved digital request before paper reconciliation. Sally records 017 arrival and 018 arrival/departure from the sheet through the deployed backup workflow. Mark sheet rows reconciled only after confirmed save. Repeat one reference (including case/whitespace variant): duplicate must be blocked without another adjustment. Verify effective paper times and separate recording times.

Export the mixed checkpoint: **17 Inside / 1 Departed / 2 Not arrived**, exactly 20 CSV rows. Check 018 has both times; 019/020 are present with blank attendance; 017 has arrival only. This covers no-show representation before the two late arrivals.

Scan 019. Before admitting 020, use Check out mode and verify rejection while Not arrived, then explicitly switch to Check in and admit. Expect **19 Inside / 1 Departed / 0 Not arrived**. All 20 have arrived; 018 has already left during the paper exercise.

## Session 3: departures and closeout (allow 30–45 minutes)

1. Explicitly choose Check out. Alternate phones across the remaining 19 attendees, including 015 who is still On hold. At least one departure uses cancel → unchanged state → rescan → confirm. Confirm correct identity for the two Alex Morgans.
2. After 001 departs, rescan in checkout mode and then check-in mode: both must reject a new transition, no silent direction change or re-entry. Do not correct a genuine departure merely to repeat a test.
3. Attempt 018 again: already Departed, no new checkout. At the end expect **0 Inside / 20 Departed / 0 Not arrived**. Every final departure is supported by a confirmed scan/roster action or reconciled paper evidence.
4. Sally exports fresh closeout. Verify 20 distinct IDs, correct effective arrival/departure for each, actor labels, preserved original history and adjustments for 016–018. Compare UTC export times with recorded local offset. No private review reasons or bearer credentials in CSV. Preserve the mixed and final snapshots as separate evidence.
5. Revoke rehearsal passes and check new writes denied; end device sessions. Keep the rehearsal audit trail and printed evidence in an agreed private location; record ticket disposition. No automatic record deletion or production rollback is part of this plan.

## Engineering acceptance: separate from the physical run

“Everything” includes failure/security checks that cannot be proved by scanning 20 paper tickets. Execute the linked checklist cases on dedicated fictional fixtures, not the closed SSS event. Record current exact-release evidence rather than claiming older tests as new passes.

| Coverage | Required cases from the master checklist |
|---|---|
| Lost responses and recovery | R01–R05: committed response loss, cancellation-first delayed writes, adjustment recovery, unavailable storage, offline reload. Controlled request interception required; Airplane Mode alone is insufficient. |
| Concurrency and authority | R06–R08, A01–A03: scan/correction race, ticket/clearance changes after lookup, revoked access with pending write, lead removal, other organizer/organization denial, fresh/expired/revoked Auth. |
| Backup and correction validation | B03–B06: duplicate references, invalid/future times, departure-before-arrival, missing reason, stale/cancelled correction, mistaken arrival correction. |
| Ticket delivery/security | T01–T08, V01–V04: batch integrity, wrong-event credentials, mobile privacy, replacement/revocation, immutable email retry recipient, volunteer expiry and least privilege. |
| School pages and operations | S01, O01–O08: school isolation/unpublish, access provisioning, retention, isolated restore drill, redacted monitoring, actual venue/fallback and independent operator handoff. |

See [master checklist](../../rehearsal-test-checklist.md) for detailed expected outcomes. Payments, collected agreements, verified guardian/emergency contacts and parent texts remain separate implementation-dependent F01–F07 acceptance, not simulated live successes. If SSS requires one for its pilot, it becomes a launch blocker. Twenty students do not establish larger-capacity readiness.

## Evidence and go/no-go

Use [results.csv](results.csv). Status values: Not run, Pass, Fail, Blocked, Not applicable with reason. Identify evidence as Blake-reported physical observation, agent-observed UI, hosted database/API or mocked automation. Record screenshots privately with tokens cropped. Every failure gets expected/actual behavior, reproduction steps, severity, fix reference and retest result.

Pause on wrong-student resolution, unauthorized access, duplicate/contradictory attendance, unexplained counts or unresolved saves. Preserve the original request identity and investigate; do not clear storage or create a replacement request to bypass uncertainty.

A rehearsal pass requires every planned physical case completed on the intended devices, reconciled 20-row closeout, no unresolved attendance/security defects, and explained performance exceptions. A real pilot additionally requires all in-scope engineering/operations gates, named organizer/support, actual venue connectivity/fallback and agreed data handling. Missing modules or devices remain explicit blockers or scope exclusions, not green checks.

Next action: verify deployed release and create the new fictional SSS event, import the roster, then generate its actual ticket batch for Blake to print. No hosted setup, ticket issuance, emails, physical tests or deployment was performed when this plan was written.

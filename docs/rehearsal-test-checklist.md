# Schoolstub test checklist and rehearsal checkpoint

Last updated: December 2, 2026, America/Phoenix. Owner: Blake + engineering.

This is the resumable acceptance checklist for the attendance pilot and remaining full-platform work. Check a box only after recording the observed result. A previous automated test does not establish physical-device or venue acceptance. No real event is approved by this document.

## Latest core rehearsal — December 3, 2026

Continue the separate [SSS 20-person rehearsal](rehearsals/sss-junior-prom/README.md) from its [checkpoint](rehearsals/sss-junior-prom/checkpoint-2026-12-03.md). It preserves the reconciliation event below. SSS preparation, admission-gate/cancel checks and user-reported continuous camera cancel/next-ticket passed; full attendance, physical printing and volunteer/concurrent devices remain open. The older resume instructions below apply specifically to the original reconciliation event.

Planned next: the 40-person, one-operator [Cedar Ridge mock prom](rehearsals/cedar-ridge-mock-prom/README.md) (run December 5 local time), on a fresh event. Complete: arrivals, departures, closeout CSV, pass revocation and archive/restore all ran and matched the database. Its findings are in its results.csv and have not yet been turned into fixes or checked off against the items below.

## Resume here

**Next test: P00 — continuous camera on the phone after the scanner update is deployed. Then P01 — new attendee blocked until cleared. RECON-004 has not been created.**

1. On the phone, open https://app.schoolstub.com/organizer and select **Reconciliation rehearsal — fictional test**.
2. Refresh Overview. Starting counts must be **2 inside, 1 departed, 0 not arrived**. If they differ, inspect history before continuing; do not reset or delete records to match this document.
3. Follow P00 below, then P01/P02. Update the result log and checkpoint after each completed test.
4. The MacBook can display a ticket while the phone uses the in-app scanner. A phone's regular Camera app is not the attendance scanner.

Suggested restart message: “Resume Schoolstub testing from docs/rehearsal-test-checklist.md, starting at the next unchecked test. Verify the saved checkpoint first.”

### Saved rehearsal state

Read-only hosted database verification at this checkpoint confirmed:

| Roster ID | Fictional attendee | Current attendance | Revision | Original scans | Adjustments | Active QR ticket |
|---|---|---|---:|---:|---:|---|
| RECON-001 | Fictional Reconciliation One | Inside | 1 | 0 | 1 | Yes |
| RECON-002 | Fictional Reconciliation Two | Departed | 4 | 2 | 2 | Yes; departure still blocks re-entry |
| RECON-003 | Fictional Reconciliation Three | Inside | 1 | 0 | 1 | No |
| RECON-004 | Fictional Arrival Test | Not created | — | — | — | No |

Event ID: `20000000-0000-4000-8000-000000001601`. Current capacity: 20. The existing organizer is designated lead for this fictional event. Do not assume all organizers or other events have correction authority.

RECON-002's history is: backup-roster arrival → deliberate roster checkout → audited correction back to Inside → confirmed camera QR checkout. Preserve all four records. Its adjustment count is 2; its latest checkout is now present. The earlier CSV with a blank checkout was exported **before** the final QR checkout and is no longer the latest state.

The Mac last displayed RECON-001's QR in Chrome. If that page remains open, reuse it. Raw ticket codes are shown once and cannot be recovered from their hashes. If lost, use explicit replacement and retain the old image only when needed for the invalidation test. Never put QR credentials, private ticket URLs, volunteer links, passwords or student records in this public repository.

Application fix baseline: PR #19, commit `eead7854d33c72265b7013826ee8fc261d28a589`, deployment `dpl_5is3Dp1ugmrPC7stGrmEGV7Xh4Y3`. Verify the current deployment before a later session; this is a historical baseline, not a claim that production will remain on it.

## Completed in this rehearsal

These phone results were reported by Blake. The agent independently observed the Mac's signed-in event list, attendee history and issued QR displays. The database checkpoint above independently confirms stored attendance, but cannot prove camera behavior or a physical interaction.

- [x] C01 — Phone sign-in reached the event list. Exact phone model, OS and browser versions were not recorded; capture them next session.
- [x] C02 — Initial event counts: 1 not arrived, 2 inside, 0 departed.
- [x] C03 — Backup-roster arrival entered for RECON-002; counts became 3 inside, 0 departed, 0 not arrived. Clarified that printed QR tickets use normal scanning; backup roster means handwritten attendance during an outage.
- [x] C04 — Deliberate roster checkout of RECON-002; counts became 2 inside, 1 departed, 0 not arrived.
- [x] C05 — Phone could not clear the native departure time. Fixed in PR #19 with **Clear departure time** / **Clear arrival time** buttons. Blake retried and confirmed the button worked.
- [x] C06 — Audited correction restored RECON-002 to Inside without changing arrival; counts returned to 3 inside. Blake saw both original Checked out and Correction entries. Agent later observed those entries on Mac.
- [x] C07 — Phone attendance CSV opened. All three attendees showed Inside; RECON-002 had arrival, blank departure and adjustment count 2 at that time.
- [x] C08 — Fresh Mac sign-in reached the real organizer event list; agent observed it.
- [x] C09 — Mac displayed a newly issued RECON-002 QR. Phone camera recognized it and confirmed checkout; expected totals became 2 inside, 1 departed, 0 not arrived, subsequently confirmed during cancel tests.
- [x] C10 — Rescanning departed RECON-002 in checkout mode reported departed/re-entry disabled and blocked another checkout.
- [x] C11 — Mac displayed a newly issued RECON-001 QR. Phone scanned in checkout mode and tapped Cancel. Counts stayed 2 inside, 1 departed, 0 not arrived.
- [x] C12 — With Airplane Mode and Wi-Fi off, phone showed offline and blocked attendance changes.
- [x] C13 — After reconnecting and refreshing, counts stayed unchanged. RECON-001 resolved as Inside; canceling again did not change attendance.

Engineering evidence already recorded: PR #16 hosted save/recovery races, cancellation-first delayed-write rejection, stale-scan rejection, original-history preservation and authorization checks. PR #19 local suite: 27 unit/database tests + 62 desktop/mobile browser journeys, typecheck and build passed; eight production-bundle reconciliation browser journeys passed using mocked APIs. See [live workspace](https://github.com/BlakeDanielson/prom-build/blob/main/docs/live-workspace.md) for earlier release evidence. These do not replace the remaining physical or real-account tests below.

## How to run and record tests

Use fictional data only. Before each mutation, record attendee, current state and expected result. Avoid reusing a paper reference unless testing duplicate rejection. A scan must show an explicit confirmation before saving. Never clear browser storage, discard a pending request or create a new request just to escape an uncertain save.

Use statuses **Not run / Pass / Fail / Blocked / Not applicable with reason** in the result log. Every failure needs reproduction steps and a tracked fix before affected acceptance is marked complete. The checkboxes below are currently unchecked even where automated coverage exists: they identify remaining acceptance work.

## Phone session: new arrival and core exceptions

### P00 — Continuous camera (next; physical acceptance still open)

Scanner change: [PR #21](https://github.com/BlakeDanielson/prom-build/pull/21), deployed as `e21be48cd7cf93ad7bf5debb9ae74a59cc4d8528` on READY production `dpl_G6b6jFRRbnWmLrbYgHzru7C4pZma`. Refresh the phone before starting. Local release suite: 27 unit/database + 64 browser tests passed; both final-head CI runs passed; 18 deployed-app QR/admission/recovery tests passed with mocked APIs. These do not establish physical continuous-camera acceptance. This replaces the old stop-camera-after-every-code behavior; every attendance write still requires confirmation.

- [ ] Record phone model, OS/browser version and current release. Start camera once; scan RECON-001 in **Check out** mode. Verify correct identity and Inside, then **Cancel**. Do not confirm departure for this check.
- [ ] Keep the same QR in view after cancel: it must not repeatedly reopen. Move it out of view briefly (at least one second), then show it again. Confirmation must return without another Start camera or browser permission prompt. Cancel again; counts remain **2 inside, 1 departed, 0 not arrived**.
- [ ] Present a different ticket without restarting: RECON-002 must report departed/re-entry disabled. Return to RECON-001, verify Inside, then Cancel. No counts or history changes from scanning/canceling.
- [ ] During P02's cleared new-arrival check-in, keep the camera running through Confirm and save. Present RECON-001 next; it must resolve without Start camera or Scan next ticket. In Check in mode it must say already checked in. Do not change direction automatically.
- [ ] While confirmation or saving is active, show another QR. It must not replace the current attendee or create another write. An unresolved save must block every new action until settled.
- [ ] Background/lock the phone, go offline and leave the scanner in separate checks. Camera must stop. Returning requires a deliberate Start camera; permission prompts depend on browser settings. Unresolved attendance must remain protected.
- [ ] With the camera running and a confirmation open, weaken the connection without Airplane Mode (walk out of Wi-Fi range or block the network at the router). The roster, confirmation and camera must stay with a Reconnecting banner; it must clear on reconnect, and the roster must be withdrawn after about two minutes without one.
- [ ] Open a mobile ticket, enable Airplane Mode and return to the page. The QR must remain, labelled as not re-checked, without name or event details.
- [ ] Repeat on physical iPhone Safari and Android Chrome. Record any preview freeze, repeat prompt, accidental duplicate, focus/scroll issue and practical per-ticket time. Emulated Chromium passes do not count as physical acceptance.

### P01 — New arrival requires admission clearance

- [ ] Add **Fictional Arrival Test**, roster ID **RECON-004**, through Attendees → Add attendee. Leave admission at Needs review.
- [ ] Refresh Overview: expect **2 inside, 1 departed, 1 not arrived**.
- [ ] Scanner → Find attendee → RECON-004: expect Not arrived and check-in blocked. No success message or saved check-in.
- [ ] Issue/display its QR on Mac and scan in Check in mode on phone. Expect the same clearance block. Issuing a ticket must not clear admission.

### P02 — Clear and complete a normal QR arrival

- [ ] Organizer reviews RECON-004, marks Cleared, and records a fictional verification reason. Confirm saved review history.
- [ ] Scan its QR in Check in mode. Confirm correct identity and Not arrived; counts must remain unchanged until Confirm check-in.
- [ ] Confirm once. Expect **3 inside, 1 departed, 0 not arrived** if only P01/P02 have changed the checkpoint.
- [ ] Rescan in Check in mode. Expect already checked in, with no duplicate arrival.
- [ ] Export a fresh CSV. Confirm one actual arrival and matching headcounts. Preserve this ticket for later tests.

### P03 — Direction, hold and final departure

- [ ] Scan an Inside attendee in Check in mode: no new check-in and no silent switch to checkout.
- [ ] Scan a Not arrived test attendee in Check out mode: no checkout and no silent check-in. Use a new fictional record if necessary.
- [ ] Place an Inside fictional attendee on Hold, then check out. Checkout must remain available; a hold must not trap someone inside.
- [ ] Scan a Departed attendee in Check in mode. Re-entry must remain blocked. Do not use a correction to erase a legitimate departure.

### P04 — Camera and phone lifecycle

- [ ] Deny camera permission and complete a valid action through roster lookup. Permission denial must give a usable fallback, without a false success.
- [ ] Re-enable permission and verify scanning resumes. Record any browser-specific steps.
- [ ] Background/lock/unlock the phone, return to scanner and verify current status before saving. Stale confirmations must not silently commit.
- [ ] Test camera switching/orientation where available, low light, glare, screen brightness and reasonable scan distances. Record read time and retries.
- [ ] Repeat critical arrival/checkout/cancel/offline tests on physical iPhone Safari and Android Chrome. Confirm which device/browser was used today before counting it toward either platform.

## Ticket distribution, printing and volunteer workflow

| ID | Done | Setup and action | Pass criteria |
|---|---|---|---|
| T01 | [ ] | On an attendee who has not departed, retain the old QR image/link, explicitly replace the ticket, then scan/open old and new credentials. | Old QR/link denied; new QR resolves the correct attendee; no attendance changes merely from replacement. |
| T02 | [ ] | Explicitly revoke a different fictional ticket and try its QR/mobile link. | Both denied. Existing audit history remains. Issuing a later ticket requires an explicit organizer action. |
| T03 | [ ] | Scan malformed text and a ticket from another fictional event. | No attendee disclosure across events, no write, clear unavailable response. |
| T04 | [ ] | Prepare a batch containing an active ticket, a ticketless attendee and a departed attendee. | Active ticket preserved, missing eligible ticket created once, departed attendee skipped. Repeating batch does not replace active tickets. |
| T05 | [ ] | Open a private mobile ticket link in a separate browser. Download QR and reload; test replacement/revocation. | Only ticket-card fields exposed; correct attendee/event; no roster, contacts, review notes or history; invalidated links stop working. |
| T06 | [ ] | Print a ticket and a batch on an actual printer. Scan paper under intended lighting and test a phone-displayed ticket. | Readable size/contrast; ticket-only print layout; each QR identifies the intended attendee. PDF preview alone is not a physical print pass. |
| T07 | [ ] | Send a fictional ticket to an explicitly approved test recipient, inspect receipt, open link and scan. | Correct recipient and ticket; provider acceptance distinguished from delivery/inbox placement; no bulk sends. Earlier sender verification is historical evidence. |
| T08 | [ ] | Engineering-assisted email retry with delayed/lost provider response, repeated click, changed recipient, and replaced ticket. | Retry remains bound to original recipient/request; no duplicate send or stale-ticket delivery; uncertainty is shown honestly. |
| V01 | [ ] | Create an event-scoped volunteer pass and open it in a separate phone/browser without organizer login. | Only assigned event's door workflow available; no organizer CSV exports, correction controls or private review notes. |
| V02 | [ ] | Volunteer performs a cleared arrival and departure using fictional attendees. | Confirmation, history actor and counts correct; terminal checkout enforced. |
| V03 | [ ] | Revoke volunteer pass while its page is open, then attempt a new action. Separately test actual expiration. | New writes fail at database authorization; stale UI does not grant access. Keep uncertain operations recoverable or escalated to lead. |
| V04 | [ ] | Use two distinct event passes and attempt cross-event access; inspect visible data with distinctive fictional private notes. | Passes cannot cross events and notes remain organizer-only. |
| V05 | [ ] | On a physical iPhone in Safari: open the volunteer link, check a fictional attendee in, lock the phone for ten minutes, unlock, then reload. Then tap "End this device session" and reload. | Door screen still connected after the unlock and after the reload, with no new link needed; after ending the session a reload asks for the link. Not yet run on the device-kept pass (December 6, 2026). |

## Interrupted saves, concurrent operators and authority

These tests need engineering-controlled delays or request interception, and usually a second authenticated operator/device. Airplane Mode before pressing save is already tested; it is **not** proof of lost-response recovery. Do not repeatedly toggle networking and guess which transaction committed. Use known request IDs and verify the database afterward without exposing tokens.

| ID | Done | Scenario | Pass criteria |
|---|---|---|---|
| R01 | [ ] | Attendance write commits but response is lost; reload the same tab. | Pending action blocks new work; recovery confirms saved action exactly once; no duplicate log. |
| R02 | [ ] | Recovery cancels an absent attendance request before a delayed writer reaches the database. | Cancellation persists; delayed request cannot save; any later action needs fresh review/confirmation. |
| R03 | [ ] | Adjustment commits with lost response; reload into adjustment view and separately into scanner. | Minimal recovery marker survives; saved adjustment recovered once; notes, times and QR credentials absent from recovery storage. |
| R04 | [ ] | Absent adjustment canceled, delayed adjustment arrives; recovery response itself is lost and retried. | Delayed write rejected; repeated recovery returns a consistent saved/cancelled result. |
| R05 | [ ] | Storage blocked/corrupt/unavailable, and reload while offline. | No attendance/adjustment write sent without a valid persisted marker; no false success or discarded unresolved operation. |
| R06 | [ ] | Two actual devices confirm the same attendee from the same version; also race scan versus correction. | One valid transition wins; stale operation requires refresh; no duplicate or contradictory records. Hosted SQL races already passed but do not prove physical clients. |
| R07 | [ ] | Revoke/replace QR or change clearance between lookup and confirmation; replay a previously committed request after hold/revocation as supported. | Every new QR write revalidates ticket and clearance; committed replay/recovery reports original outcome without another write. |
| R08 | [ ] | Revoke organizer membership or volunteer access during an unresolved save. | Unauthorized new writes denied; no request silently discarded. Lead can investigate via approved reconciliation process. |
| A01 | [ ] | Ordinary organizer, designated event lead and organizer from another organization attempt correction/recovery/export. | Only authorized event lead creates adjustment; original authorized organizer can settle prior adjustment after lead removal while membership remains active; cross-organization denied. |
| A02 | [ ] | Concurrent lead removal, admission hold and stale review edits. | Server serializes authorization; no stale version overwrites newer facts. Record backend evidence as well as visible outcomes. |
| A03 | [ ] | Fresh real sign-in, sign-out, expired session, password recovery and revoked membership; school staff link with selected event; multi-organization account. | Correct event/membership enforced, safe login context, no unauthorized fallback. Phone/Mac initial sign-in passed; remaining lifecycle cases are open. Password changes require user participation. |

## Backup roster, corrections and closeout

Printed QR tickets still use normal scanning. This section concerns attendance written on a backup roster during an outage.

| ID | Done | Scenario | Pass criteria |
|---|---|---|---|
| B01 | [ ] | Download **backup attendance roster CSV**, print it, and manually record fictional arrival/departure, timezone/offset, initials and unique sheet/row reference. | Legible space to write; uniquely traceable rows; event lead understands printed readiness is only a snapshot. |
| B02 | [ ] | Enter a missing arrival and departure from the actual printed sheet after reconnecting. Also add a missing departure to an existing arrival. | Actual times preserved, recording time/actor separate, old arrival unchanged, paper marked reconciled only after confirmed save. Prior phone arrival entry passed; full printed-sheet exercise remains open. |
| B03 | [ ] | Repeat a sheet/row reference with case/whitespace differences and attempt conflicting existing times. | Duplicate blocked without partial change; changing existing facts requires explicit correction. |
| B04 | [ ] | Enter future times, departure before arrival, missing reason/reference, and a new arrival for an uncleared attendee. | Invalid or uncleared requests rejected; no false success or partial audit row. |
| B05 | [ ] | Attempt a stale correction after another operator changes attendance. Cancel an adjustment at its review screen. | Stale version rejected; cancel writes nothing; original history remains. |
| B06 | [ ] | Test correcting a truly mistaken arrival to Not arrived using clear controls, with explicit evidence; review current counts and later legitimate scan. | Proper before/after audit, clearance required for later new arrival, no implicit permission for actual re-entry. Use a dedicated fictional attendee. |
| B07 | [ ] | Final closeout with a mixture of no-shows, inside and departed attendees, including scan and backup-roster records. | Fresh CSV and Overview reconcile exactly to original logs + adjustments + physical sheets. Private reasons/credentials absent; UTC export times interpreted correctly; every discrepancy resolved. Prior three-Inside phone export passed. |
| B08 | [ ] | Different operator follows the fallback/reconciliation runbook without coaching. | They can identify the lead, stop digital writes offline, record paper, settle uncertainty and reconcile closeout correctly. |

## School pages, operational readiness and dress rehearsal

| ID | Done | Remaining acceptance | Pass criteria |
|---|---|---|---|
| S01 | [ ] | Physical phone public school/event pages, staff sign-in, expired/revoked context, two fictional schools with same slug, rename aliases and unpublish. | Correct public branding and only published fields; no school-host private routes; uncached unpublish; no cross-organization context access. Prior hosted SQL/public HTTP checks passed. |
| O01 | [ ] | Confirm named pilot organizer, date, venue, size, lead, rules and promised modules. | Written scope and responsibilities; current 1–200 live capacity respected; no unsupported promises. |
| O02 | [ ] | Organizer provisioning, in-app lead assignment/removal (Team tab, managers only), volunteer distribution and support escalation rehearsal. | Least necessary event access, independent second organizer can follow instructions; no secrets in support logs. |
| O03 | [ ] | Agree retention/deletion, approved report/paper storage and access; implement missing operational tooling. | Policy and mechanisms tested with fictional data; preserve required audit evidence; no unapproved deletion. |
| O04 | [ ] | Backup/restore drill and compatible deployment/database recovery. | Restore fictional data in an isolated environment, verify counts/history/authorization, measure recovery time. Never undo cancellation or revert to raw-log counting after adjustments. |
| O05 | [ ] | Redacted error monitoring, alert ownership, provider failures, deployment/configuration failure and missing configuration. | Actionable support signal without secrets; setup state instead of synthetic fallback; documented escalation. Resolve/accept recorded security findings before launch. |
| O06 | [ ] | Four intended operator devices with 200 synthetic attendees, or the actual smaller agreed pilot size; venue Wi-Fi/cellular, poor light, queues and simultaneous scans. | Agree scan-time/queue targets first; record latency/errors; zero duplicate writes, unexplained count discrepancies or unresolved saves. Current rehearsal event has capacity 20; use a separate appropriately sized synthetic event. |
| O07 | [ ] | Venue outage, backup power/device availability, printer/paper handoff, shift changes and final closeout. | Volunteers follow the fallback plan; lead resolves exceptions; final totals match evidence. |
| O08 | [ ] | Formal pilot go/no-go review. | Every in-scope blocker resolved; no open authorization, attendance-correctness or data-loss defects; promised modules tested; organizer and support lead sign off. |

## Full-platform tests requiring implementation first

Do not try these in current controls or count synthetic demo behavior as live acceptance. Promote each into detailed runnable test cases when its module is implemented. If promised for the pilot, its acceptance becomes a pilot blocker.

- [ ] F01 — Verified guardian relationships and emergency contacts: identity/relationship verification, wrong-family denial, least-privilege emergency access, revoked/changed contacts, minimal data and audit.
- [ ] F02 — Registration and agreements: multiple attendees per guardian, organizer-approved/versioned agreements, expired/wrong/reused links, signature/completion evidence, agreement changes and incomplete-requirement admission block. Checkout and committed replay remain possible after a hold.
- [ ] F03 — Parent notifications: consent and opt-outs, transactional outbox, one notice per qualifying committed action, no notice for canceled writes, retries/deduplication, delayed/out-of-order callbacks, provider outages, delivery failure and recovery. Correction/backup-roster notices must not imply a current departure or arrival home; attendance must not roll back when messaging fails.
- [ ] F04 — Stripe sales first: connected receiving organization, separate orders/buyers/attendees, capacity reservations, simultaneous last-ticket purchase, abandoned/failed/delayed payments, signed/idempotent webhook fulfillment, duplicate/out-of-order events, retrieval despite failed email, complimentary tickets, partial/full refunds and reconciliation of sales/fees/refunds/payouts. Ticket issuance, payment, agreement completion and admission remain distinct.
- [ ] F05 — Square if selected: equivalent payment/fulfillment/refund tests, provider separation and migration/reconciliation cases. Not implemented today.
- [ ] F06 — Self-service onboarding/admin and custom domains: second organization through event closeout, ownership verification, publication/privacy, access changes, billing/roles if added and support recovery.
- [ ] F07 — Capacity beyond 200, including the future 800-attendee target: implement limits/concurrency changes first, then dedicated load, contention, export, scanning and venue rehearsals. Existing demo/roster tests do not establish live capacity.

## Result log and next-session handoff

For each test append:

| Test ID | Date/time + timezone | Device / OS / browser | Release SHA | Attendee / starting counts | Observed result + ending counts | Status | Evidence / defect / retest |
|---|---|---|---|---|---|---|---|
| P01 | Not run | Record next session | Verify current release | RECON-004 not created; 2 inside / 1 departed / 0 not arrived | — | Not run | Resume here |

Keep credentials and private identifiers out of screenshots/logs published to GitHub. Record whether evidence was user-reported, agent-observed UI, actual hosted database/API, or mocked automation. Store sensitive event records only in the approved private location.

Before ending a session update: last passed test, next unchecked test, current counts/attendee states, any pending request reference (privately if needed), tickets replaced/revoked, active passes and expiry, blocked items, and defects. Preserve history rather than resetting the event. Re-run affected tests after fixes; do not silently carry acceptance across behavior changes.

Related records: [current state](https://github.com/BlakeDanielson/prom-build/blob/main/docs/current-state.md), [live release evidence](https://github.com/BlakeDanielson/prom-build/blob/main/docs/live-workspace.md), [pilot readiness](https://github.com/BlakeDanielson/prom-build/blob/main/docs/pilot-readiness.md), [reconciliation runbook](https://github.com/BlakeDanielson/prom-build/blob/main/docs/attendance-reconciliation.md), [testing and release](https://github.com/BlakeDanielson/prom-build/blob/main/docs/testing-and-release.md), [delivery plan](https://github.com/BlakeDanielson/prom-build/blob/main/docs/delivery-plan.md).

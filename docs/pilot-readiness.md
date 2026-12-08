# First pilot readiness

Resume hands-on acceptance from [the rehearsal test checklist](rehearsal-test-checklist.md), which records completed phone tests, the current fictional event state and remaining pilot/full-platform acceptance.

Updated December 2, 2026. Target planning window: April 2027 or later, subject to an actual organizer's event date. No organizer or event is committed yet. This is a working delivery plan, not a declaration of readiness.

## Offer and scope

Blake wants a free first pilot. Plan for one event with 20–200 attendees, with Schoolstub's platform fee waived and an agreed setup/training/support window. Keep ticket sales with the organizer's existing provider. Ask for a rehearsal and post-event feedback; testimonials are optional and only after a successful event. A later $1 per paid ticket platform fee is a pricing hypothesis, not an implemented charge or an all-inclusive processing price. Complimentary tickets would be excluded under that proposed model. Do not promise unlimited onsite support at that price.

The pilot should prove a clear roster → organizer review → ticket → confirmed arrival/departure → closeout workflow. Parent arrival/departure notifications are included in the pilot offer by Blake’s December 8 direction and advertised as built for the pilot. The merged implementation still requires activation and end-to-end acceptance before the event. The current application cannot run a real event yet.

## Delivery checklist

| Work | Owner | Status and acceptance evidence |
|---|---|---|
| Identify organizer, date, venue, expected attendance, event lead and authority to run the pilot | Blake | Open. Confirm admission/departure rules, existing payment/agreement process, device availability and venue connectivity. |
| Organizer-recorded admission readiness | Engineering | Deployed and hosted-verified December 2. Defaults to Needs review; organizer-only status/reason history; database blocks uncleared QR and roster check-in; checkout unaffected. See migration rollout below. |
| Ticket distribution and replacement | Engineering + organizer | Printable batches/mobile links deployed and hosted-verified December 2; Schoolstub email configured with a fictional ticket reported delivered. Rehearse print/phone use, recipient accuracy, retries and revocation. Email uses individual confirmed recipients; automated bulk sending remains out of scope. |
| Attendance correction and recovery | Engineering | Same-tab reload recovery deployed; hosted saved/cancelled settlement checks passed. Event-lead-only audited corrections are deployed with hosted separate-connection race acceptance; preserve original history and operation identity. No silent re-entry or deletion of original events. |
| Closeout and fallback | Engineering + organizer | Organizer roster/attendance CSV deployed; real five-row download verified. Paper roster and reconciliation are deployed, pending organizer/physical rehearsal; identify event lead for exceptions. A network outage must not produce false digital confirmations. |
| Parent messaging, included in pilot scope | Engineering + organizer | Built and merged in PR #34; activation and acceptance open. Complete hosted setup, sender approval, scheduler configuration, concurrency/load and adult-phone delivery/opt-out rehearsal. Verify contacts and consent and rehearse failure handling. Never imply a departure scan proves arrival at home. |
| Data handling and environment readiness | Blake + engineering | Open. Agree minimal fields, access, retention/deletion, support responsibilities and needed school/venue approval. Verify hosted Auth/RLS, monitoring and recovery; use synthetic records until authorized. |
| Device and venue rehearsal | Blake + volunteers | Open. Physical iPhone/Android, four intended operator devices, 200 synthetic attendees or actual planned smaller load, printed/displayed tickets, poor light and network loss. |
| Launch decision | Blake + organizer | Open. All in-scope blockers resolved; signed-off rehearsal results, named support contacts, rollback/fallback and device/pass plan. |
| Post-event review | Blake + organizer | After event. Reconcile attendance and exceptions, review costs/support time, collect feedback, execute agreed retention/deletion. |

See [the consolidated delivery plan](delivery-plan.md) for the latest cross-chat scope, priorities and testing gates. Optional integrated sales are approved as future scope; external sales remain the initial fallback.

## Next implementation sequence

1. Admission readiness and recovery/export are deployed and hosted-verified. Repeat the flow on intended physical devices.
2. Rehearse configured email delivery and physical printing; use the pilot organizer's existing agreements initially if appropriate. Custom agreement collection can be a later module.
3. Rehearse deployed audited corrections and paper reconciliation with the designated event lead before relying on Schoolstub at a real door.
4. Activate and verify the merged parent texting implementation for the pilot, following its launch gates.
5. Run the complete venue/device rehearsal, then make a go/no-go decision.

Recruitment can proceed alongside implementation. December/January: identify organizers and rehearse the core flow. February: resolve delivery/recovery and agreed messaging scope. March: complete hosted/device/venue acceptance. These are planning targets, not committed delivery dates or verified school calendars.

## Admission readiness rollout

Migration: `supabase/migrations/20261202230000_admission_readiness.sql`. Do not apply it during an event with active scanners.

- Review and test the migration in an isolated environment with fictional records, including existing records and multiple devices.
- Deploy in a coordinated maintenance window: apply the migration, deploy the matching UI, and reload scanner tabs. Older clients cannot clear attendees and will show a generic rejection if they try to admit an uncleared attendee. New clients against the old schema fail closed for check-in.
- Existing and new attendees without review history show Needs review; there is no automatic grandfathered clearance. The organizer must explicitly verify each unarrived attendee before admitting them. Existing inside attendees can still check out.
- Verify two organizations, a revoked organizer, expired/revoked volunteer access, both QR/roster paths, clearance withdrawn between lookup and save, stale organizer reviews, lost-response replay and private-note isolation.
- Record exact migration, app SHA, environment, test results and limitations in `live-workspace.md` after actual hosted verification.
- Preserve review and attendance history on rollback. A frontend rollback does not undo the gate; do not remove the admission requirement or drop audit records merely to restore the old UI. Pause new admission and restore a compatible UI or use the agreed supervised fallback.

## Proposed rehearsal pass criteria

Every admission has organizer clearance and a confirmed write; duplicate submissions produce one log entry; cross-event/organization access is denied; private review notes never reach volunteer responses; checkout remains possible under a hold; an unresolved save never displays success; paper records reconcile without losing original times; roster/headcounts/closeout reconcile. Any promised notifications have verified delivery/failure handling. A real device must scan reliably under venue conditions. Record failures and rerun affected cases before launch.

## Recovery and export rollout

Apply `20261203000000_recovery_export.sql` after the admission migration. Pause scanner activity and let existing requests finish before changing the functions; deploy the matching UI and reload operator tabs. The new request lock must be used by all active writers. Do not remove cancellation checks or discard cancellation records on rollback: delayed requests must remain blocked. Restore a compatible UI while preserving the database protections.

Rehearse both races on hosted PostgreSQL using separate connections: original save wins versus recovery cancellation wins. Confirm one saved log or one cancellation, never a late write after cancellation. Also test a lost recovery response, QR revocation after a successful save, revoked operator access, blocked/corrupt session storage and reload while offline. Embedded PostgreSQL tests and mocked browser journeys do not prove multi-connection scheduling.

Export and reconcile a fictional roster containing no-shows, inside and departed attendees; verify operator labels and UTC timestamps. Confirm another organization and volunteers cannot export. Store downloaded real-event reports only in an organizer-approved location. Record exact SHA, migration and hosted/device evidence in the live workspace before launch.

## Parent texting candidate — December 3, 2026

Parent texting was merged in PR #34 on December 8 and is advertised as built for the pilot by owner direction. Activation and real-event readiness remain open. Before using it at an event, complete the [candidate launch gates](parent-texting-progress.md): isolated real Auth/RLS/concurrency and scheduler evidence, correct sender/consent/support setup, controlled adult-phone carrier tests, retention/restore rehearsal and exact-commit rollout. Development authorization does not authorize production migration, provider spending or real SMS.

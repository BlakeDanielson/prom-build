# Attendance corrections and paper reconciliation

## Scope and authority

A designated event lead can correct mistaken attendance or reconcile a numbered paper record. An active organizer membership alone cannot make adjustments. A manager of the event's organization assigns and removes leads on the Team tab (`set_event_lead`); only active organizers of that organization can be leads, nobody else can grant the capability, and every change is kept in `event_lead_changes`. Removing a lead blocks new adjustments. Removing an organizer from the organization, or their leaving, removes their lead rights on all its events at once; re-joining does not restore them. Archived events accept no new leads. Recovery of a prior adjustment remains available to its original active organizer even if lead designation was removed.

This workflow repairs history, not actual re-entry. The lead confirms identity, evidence and actual times. Do not erase a legitimate departure to allow someone back inside. Schoolstub does not collect permissions or send notifications in this release.

## Workflow

Open Attendees, select an attendee, then Correct attendance / enter backup roster. Review current attendance and revision. Select Correct a mistaken record or Enter attendance from backup roster, enter actual arrival/departure in the displayed device timezone, and provide a reason. Paper entries require a unique event-wide reference such as Sheet 2 row 14. Preserve original times when adding a missing departure. Review before/after details and explicitly confirm.

Use Clear departure time to remove a mistaken checkout on mobile, or Clear arrival time when repairing an arrival. These buttons only clear form fields; Review adjustment and Confirm adjustment are still required to save.

Blank arrival and departure represent Not arrived; arrival only means Inside; both mean Departed. Departure must follow arrival and times cannot be in the future. Paper entry only adds missing facts; changing an existing time requires an explicit correction. Any new recorded arrival from Not arrived requires current admission clearance at the database.

The original scans remain unchanged. Each adjustment records actor, source, reason/reference, recording time and complete before/after attendance with the expected revision. Current headcounts, QR lookup, ticket issuance, history status and exports use the same effective attendance projection. Revision increases for every scan or adjustment; it is no longer the number of arrival/departure states. Scanner direction remains explicit and checkout is final unless a lead repairs a mistaken record.

## Recovery and concurrent operators

Before sending, the browser persists only event/operator-scoped request and attendee identifiers using the existing attendance recovery slot. No notes, actual times, names or QR credentials are persisted. Unavailable storage blocks submission. A pending adjustment blocks other actions in that flow; after reload, either the adjustment view or scanner settles it before new attendance.

Recovery takes the same request and attendee locks as the writer. It returns the original committed adjustment or records an irreversible cancellation of the absent request, rejecting delayed writes. An uncertain response never proves failure and never prompts a new request automatically. A confirmed correction increments attendance revision, so earlier scans with stale expected revisions cannot commit afterward. Previously committed scan replays retain their original result without undoing corrections.

Closing the tab, clearing storage and revoked organizer access still require lead reconciliation. The application does not queue offline writes. Another device's current headcount can be stale until refreshed; all new writes revalidate versions and authorization.

## Backup attendance roster and closeout

Printed tickets with QR codes use the normal scan-and-confirm flow. Backup roster entry is only for attendance handwritten during an outage, entered afterward by the event lead.

Activity offers Download backup attendance roster CSV. Print with space for actual arrival/departure, timezone/UTC offset and volunteer initials. Keep a single identifiable sheet/row reference per paper record. The printed admission state is only a snapshot; the event lead remains responsible for clearance changes and exceptions during an outage.

When connected, reconcile each paper row against the latest digital state. Do not transcribe it as an immediate live scan. Duplicate references are rejected case-insensitively; unchanged records are rejected; conflicting existing facts require a correction. Mark the physical row reconciled only after confirmed success or saved recovery. Store paper and downloaded files only in the approved event records location.

Download a fresh closeout CSV, compare no-shows/inside/departed totals against paper sheets and original/adjustment history, and investigate every discrepancy. The CSV includes adjustment count and last adjustment time, but no private reasons, bearer credentials or contact data.

## Rollout and rollback

Migration: 20261205000000_attendance_reconciliation.sql. Pause attendance before migration, wait for in-flight requests, apply once after reconciling hosted migration history, deploy matching UI, reload all operator tabs and explicitly assign event leads (since `20261212000000_event_leads.sql`, managers do this on the Team tab). The migration backfills current state from original logs without granting any lead automatically.

The migration removes the old one-row-per-attendee/action uniqueness constraint so a repaired mistaken scan can be followed by a legitimate scan. Transactional effective-state checks enforce the allowed transitions. The private projection is updated atomically by the scan trigger or adjustment writer. Direct client writes remain denied.

Do not roll back to functions that count raw scans to infer current status, restore the old uniqueness constraint after corrections, remove cancellation protections, or delete audit rows. Pause operations and restore a compatible release while preserving the projection and histories. A frontend rollback alone is not a database rollback.

## Acceptance

Cover lead/nonlead/volunteer/cross-organization access, revoked membership, existing-data migration, reason/time/reference validation, current clearance, stale scans/adjustments, same-request replay and payload mismatch, both settlement race orders, duplicate paper references, original-history preservation and current QR/issuance/export agreement.

Browser coverage must include explicit review, successful paper entry, lost response and reload into scanner recovery, blocked storage, lead denial, corrected revision QR checkout and paper export. Rehearse on physical devices and with the organizer's actual paper process before a real event.

Hosted release: PR #16 at d8a95a3, migration 20261203004930_attendance_reconciliation (repository filename 20261205000000_attendance_reconciliation.sql). Do not replay based on the different timestamp. See live-workspace.md for hosted race evidence and remaining acceptance.

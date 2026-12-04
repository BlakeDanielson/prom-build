# SSS rehearsal preparation checkpoint — December 3, 2026

## Verified baseline

Production Vercel deployment `dpl_G6b6jFRRbnWmLrbYgHzru7C4pZma` is READY at SHA `e21be48cd7cf93ad7bf5debb9ae74a59cc4d8528`. Hosted migrations include public_sites and attendance_reconciliation (`20261203004930`); no migration or application release was made during preparation. The later CSS release is recorded below.

New event: **SSS Junior Prom — FICTIONAL REHEARSAL**, ID `c94046c3-b692-4dec-8059-17ca9e63eec4`, date December 5, 2026, capacity 20. Created through the real organizer UI under the existing authorized organization. The existing organizer/reconciliation lead was designated lead for this fictional event through the administrator connector. No other membership was changed. Separate SSS school publication is not prepared.

All 20 fictional roster rows were imported through the UI. Repeat preview recognized 20 existing rows; conflicting-name and over-capacity previews were rejected. All attendees initially required review. Organizer UI reviews set 18 Cleared, SSS-007 Needs review, and SSS-008 On hold. Each reason explicitly labels the review fictional.

Database and desktop overview confirmed **0 Inside / 20 Not arrived / 0 Departed** after preparation. No attendance was recorded. Existing reconciliation rehearsal was not changed. There are 20 active tickets. Repeating batch generation reported zero new and 20 skipped; existing tickets were preserved. No volunteer passes have been created yet.

## Files saved privately

Actual one-time ticket batch saved outside the repository: `~/Downloads/Schoolstub-SSS-rehearsal-tickets-2026-12-03.pdf` (381574 bytes). Native Chrome print preview contained all 20 named ticket cards, one per page, plus a blank trailing page 21. Physical printing and QR decoding from the saved PDF remain untested; print pages 1–20 for this batch. Do not publish the PDF or its QR credentials.

The app downloaded both baseline attendance and paper-roster CSVs to Downloads, with event ID above and UTC filename date `2026-12-04` (local session was December 3). Each downloaded file contains 20 rows. UTC filename date is expected; record America/Denver and actual offset on paper.

## Agent-observed physical iPhone via Mirroring

- Existing signed-in Safari session loaded the new event and 0/20/0 counts. This was session reuse, not a fresh password-login test.
- Roster lookup showed Avery pending and check-in disabled.
- After organizer clearance on Mac, phone refresh showed Cleared and enabled check-in.
- Selecting check-in opened explicit confirmation for Avery/SSS-001, while count remained zero.
- Cancel returned to roster lookup. Database independently confirmed no attendance write.
- Denying the camera prompt displayed camera-unavailable/permission-denied guidance with manual/image alternatives. No camera scan or confirmed attendance was performed.
- Mirroring disconnected when phone was used, then reconnected. No uncertain attendance save was in flight.

Model, OS version and Safari version were not captured. Wi-Fi indicator was visible; battery changed from 60% to 59%. Blake explicitly approved camera access. Safari permission was accepted, but iPhone Mirroring displayed “iPhone camera is not available from Mac.” Physical camera testing therefore continued directly on the phone with Blake.

## Physical camera follow-up (user-reported)

Blake scanned Avery / SSS-001 from page 13 of the saved PDF, reached confirmation without saving, and confirmed the correct identity and camera staying active after Cancel. The agent displayed Charlotte / SSS-015 on page 14; Blake reported the next scan continued working without restarting. This covers consecutive scan/cancel behavior, not continuous scanning after a committed save. An independent database check after Avery confirmed all 20 remained Not arrived at revision zero. No physical print or lighting test is claimed.

## Findings requiring follow-up

1. iPhone Safari enlarged/clipped the page horizontally after roster-search focus, persisting into confirmation/scanner. The search input computed to 14px in the regression test. A 16px field fix is locally verified; physical Safari zoom causation and retest remain open. Text and right edge were clipped, though cancel remained usable. Reproduce at default zoom and fix/retest before acceptance.
2. Chrome print preview added a blank 21st page to 20 ticket cards. Preserve original PDF. Follow-up replaces the final forced break with breaks between ticket sections; automated 1/2/20-ticket Letter/A4 PDFs pass. Native Chrome print dialog and physical printer retest remain open.
3. Negative import warning persisted while viewing attendees/ticket batch until subsequent navigation. Cosmetic stale-message issue.

## Resume

Continue with the layout fix/retest and continuous scanning after a confirmed save in a designated test scenario. For the full scheduled run, preserve all 20 Not arrived until actual rehearsal actions. Use the saved ticket PDF; do not regenerate/replace tickets merely to redisplay credentials. Create named event-only volunteer passes for the intended test devices, record expiry privately, and verify lead correction controls. Finish school-publication setup if in scope. Print tickets and backup roster, then follow README scenarios and record real observed times. Full arrival/departure, corrections/paper entries, Android, concurrent devices, camera lighting, retention/restore and venue acceptance remain outstanding.

## Released follow-up

PR #22 deployed the field-size, mobile toolbar and print-break fixes at `30fe434c7e6bdf455d37771dbf9fc51087058240` (`dpl_5TrVzTfbmMo6KtvPCdNeFQF4DKFd`). Local 27 unit/database + 66 browser tests passed; production bundle 62 passed / four local-only skips. Separate live organizer/scanner checks confirmed 16px search fields and unchanged 0/20/0 counts. Phone zoom and native printing retests remain pending. See the dated release entry in [live workspace](../../live-workspace.md).

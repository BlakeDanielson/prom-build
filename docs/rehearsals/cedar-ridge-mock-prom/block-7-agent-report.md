# Cedar Ridge fictional rehearsal — block 7

Report from the computer-use agent that drove the Mac for Block 7, as supplied by Blake. Fictional event: Cedar Ridge After-Prom — FICTIONAL MOCK. Browser interaction, physical scans and paper only. This evidence does not establish real-event readiness. An engineering database check follows the report.

All times below are **December 5, 2026, Mountain time (UTC−07:00)** unless marked UTC.

**Block 7 completed.** The duplicate reference was refused, its unresolved request was safely cancelled, and attendance stayed correct.

## A. Database-unreachable test — Jack Martinez, CR-022

- Created **CR-022 Chrome Incognito**, valid one hour, expiring **11:02:49 PM**. The link remains active; it was not revoked.
- Initial setup encountered a clipboard mistake that opened a Google search with ordinary instruction text. The private link was not sent to Google. The actual link was subsequently pasted only into the Incognito address bar.
- The door page initially stayed blank, then loaded automatically without a reload: **Connected · 35 inside**.
- Scanned Jack's ticket and verified **Jack Martinez · CR-022 · Admission: Cleared · Not arrived**. The confirmation remained unsubmitted during the network test.
- **10:14:18 PM:** Blocked the Supabase request domain in DevTools.
- **10:14:24 PM:** Observed **"Reconnecting… 35 inside"** and:
  > "Reconnecting… Showing attendance from 10:14:12 PM. Every scan and save is still checked before it counts."
- Jack's confirmation remained visible. No success message appeared.
- **10:14:30 PM:** Unticked the domain block, approximately **12 seconds** after blocking.
- **10:14:36 PM:** Verified **Connected · 35 inside**, with last refresh **10:14:31 PM**.
- After Blake's approval, confirmed Jack's check-in at **10:15:13 PM**:
  > "Jack Martinez: check-in confirmed. No parent message was sent."
- Jack showed **CR-022 · Inside**; count became **36 inside**. Closed DevTools and the Incognito window.

### Camera issue and test limitation

Blake reported that switching desktop windows on the Mac appears to stop the scanner camera. We observed the camera stop around opening DevTools while connectivity remained intact. The exact trigger was not established.

Before the domain block, the camera already showed **"Camera is off. Start when you're ready."** Therefore, preservation of the camera during the network interruption was **not verified**. Jack's pending confirmation and connection recovery were verified.

## B. iPhone-only outage

At **10:16 PM**, Blake's screenshot showed Airplane Mode and:

> "Offline. Attendance cannot be confirmed. Nothing is queued automatically."

> "Connection unavailable"

> "Attendance is unavailable until a fresh authorized connection succeeds."

The camera preview and scanning controls were absent. **No offline scan was attempted**, because no camera was available. No success or queued request was observed.

Blake recorded these paper times:

| Attendee                | Paper reference | Arrival  | Departure |
| ----------------------- | --------------- | -------- | --------- |
| Harper Robinson, CR-017 | CR-PAPER-01/017 | 10:17 PM | None      |
| Henry Walker, CR-018    | CR-PAPER-01/018 | 10:20 PM | 10:23 PM  |

Before reconciliation, Sally's organizer showed both students **Not arrived**, with **"No attendance recorded yet."**

Blake restored the iPhone connection and confirmed **Connected · 36 inside**. Whether a pending/interrupted indicator was absent was not separately confirmed.

## C. Paper reconciliation

Both records used **"Enter attendance from backup roster."**

| Attendee | Exact review "After"                                                      | Save recorded | Result              |
| -------- | ------------------------------------------------------------------------- | ------------- | ------------------- |
| Harper   | "After: Arrival 12/5/2026, 10:17:00 PM · Departure None"                  | 10:22:33 PM   | Inside · Revision 1 |
| Henry    | "After: Arrival 12/5/2026, 10:20:00 PM · Departure 12/5/2026, 10:23:00 PM" | 10:23:27 PM   | Departed · Revision 1 |

Both reviews showed:

> "Before: Not arrived · Arrival None · Departure None"

Both saves confirmed:

> "Attendance adjustment confirmed. Original history is preserved. No parent message was sent."

Reasons recorded exactly:

- Harper: **"Fictional rehearsal: arrival recorded on paper during outage"**
- Henry: **"Fictional rehearsal: arrival and departure recorded on paper during outage"**

Blake was told to tick each paper row as reconciled only after its save succeeded. Harper's save produced **37 inside, 0 departed, 3 not arrived**; Henry's produced **37 inside, 1 departed, 2 not arrived**.

### Duplicate-reference test — Zoe Adams, CR-037

The first submission attempt was blocked by automatic approval review before reaching Schoolstub. That review was cancelled. After Blake explicitly approved the exact test again, submitted:

- Reference: `cr-paper-01/017 ` — lowercase, with one trailing space
- Arrival: **December 5, 10:17 PM**
- Departure: empty
- Reason: **"Fictional rehearsal: duplicate reference test"**

Schoolstub's exact refusal:

> "This backup roster reference was already used. Resolve this request and inspect history."

The screen remained on **"Resolve interrupted attendance"** after 10 seconds, with navigation disabled. No automatic retry occurred.

After Blake authorized it, clicked **Resolve interrupted adjustment exactly once**. Exact result:

> "The absent adjustment was cancelled. A delayed request can no longer save it. Review and confirm again if needed."

Verified afterward: **Zoe remained Not arrived · Revision 2**.

## D. CSV checks

Exported at **10:25:00 PM**. Schoolstub reported:

> "Exported 40 attendees, including 37 still inside, as of 12/5/2026, 10:25:00 PM."

Filename:

`schoolstub-attendance-6d1a4870-ea47-48e9-8453-eb3ad58d7886-2026-12-06 (1).csv`

Opened in Numbers, inspected, and closed **without saving changes**. The downloaded file was not moved or deleted.

Verified:

- **40 attendee rows**, plus one header row; **15 columns**.
- Harper: arrival **`2026-12-06T05:17:00.000Z`**, no departure.
- Henry: arrival **`2026-12-06T05:20:00.000Z`**, departure **`2026-12-06T05:23:00.000Z`**.
- Zoe and Caleb: **Not arrived**, with no arrival or departure times.
- No email column; searching for **`@`** returned **"Not Found"**.

## Brief messages and controls

These loading messages cleared automatically without retry clicks:

- "Loading organizers…"
- "Loading event leads…"
- "Loading admission status…"
- "Loading history…"
- "Attendance review unavailable."
- "Attendance unavailable"
- "Access status unavailable"
- "Readiness unavailable"
- "Email delivery is not set up on this server. Print or replace the ticket instead."

No Schoolstub page was reloaded, website data was not cleared, and **End this device session** was never clicked. The only Resolve action was the single click Blake explicitly approved.

**Final verified overview at 10:33:02 PM: 37 inside, 1 departed, 2 not arrived, 40 of 40 places.**

## Engineering check (read-only database, 10:37 PM)

Run separately from the agent, against the hosted project. It agrees with the report on every point it can see:

- 40 attendees; 37 inside, 1 departed; not arrived are CR-037 and CR-038 only.
- CR-022: one check-in at 10:15:13 PM by "CR-022 Chrome Incognito".
- CR-017: paper adjustment saved 10:22:33 PM, reference `CR-PAPER-01/017`, arrival 05:17:00Z, no departure. CR-018: paper adjustment saved 10:23:27 PM, reference `CR-PAPER-01/018`, 05:20:00Z to 05:23:00Z. Neither has a scan row, so nothing was recorded while the iPhone was offline.
- Duplicate test: no adjustment was added for CR-037 (still version 2, no times), and exactly one reconciliation cancellation exists, for CR-037. No door-request cancellations.
- Totals: 39 scan rows, 5 adjustments (3 corrections, 2 paper).

What the database cannot show, and so rests on the agent's and Blake's observation alone: the Reconnecting banner and its timings, the offline iPhone screen, the blank door page, and the CSV file contents.

Reading of the camera report: the scanner deliberately stops the camera whenever its page is hidden (`app/organizer/qr-scanner.tsx`, on `visibilitychange`). Moving to another desktop or full-screen window on the Mac hides the page, so the stop Blake saw is expected behavior, not a fault. The screen then says only "Camera is off. Start when you're ready." without saying why.

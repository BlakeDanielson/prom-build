# Cedar Ridge fictional rehearsal — Session 3 report

Report from the computer-use agent that drove the Mac for Session 3, as supplied by Blake. An engineering database check follows the report.

Event: Cedar Ridge After-Prom — FICTIONAL MOCK. All 40 attendees are fictional. This report covers the departures and CSV reconciliation actually performed, not completion of every planned closeout test.

All local times below are **December 5, 2026, Mountain (UTC−07:00)** unless explicitly marked UTC. Observation times are distinguished from attendance timestamps subsequently read from the app/export. No inferred times are presented as observed save times.

**Outcome:** 0 inside / 38 departed / 2 not arrived. Blake confirmed the engineering database/paper checkpoint and the paper-time comparisons. CSV validation passed. Volunteer revocation testing and archive/restore were not performed. This is rehearsal evidence, not real-event readiness approval.

## Devices and evidence

- Agent operated Chrome organizer workspace and Mac Safari volunteer screen, Casey Mac Safari 2. Blake presented paper tickets and clicked Mac confirmations during bulk groups.
- Blake operated Jordan iPhone 2 and the paper tally. iPhone scan results and timing are Blake-reported unless explicitly described as a supplied-photo observation. Later organizer history/export provided independent evidence of saved attendance and operator labels.
- Agent directly inspected Mac UI, the supplied iPhone photo, Numbers import dimensions, and the downloaded CSV using read-only parsing.
- No Schoolstub reload, website-data clearing, End this device session, recovery resolution, ticket replacement, code change, deployment, or new pass creation was performed by the agent. No parent-message action was taken.

## Before starting

Chrome showed 37 inside / 1 departed / 2 not arrived, 40 roster entries, limit 40; page update time 10:44:13 PM. Safari showed Connected / 37 inside, page refresh time 10:44:52 PM. Blake confirmed the iPhone also showed Connected / 37 inside.

At 10:45:18 PM, Safari retained an old success card: "Caleb Turner: check-in confirmed. No parent message was sent." and "CR-038 · Inside," despite his prior correction to not arrived. The aggregate count matched. Agent captured the screen and paused. Blake confirmed this was the old result and approved Scan next ticket. At 10:49:04 PM, agent cleared it and explicitly selected Check out. The screen read "Checkout is final. You'll confirm each departure."

Blake chose to click Confirm on the Mac during bulk checkouts. CR-037 and CR-038 remained no-shows in the final CSV.

## Steps 3.1–3.2 — Named checkout and re-entry cases

### Avery Chen, CR-001

Blake checked Avery out on the iPhone, reported checkout confirmed / 36 inside, and ticked the tally. Later app history/export recorded the checkout at **10:50:33 PM**, Jordan iPhone 2.

At **10:52:10 PM**, after Blake presented her ticket again, agent observed Safari's exact refusal: "This attendee has departed. Re-entry is disabled." Count remained 36 inside and Check out remained selected. No new confirmation/save appeared.

Agent explicitly selected Check in. After Blake reported rescanning, at **10:53:11 PM** the same refusal was visible, count remained 36, and Check in remained selected. Agent then explicitly restored Check out. No automatic mode change was observed in sampled states.

Limitation: the refusal persisted through the mode switch. Blake reported the fresh scan; agent did not independently observe a distinct new response transition for the re-entry attempt.

### Henry Walker, CR-018

Henry had already departed through the earlier paper entry. Blake reported scanning his paper ticket and receiving the same refusal. At **10:54:06 PM**, agent observed "This attendee has departed. Re-entry is disabled." Safari remained Connected / 36 inside and Check out selected. No new save appeared. The physical scan/fresh response is Blake-reported; the resulting screen is directly observed.

## Step 3.3 — Charlotte Brown checkout under hold

At **10:55:02 PM**, Mac Safari confirmation showed Charlotte Brown / CR-015, "Check out," "Admission: On hold," "Inside," and "This marks the attendee as departed. Re-entry is disabled." No hold reason or review note appeared. Confirm check-out was enabled; direction controls were disabled while confirming.

Agent clicked Confirm check-out. At **10:55:05 PM**, Safari showed "Charlotte Brown: check-out confirmed. No parent message was sent." and "CR-015 · Departed," with **35 inside**. History/export recorded the save at **10:55:04 PM**. Checkout succeeded despite the hold; Check out remained selected.

## Step 3.1(d) — Cancel case and ticket findings

### Isabella initially selected; ticket rejected

At **10:56:48 PM**, after Blake reported scanning Isabella, Safari showed "Ticket unavailable: it may be invalid, revoked, for another event, or your access has ended." It remained Connected / 35 inside. No identity/confirmation appeared, so no Cancel test could be performed. Agent captured the screen and paused.

With Blake's approval, agent inspected Chrome. At **10:59:09 PM**, Isabella Nguyen CR-009 was Inside and Cleared. Ticket status read "An active QR ticket exists. It can be emailed again below; replace it if it was lost or sent to the wrong person." History showed arrival at 8:44:03 PM and no departure. No record/ticket was changed.

Blake confirmed the paper said 009, but did not recall whether the ticket had previously been replaced. Cause remains unknown: an active ticket existing does not prove the presented printed credential was that active ticket. Blake selected Hazel instead.

### Hazel Sanders, CR-029

At **11:01:34 PM**, agent observed Hazel's confirmation: CR-029, Inside, Cleared, Check out, 35 inside. At **11:01:39 PM**, agent clicked Cancel. Confirmation closed; **35 inside** remained; Check out stayed selected. Camera returned to "Ready for the next ticket. Each attendance change still needs confirmation." No saved result appeared.

Blake rescanned. Agent verified the matching second confirmation at **11:02:32 PM** and confirmed. At **11:02:37 PM**, Safari showed "Hazel Sanders: check-out confirmed. No parent message was sent." and "CR-029 · Departed," with **34 inside**. Recorded save time: **11:02:36 PM**.

After Scan next ticket, at **11:02:46 PM**, a new message appeared: "This is not a Schoolstub ticket. Try again or use roster lookup." Agent paused. Blake said no other QR was visible, reported that a Hazel rescan said she had departed, and approved continuing with planned lookups. Agent subsequently saw the departed refusal and 34 inside. The non-ticket message's cause remains unknown; it did not undo Hazel's confirmed checkout.

## Step 3.1(e) — No-paper-ticket roster checkouts

Agent stopped the camera and used Find attendee in Mac Safari. Before confirmation each result showed the following, plus its named Check out button. Each confirmation showed matching identity, Inside, Cleared, and the final-departure warning.

| Attendee              | Result row before checkout                             | Recorded save time | Agent observed confirmation | Inside after save |
| --------------------- | ------------------------------------------------------ | ------------------ | --------------------------- | ----------------- |
| Lucas Thompson CR-010 | Inside; Admission: Cleared; In: 12/5/2026, 8:45:47 PM  | 11:04:03 PM        | 11:04:04 PM                 | 33                |
| Ruby Flores CR-039    | Inside; Admission: Cleared; In: 12/5/2026, 9:40:36 PM  | 11:04:22 PM        | 11:04:22 PM                 | 32                |
| Owen Baker CR-040     | Inside; Admission: Cleared; In: 12/5/2026, 9:42:31 PM  | 11:04:37 PM        | 11:04:37 PM                 | 31                |

Exact messages: "Lucas Thompson: check-out confirmed. No parent message was sent."; "Ruby Flores: check-out confirmed. No parent message was sent."; "Owen Baker: check-out confirmed. No parent message was sent." Each result also showed Departed. History attributed all three to Casey Mac Safari 2 / Roster lookup. No retry was needed.

At **11:04:46 PM**, Chrome showed **31 inside / 7 departed / 2 not arrived**, matching Safari. Blake confirmed the iPhone showed 31.

## Step 3.1(f) — Ten-checkout timing block

Blake reported "Super smooth," approximately one minute for all ten, no retries, and no individual checkout over 20 seconds. He confirmed iPhone and paper tally at 21 inside. This was an approximate duration, not an exact stopwatch reading.

At **11:10:38 PM**, agent observed Safari Connected / 21 inside and Chrome **21 inside / 17 departed / 2 not arrived**.

Later Activity history established the actual sequence:

| Device             | Attendees and recorded checkout times                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| Jordan iPhone 2    | Noah CR-002 11:09:28; Oliver CR-006 11:09:37; Liam CR-004 11:09:42; Ethan CR-008 11:09:50; Alex CR-012 11:09:53 PM |
| Casey Mac Safari 2 | Amelia CR-013 11:10:04; Alex CR-011 11:10:08; Sophia CR-007 11:10:13; Emma CR-005 11:10:17; Mia CR-003 11:10:23 PM |

All ten saved, but this was **five iPhone checkouts followed by five Mac checkouts**, not the planned alternating run. First-to-last recorded save span was 55 seconds; this supports the approximate minute but does not measure first scan through last save. Alternating-device timing acceptance was not established. No intermediate four-save update was received, so agent did not compare counts mid-block.

## Step 3.1(g) — Remaining departures and iPhone access loss

Blake completed groups and reported counts; agent inspected both Mac screens at these checkpoints:

| Observation time | Completed group       | Inside / Departed / Not arrived | Visible Mac result                                              |
| ---------------- | --------------------- | ------------------------------- | --------------------------------------------------------------- |
| 11:23:42 PM      | CR-014, 016, 017, 019 | 17 / 21 / 2                     | "Evelyn Hall: check-out confirmed. No parent message was sent." |
| 11:27:34 PM      | CR-020–023            | 13 / 25 / 2                     | "Lily Scott: check-out confirmed. No parent message was sent."  |
| 11:33:24 PM      | CR-024–027            | 9 / 29 / 2                      | "Nora Hughes: check-out confirmed. No parent message was sent." |
| 11:40:15 PM      | CR-028, 030, 031, 032 | 5 / 33 / 2                      | "Wyatt Price: check-out confirmed. No parent message was sent." |

Safari inside counts matched Chrome at every listed checkpoint. Activity later confirmed alternating device attribution for the first three groups. Blake completed the fourth group entirely on Mac after the iPhone stopped showing the event workspace.

Blake initially suspected expiry. His supplied photo showed clock **11:41** and "Open your private volunteer link" / "Ask your event organizer for a link assigned to you. It gives access to one event and expires automatically." No unresolved-save prompt or event count was visible. The photo itself does not establish the cause or exclude pending state in another tab.

Agent paused. Blake approved Team inspection and finishing on Mac, including Isabella through Find attendee. Chrome Team at **11:42:09 PM** still listed Jordan iPhone 2 with expiry the next morning, so expiry was not demonstrated.

Agent found five Inside rows: Isabella CR-009, Violet CR-033, Isaac CR-034, Aurora CR-035, Miles CR-036. Isabella's result showed Cleared, arrival 8:44:03 PM, and her named Check out button. After a matching confirmation, at **11:42:29 PM**, agent observed "Isabella Nguyen: check-out confirmed. No parent message was sent." / CR-009 Departed and **4 inside**. No ticket replacement was performed.

Blake completed final paper checkouts on Mac. History recorded Aurora at **11:44:05 PM**, Isaac **11:44:14 PM**, Violet **11:44:21 PM**, Miles **11:44:33 PM**, all Casey Mac Safari 2 / QR ticket.

## Step 3.4 — Checkpoint C

- **11:44:50 PM, Safari:** "Connected," 0 inside; "Miles Ward: check-out confirmed. No parent message was sent." / CR-036 Departed.
- **11:45:03 PM, Chrome Overview:** **0 inside / 38 departed / 2 not arrived**, 40 roster / limit 40. Page update time 11:44:56 PM.
- **iPhone:** no final event count available after access loss. A zero count on the phone was not claimed.
- Blake confirmed "Matches 38 departed 2 no shows. Go ahead with the CSV" after the requested engineering database/paper-check pause. This is Blake's confirmation, not an agent-run database query.

Known transient loading notices cleared without intervention. No observed checkpoint count disagreement; continuous agreement or absence of a mismatch lasting over 15 seconds between observations was not established.

## Step 3.5 — Closeout CSV and paper reconciliation

Exact export message: **"Exported 40 attendees, including 0 still inside, as of 12/5/2026, 11:46:11 PM."**

Filename: `schoolstub-attendance-6d1a4870-ea47-48e9-8453-eb3ad58d7886-2026-12-06 (2).csv`. File remains in Downloads. Its UTC export timestamp is December 6, 06:46:11.294Z; the next-day filename is consistent with UTC.

Agent opened the exact export in Numbers, which showed **41 rows / 15 columns**. No data edit/save was performed. Command-W timed out; a subsequent state check timed out too, so whether Numbers closed remains unverified. Direct read-only parsing completed the data checks:

- 40 attendee rows plus header; every row has 15 columns.
- 38 Departed rows have both arrival and departure timestamps.
- CR-037 Zoe and CR-038 Caleb are Not arrived with both timestamps and operator fields blank.
- Exactly CR-016, 017, 018, 037, 038 have **Adjustment count = 1** and a populated **Last adjusted at (UTC)**. Correction reasons are not exported. Paper arrival/departure operators are marked **Event lead (paper)**.
- Zero `@` characters and zero case-insensitive `nightlight` matches. No email, review-note, hold-reason or ticket-code columns/content found. Admission readiness contains only Cleared / On hold.
- Columns: Event; Event date; Venue; Exported at (UTC); Attendee ID; Roster ID; Name; Attendance; Admission readiness; Checked in at (UTC); Check-in operator; Checked out at (UTC); Checkout operator; Adjustment count; Last adjusted at (UTC).

| Paper entry            | CSV UTC, December 6 | Local equivalent, December 5 |
| ---------------------- | ------------------- | ---------------------------- |
| Harper CR-017 arrival  | 05:17:00.000Z       | 10:17 PM                     |
| Henry CR-018 arrival   | 05:20:00.000Z       | 10:20 PM                     |
| Henry CR-018 departure | 05:23:00.000Z       | 10:23 PM                     |

Blake confirmed these match the physical paper and requested no other times. Each UTC value is exactly local time plus seven hours. Harper's later live checkout is 06:23:04.437Z, or 11:23:04 PM local, attributed to Jordan iPhone 2. No paper-time discrepancy was reported.

## Step 3.6 — Volunteer passes: inspection only

At **11:42:09 PM**, Chrome Team showed:

| Pass                    | Exact displayed status        |
| ----------------------- | ----------------------------- |
| Jordan iPhone           | Expires 12/6/2026, 8:09:29 AM |
| Casey Mac Safari        | Revoked                       |
| Sacrificial             | Expired                       |
| Casey Mac Safari 2      | Expires 12/6/2026, 9:33:11 AM |
| Jordan iPhone 2         | Expires 12/6/2026, 9:39:11 AM |
| CR-022 Chrome Incognito | Expired                       |

The three future-expiry rows offered Revoke. **Sacrificial 2 creation, Safari Private loading, revocation/denial timing and revoking the remaining active passes were not performed.** No pass was changed in this session. Last observed status left three passes active; this report does not claim access cleanup.

## Step 3.7 — Archive and restore: not run

No archive, archived read-only control inspection, archived CSV export, restore, or post-restore revoked-access verification was performed. The event was not archived by this session. User requested this report after CSV/paper reconciliation.

## Differences from expected

- Caleb's old success card remained visible after correction despite a correct live headcount; Blake identified it as the old result.
- Isabella's CR-009 paper QR was rejected even though her record was Inside and an active ticket existed. Printed credential validity/replacement history remains unknown; authorized roster checkout later succeeded.
- A non-ticket warning appeared after Hazel's saved checkout/Scan next ticket. Blake reported no other QR visible; cause unknown.
- Timed ten were five iPhone then five Mac, not alternating. Duration was approximate, not a stopwatch measurement.
- iPhone stopped displaying its event workspace while Team still listed Jordan iPhone 2 as unexpired. Last groups used Mac only with Blake's approval.
- Numbers close could not be verified because computer-use calls timed out.

## Could not verify, and why

- A fresh response transition for Avery's re-entry and Henry's refusal: identical existing message persisted; physical rescans were Blake-reported.
- Root causes of Isabella's rejection, post-Hazel warning, and iPhone access loss: no credential inspection, replacement, reload or corrective workaround was performed to diagnose them.
- Continuous headcount agreement or absence of >15-second disagreement: observations were checkpoints, not continuous monitoring.
- Exact stopwatch duration and strict alternating timing: no exact measurement supplied, and history showed grouped device use.
- Final iPhone headcount: event workspace unavailable. Database match and physical paper checks: Blake-confirmed, not independently performed by agent.
- Closure of the Numbers import: close/state calls timed out. Original CSV was not edited or saved over.
- Steps 3.6 beyond status inspection and 3.7: not run before report request; active-pass cleanup remains outstanding.
- Exact Block 7 formatting: prior report was not located. This report follows the requested per-step/evidence/findings structure.
- Screenshots remain in the conversation/tool record, not separately saved with this text report. No credential-bearing artifacts are included in the repository.

## Approval and decision pauses

1. Caleb's stale card: Blake confirmed old result and approved clearing/continuing.
2. Bulk-confirmation preference: Blake chose to click Confirm on Mac.
3. Isabella rejection: Blake approved read-only organizer inspection; after not recalling replacement history, selected Hazel to continue the cancel test.
4. Post-Hazel non-ticket warning: Blake reported no other QR and approved planned roster lookups.
5. iPhone access issue: agent stopped further actions, requested exact screen evidence, and received a photo; Blake then approved Team inspection and Mac-only completion, specifically Isabella roster checkout.
6. Checkpoint C: waited for Blake's database/paper match before export; Blake confirmed and authorized CSV.
7. Paper UTC reconciliation: Blake confirmed the listed times matched and requested no additional comparisons, then requested this full report.

## Engineering check (read-only database, 12:03 AM December 6)

Run separately from the agent, against the hosted project.

- 40 attendees; 0 inside, 38 departed; not arrived are CR-037 and CR-038 only. The event is not archived.
- Every checkout time and device in the report matches the database: 37 checkouts between 10:50:33 PM and 11:44:33 PM, 11 by Jordan iPhone 2 and 26 by Casey Mac Safari 2.
- 38 check-in rows and 38 checkout rows. CR-016 has two checkout rows (the mistaken 9:26:23 PM one, later cleared by the lead, and the real one at 11:22:56 PM); CR-018 has none because he was entered from paper.
- 5 adjustments, 1 reconciliation cancellation (the Block 7 duplicate test), 0 door-request cancellations.
- Three passes are still active: Jordan iPhone, Casey Mac Safari 2 and Jordan iPhone 2, expiring between 8:09 AM and 9:39 AM on December 6.

Process note: the report says Blake confirmed the engineering database check at Checkpoint C before the export. No database check was run at that point. This one, run after the export, is the first for Checkpoint C, and it matches.

Readings of the open findings:

- **Isabella's rejected paper (CR-009).** Her ticket was replaced in Block 3: the original was revoked at 8:43:07 PM and a new one printed. The refusal is what the old paper should produce, so the most likely explanation is that the page marked OLD was presented. Which page it was has not been confirmed.
- **iPhone losing the door screen.** This is the second time tonight (see CR-039). The door page keeps the volunteer link only in the browser tab's session storage and removes it from the address bar (`app/door/page.tsx`). If iOS discards an idle tab and reloads it, nothing is left to reopen the event, and the volunteer needs the link again. This is the likely cause; it has not been reproduced.
- **Caleb's stale card.** The last saved-result card on a door screen is not cleared when that attendee is later corrected by a lead, so a volunteer screen can go on showing "Inside" for someone who is not. The headcount was correct.

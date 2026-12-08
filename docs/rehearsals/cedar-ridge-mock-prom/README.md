# Cedar Ridge mock prom: 40-person, one-operator home rehearsal

Run on the evening of December 5, 2026 (UTC−07:00; December 6 UTC). Status: **complete, with findings.** Every step was run on December 5–6. Final state, confirmed against the database: 0 inside / 38 departed / 2 not arrived, all seven volunteer passes revoked or expired, event archived and then restored. This is rehearsal evidence for 40 attendees with one operator, not real-event readiness. The findings are in the notes column of results.csv; the most serious is the iPhone door screen losing its volunteer link twice mid-event. A fix for that (the pass is kept for the device, not the tab; see [current state](../../current-state.md)) is written but not deployed, and awaits a physical iPhone retest. Results are in [results.csv](results.csv), with agent reports for [blocks 4–5](blocks-4-5-agent-report.md), [block 7](block-7-agent-report.md) [Session 3](session-3-agent-report.md) and the [closeout](closeout-agent-report.md). All people, the school and every detail below are fictional.

This is a fresh event, separate from the SSS and reconciliation rehearsals. Leave those untouched.

Baseline checked when this plan was written (December 6): production `app.schoolstub.com` serves `dfedd58` (PR #24), Vercel deployment `dpl_BsEowy5Qysw7WZ1CcKgsrRxvNHjL`, all 16 migrations applied. Hosted Auth reported sign-ups **off** and email confirmation **on**. Check again before starting.

**Release changed during the run:** PR #27 (ticket delivery pipeline and bulk ticket email, `a094de8`, `dpl_73tb2aQZrYEinpEyGCpwhH41DbMc`) went live at 19:31 UTC-07:00, after steps 1.1, 0.2 and Sally's half of 0.3. Its migration `ticket_delivery` and `TICKET_CREDENTIAL_SECRET` were in place first. From step 1.6 on, tickets are issued by the server and can be emailed again later, and an "Email tickets" bulk sender exists. Bulk email is not part of this run.

## What this run can and cannot prove

It covers the real hosted workflow on a MacBook, an iPhone and a Windows PC with one person playing every role. A pass is evidence for 40 attendees on these devices. It is not evidence for 200 attendees, Android, a venue network, or an independent volunteer who has never seen the product.

Lost-response recovery (R01–R05 in the [master checklist](../../rehearsal-test-checklist.md)) needs request interception and is not part of tonight.

**Device change during the run (19:50 UTC-07:00): the Windows PC is dropped.** Casey's scanner moves to **Safari on the MacBook** (built-in camera), kept separate from Sally's Chrome so the two never share a sign-in. Wherever a step below says "PC", use Casey's Mac Safari window, with these exceptions:
- 1.10: check the mobile ticket on the iPhone and Mac Safari only (no Brave).
- CR-022: open Casey's current link in a **Chrome Incognito** window (separate storage from Sally) and use Chrome DevTools request blocking there; close the Incognito window afterwards.
- Outage: only the iPhone goes offline; leave the Mac online for Sally and simply don't scan on Casey's window until reconnect.
- 3.6: open the Sacrificial link in a Safari Private window.
Pat's steps (0.2–0.5) are finished; nothing else needs a second organizer browser.

## Rules for the night

1. Fictional data only. Never put QR images, ticket links, volunteer links, passwords or real email addresses in this repository.
2. When something looks wrong, stop and write it in `results.csv`. Do not clear browser storage, reload repeatedly or make a new request to get past it.
3. A scan is not an admission. Nothing counts until the screen shows a confirmed save.
4. At each **Checkpoint**, ask engineering for a read-only database count and compare it with the screen and the paper tally.
5. Record times you actually observe. Do not fill in expected values afterwards.

## Cast and devices

| Persona | Device and browser | Signed in as |
|---|---|---|
| Sally Morgan, organizer, manager and event lead | MacBook, Chrome | Existing organizer account |
| Jordan Lee, entry volunteer | iPhone, Safari | Volunteer link only |
| Casey Rivera, exit volunteer | Windows PC with webcam, Chrome | Volunteer link only |
| Pat Quinn, co-organizer (Session 0 only) | Windows PC, Firefox | New second account |

Keep Pat's Firefox and Casey's Chrome separate so the organizer session never mixes with the volunteer link. Brave and Mac Safari are used for the mobile ticket page spot checks in step 1.10.

Also needed: color printer with at least 45 sheets of Letter paper, scissors, pen, stopwatch (the phone's is fine before it becomes Jordan's scanner; otherwise use a watch), a lamp you can dim, and one unrelated QR code such as a product box.

Event: **Cedar Ridge After-Prom — FICTIONAL MOCK**, venue "Cedar Ridge gym (fictional)", attendee limit **40**. Use local time on paper and write the UTC offset beside it.

## Personas

Thirty-nine people are in [roster.csv](roster.csv). CR-040 is a walk-up added at the door.

| ID | Student | Start | Scenario |
|---|---|---|---|
| CR-001 | Avery Chen | Cleared | Baseline paper scan on the iPhone. Timed. |
| CR-002 | Noah Patel | Cleared | Emailed ticket shown on the iPhone screen, scanned by the PC webcam. |
| CR-003 | Mia Rodriguez | Cleared | Paper scan in dim light. |
| CR-004 | Liam Brooks | Cleared | Crumpled ticket and glare. |
| CR-005 | Emma Williams | Cleared | Scanned a second time while inside. |
| CR-006 | Oliver Kim | Cleared | iPhone and PC both open the confirmation, then both confirm. |
| CR-007 | Sophia Davis | Needs review | Blocked by QR and by roster lookup; Sally clears; admitted. |
| CR-008 | Ethan Wilson | On hold | Blocked; Sally clears; admitted. |
| CR-009 | Isabella Nguyen | Cleared | Lost ticket replaced. Old paper must fail. |
| CR-010 | Lucas Thompson | Cleared | Ticket revoked while the confirmation is open. |
| CR-011 | Alex Morgan | Cleared | Same name as CR-012. Check the roster ID before confirming. |
| CR-012 | Alex Morgan | Cleared | Camera permission denied; admitted through Find attendee. |
| CR-013 | Amelia Johnson | Cleared | Phone locked with the confirmation open. |
| CR-014 | James Garcia | Cleared | Scan, Cancel, rescan, confirm. |
| CR-015 | Charlotte Brown | Cleared | Put on hold while inside. Must still be able to leave. |
| CR-016 | Benjamin Lewis | Cleared | Mistaken checkout, corrected by the lead. |
| CR-017 | Harper Robinson | Cleared | Arrives during the outage. Paper arrival only. |
| CR-018 | Henry Walker | Cleared | Arrives and leaves during the outage. Both on paper. |
| CR-019 | Evelyn Hall | Cleared | A friend presents a photocopy of her ticket after she is inside. |
| CR-020 | Daniel Young | Cleared | Scanned in Check out mode before arriving. |
| CR-021 | Grace Lee | Cleared | Presents an unrelated QR code first, then her ticket. |
| CR-022 | Jack Martinez | Cleared | Requests fail (not Airplane Mode) with his confirmation open, on the PC. |
| CR-023 | "Lilly Scot" | Cleared | Name is misspelled. Sally corrects it to Lily Scott; the same ticket must still work. |
| CR-024 | Mason Green | Cleared | Casey's volunteer link is revoked with his confirmation open. |
| CR-025 – CR-036 | Twelve students | Cleared | Fast normal arrivals, alternating devices, timed. |
| CR-037 | Zoe Adams | Cleared | No-show. |
| CR-038 | Caleb Turner | Cleared | No-show. |
| CR-039 | Ruby Flores | Withdrawn | Withdrawn before doors; arrives anyway; refused; restored and admitted. |
| CR-040 | Owen Baker | Not on roster | Walk-up. Added, cleared and ticketed at the door. |

## Session 0: accounts (20–30 minutes, needs settings changed first)

Skip this session and mark its rows Blocked if the settings are not changed. Everything else works from the existing account.

**0.1 Settings.** In the Supabase dashboard for the hosted project, under Authentication: turn on "Allow new users to sign up"; leave "Confirm email" on; add `https://app.schoolstub.com/organizer` to the redirect URLs; enable custom SMTP using the Resend account (host `smtp.resend.com`, port 465, username `resend`, password a new Resend API key, sender on schoolstub.com). All of this is available on the free plans. Without custom SMTP the built-in sender only reaches the project's own team and allows a few messages an hour.

**0.2 Sign-up.** On the PC in Firefox open `/organizer`, choose "Create an organizer account", and use a second address you control. Expect "Check your email". Try to sign in before confirming: expect an offer of a fresh confirmation link, not access. Confirm from the inbox and sign in. Expect "Set up your school or group". Do not create one.

**0.3 Invite.** As Sally on the Mac (after step 1.1), Team tab: invite Pat's address as an ordinary organizer. Note whether an email arrives and whether "Copy message" gives the same text. As Pat, refresh: expect the invitation with Join and Decline. Join. Pat must now see the Cedar Ridge event.

**0.4 Password reset.** As Pat, sign out and use "Forgot your password?". Expect the same answer for a real and a made-up address, a 60-second wait on the button, and a link that opens "Choose a new password".

**0.5 Lead rights.** Run after Session 1. As Pat, open an attendee and try "Correct attendance / enter backup roster": expect a refusal that names whom to ask. As Sally, Team tab → "Event leads for …" → make Pat a lead, then remove it again. Expect both changes in "Event lead history".

## Session 1: set up and print (60–75 minutes)

**1.1 School and event.** On the Mac, sign in, choose "Add another school or group", name it "Cedar Ridge High (fictional)". Create the event above with limit 40. Then Team tab → make yourself event lead. Expect a warning about no leads before, and your name after.

**1.2 Import.** Attendees → Import a roster → choose `roster.csv`. Expect a column step with sample values. Map Student ID → Roster ID, First Name plus Last Name → Name, Contact Email → Contact email, and leave Grade unmapped. Expect a preview of 39 new rows and no problems. Import. Expect "39 of 40 places used". Open CR-001: the email must be stored in lower case.

**1.3 Re-import.** Import the same file again. Expect 39 already saved, 0 new, nothing changed.

**1.4 Bulk clearance.** Admission clearance → "Clear several attendees". Expect 39 needing review. Select all shown, then untick CR-007 and CR-008. Enter the note `Fictional rehearsal: permissions checked` and tick the verification box. Save. Expect 37 cleared, 2 need review.

**1.5 Hold and withdraw.** Open CR-008 and set On hold with a fictional reason. Open CR-039 and Withdraw with a fictional note. Expect "38 of 40 places used · 1 withdrawn" and Ruby under Withdrawn.

**1.6 Ticket batch.** Ticket distribution → "Prepare ticket batch" → "Generate missing tickets". Expect 38 tickets and no ticket for Ruby. **Before leaving this screen**, choose "Print ticket batch / Save PDF" and save the PDF outside the repository. The codes are shown only here.

**1.7 Repeat.** Prepare the batch again. Expect 0 new and 38 kept.

**1.8 Print.** Print the saved PDF. The layout is one ticket per page, so expect 38 pages and no blank last page. Check five cards at random for the right name, event and roster ID. Photocopy or reprint CR-019's page and mark it COPY. Crumple CR-004's ticket.

**1.9 Ticket email.** Open CR-002 → "Send to their phone". Enter an address you control and tick the confirmation. Send. Expect a receipt saying the provider accepted it, which is not the same as delivered. Record separately: receipt shown, message in inbox or spam, link opens the ticket. Then open CR-024: the recipient box should be prefilled with the fictional example.com address from the roster. **Do not send to it.** Replace it with a second address you control, on a different mail provider if you have one, and send.

**1.10 Mobile ticket page.** Open Noah's emailed link on the iPhone, in Mac Safari and in Brave on the PC. Expect only the ticket card: name, event and QR. There must be no roster, email address, review note or attendance history. Turn on Airplane Mode on the iPhone and reopen the page: the QR must remain, labelled as not re-checked, without the name. Turn Airplane Mode off.

**1.11 Backup roster.** Activity → "Download backup attendance roster CSV". Print it. Write `CR-PAPER-01`, tonight's date and the UTC offset at the top. Also "Download attendance CSV" as the baseline: expect 38 rows, all not arrived, Ruby absent.

**1.12 Volunteer links.** Create "Jordan iPhone" (12 hours) and "Casey PC" (12 hours). Send each link privately to its device. Create a third, "Sacrificial" (1 hour), and keep its link on the Mac for step 3.6.

**1.13 Volunteer view.** Open each link on its device. Expect the door screen for this event only: no Attendees editing, no exports, no Team tab, no review notes. On the PC allow the webcam.

**Checkpoint 0.** Expect 0 inside / 0 departed / 38 not arrived, 38 active tickets, 1 withdrawn.

## Session 2: doors open (75–100 minutes)

Both scanners in **Check in** mode. Tap "Start camera" once on each and leave it running. For every student: present the ticket, check name and roster ID, "Confirm check-in", wait for the saved result. Tick the paper tally only after the saved result.

### Block 1: ordinary arrivals

- **CR-001.** iPhone, paper. Time from presenting the ticket to the saved result.
- **CR-002.** Show the emailed ticket on the iPhone screen to the PC webcam. Note the distance and brightness that worked. Return the iPhone to the scanner; expect to tap "Start camera" again.
- **CR-003.** Dim the lamp. iPhone, paper.
- **CR-004.** Crumpled ticket, angled under a light for glare. If it will not read, use Find attendee and record that.
- **CR-005.** Admit. Present the same ticket again: expect "already checked in" and no second arrival.
- **CR-006.** Present to the iPhone and stop at the confirmation. Present to the PC and stop at the confirmation. Confirm on both as close together as you can. Expect one save and one refusal asking for a refresh.

Expect 6 inside.

### Block 2: admission

- **CR-007.** Scan: expect a block with no Confirm. Find attendee by roster ID: same block. On the Mac, review CR-007 and mark Cleared with a fictional reason. Scan again and admit.
- **CR-008.** Scan: expect a block that shows the status but no reason text. On the Mac, clear. Admit.

Expect 8 inside.

### Block 3: tickets

- **CR-009.** On the Mac, replace her ticket, print the new one and mark the first OLD. Scan OLD: refused. Scan the new one: admit.
- **CR-010.** Scan on the iPhone and stop at the confirmation. On the Mac, revoke his ticket. Tap Confirm: expect a refusal and no arrival. Issue a new ticket, show it on the Mac screen, scan and admit.
- **CR-019.** Admit Evelyn with her original. Present the COPY: expect "already checked in", no second person admitted.
- **CR-021.** Present the unrelated QR code: expect a plain "not a ticket" style message and no name shown. Then admit Grace.

Expect 12 inside.

### Block 4: identity and device

- **CR-011.** Scan. Confirm the screen shows CR-011, not CR-012. Admit.
- **CR-012.** On the PC, block the camera in the browser's site settings. Expect guidance and a working Find attendee. Search "Alex Morgan": expect two results distinguishable by roster ID, with CR-011 already inside. Admit CR-012. Re-allow the camera.
- **CR-013.** Scan on the iPhone, stop at the confirmation, lock the phone for 30 seconds, unlock. Record what the screen shows. Expect the camera stopped and nothing saved. Start camera, rescan, admit.
- **CR-014.** Scan, Cancel, check the count did not move, rescan, admit.
- **CR-020.** Switch the iPhone to Check out and scan: expect a refusal and no silent check-in. Switch back to Check in and admit.
- **CR-023.** On the Mac, "Edit name, roster ID or email" → Lily Scott, with a note. Scan the ticket that was printed with the old name: expect it to resolve to Lily Scott. Admit.

Expect 18 inside.

### Block 5: organizer exceptions

- **CR-015.** Admit. On the Mac, put her On hold. She stays inside until Session 3.
- **CR-016.** Admit. On the PC switch to Check out and check him out "by mistake". On the Mac: Correct attendance → Correct a mistaken record → "Clear departure time" → reason `Fictional rehearsal: mistaken checkout; student never left` → Review adjustment → Confirm adjustment. Expect Inside, with the original checkout and the correction both in his history. Switch the PC back to Check in.
- **CR-024.** Scan on the PC and stop at the confirmation. On the Mac, revoke "Casey PC". Tap Confirm: expect a refusal and the door screen closing. Create "Casey PC 2", open it on the PC, admit Mason.
- **CR-039.** Ruby has no ticket. Use Find attendee: expect she is not on the door list. On the Mac, "Restore attendee". Expect 39 of 40 places used. Record whether she comes back Cleared or Needs review; clear her if needed, issue a ticket, show it on screen and admit.
- **CR-040.** On the Mac, Add an attendee: Owen Baker, CR-040. Expect 40 of 40. Find attendee must show him blocked as Needs review. Clear, issue a ticket, admit. Then try to add a forty-first person "Extra Person, CR-041": expect a refusal.

**Checkpoint A.** Expect **23 inside / 0 departed / 17 not arrived**, nobody withdrawn.

### Block 6: volume

- **CR-025 to CR-036.** Alternate iPhone and PC. Start the stopwatch at the first ticket and stop at the twelfth saved result. Record the total, any retries and any scan slower than 20 seconds.

Expect 35 inside.

### Block 7: connection trouble

- **CR-022.** The router cannot be switched off here, so this runs on the PC. In Casey's Chrome open DevTools (F12) → Network. Scan Jack and stop at the confirmation. Right-click any request to the `supabase.co` address → "Block request domain". This fails requests while the browser still believes it is online, which Airplane Mode does not do. Expect a Reconnecting banner while the roster, confirmation and camera stay. Within two minutes remove the block (Network request blocking tab → untick): the banner must clear. Admit Jack. Expect 36 inside. Optional second pass: block again and wait past two minutes; the roster must be withdrawn. This is a desktop simulation, not a phone on a weak venue signal.
- **Outage.** Put the iPhone in Airplane Mode and disconnect the PC. Both must show offline and stop the camera.
- **CR-017.** Try to admit her: expect a block, no success message and nothing queued. On the paper roster write her arrival time, offset and initials. Reference `CR-PAPER-01/017`.
- **CR-018.** Paper only: write an arrival time, then a few minutes later a departure time. Reference `CR-PAPER-01/018`.
- **Reconnect** both devices and tap Start camera. Confirm no pending request is shown.
- **Reconcile.** On the Mac, for each: Correct attendance → Enter attendance from backup roster → the times from the sheet → the reference → Review adjustment → Confirm adjustment. Tick the paper row only after the save.
- **Duplicate.** Try to enter `cr-paper-01/017 ` (lower case, trailing space) for another student: expect a refusal and no change.

**Checkpoint B.** Expect **37 inside / 1 departed / 2 not arrived**. Download the attendance CSV: 40 rows; CR-018 has both times; CR-017 has arrival only; CR-037 and CR-038 are blank. Save it as the mixed snapshot.

## Session 3: departures and closeout (40–50 minutes)

**3.1 Checkouts.** Both scanners to **Check out**. Check out all 37 inside, alternating devices. Use Find attendee for CR-040 or anyone whose ticket was only on screen. For one departure, scan, Cancel, rescan, confirm. Time any run of ten.

**3.2 Re-entry.** After CR-001 leaves, scan again in Check out and then in Check in: both must refuse, and the mode must not switch by itself. Scan CR-018: already departed.

**3.3 Hold.** CR-015 is still On hold. Her checkout must work.

**3.4 Checkpoint C.** Expect **0 inside / 38 departed / 2 not arrived**.

**3.5 Closeout.** Download the attendance CSV. Check: 40 rows; 38 with arrival and departure; CR-037 and CR-038 blank; CR-016, CR-017 and CR-018 show adjustments; no email addresses, review notes or ticket codes; UTC times match the paper times once the offset is applied. Compare every row with the paper tally and explain each difference.

**3.6 Passes.** Open the Sacrificial link in a spare browser tab, then revoke it on the Mac and try a lookup: refused. Revoke the remaining links. If an hour has passed, also record that the 1-hour link shows as expired.

**3.7 Archive.** Settings → archive the event with a note. Expect a read-only banner, no scanner or ticket controls, and a working attendance CSV download. Restore the event. Expect the earlier volunteer links to stay off.

## Recording and follow-up

Use [results.csv](results.csv), one row per step, with status Pass, Fail, Blocked or Not applicable with a reason. Note the device and browser for each row and whether the evidence is your own observation or a database check. Keep screenshots and the ticket PDF outside the repository.

Stop the run and ask engineering before continuing if the wrong student appears for a ticket, a volunteer link shows organizer data, counts differ from the tally without an explanation, or a save is left unresolved.

After the run, update this file's status line, the [master checklist](../../rehearsal-test-checklist.md) items this run covers (P00–P04, T01–T07, V01–V03, B01–B03, B07, A03 in part) and [current state](../../current-state.md).

# My School Dance feature research and Schoolstub roadmap

Research date: December 3, 2026. Public-source investigation only; no authenticated account, purchase, message send or vendor contact. Blake requested that all identified competitor capabilities enter Schoolstub's roadmap, and confirmed there is no demo access yet.

This is the public-evidence inventory, not a claim of exhaustive live-app parity. A feature documented online may have changed, and a marketing claim does not establish its implementation details. Schoolstub status below comes from the local [current state](current-state.md) and [delivery plan](delivery-plan.md), not a new production audit. No application behavior or deployment changed.

## Evidence and status key

- **D — Documented:** explicit workflow in public help, FAQ, policy or account page; not personally exercised.
- **A — Advertised:** capability named in product/service material; settings and edge cases unverified.
- **H — Historical:** older announcement/article; current availability needs confirmation.
- **Live:** overlapping Schoolstub capability documented as deployed; does not mean exact parity.
- **Partial:** foundation exists but the listed workflow is incomplete.
- **Planned:** already intended in Schoolstub, not live.
- **Added:** newly explicit roadmap requirement from this research.
- **Discovery:** retain on the roadmap, resolve exact scope before implementation.

Sources are linked in the inventory through reference labels defined below. Rows group related controls; the 63 IDs are planning units, not the vendor's feature count.

## Feature inventory

### Organization, accounts and discovery

| ID | Competitor capability | Evidence | Schoolstub gap/status | Phase |
|---|---|---|---|---|
| MSD-01 | School search/submission and approval | D [S1] | Added: self-service onboarding with ownership review | B |
| MSD-02 | Faculty, principal and dance-admin roles | D [S1] | Partial: organizer/volunteer roles; school administration needs design | B |
| MSD-03 | Student, parent and guest registration | D [S2], [S3], [S4] | Planned: family identity and guest journeys | B |
| MSD-04 | Email verification, resend and password reset | D [S2], [S4] | Partial: organizer authentication; family recovery needed | B |
| MSD-05 | Parent invitation and role approval | D [S4] | Added: age-appropriate onboarding and approval states | B |
| MSD-06 | Parent/student linking and multiple student cards | D [S5] | Planned: verified relationships and family dashboard | B |
| MSD-07 | Parent-created student record; edit/remove and optional photo | D [S5] | Added: profile lifecycle; photo optional, purpose to validate | B |
| MSD-08 | School address, domain restriction and student-ID requirement | D [S1] | Added: school settings and enrollment checks | B |
| MSD-09 | Available-event discovery and purchased-ticket dashboard | D [S2] | Planned: family account views | B/C |
| MSD-10 | Event creation and publication | A [S6] | Partial: saved events live; public pages tracked separately | A/B |
| MSD-11 | Shareable event and custom school landing pages | D [S1] | Partial: branded pages in unreleased PR #14 per delivery plan | A |
| MSD-12 | Contact-organizer action | D [S7] | Added: event-specific support routing | B |

### Tickets, purchasing and finance

| ID | Competitor capability | Evidence | Schoolstub gap/status | Phase |
|---|---|---|---|---|
| MSD-13 | Stripe checkout; credit/debit cards | D [S2], [S8] | Planned: connected-account purchasing | C |
| MSD-14 | Parent purchases for student | D [S3] | Planned: separate purchaser and attendee | C |
| MSD-15 | Single/couple ticket products and dated prices | H [S9] | Added: product catalog and scheduled pricing | C |
| MSD-16 | Grade/quantity/date ticket types | D [S1] | Added: eligibility-aware products | C |
| MSD-17 | Student-specific discount codes | D [S1] | Added: scoped discounts and redemption limits | C |
| MSD-18 | Sales closing and event purchase limits | D [S2], [S10] | Planned: sales windows and transactional limits | C |
| MSD-19 | Block ineligible purchases, including purchases by others | D [S1] | Partial: admission clearance exists; sales eligibility does not | B/C |
| MSD-20 | Cash/check/complimentary issuance without online sales | D [S1] | Partial: manual tickets exist; payment classification/reconciliation needed | C |
| MSD-21 | Guest purchase linked to host student's ticket | D [S2] | Added: host/guest entitlement and mixed-payment handling | B/C |
| MSD-22 | In-school and outside-school guest paths; claim email | D [S2] | Planned: guest registration/approval; explicit claim flow needed | B |
| MSD-23 | Administrator ticket reassignment | D [S1] | Added: audited ownership transfer distinct from replacement | B/C |
| MSD-24 | QR ticket download, print and phone presentation | D [S2] | Live: print/mobile/PNG; physical acceptance still pending | A |
| MSD-25 | Automated purchase email and requirement-gated access | D [S8] | Partial: individual organizer email exists; automated fulfillment absent | B/C |
| MSD-26 | School-controlled refunds/cancellations | D [S8], [S10] | Planned: refund workflow; exact competitor refund UI unverified | C |
| MSD-27 | Fee absorption and separate service/processing charges | D [S11], [S10] | Added: transparent fee allocation and receipts | C |
| MSD-28 | Bank settlement or scheduled check disbursement | D [S12] | Planned bank settlement; Discovery for mailed-check alternative | C/E |
| MSD-29 | Buyer, beneficiary, signature-time and revenue reports | D [S1] | Partial: attendance CSV exists; financial/agreement reports absent | C/D |
| MSD-30 | Accounting and event-expense payment handling | A [S13] | Discovery: define ledger/reporting boundary; not assumed to be general accounting | D/E |

### Agreements, contacts and admission

| ID | Competitor capability | Evidence | Schoolstub gap/status | Phase |
|---|---|---|---|---|
| MSD-31 | Agreement builder and existing-language upload | A [S14] | Planned: versioned organizer-approved forms | B |
| MSD-32 | Student, guest, parent and guest-parent agreements | A [S14] | Planned: role-specific requirement matrix | B |
| MSD-33 | Outside-school administrator approval; adult/nonstudent signer paths | D [S2], [S3] | Added: external approver workflow with organizer policy | B |
| MSD-34 | Typed signatures after reviewing agreement content | D [S15], [S16] | Planned: accessible signing and evidence record | B |
| MSD-35 | Student signing triggers parent email; linked-parent alternative | D [S15], [S16] | Planned: ordered requests and safe retry handling | B |
| MSD-36 | Parent signs through emailed link without account | D [S2] | Planned: expiring guardian signing links | B |
| MSD-37 | Missing-agreement status and blocked ticket download | D [S2], [S8] | Partial: admission review live; digital requirement gate absent | B |
| MSD-38 | Correct recipient address and resend reminders | D [S2], [S3] | Added: safe recipient correction and reminder lifecycle | B |
| MSD-39 | Signer/contact reporting and accuracy attestation | D [S1], [S16] | Planned: evidence export; attestation alone is not verification | B |
| MSD-40 | Parent phone capture during signing | D [S15] | Planned: verified contact and separate messaging consent | B |
| MSD-41 | Emergency-contact access | H [S17] | Planned: restricted event-lead contact view | B |
| MSD-42 | Hold list and incomplete-agreement visibility | A [S13]; H [S18] | Partial: Needs review/Cleared/On hold live; requirement summaries absent | A/B |

### Event operations, communications and planning

| ID | Competitor capability | Evidence | Schoolstub gap/status | Phase |
|---|---|---|---|---|
| MSD-43 | Phone QR check-in and check-out | H [S17], [S19] | Live: confirmed attendance, history and recovery | A |
| MSD-44 | Additional check-in administrators | D [S1] | Live overlap: named event-scoped volunteer passes | A |
| MSD-45 | Day-of dashboard: attendance counts and agreement status | H [S9], [S18] | Partial: overview/activity; combined requirement dashboard needed | D |
| MSD-46 | Parent arrival/departure texts | A [S13]; D [S15] | Planned: reliable consent-aware outbox | B |
| MSD-47 | Individual/group texts, event-end and early-departure notices | H [S9] | Added: organizer announcements alongside transactional notices | D |
| MSD-48 | Purchase, event and requirement email updates | D [S8] | Partial: ticket email only; broader notifications needed | B/D |
| MSD-49 | Broader student/parent/staff communications | A [S13] | Discovery: recipients, channels, scheduling and reply handling | D |
| MSD-50 | Table assignments | A [S13], [S20] | Added: seating module; allocation UI unknown | E |
| MSD-51 | Catering requests | A [S13] | Added: meal/request module; exact fields unknown | E |
| MSD-52 | Royalty voting | A [S13], [S20] | Added: ballot module; nomination/tally rules unknown | E |
| MSD-53 | Dance-planning timeline/checklist | H [S21] | Added: reusable tasks, owners and deadlines | E |
| MSD-54 | Field trips, grad events and yearbook sales | D [S1] | Added: reusable event/product templates after core workflows | E |
| MSD-55 | Parent-led younger-student event participation | D [S23]; H [S9] | Discovery: age model and family-only participation | B/E |

### Support and operational capabilities

| ID | Competitor capability | Evidence | Schoolstub gap/status | Phase |
|---|---|---|---|---|
| MSD-56 | Tutorials, FAQ and role-specific guides | D [S22] | Partial: internal docs; customer help center needed | D |
| MSD-57 | Guided onboarding/demo and dedicated dance partner | A [S6]; H [S19] | Planned: repeatable onboarding/support service | A/D |
| MSD-58 | Vendor paperwork and no required school contract claim | D [S1] | Discovery: procurement pack and Schoolstub commercial terms | D |
| MSD-59 | Privacy review/deletion requests and child-data safeguards | D [S23]; A [S13] | Planned: retention/access/deletion operations; no certification claimed | B/D |
| MSD-60 | Free school signup with ticket-funded pricing | A [S6]; D [S11] | Partial: free pilot decided; long-term fee model still proposed | C/D |
| MSD-61 | Social-provider sign-in/linking described in old policy | H [S23], [S5] | Discovery: current providers unknown; do not infer school SSO | B/E |
| MSD-62 | User-uploaded shared resources described in policy | H [S23] | Discovery: resource library, visibility and moderation | E |
| MSD-63 | Accessibility commitment and complaint process | D [S23] | Added: explicit accessibility acceptance and support route; vendor conformance not tested | A/D |

## Build sequence and Schoolstub acceptance

These are our proposed requirements, not assertions about the competitor's internals. All inventory rows remain tracked, including capabilities needing discovery; inclusion does not promise a release date or expand the initial pilot.

### A — Finish the dependable event foundation

Keep delivery-plan priorities 1–4: public-page release review, physical rehearsal, audited attendance corrections/paper reconciliation and repeatable operations. Preserve 1–200 live capacity, explicit scan confirmation, final checkout, transactional clearance and unresolved-request recovery. Verify exact PR/deployment state before implementation or release; this research does not change the recorded status of PR #14.

Acceptance: a second organizer can provision an event, reconcile tickets and run the rehearsed door/closeout workflow. Public pages disclose only intended public fields. No external feature claim becomes a working control before implementation.

### B — Identity, guests, requirements and reliable parent notices

Implement separate people, accounts, household relationships, attendee registrations, host/guest links and approver invitations. Keep grade/age and school-ID data minimal and purposeful. School membership and email-domain checks are separate from guardian authority. A photo is not an identity check.

Use versioned agreement definitions and per-attendee requirements. Store signer role, verified contact, document version, timestamps and completion evidence. Recipient changes invalidate outstanding invitations and require fresh verification. A purchase, signature, ticket and organizer clearance are distinct states. Decide explicitly whether an incomplete attendee sees a blocked ticket card or no QR; enforce admission at the database either way. Already committed attendance replay and checkout must remain possible after a hold.

Verify guest/sponsor cancellation, reassignment, changed agreements, expired links, repeated submissions, incorrect recipient corrections, multiple children, adult guests and revoked relationships. Never expose another family's records or private review notes through a ticket or volunteer response.

Connect the existing [parent texting plan](parent-texting-plan.md) to this requirement model. Atomically enqueue qualifying attendance notices, retain stable operation identity, deduplicate retries and process provider callbacks/opt-outs. Failed messaging must not undo attendance. Record the difference between queued, provider-accepted and delivered. Event-lead emergency-contact access should be separately authorized and audited.

### C — Flexible selling and financial reconciliation

Build Stripe first with receiving-organization account connection; retain Square as already planned. Model orders, line items, purchaser, beneficiary, ticket products, price periods, discounts, cash/check/comp classification and refunds separately. Enforce eligibility for the attendee even when someone else pays. Reserve capacity transactionally; reconcile delayed/duplicate provider events without overselling or issuing twice.

Test last-ticket contention, mixed student/guest orders, grade restrictions, window boundaries/timezones, code reuse, cash-host/online-guest purchases, fee allocation, partial refunds, chargebacks, email failure and ticket reassignment. Provide reconciled gross/net/fees/refunds/settlement reports and immutable financial audit records. Never silently replace an active credential during fulfillment.

Keep mailed checks and broad expense handling in discovery. Document the intended organizer outcome first; determine whether provider payouts and export meet it or a separate managed-disbursement service is needed. Do not interpret their broad accounting claim as evidence of purchase orders, tax filing, payroll or a full general ledger.

### D — Organizer reporting, communication and service

Combine attendance, missing requirements, delivery failures and sales summaries with role-appropriate drilldowns. Separate sensitive signer evidence from volunteer views. Add explicit audience previews for individual/group messages, consent/channel checks, deduplication and send history. Event-end or early-departure notices must describe recorded events accurately; paper reconciliation must not look like an immediate live departure.

Provide organizer/family help, role-based troubleshooting, a support escalation path and repeatable vendor-information pack. Treat competitor privacy and pricing statements as research inputs, not Schoolstub certifications or adopted terms. Retention and deletion must preserve required audit relationships through an explicitly designed lifecycle.

### E — Full event-planning breadth

- **Seating:** tables, capacity, assignments, permitted changes and export. Decide organizer-only versus family choice after demo research. Test concurrent last-seat claims if self-service exists.
- **Catering:** event-specific meal options/requests, deadlines and totals. Limit sensitive dietary detail to the people who need it; do not place it on bearer tickets.
- **Voting:** eligibility, configurable contests, ballot window, duplicate prevention, privacy and authorized result publication. Validate nominations, ties and recount policy before designing controls.
- **Planning:** reusable checklist templates with owners, due dates and completion; avoid inventing vendor-management or budget features from a generic planning claim.
- **Other events/products:** field-trip and graduation templates, family events and non-admission sales such as yearbooks. Keep non-ticket fulfillment separate from attendance.

Older policy references to social login and shared uploads also stay in discovery; validate current behavior before choosing providers or publishing permissions. Accessibility acceptance should cover keyboard navigation, screen-reader operation, focus, contrast and actionable error messages throughout the core flows.

These modules are roadmap commitments for design/build consideration, not first-pilot blockers. They can move earlier when a confirmed organizer requires them, with the same acceptance gates.

## Uncertainty, contradictions and access needed

1. **Account-required signing conflicts.** The 2019 safety article says adult signers create accounts; the student FAQ describes accountless parent links. Preserve both research observations and verify the current branch conditions. Neither an email link nor a typed name proves guardian authority.
2. **Pricing is not verified.** The FAQ asks readers to contact support for exact fees. Old published rates, check schedules and contract terms are not a current quote. Refund wording also differs between the 2021 terms and 2024 fulfillment policy. School-controlled refunds are documented; a native refund button and partial-refund behavior are not established.
3. **Historical features need a live pass.** Checklist, broad texting controls and older dashboard descriptions are not evidence that every control remains available. Current service listings corroborate seating/voting/texting at a high level only.
4. **Reports lack schemas.** Public pages do not establish CSV/PDF formats, filters, exports, accounting integrations or settlement reconciliation detail.
5. **No evidence found is not proof of absence.** Offline queues, re-entry/corrections, wallet passes, native apps, school SSO/SIS integration, public API, waitlists, reserved-seat maps, multilingual UI, tested accessibility conformance, campaign scheduling and SMS delivery/opt-out handling remain unverified. Do not label them competitor features without evidence.
6. **Advice is not an integration.** Their planning blog recommends Canva, Mailchimp, Google Forms and Sheets; this does not establish built-in integrations. Virtual-prom articles describe third-party streaming, not a native streaming module.
7. **Identity/compliance claims are not audited here.** Public material discusses child-data safeguards, but current certification status and implementation were not independently verified. No legal/compliance determination is made by this feature research.

### Next research pass when access is available

An authorized organizer sandbox with fictional records is the most useful next step. A vendor walkthrough recording or redacted screenshots can fill gaps if a sandbox is unavailable. Do not share passwords in the repository or use real student records for research.

Walk through these scenarios and record screens, settings, validation, outputs and role boundaries:

1. New school, principal/admin invitation, domain restriction, student ID and failed enrollment.
2. Draft/publish event; single/couple/grade/date products; student-bound discount; sales close/limit.
3. Student, linked parent, in-school guest, outside-school guest, adult guest and younger-child paths.
4. Agreements from uploaded language; external approver; incorrect email; reminders; changed/revoked agreement.
5. Cash/check/comp entry; guest bought separately; ticket reassignment; refund/cancel; settlement/report export.
6. Phone check-in/out; repeated scan; hold after purchase; manual lookup; connectivity failure; departure notices.
7. Individual and group announcements; consent/opt-out, failed delivery and emergency-contact access.
8. Seating capacities, meal requests, ballot setup/results and planning checklist.
9. User removal, privacy requests, retention and cross-event report access.

Capture current availability and plan restrictions for each MSD ID. Do not perform purchases, outbound messages or financial setup just to inspect an interface. No vendor outreach was sent during this pass.

## Source register

All sources below are first-party My School Dance materials reviewed December 3, 2026. Search-extracted content is labeled where direct opening failed. Help PDFs were read as extracted text/search-rendered descriptions; embedded videos were not watched. Some pages retain obsolete pandemic notices or old UI/browser advice, so crawl dates are not product-release dates.

- [S1]: School FAQ — organization, products, eligibility, reports and service policies.
- [S2]: Student FAQ — purchase, guest, signature and ticket troubleshooting.
- [S3]: Parent FAQ — parent purchasing, account and guest workflows.
- [S4]: Public application root/login content — account/verification/approval states; build label 1.387, not authenticated behavior.
- [S5]: Parent/student linking guide — search-extracted PDF, including student cards and acceptance request.
- [S6]: Home — creation/publication, onboarding and payment overview.
- [S7]: Contact page — organizer support route.
- [S8]: Fulfillment policy — dated March 3, 2024.
- [S9]: Enhancement announcement — March 1, 2019; search-extracted after direct-open error.
- [S10]: Terms — dated August 3, 2021; policy context, not a current fee quote.
- [S11]: Service-fee FAQ — exact quote requires vendor confirmation.
- [S12]: Settlement FAQ — body discusses deposits/checks despite mismatched page title.
- [S13]: Services offered — broad advertised capability list.
- [S14]: Agreement builder video landing page — text only, video not reviewed.
- [S15]: Parent signing PDF — extracted instructions.
- [S16]: Student signing PDF — extracted instructions.
- [S17]: Safety article — May 17, 2019.
- [S18]: Product-history article — historical dashboard actions; search-extracted.
- [S19]: Product announcement — September 7, 2018.
- [S20]: Planning tools article — distinguishes their capabilities from external recommendations.
- [S21]: Planning challenge article — historical checklist/phone-scanning claim; search-extracted.
- [S22]: Resources index — help documents and tutorial titles.
- [S23]: Privacy policy — dated March 8, 2020; not independently validated certification evidence.

[S1]: https://www.myschooldance.com/school-faq/
[S2]: https://www.myschooldance.com/student-faq/
[S3]: https://www.myschooldance.com/parent-faq/
[S4]: https://app.myschooldance.com/
[S5]: https://www.myschooldance.com/wp-content/uploads/2024/03/HOW-TO-LINK-A-PARENT-TO-A-STUDENT.pdf
[S6]: https://www.myschooldance.com/
[S7]: https://www.myschooldance.com/contact-us/
[S8]: https://www.myschooldance.com/fulfillment-policy/
[S9]: https://www.myschooldance.com/new-enhancements-just-in-time-for-prom/
[S10]: https://www.myschooldance.com/terms-conditions/
[S11]: https://www.myschooldance.com/ufaqs/what-is-the-service-fee-for/
[S12]: https://www.myschooldance.com/ufaqs/my-school-dance-does-not-require-your-school-to-sign-any-contracts-if-needed-we-are-happy-to-fill-out-any-forms-your-district-requires-for-new-vendors/
[S13]: https://www.myschooldance.com/services-offered/
[S14]: https://www.myschooldance.com/resources/creating-and-editing-your-my-school-dance-behavioral-contracts-and-agreements/
[S15]: https://www.myschooldance.com/wp-content/uploads/2024/03/HOW-TO-SIGN-AGREEMENTS-PARENT.pdf
[S16]: https://www.myschooldance.com/wp-content/uploads/2024/03/HOW-TO-SIGN-AGREEMENTS-STUDENT.pdf
[S17]: https://www.myschooldance.com/how-my-school-dance-provides-extra-safety-for-school-events/
[S18]: https://www.myschooldance.com/how-my-school-dance-was-created/
[S19]: https://www.myschooldance.com/my-school-dance-is-the-new-dance-planner-in-town/
[S20]: https://www.myschooldance.com/5-online-school-dance-planning-tools/
[S21]: https://www.myschooldance.com/how-to-solve-the-1-challenge-to-dance-planning-managing/
[S22]: https://www.myschooldance.com/resources/
[S23]: https://www.myschooldance.com/privacy-policy/

# Parent texting implementation progress

Development branch: `codex/parent-texting`, isolated checkout `.worktrees/parent-texting`. Started December 3, 2026 from fetched main `e21be48cd7cf93ad7bf5debb9ae74a59cc4d8528`. The original checkout and its unrelated modified/untracked planning, design and rehearsal files were preserved. Only the reviewed parent-texting plan was copied into this checkout.

This is **development in progress, not a messaging release or pilot approval**. No hosted migrations, production configuration, registrations, purchases, SMS, merges or deployment were performed. The baseline already includes audited corrections and continuous camera scanning. Earlier “corrections missing” paragraphs in historical release documents describe those earlier releases; they are not the implementation baseline.

## Implemented software slices

- [x] Node 22 setup and complete baseline verification: typecheck, 27 unit/database tests, production build, 64 desktop/mobile browser tests.
- [x] Additive RPC-only contact schema with organization/event/attendee composite references; encrypted immutable endpoint versions, organizer approval of the exact endpoint, invitation hash exchange, scoped sessions, managed Verify challenge binding and rate/attempt limits.
- [x] Separate append-only event consent evidence; sender-scope STOP tombstones shared across events. START does not automatically clear suppression. Organizer-assisted withdrawal remains available after event close. Replacements require a new approved endpoint and invitation.
- [x] Guardian enrollment UI and organizer Messages UI, masked contact coverage, invitation creation, withdrawal, provider states and reviewed correction/late notices. Missing server configuration fails closed. No guardian data was added to volunteer, ticket or public-school projections.
- [x] Atomic notice capture after reconciliation projection; no historical backfill, replay or cancellation sends. Recipient snapshots bind endpoint and exact consent. Relevant timestamp comparison preserves arrival validity across unrelated departure/revision changes. Pending arrival followed by departure becomes reviewed combined context.
- [x] Default-disabled worker, immutable pre-submission attempt identity, conservative unknown-acceptance quarantine, explicit provider rejection classification, signed callback ingestion with official SDK, callback-before-ACK handling, terminal conflict flagging and sender-scope STOP processing independent of dispatch switches.
- [x] Reviewed notice request persistence, replay and saved-or-cancelled recovery; event/operator-scoped browser recovery identifiers contain no contact or message data.
- [x] Queue expiration and unknown-state sweeper; provider validity never extends freshness. Sender-wide segment-rate authorization. Scoped retention dry-run/apply closes dispatch, redacts endpoint/body/display data and preserves suppression, attendance, cancellation and dedupe evidence.

## Verification ledger

- Baseline above was actually run on fetched main in this isolated checkout.
- First integrated milestone passed typecheck, **37 unit/database tests**, production build and **68 desktop/mobile browser journeys**. Provider IO was mocked; database tests use PGlite, not separate hosted connections.
- Follow-up exact-consent binding, notice-review recovery, US allocation validation, rate/budget controls, enrollment confirmation, status polling and incident/restore support were implemented and regression-tested. Exact final results are recorded below.

## Remaining software and acceptance checklist

The original reviewed plan is broader than the implemented first integrated candidate. Do not label the full plan complete until these are resolved:

- [x] Enrollment-confirmation notices use distinct consent sources and idempotent consent recording; they never fabricate attendance actions.
- [x] Documented HTTP 429 rejection retries use bounded durable attempts/backoff, immutable bodies, deadline and budget checks. Known-SID polling is bounded/fair; append-only attempt facts preserve changes. Unknown submission never automatically retries. Local fault tests cover malformed ACK, 5xx, timeout, lost SID persistence and late prior-attempt results; exhaustive crash/race acceptance remains below.
- [x] Dedicated wrong-number workflow applies sender-scope suppression, revokes the association and records support evidence; in-flight disclosures remain explicit exceptions. Post-close withdrawal uses authenticated STOP or organizer support. Automatic unblock is deliberately unavailable: historical/reordered START cannot safely prove current provider permission. Provider HELP/support configuration is a launch gate.
- [x] Persisted sweep heartbeat, queue/unknown counts, attempt/segment budget metrics, seven-day challenge/session cleanup and restore-quarantine RPC are implemented. Organizer dashboard is the internal alert fallback. External alert wiring, configured spend/throughput, restore drills and consent-evidence retention approval remain operational acceptance gates.
- [ ] Broader browser negative/authorization journeys, fault matrix, race/lock review and throughput evidence. Contact replacement, sender scope changes and consent history deserve particular scrutiny.
- [ ] Isolated hosted real Auth/RLS and separate-connection concurrency, callback ingress, scheduler, 200-attendee mock-provider load and restore tests. No isolated hosted environment has been provisioned or used here. Hosted tests are pending, not replaced by mock evidence.
- [ ] Separately authorized sender registration/budget, adult-only real SMS, carrier/device/venue rehearsal and production rollout. These are external launch gates, not evidence supplied by mocks.

Re-estimation: completed slices establish a working integration and measurable test surface, not an autonomous-runtime prediction. Remaining work is concentrated in operational reconciliation, expanded failure/race coverage and independent hosted acceptance. Re-estimate after those tests expose actual defects; do not reuse the original 228–356 hours as a completion forecast.

## Local setup and eventual launch sequence

1. Run `bash scripts/development.sh setup` then `verify` with Node 22. Unit provider mocks never need Twilio credentials. The normal verify wrapper uses synthetic Supabase values only.
2. For a separately approved isolated environment, apply reviewed migrations in order after reconciliation. Repository timestamps differ from earlier hosted IDs: reconcile IDs before applying. Pause scanners for migration installation and prove existing attendance checksums unchanged.
3. Provision a server-side sender scope, initially disabled. Configure `SMS_APP_ORIGIN` to the exact canonical HTTPS origin, `SMS_SENDER_SCOPE_ID`, independent 32-byte hex `SMS_ENCRYPTION_KEY` and `SMS_DIGEST_KEY`, existing server-only Supabase service credentials, and Twilio account/token/Messaging Service/Verify Service. Keep keys outside backups and never prefix them `NEXT_PUBLIC_`. Missing values produce unavailable states.
4. `SMS_VERIFICATION_ENABLED` and `SMS_DISPATCH_ENABLED` default off. Do not set either for real provider credentials during development. The current route has no synthetic production fallback. Configure US-only Verify geography, managed anti-fraud limits and trusted-edge client IP headers before enabling verification.
5. Organizer preparation creates shadow settings and approved invitations. Existing settings can be paused; changing disclosed sender/window requires fresh consent rather than an in-place update. A separate administrator launch procedure is needed for live activation; the UI cannot enable live mode.
6. Configure Advanced Opt-Out and approved HELP/support in the provider. Signed POST callbacks: `/api/sms/status?attempt=<opaque attempt UUID>` and `/api/sms/inbound`. Exact canonical URL and account/service are validated. Return success only after durable receipt storage. Keep callbacks available during dispatch pause.
7. Deploy a protected scheduler POST to `/api/sms/worker` with `Authorization: Bearer <SMS_WORKER_SECRET>` (minimum 32-character secret), proposed every ten seconds. Validate host execution limits/cadence before claiming this runs continuously. Sender `segments_per_second` defaults to one; real throughput must be approved and measured. A 25-item candidate batch is bounded; database reservation prevents duplicate workers submitting the same notice.
8. Test unknown acceptance without resend, both recovery cancellation orders, cross-event STOP and reordered START, callback-before-ACK, subsecond expiry, holds/QR replacement and correction/paper behavior. Require exact SHA, migration IDs, scheduler configuration and test evidence before staging sign-off.
9. Run retention dry-run through restricted `sms_retention(event,false)` before scoped apply. It requires end + 30 days and no retention hold, permanently closes event dispatch and preserves dedupe/suppression evidence. Consent disclosures remain until an approved separate retention policy exists. This does not redact provider backups or establish legal compliance.
10. Restore with sender scopes disabled and deployment dispatch/verification switches off. Reconcile post-backup provider sends/SIDs and STOP state before any restart. Do not use missing provider search results as proof of nonacceptance. Preserve attendance/review cancellation records. Run the operator-only `sms_restore_quarantine()` before reconnecting a restored database; it disables sender/event dispatch and suppresses old unsubmitted notices while quarantining uncertain submissions. A real restore drill and reconciliation of post-backup provider state remain required acceptance.

Privacy incident: disable dispatch, retain minimal attempt/source/SID evidence, revoke the affected association, process STOP regardless of pause, and use approved organizer support. Never retry an unknown send to clear an exception. In-flight messages cannot be guaranteed recalled. SMS is not an emergency, pickup or supervision system.

Provider references checked during implementation: [Messages API validity and redaction](https://www.twilio.com/docs/messaging/api/message-resource), [Verify](https://www.twilio.com/docs/verify/api/verification), [signature validation](https://www.twilio.com/docs/usage/security). Messages validity accepts 1–36,000 seconds; less than one second remaining expires locally. Twilio also documents [HTTP 429 requests as unprocessed and safe to retry after backoff](https://www.twilio.com/docs/api/errors/20429). These are provider contracts, not handset delivery guarantees.

## Review slices and exact candidate

- `a724a5738cbe335a0f8e92d3a3eed9e621e3ac21`: contact/consent, provider, reconciliation-aware outbox, operational SQL and focused regression backend.
- `f1d937cf0deeba6105a902debd4469c37cf3c436`: guardian enrollment, organizer Messages/review recovery, route integration and desktop/mobile journeys.
- `8ae08bafecc4d3eb1a8ca6398b4f0e9fcdd06ff2`: reject altered callback URL/query before signature-authorized persistence.
- `a3b93d9dd4a140d5b994a4b95e556baa07253cb2`: complete RPC arguments for organizer pause; API regression verifies pause without resubmitting enrollment settings.

These commits are local on `codex/parent-texting`; no branch push, PR, merge or deployment is implied. The following documentation/configuration commit records evidence without changing application behavior. Review the full diff from main `e21be48` through this application commit, especially migration lock order and provider-failure handling.

Known conservative product limits: automatic provider-suppression removal is unavailable; use the approved support process and keep the endpoint blocked until a separately reviewed unblock procedure exists. No arbitrary text composer, historical backfill or blind uncertain-send retry is offered. Retention preserves consent disclosures pending an approved evidence-retention policy. The full reviewed acceptance matrix is not complete: hosted multi-connection/load/Auth, real provider and physical-device evidence remain pending, and broader adversarial/race review is required before live enablement.

Final local candidate verification on **`a3b93d9dd4a140d5b994a4b95e556baa07253cb2`**: `bash scripts/development.sh verify` completed successfully under Node 22: typecheck, **43 unit/database/provider tests**, production build, and **70 desktop/mobile Chromium journeys**, with zero failures/skips. No application source changed afterward. The mobile Messages screenshot was inspected; 320px overflow is checked in the browser regression. Documentation links and whitespace checks passed. This evidence is local/mocked/embedded only; it does not close the hosted, carrier, physical-device, throughput or full adversarial acceptance gates above.

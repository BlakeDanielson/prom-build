# Testing, debugging, and release runbook

Resume hands-on acceptance from [the rehearsal test checklist](rehearsal-test-checklist.md), which records completed phone tests, the current fictional event state and remaining pilot/full-platform acceptance.

## Local checks

Use `bash scripts/development.sh setup` once per checkout, `check` for typecheck/unit/database tests, and `verify` for the full production-build/browser suite. Verification uses CI's synthetic Supabase configuration and clears `BASE_URL`, so configured-workspace tests run locally with mocked database traffic. See [development](development.md).

For documentation/configuration work, validate file syntax, commands and documentation consistency; no production deployment is required to finish a local setup task. The release criteria below apply when shipping application changes.

## Definition of done

The exact commit is in BlakeDanielson/prom-build; typecheck, unit tests, production build and desktop/mobile browser journeys pass; Vercel reports READY for that SHA; hosted workflows pass; release URL and limitations are recorded. A successful build is not enough.

## Test layers

1. Transition tests: registration, signature, guest approval, admission/departure, invalid tickets, duplicates, no re-entry, immutable input, offline rejection, SMS failure/retry, CSV escaping. A sequential 800-record test checks roster logic, not multi-device reliability.
2. Browser tests against `next start`: complete family/door journey, blockers, filtering and empty state, download, all-view overflow at desktop/mobile sizes, and reset/Escape.
3. Runtime/transport checks: uncaught browser errors, local asset loading, simulation labels, noindex/security headers, and a fresh session clearing demo registrations.
4. Hosted regression: run the same suite with BASE_URL against the exact deployment. Verify commit/project/team and test the final alias. No local server starts in this mode.

CI runs Node 22 with read-only repository access, pinned action revisions, no application/deployment secrets, and seven-day failure artifacts. Do not upload student information or authentication traces when the platform later supports live data.

## Debug loop

Reproduce on the exact SHA and URL. Capture browser/viewport, action sequence, expected/actual behavior, and failing network status. For builds, inspect Vercel build logs, Node version, lockfile, root directory and build settings. For UI, inspect the Playwright trace/screenshot, console errors and failed requests.

Add a regression test for a behavior defect, fix the responsible layer, rerun affected checks, then the release suite. Do not hide failures behind blanket retries or ignored console errors. Future server logs use correlation IDs and redaction; never log student contacts or tokens.

## Deployment configuration

Connect the verified Vercel team to BlakeDanielson/prom-build, repository root, Next.js, Node 22. The synthetic demo requires no connection values; organizer/door features require the two public Supabase variables in `.env.example` and the corresponding migrations/auth provisioning. Never expose a service-role key. Wait for exact-commit CI before release. The hosted platform exists but is not ready for real-event operations.

If a deployment is protected, preserve protection and use an approved access mechanism. Do not print access credentials. Do not weaken protection on an existing project for test convenience.

## Release and rollback

Record SHA, deployment ID, URL, target, and test results. Check runtime errors after hosted tests. A static client app may have no server-runtime logs; that does not establish browser health. There is no continuous browser-error monitoring in this release.

Record the last known-good deployment before each release and restore it if critical regressions appear; verify the alias afterward. Schema migrations require a separate recovery strategy: a frontend rollback does not undo database changes.

GitHub CI and Vercel Git builds can run independently. Do not claim CI blocks production unless deployment checks or a promotion gate are actually configured. Use an explicit exact-commit check before release. Subsequent work uses a codex/ branch and reviewed checks before merging to main.

## Live-system evidence and remaining acceptance

Unit/database and mocked browser coverage now includes organization/role isolation, revoked tickets/passes, timeout retries, camera decoding and permission fallback. Hosted concurrency and synthetic workflow evidence is recorded in `live-workspace.md`. These do not establish production Auth coverage or physical device/venue reliability on every release.

Remaining acceptance includes a physical iPhone rehearsal of the redesigned layout, realistic multi-device scans, future guardian links/webhook replay/opt-outs/message delays, paper reconciliation, retention and real-device recovery/export acceptance. The planned 800-person rehearsal requires capacity work first; current live events are limited to 200. No demo-only test proves these live capabilities.

## Recovery/export regression and release checks

Run the full verification suite after changes to request settlement or export. Coverage includes saved/cancelled recovery replay, delayed manual/QR rejection after cancellation, actor isolation and revoked access, ticket revocation after a lost response, reload/offline behavior, blocked storage and actual CSV downloads. Embedded PostgreSQL tests are sequential; separate-connection hosted races and physical devices remain release acceptance requirements. Follow the maintenance and compatible-rollback procedure in [pilot readiness](pilot-readiness.md#recovery-and-export-rollout).

## Branded sites release gate

Follow [branded site rollout](branded-sites-implementation.md#coordinated-hosted-rollout-checklist-not-yet-performed). Local tests now include fictional hostname routing, public projection privacy and central staff context. Do not bind a wildcard before safe host routing is deployed and verified. Keep the separate marketing project and private app links intact. Publication/domain deactivation is the rollback control; hostname and slug ownership records must remain reserved. Production checks must exercise actual mapped domains, Supabase membership and uncached public reads, beyond the local browser fixture.

## Continuous camera acceptance

The QR browser regression uses actual synthetic QR pixels and one capture stream across cancel, delayed save and next-ticket confirmation. It checks paused decoding, same-code suppression/rearming, current mode, explicit writes and track shutdown on offline, page hidden and session exit. Physical Safari/Android must separately verify permission behavior, camera preview continuity, consecutive tickets and no extra start/next tap after confirmation or cancellation. An unresolved save must still block new scans; refresh/recovery must not discard it.

## Connection resilience acceptance

`tests/browser/door-resilience.spec.ts` fails attendance refreshes while the synthetic camera is running and a confirmation is open. It checks that the roster, confirmation and camera remain, that retries come sooner than the normal interval, that recovery clears the banner, that an authorization rejection stops the camera and removes the roster, and that the roster is withdrawn after two minutes without a refresh. The mobile-ticket journey checks the offline and failed-request display, and removal on a database rejection. These use mocked responses; a physical weak-signal check on iPhone Safari and Android Chrome is still required and is listed in the rehearsal checklist.

## Problem reports

Search the hosting provider's runtime logs for `schoolstub_problem`. Each line is JSON: `source` (`client` or `server`), `release`, `area` (`door.refresh`, `door.lookup`, `door.save`, `door.recover`, `door.storage`, `ticket.check`, `email.send`, `organizer.api`, `client.unhandled`), `code`, `role`, `online`, optional `eventId` and `requestId`, `operation` for `organizer.api` (`rpc.<name>`, `table.<name>` or `auth.<name>`, from the request path only), and `device` (`ios`, `android`, `other`). `code` is a database/API error code or `network`, `invalid_response`, `unavailable`, `provider_<status>`, `http_<status>` or `error`; ticket email adds `timeout`, `rate_limited`, `daily_quota` (provider limits: the send paused), `credential_mismatch` (the ticket secret changed without a new key version: fix the configuration) and `unrecorded` (accepted but not saved; the next retry confirms it). Email lines carry the delivery ID as `requestId` and a `stage` (`queue`, `begin`, `derive`, `provider`, `record`). A `requestId` matches the request reference an operator sees when a save is unresolved, so a lead can connect a report to a reconciliation.

After each release, trigger one known failure against production with fictional data (for example open an expired volunteer link) and confirm the line appears with the deployed release and no personal data. During a rehearsal, review the lines afterwards alongside the reconciliation results. Alerting is not configured in the repository; set a log alert or drain on `schoolstub_problem` in the hosting account before a real event.

## Parent texting candidate gates

The full local suite includes new contact/consent, outbox, worker, callback and guardian/organizer browser regressions. These use synthetic provider transport and embedded PostgreSQL. Do not count them as carrier, physical-device, real Auth or separate-connection acceptance. Use [parent-texting progress](parent-texting-progress.md) for configuration, exact candidate ledger, unsupported rollout actions and remaining acceptance. After migrations, rollback must preserve reconciliation, cancellation tombstones, consent/suppression evidence and uncertain-send quarantine. Sender scopes and dispatch switches must be disabled on restore before workers start.

# Testing, debugging, and release runbook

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

## Initial deployment

Connect the verified Vercel team to BlakeDanielson/prom-build, repository root, Next.js, Node 22. No secrets are required. Wait for exact-commit CI before manual release. The deployed artifact is a demo, not a live student system.

If a deployment is protected, preserve protection and use an approved access mechanism. Do not print access credentials. Do not weaken protection on an existing project for test convenience.

## Release and rollback

Record SHA, deployment ID, URL, target, and test results. Check runtime errors after hosted tests. A static client app may have no server-runtime logs; that does not establish browser health. There is no continuous browser-error monitoring in this release.

The initial empty repository has no prior stable deployment. Fix a failed first deployment before declaring completion. For subsequent releases, record the last known-good deployment and restore it if critical regressions appear; verify the alias afterward. Future schema migrations need a separate rollback strategy.

GitHub CI and Vercel Git builds can run independently. Do not claim CI blocks production unless deployment checks or a promotion gate are actually configured. This first deployment uses an explicit exact-commit check before release. Subsequent work uses a codex/ branch and reviewed checks before merging to main.

## Future live-system tests

Organization/role isolation, expired guardian links, revoked QR tokens, four-device simultaneous scans, timeouts after server commit, webhook replay, opt-outs and message delays, paper reconciliation, camera permissions, real mobile Safari, recovery/export, and retention. Rehearse with 800 synthetic attendees at the venue. None are implied by this demo's browser tests.

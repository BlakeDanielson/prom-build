# Nightlight / prom-build

A responsive after-prom operations demonstration for organizers and families. This repository is the platform source of truth; Nightlight is a working name.

**Demo only.** All attendees are fictional. Signing, scanning, and messages are simulated. No real student information, authentication, payments, camera access, or SMS is connected. State resets on refresh. Do not use it for a real event.

## Run

Use Node 22 (see `.nvmrc`). No environment variables are required.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Try **Family preview → Register Harper → Guardian → Sign demo agreement → Student → Use this ticket at the demo door**. Check in and out, then inspect Messages. Sample tickets demonstrate missing agreements and unapproved guests. QR codes encode demo credentials; paste one into the door station to simulate a scan.

## Test the production build

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright starts the production server on port 3200 and tests desktop and mobile Chromium. It never reuses an unrelated server. To test a deployed demo:

```sh
BASE_URL=https://YOUR-DEPLOYMENT.vercel.app npm run test:e2e
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` only when using an existing local browser. CI installs the Playwright-matched browser. Failures retain screenshots, traces, and reports. No credentials are needed for this public synthetic-data demo.

## Plan and release process

- [Platform roadmap and scope](docs/platform-plan.md)
- [Testing, debugging, and release runbook](docs/testing-and-release.md)

GitHub Actions runs on pushes and pull requests. Vercel builds this Next.js app from the repository root on Node 22. Review the exact commit and successful checks before release. Sales-contact lists and private business materials remain outside this public repository.

`app/` holds the UI; `lib/demo.ts` owns state transitions; `tests/` covers behavior and browser journeys. Fonts are self-hosted. Persistence, cross-device synchronization, and authenticated tenants are future milestones, not existing demo features.

## Organizer workspace

The first live-platform slice is at `/organizer`. See [setup, verification and current limits](docs/live-workspace.md). Hosted configuration is required; missing credentials show a setup screen and never fall back to demo storage.

# Schoolstub / prom-build

Schoolstub helps after-prom organizers prepare rosters and run event check-in and checkout. This repository is the platform source of truth. The product was previously named Nightlight.

## Two experiences

- **Synthetic demo (`/`):** fictional registration, agreements, tickets, attendance and messages. State resets on refresh; no real agreement or SMS is sent.
- **Hosted workspace (`/organizer`, `/door`):** Supabase authentication, organization-isolated events and attendees, CSV import, volunteer access, revocable QR tickets, camera scanning and saved attendance. The redesigned workspace separates Overview, Attendees, Team, Activity and Settings from the focused scanner.

Live events currently support **1–200 attendees**. Guardian agreements, verified parent contacts, SMS and other pilot-readiness features remain unfinished. Do not use this release for a real event. See [current state](docs/current-state.md).

## Run

Use Node 22 (`.nvmrc`), or use the wrapper to select it automatically:

```sh
bash scripts/development.sh setup
bash scripts/development.sh dev
```

Open http://127.0.0.1:3000. The demo needs no configuration. For the hosted workspace, use `.env.example` to create an ignored `.env.local` with approved development Supabase public connection values. Missing configuration shows a setup screen and never falls back to demo storage. Account and database requirements are in [live workspace](docs/live-workspace.md).

## Verify

```sh
bash scripts/development.sh check
bash scripts/development.sh verify
```

`check` runs typecheck and unit/database tests. `verify` additionally builds using CI's synthetic Supabase configuration and runs desktop/mobile Playwright tests against its own local production server on port 3200. Hosted traffic is mocked in these local browser journeys. Mobile Chromium emulation is not a physical iPhone test.

Codex setup and development actions are checked in under `.codex/environments/`. See [development in Codex](docs/development.md) for runtime selection, environment handling, commands and worktrees.

## Project guide

- [Current state and next work](docs/current-state.md)
- [Free pilot readiness checklist](docs/pilot-readiness.md)
- [Product and engineering decisions](docs/decisions.md)
- [Roadmap and pilot scope](docs/platform-plan.md)
- [Hosted implementation and verification history](docs/live-workspace.md)
- [Public site plan](docs/public-site-plan.md)
- [Testing and release runbook](docs/testing-and-release.md)

GitHub Actions runs on pushes and pull requests; Vercel builds from the repository root on Node 22. Verify the exact commit and checks before release. This repository is public: private sales materials, student records and credentials stay outside source control.

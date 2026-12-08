# Development in Codex

Open the repository root as the Codex project. Blake's active project is **School Ticket**, now a checkout of `BlakeDanielson/prom-build`. The former `Building/prom-build` checkout is preserved; use this project for continued work rather than editing both copies independently. The old checkout also holds untracked design-review mockups; they are not part of the GitHub baseline.

## Setup and actions

The repository uses Node 22 (`.nvmrc`). The development wrapper checks the active runtime and, if necessary, uses npm's official `node@22` package via `npx` for the command. The first use may download that runtime; subsequent uses use npm's cache. Node/npm must already be installed. It does not change your system Node installation.

```sh
bash scripts/development.sh setup
bash scripts/development.sh dev
```

Setup runs `npm ci` and installs Playwright Chromium. On Linux, browser system dependencies may additionally require `npx playwright install --with-deps chromium`, as in CI. Dev serves http://127.0.0.1:3000. Stop it with Ctrl-C.

`.codex/environments/environment.toml` defines the worktree setup and four actions: **Run Schoolstub**, **Check types and tests**, **Verify production build**, and **Install dependencies and browser**. Reopen the project if actions do not appear. Their terminal equivalents are `dev`, `check`, `verify`, and `setup` arguments to the wrapper. The file is repository configuration; no global model or permission settings are changed.

## Hosted development versus local verification

The demo needs no environment variables. To use hosted organizer features, copy `.env.example` to ignored `.env.local` and fill in an approved development Supabase URL and publishable key. Never use a service-role key in the app. This setup does not copy production credentials or provision a development database. Missing configuration shows the setup state.

`check` runs typecheck and unit/database tests. `verify` runs those, builds with CI's synthetic Supabase values, then runs all desktop/mobile browser journeys. Browser tests mock database traffic. The wrapper clears `BASE_URL` for verification so this action targets its own local server on port 3200; no hosted writes are intended. It leaves the production build compiled with synthetic values, so rebuild with the intended configuration before using `npm run start` against a real backend. `npm run dev` uses its own development build.

The direct commands remain available under Node 22: `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`. A build without Supabase values skips configured-workspace browser coverage; prefer `verify` for complete local coverage. Avoid simultaneous builds/dev servers in the same checkout; use separate worktrees and distinct dev ports (`npm run dev -- --port 3001`) when needed. The full local verification suite reserves port 3200.

## Continuing work

Read `AGENTS.md` and `docs/current-state.md` first. Use one focused chat per implementation outcome, a `codex/` branch, and a separate worktree for concurrent edits. Include acceptance criteria and update docs when behavior changes. Keep product planning in a planning chat, with durable decisions copied to `docs/decisions.md`.

A local change is not a production release. Review the diff, run relevant checks, and follow `testing-and-release.md` for commit/CI/deployment verification. The development actions do not push, merge, migrate a hosted database or deploy.

## Ticket delivery development

See [ticket distribution](ticket-distribution.md) for the optional server-only email settings. The local suite mocks provider traffic and must never send real emails. Do not configure production email/service-role secrets in CI or preview environments. `/ticket` uses the public Supabase connection; `/api/tickets/issue` and `/api/tickets/email` fail closed (setup state) without their server configuration, including `TICKET_CREDENTIAL_SECRET`. For local hosted development, generate a throwaway secret (for example `openssl rand -hex 32`) in `.env.local`; never reuse the production secret.

## Public school hostname tests

The local Playwright server preloads `tests/fixtures/public-fetch.mjs` to return fictional public RPC responses for two `.schoolstub.test` hosts. Chromium resolves these hosts to the local server. This fixture is loaded only by the test launcher, not the application, and never replaces missing hosted configuration. Real server rendering uses the configured public Supabase connection and `public_site_page` RPC. Public table/role behavior is independently exercised by embedded PostgreSQL tests. Hosted acceptance requires real mapped domains and database reads; local fixtures do not establish it.

## Parent texting candidate

See [parent texting progress](parent-texting-progress.md) for the isolated branch, tested defaults, server-only configuration and remaining gates. `SMS_DISPATCH_ENABLED` and `SMS_VERIFICATION_ENABLED` default false. Provider tests inject transport mocks; do not add real provider credentials to local verification, previews or CI. All new tables are RPC-only; client projections intentionally omit guardian information. Never apply these migrations to the hosted project as part of routine local setup.

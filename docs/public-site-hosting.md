# Schoolstub addresses and hosting

December 2, 2026. Public and app hostnames connected; see release evidence below.

| Address | Purpose |
| --- | --- |
| `schoolstub.com` | Public marketing site, separate Vercel project `schoolstub-site`, root `public-site/`. |
| `www.schoolstub.com` | Permanent redirect to the public apex. |
| `app.schoolstub.com/organizer` | Existing organizer platform, Vercel project `prom-build`. |
| `app.schoolstub.com/door?event=…#pass=…` | Existing private, scoped volunteer link. |
| `app.schoolstub.com/ticket#code=…` | Existing private attendee ticket link. |
| `app.schoolstub.com/e/<event-slug>` | Proposed public event/purchase page; not implemented. |

Updated direction: design persistent school/group subdomains for the first public event pages; customer-owned domains can follow using the same mapping. See [branded address proposal](branded-event-addresses.md). Existing app routes remain live while this is implemented. Friendly slugs identify public event pages only; they do not grant organizer, volunteer or attendee access. Preserve private credential fragments and existing access boundaries. Do not publish real ticket/pass links in docs, analytics or outreach examples.

The platform currently serves a synthetic demo at `/`; initially link organizers directly to `/organizer`. A future platform release can redirect the app root and relocate the demo deliberately. Adding a domain does not rename the platform UI or change authentication.

Before enabling the app hostname, verify its exact current production deployment, DNS and HTTPS. Confirm required Supabase redirect allowlists for any email-link flows, and set `TICKET_APP_ORIGIN` to the app host when ticket email is configured. Do not enable email or add unrelated credentials as part of domain work. Keep existing Vercel URLs working to preserve previously issued links and bookmarks.

Public site: separate static project, no shared cookies/database credentials. The December 6, 2026 rebuild (Astro; not yet released) adds a contact form function and cookieless page counts; see [the site README](../public-site/README.md). The site can be published independently of real-event platform readiness. Use Vercel-returned DNS targets, preserve unrelated email records, and verify apex/www redirects and app routes after connection.

## Project identifiers

- Team: `team_2UzP09MeTcyuptA37fgjBfuX`
- Public site: `prj_v41p9ZTxWGzVSl70cvuBEXcTuuZz`
- Existing platform: `prj_gIywbpBrYIMvgelNNqzurfsaYx0i`

Domain registration completed December 2, 2026 for one year at $12.03; auto-renew is off. No registrant contact details are stored in the repository.

## Public-site release evidence — December 2, 2026

Production deployment `dpl_5nxXLhmcEVfQ1ZT7RvSW4a5bjvL1` is READY for commit `f573e2a7f99c9eabb7bbfa4dd4a4a680bd65f15c` on `codex/schoolstub-public-site`. Public alias: https://schoolstub-site.vercel.app. This first deployment was created automatically by the new Vercel project's Git integration; no platform production deployment was promoted by this work.

Hosted Chromium checks passed at 1440, 768, 390 and 320px: no horizontal overflow or missing assets/page errors, anchor navigation, contact destination, and keyboard FAQ operation. HTTPS and configured security headers verified. No physical-device test, contact email send or payment performed. Repository CI run `46997892050` passed typecheck, unit/database tests and build, but failed one platform mobile distribution test at its final checkbox interaction (43 browser tests passed). This branch predates the platform’s later test change; the public-site acceptance checks above passed independently. Do not describe this repository run as green.


## Custom-domain acceptance — December 2, 2026

Registration order completed, Vercel domain ownership verified, and DNS reports no misconfiguration for apex, www and app. https://schoolstub.com serves the public site; https://www.schoolstub.com redirects to the apex. Initial certificate propagation briefly produced an apex mismatch; subsequent Chromium checks on schoolstub.com passed at all four viewport widths with certificate validation enabled. Public security headers are present.

https://app.schoolstub.com/organizer, /door and /ticket respond over HTTPS from the existing platform. The app alias resolved to READY deployment `dpl_5V1EYsw6gT4fGE1VeMe4XFd4KEpw`, main commit `c91a1172cf6beecbc4c8b5bb2b73110a6efb51a6`. This chat attached a hostname; it did not promote that platform release. No account login, attendance writes or ticket email sends were performed for the domain check. Existing provider URLs remain intact. App root is still the synthetic demo; public event purchase routes are still proposed.

Registration expires December 2, 2027; auto-renew disabled as requested. The purchase price reported by the registrar is $12.03; any invoice tax or fees can be reviewed in Vercel billing. Live ticket email origin and authentication redirect settings require review when those flows are enabled for this hostname.

## Astro site release — December 6, 2026

PR #25 merged to `main` as `b430a3eb7ff7c0d173eb3128a8b6e06d061bf3e4`. Production deployment `dpl_BkhmrfdYVdEWkXcPDu7wEhjHhgk6` of `schoolstub-site` is READY for that commit and serves https://schoolstub.com. CI passed on the PR head (`verify` and `public-site`).

Hosted Chromium checks on schoolstub.com at 1440 and 390px: all five pages returned 200 with no horizontal overflow, broken images, console errors or blocked resources under the Content-Security-Policy. One fictional enquiry submitted through the live contact form reached the thanks page and logged `outcome: sent` in production (accepted by the email provider). Blake confirmed the earlier preview test enquiry and the hello@schoolstub.com alias test arrived; arrival of the production test was not checked from here. Not done: physical-device check, a recorded analytics page view, legal review of the draft policy and terms.

## Homepage design release — December 6, 2026

Integrated the approved revised homepage into the Astro marketing site. Scope: homepage layout/copy, scoped styles, optional homepage sign-in navigation and screenshot dialogs. Existing pilot form, analytics, metadata, inner pages and security headers are preserved. No organizer code, database or provider settings changed.

Local verification: Node 22 marketing tests (8 passed), Astro build (8 pages), full `bash scripts/development.sh verify` (74 unit/database tests and 134 desktop/mobile browser tests passed). Built-site Chromium inspection: desktop layout, loaded real screenshot assets, no horizontal overflow at 390 and 320px, screenshot dialog/Escape/focus restoration, FAQ expansion and pilot CTA reaching the existing form. No contact submission or physical-device test performed.

Previous marketing production deployment: `dpl_CnUmrYU51yrSMd6eTJQXc64m2WzY`, commit `a094de8720421ff73290cd8d89faa4ef4d5e5f6e`. Final deployment evidence follows after hosted verification.

### Deployment blocked by Vercel quota

Implementation commit `60d5588eb09da72c7c2e85353945e168d957d6ed` is backed up on `codex/homepage-redesign-20261206`, PR #33. On December 6, both the Vercel connector and its authenticated CLI fallback refused the same scoped deployment request with HTTP 402, `api-deployments-free-per-day` (more than 100 deployments; retry after 86400 seconds). No new preview or production deployment was created. No billing or plan settings were changed.

Rechecked `schoolstub.com`: still READY on `dpl_CnUmrYU51yrSMd6eTJQXc64m2WzY`, commit `a094de8720421ff73290cd8d89faa4ef4d5e5f6e`. The new design is not live. After the quota resets (or the owner resolves the plan limit), finish CI/merge and deploy the exact approved commit to the marketing project, then check live assets, CSP, mobile layout, dialogs and pilot navigation. Do not treat this record as hosted acceptance.

### Retry succeeded — December 6, 2026

The quota cleared. Both `verify` and `public-site` CI checks passed on approved PR head `a5e6e453a5356b4c250c0e46feedd555c89a7b58` before release. The explicit production retry created READY deployment `dpl_tA17y96mRzisKJZLnko5H1JiHobN` for that SHA. PR #33 then merged as `307d88fbbc1cf798273ff98185641bbecb16aef8`; its Git-triggered marketing deployment `dpl_6tbWu4QePm2K1Kpga1i9aJbGEMu1` is READY and owns `schoolstub.com` and `www.schoolstub.com`. The marketing source diff between the tested PR head and merge commit is empty.

Hosted verification on https://schoolstub.com: the approved “A calmer door for after-prom” homepage is visible; images load; screenshot enlargement works; Escape closes the dialog and restores focus; FAQ expands; pilot CTA reaches `/pilot/#contact` and its form. At 390px there is no horizontal overflow. Browser error/warning log was empty during these checks. HTTPS returned 200 with the existing strict CSP, HSTS, nosniff and referrer policy. No contact message, attendance write or physical-device test performed. The prior quota blocker is resolved.

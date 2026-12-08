# Schoolstub public website

The marketing site at schoolstub.com. An [Astro](https://astro.build) project that builds to static HTML, plus one Vercel function for the contact form. It is a separate deployment root with its own dependencies and does not share code, cookies or credentials with the platform at app.schoolstub.com.

The plan and its decisions are in [docs/public-site-plan.md](../docs/public-site-plan.md). Addresses and hosting history are in [docs/public-site-hosting.md](../docs/public-site-hosting.md).

## Run

Node 22.

```sh
cd public-site
npm ci
npm run dev      # http://127.0.0.1:4317
npm test         # contact form unit tests
npm run build    # static output in dist/
```

The contact form function (`api/contact.js`) runs only on Vercel. Locally the form shows its "did not send" message.

## Layout

- `src/pages/`: one file per page. `src/layouts/Base.astro` holds the shared head, header and footer.
- `src/site.mjs`: contact address and navigation. Change the address here only.
- `src/styles/global.css`: all styles.
- `src/assets/product/`: product screenshots, generated (see below).
- `public/`: files served as they are: fonts, mark, `form.js`, `robots.txt`, sharing image.
- `api/contact.js`, `lib/contact.mjs`: contact form handler and its logic.
- `legal-drafts/`: draft privacy policy and terms for legal review. Not published.

## Content rules

- Every product image is a real screen of the deployed workspace with fictional names. No mock-ups.
- Parent arrival/departure texting is advertised as built for and included in the pilot, per Blake’s December 8 direction. Internal activation and acceptance gates remain open; do not claim completed real-message tests or guaranteed delivery. Other features that are not deployed are labelled "In development" wherever they appear. Online ticket sales are described as in development for spring 2027 events, on Blake's direction of December 6, 2026.
- Capacity is stated as up to 200 attendees.
- No invented customers, counts, logos, testimonials, compliance badges or safety guarantees.
- Clearance is the organizer's own record, not a signature or payment check. A departure is leaving the event, not arriving home.
- Pricing after the pilot is undecided; the site says so.

## Screenshots

`scripts/capture-screenshots.mjs` drives the real organizer workspace in Chromium and answers its hosted requests locally with fictional data, so no account or database is involved. From the repository root:

```sh
export NEXT_PUBLIC_SUPABASE_URL=https://nightlight-test.supabase.co
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_only
npm run build
npx next start --hostname 127.0.0.1 --port 3200 &
node public-site/scripts/capture-screenshots.mjs
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` if Playwright's own browser is not installed. Re-run after workspace UI changes and review each image before committing.

## Hosting

Vercel project `schoolstub-site`, root directory `public-site`, framework Astro (set in `vercel.json`). Response headers refuse inline scripts and styles, so keep scripts in `public/` and do not add inline `style` attributes.

The contact form needs three environment variables on the `schoolstub-site` project. Without them the form fails closed and tells the visitor to email instead.

| Variable | Value |
| --- | --- |
| `RESEND_API_KEY` | A Resend key allowed to send from the Schoolstub domain. Server-only. |
| `CONTACT_FROM` | A verified sender, for example `Schoolstub site <site@send.schoolstub.com>`. |
| `CONTACT_TO` | The inbox that receives enquiries. |

Messages are emailed, not stored. The function logs the outcome only, never the message or the sender.

Page counts use Vercel Web Analytics (cookieless). It must be switched on for the project in the Vercel dashboard; until then the script request returns 404 and nothing is counted.

## Brand

Cobalt #123dcc, orange #ff731d, white, pale blue #eef3ff, ink #182339. Self-hosted DM Sans at 400, 600 and 800; licence in `public/assets/FONT-LICENSE.txt`.

## Verification record

December 6, 2026, local only: build passed; 8 contact-form unit tests passed; Chromium checks at 1440 and 390px on all five pages found no horizontal overflow and no page errors other than the analytics script, which exists only on Vercel. Built HTML contains no inline scripts or styles. 

December 6, 2026, hosted preview `dpl_4dGVxniuEQN97q1BDc6Myta7dDqd` (commit `6048cc2`, branch `claude/funny-dirac-a0ujhb`): the pilot page returned 200 with the expected security headers, and the contact function answered a GET with 405. An earlier preview (`a486f7b`) deployed without building because the project kept its no-build settings; `vercel.json` now states them.

December 6, 2026, contact form and analytics on the hosted preview: `RESEND_API_KEY`, `CONTACT_FROM` and `CONTACT_TO` are set for Preview and Production. One test enquiry submitted through the form on preview `dpl_7FaatJVvjBACxpDjbuGcbkpeHemA` logged `outcome: sent`, meaning Resend accepted it; inbox arrival was checked by Blake's assistant session, not from this repository. Web Analytics is switched on and `/_vercel/insights/script.js` returns 200 on the preview; the site loads it with a plain script tag, so the `@vercel/analytics` package is not needed. Not yet done: a recorded page view, physical-device check, legal review, release to schoolstub.com.

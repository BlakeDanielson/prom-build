# Public site plan (schoolstub.com)

December 6, 2026. Phase 1 is released to schoolstub.com; see Status below. The site is described in [public-site/README.md](../public-site/README.md) and [public-site hosting](public-site-hosting.md).

## Decisions from Blake (December 6, 2026)

- **Audience:** after-prom parent committees first. Other school events get a brief mention only.
- **Story:** lead with the vision of the full platform, including online ticket sales, with unbuilt parts labelled as in development.
- **Product display:** real workspace screenshots and clips with fictional data, plus a try-it demo that covers only real features.
- **Geography:** the Denver pilot stays the featured offer; organizers elsewhere are invited to get in touch.
- **Competitors:** no named comparisons on the site until features catch up.
- **Build:** multi-page site with a real contact form and privacy-friendly analytics.
- **Sequence:** phased, core pages first.
- **Pricing:** not decided. Blake is weighing a per-ticket fee against an annual fee. The site says pricing is not set.
- **Online sales:** Blake confirmed checkout will be ready for spring 2027 events, so the site leads with it, labelled "in development for spring 2027 events".
- **Demo:** a guided demo, built after the next round of features lands.
- **Technology:** Astro, a static site generator, with one Vercel function for the contact form.
- **Legal:** drafts are kept in `public-site/legal-drafts/` for review by a lawyer before publication.
- **Founder photo:** skipped for now.
- **Contact address:** hello@schoolstub.com, for the site and for form enquiries. The alias must exist in Google Workspace before release.
- **Reply promise:** two working days, confirmed.

## Why change the site

The current page is honest and tidy but shows no product, has one mailto link as its only action, and pitches every kind of school event. Research on December 6 found:

- Visitors study real product images and ignore decorative ones; business buyers want detail and prices without a sales call (Nielsen Norman Group usability research).
- School buyers look for a plain-language account of student data handling. There is no FERPA certification, so describe practices and never use a compliance badge.
- Without customers, the honest substitutes for testimonials are a founder story, a working demo, a clear list of what works today, and a concrete pilot offer. Fabricated testimonials are unlawful under the FTC's 2024 rule.
- Competing sites in this niche either show no product and hide prices, or show both clearly. The clear ones are the standard to meet.

Most of this evidence is usability research or vendor data, not controlled tests.

## Guardrails

These follow the contributor guide and apply to every page:

- December 8 exception approved by Blake: advertise parent arrival/departure texting as built for and included in the pilot. Keep activation and acceptance status in engineering documentation; do not imply real SMS testing has already passed. Other undeployed features retain their development labels.
- Screenshots and clips show only the deployed workspace, with fictional names.
- Stated capacity is 20–200 attendees.
- No invented customers, counts, logos, testimonials or safety guarantees.
- Admission review is described as the organizer's own record, not a signature or payment check.
- A departure scan means leaving the event, not arriving home.

## Phase 1: core pages

| Page | Content |
| --- | --- |
| Home | Literal headline naming after-prom committees and the job. Real screenshot in the hero. Before, during and after the event. "Works today" and "in development" lists. Privacy summary. Denver pilot offer. Founder note. FAQ. |
| How it works | Roster import, admission review, tickets (print, phone link, email), volunteer door scanner, check-in and checkout, corrections, closeout export. One annotated screenshot or short clip per step. |
| Pilot | What the free first pilot includes, what stays with the organizer, what we need from the team, the rehearsal requirement, and the contact form. Pricing goes here once decided. |
| Privacy and data | Plain-language answers: what is collected, who can see it, no selling, export, deletion, how ticket and volunteer links are protected. Plus a formal privacy policy and terms. |
| About | Blake, why Schoolstub exists, how to reach him. |

Supporting work:

- **Contact form:** name, email, school or group, event date, expected size, optional note. One line on what happens next. The email address stays visible.
- **Analytics:** cookieless page and form-submission counts only.
- **Search basics:** unique titles and descriptions, one main heading per page, sitemap, sharing image.
- **Screenshots:** a repeatable capture script against a fictional event, so images can be refreshed after UI changes.
- **Checks:** desktop and narrow mobile layouts, keyboard use, links, form delivery to a test inbox.

## Phase 2: try-it demo

A public demo limited to deployed features, so a visitor can import a sample roster, issue a ticket and run a door scan without signing up. The existing synthetic demo at the app root simulates agreements and parent texts that are not built, so it cannot be linked as is. The approach needs a decision (see open questions).

## Phase 3: guides and search content

Year-free pages such as an after-prom check-in guide, a door volunteer one-pager, a roster template and a planning timeline. Honest comparison pages follow once the feature gap closes.

## Status

Phase 1 was built December 6, 2026 on branch `claude/funny-dirac-a0ujhb`: home, how it works, pilot, privacy and data, and about pages; real workspace screenshots with fictional data; contact form; analytics script; sitemap and sharing image. Local checks are recorded in the site README.

Done December 6: contact form variables set and one test enquiry accepted by the email provider on the preview; Web Analytics switched on.

Released December 6, 2026 through PR #25; evidence is in [public-site hosting](public-site-hosting.md).

Still open: Blake's read of each page for tone, a real-phone check, and legal review.

The formal privacy policy and terms are published only after legal review.

## Open questions for Blake

1. **Pricing model:** per ticket or annual. Blocks the pricing section only.

### Approved homepage revision — December 6, 2026

The owner approved the revised “A calmer door for after-prom” design for production, superseding the earlier sales-led homepage direction. Current product evidence leads; online sales remain a clearly labeled spring 2027 development goal. Shared inner pages and the pilot form retain their existing behavior.

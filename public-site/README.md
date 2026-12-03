# Schoolstub public website

Standalone, dependency-free marketing site. This folder is a separate deployment root; it does not replace the synthetic demo or organizer platform. No database, authentication, tracking, cookies or backend form submission is configured. Contact links open the visitor's email client and do not send automatically.

## Preview

```sh
python3 -m http.server 4317 --bind 127.0.0.1 --directory public-site
```

Open http://127.0.0.1:4317. Serve this folder on a static host. For a separate Vercel project, set the root directory to `public-site`, Framework Preset to Other, no build/install commands, and output directory to `.`. Its `vercel.json` supplies static security headers. Do not change the existing platform project's root or domain.

The registered domain schoolstub.com serves this separate public project; www redirects to the apex. The platform is at app.schoolstub.com/organizer. This release preserves the already-deployed site content; school-specific pages and staff navigation are separate work. The contact address is blake@blakemakesthings.com.

## Brand and content

Schoolstub was selected December 2, 2026. Cobalt #123dcc, orange #ff731d, white #ffffff, pale blue #eef3ff, ink #182339. Self-hosted DM Sans uses 400, 600 and 800 weights; license in assets/FONT-LICENSE.txt. The editable SVG ticket mark develops the initial brand concept; the hero is a CSS illustration, not a working ticket.

Copy describes parent texts, emergency contact options and built-in permissions as development work. External payments remain supported. Optional ticket purchasing through Schoolstub is planned: Stripe first, Square for groups that prefer it. Neither integration is implemented; the selected provider must pass acceptance before sales open. Free first pilot means the Schoolstub fee is waived, not free venue expenses or payment processing. No fabricated customer logos, testimonials, event bookings or safety guarantees.

## Local acceptance

Check desktop and narrow mobile layouts, no horizontal overflow, navigation anchors, keyboard focus and FAQ operation, loaded local fonts/images, and the mailto recipient/subject/body. Do not send test mail. A local preview does not establish deployment or domain ownership.

December 2, 2026: local Chromium checks passed at 1440, 768, 390 and 320px widths: no horizontal overflow, no missing assets or page errors, valid anchors, pilot navigation, expected mailto recipient/subject, and keyboard FAQ open/close. Desktop and mobile full-page screenshots were inspected. No real mail sent, hosted deployment, domain connection or physical-device test performed.

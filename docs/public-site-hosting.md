# Schoolstub addresses and hosting

December 2, 2026. Target architecture; domain registration and DNS are pending until verified below.

| Address | Purpose |
| --- | --- |
| `schoolstub.com` | Public marketing site, separate Vercel project `schoolstub-site`, root `public-site/`. |
| `www.schoolstub.com` | Permanent redirect to the public apex. |
| `app.schoolstub.com/organizer` | Existing organizer platform, Vercel project `prom-build`. |
| `app.schoolstub.com/door?event=…#pass=…` | Existing private, scoped volunteer link. |
| `app.schoolstub.com/ticket#code=…` | Existing private attendee ticket link. |
| `app.schoolstub.com/e/<event-slug>` | Proposed public event/purchase page; not implemented. |

Use one app host for initial pilots. School-specific subdomains and customer-owned domains are deferred. Friendly slugs identify public event pages only; they do not grant organizer, volunteer or attendee access. Preserve private credential fragments and existing access boundaries. Do not publish real ticket/pass links in docs, analytics or outreach examples.

The platform currently serves a synthetic demo at `/`; initially link organizers directly to `/organizer`. A future platform release can redirect the app root and relocate the demo deliberately. Adding a domain does not rename the platform UI or change authentication.

Before enabling the app hostname, verify its exact current production deployment, DNS and HTTPS. Confirm required Supabase redirect allowlists for any email-link flows, and set `TICKET_APP_ORIGIN` to the app host when ticket email is configured. Do not enable email or add unrelated credentials as part of domain work. Keep existing Vercel URLs working to preserve previously issued links and bookmarks.

Public site: separate static project, no shared cookies/database credentials, no analytics or backend forms. The site can be published independently of real-event platform readiness. Use Vercel-returned DNS targets, preserve unrelated email records, and verify apex/www redirects and app routes after connection.

## Project identifiers

- Team: `team_2UzP09MeTcyuptA37fgjBfuX`
- Public site: `prj_v41p9ZTxWGzVSl70cvuBEXcTuuZz`
- Existing platform: `prj_gIywbpBrYIMvgelNNqzurfsaYx0i`

Registration, deployed commit, domain verification and hosted test evidence must be recorded after completion. No domain has been purchased by preparing this document.

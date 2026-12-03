# Branded school and event addresses

Development handoff, December 2, 2026. School subdomains and the central Staff sign in flow are approved for implementation in a new development chat. User prioritizes polished public addresses and avoiding later rewrites. This supersedes the earlier recommendation to defer school subdomains as a product direction; it is not evidence of implemented routing or published school partnerships.

## Recommended experience

Use a persistent organizer-approved school or group address, such as `maple-school.schoolstub.com` (fictional), with public events beneath it: `/spring-concert-2027`. Its root lists that group's published events. Reserve `schoolstub.com` for marketing and `app.schoolstub.com` for authenticated management and stable private ticket/volunteer links. App root can become the organizer entry in a coordinated platform release; currently it remains the synthetic demo.

Show the approved school/group name and logo, restrained accent color, event artwork/details, organizer contact, accurate availability and consistent Schoolstub identification. Share titles/images must identify the actual event. Draft and archived/sold-out/cancelled states need deliberate handling. No invented partnerships or unchecked use of a school's identity. A booster group and the school may be distinct financial/legal organizations.

## Foundation to implement once

- Resolve normalized approved hostname to a public site record, then resolve event slug within that site. Link that record to the existing organization ID; never derive authorization from a string hostname.
- Keep stable organization, site, event, order and ticket IDs independent of editable names and URLs. A public site's branding is separate from the receiving payment account.
- Maintain domain records (unique hostname, site ID, verification status, primary/alias, lifecycle) and event slug aliases. Reserve platform names including app, www, api, admin, auth, mail, support, billing and status. Unknown/unassigned hosts fail closed rather than displaying another organization's data or the synthetic demo.
- Use one shared public event implementation, not a separate deployment or copied app per school. Later verified customer-owned domains resolve through the same domain table.
- Preserve renamed public links with validated permanent redirects, prevent redirect loops and cross-organization destination changes, and avoid reassigning old school slugs to unrelated organizations. Public canonical metadata follows the primary address. Keep bearer ticket/pass links on the stable app host; never redirect private credentials to custom school domains.
- Keep organizer sessions host-only on app.schoolstub.com, use exact production auth callbacks, enforce same-origin/CSRF protections for authenticated writes, and allowlist return destinations. Do not rely on SameSite alone for sibling subdomains. Templates accept structured text/images/colors only, never arbitrary HTML/scripts. Assess Public Suffix List isolation before supporting tenant-authored executable content or broader self-service publishing.
- Scope caches, public reads, inventory and checkout to resolved site/event IDs. Expose only published event data. Existing database organization isolation and admission checks remain required independently of routing.
- Generate links centrally for event pages, tickets, emails and checkout return URLs. Stripe/Square webhooks and account mappings use server records; never trust hostnames or browser redirects as proof of payment or authorization.

## Rollout

1. Implement hostname mapping, public published-event data boundary, school homepage/event template, reserved names and alias behavior, with fictional fixtures.
2. Test two school hosts with identical event slugs; unknown/reserved hosts; forged host headers; cross-organization IDs; cache isolation; draft privacy; canonical/redirect behavior; app sign-in boundaries; private-link compatibility; mobile layouts and sharing metadata.
3. Add wildcard `*.schoolstub.com` to the intended serving project after host handling is ready. Existing apex/www/app assignments must remain explicit. Vercel DNS is already authoritative; use returned configuration and verify TLS and routing, without moving the marketing apex to the platform project.
4. Publish only organizer-approved school/group branding. Connect the selected payment provider separately once payment acceptance passes.
5. Offer customer-owned domains later, through the same verified mapping, including deactivation/reverification and takeover prevention. No need to build a self-service domain dashboard for the first pilot.

## Sources checked

- https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains — wildcard TLS/DNS, custom-domain verification, canonical handling and sibling-subdomain cookie isolation.
- https://supabase.com/docs/guides/auth/redirect-urls — exact production auth redirect URLs recommended.

No wildcard DNS, application routing, schema, authentication or payment configuration was changed during this research.


## Approved staff sign-in flow and implementation milestones

Every school/group page has a Staff sign in button. It opens central sign-in on app.schoolstub.com with a validated school/site context. After authentication, check membership server-side before selecting that organization's workspace. A hostname, slug or return URL never grants membership. Already-signed-in authorized staff go directly to the workspace; unauthorized users receive an explicit access message rather than the school's private data. Multi-organization staff retain a school switcher. Sign-out and expired-session handling must preserve access boundaries.

Milestone 1: inspect current main and coordinate with ongoing Schoolstub platform/email migration. Create an isolated codex/ worktree. Commit a concrete implementation plan and data/route design before changes. Read repository AGENTS and bundled Next.js version-specific guides before framework edits.

Milestone 2: implement site/domain mappings, safe public read models, hostname resolution, reserved names, stable event identifiers and alias rules. Add focused database and route isolation tests.

Milestone 3: implement responsive branded school home and event pages, draft/publish workflow, accurate non-selling state until checkout exists, metadata, and Staff sign in with checked destination/organization selection. Use fictional examples only. Do not build Stripe/Square checkout as part of this milestone.

Milestone 4: run the repository release suite, desktop/mobile journeys and security boundary tests. Prepare a reviewable branch/PR and deployment checklist. Coordinate any shared platform deployment, DNS, auth or database migration with the platform branding chat before changes. Development is authorized; do not silently deploy a wildcard into an app that has not passed hostname routing tests. Report what is implemented versus pending hosted rollout.

Explicit acceptance: branded page -> Staff sign in -> central authentication -> correct authorized workspace; already-signed-in, expired-session, unauthorized, multiple memberships and hostile return URL cases; published-only public data; no cross-school data/cache leakage; no private ticket credential forwarding; legacy ticket and volunteer links still work. Preserve 200-attendee ceiling, admission clearance and attendance/recovery controls.

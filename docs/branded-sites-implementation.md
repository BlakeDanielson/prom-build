# Branded sites implementation plan

December 2, 2026. Branch `codex/branded-school-sites`, isolated from the active branding/email rollout. Base main: c91a117. Development is authorized; hosted rollout is coordinated separately.

## Milestones and design

1. Inspect platform and commit this plan before application edits. Existing Supabase password auth and RLS remain the authority. Marketing apex stays on the separate schoolstub-site deployment.
2. Add public_sites (stable organization-bound IDs and approved structured branding), public_domains (unique immutable hostname ownership, verification/lifecycle, primary/alias), public_events (event-bound publication and public copy), and retained event_paths. Only administrator provisioning approves sites/domains; organizers edit event publication through a checked RPC. Public reads use a narrow RPC returning explicit published fields, never private events/attendees. All tables deny anonymous direct reads. Renames retain paths; aliases resolve directly to current canonical domain/path with no redirect chains. Disable sites/domains to withdraw publication. Do not reuse hostnames or paths for another owner.
3. Next.js proxy separates explicit app/local/preview hosts from mapped public hosts. Unknown hosts fail closed, internal rewrite routes cannot be addressed directly, forwarded-host is not trusted. Public responses are dynamic/no-store; public host requests cannot reach organizer/ticket/door/API routes. Render accessible responsive school home/event pages with canonical metadata and no checkout controls. Keep private bearer links on app. Staff links carry only stable site/event UUIDs to the fixed app origin. Workspace resolves context with a database membership RPC after auth; invalid/unauthorized context shows access denied. Retain an explicit organization switcher. Publish editor lives in event Settings and uses explicit draft/published/cancelled/sold-out/archived states.
4. Regression tests: two schools sharing slugs, unknown/reserved/spoofed hosts, draft privacy, aliases/renames, cache isolation, revoked/multiple memberships, expired auth and malicious return URLs. Run Node 22 release suite and prepare PR plus hosted checklist. No wildcard/DNS/email/environment/production changes in this development phase.

## Release acceptance

Apply additive migration and compatible UI in a coordinated window after platform branding lands. Provision only approved branding; test fictional hosts first. Verify public projection and host isolation on the exact preview SHA before wildcard binding. Preserve explicit apex/www/app assignments; verify TLS, metadata, aliases and central auth against exact production SHA after promotion. Existing private URLs must keep working. Disable domains/publication on rollback, preserve hostname/path ownership records and all pre-existing attendance/admission/recovery protections. Customer-owned domains use the same records later, but verification/provisioning is administrator-only and no self-service ownership flow is included.

Pilot planning scope: 20–200; database live limit remains 1–200. No payments, agreements, SMS, real school claims or outreach.

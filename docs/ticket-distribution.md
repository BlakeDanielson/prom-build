# Ticket distribution

Merged as PR #11 and deployed at `c91a1172cf6beecbc4c8b5bb2b73110a6efb51a6`. Printing, mobile pages and links are live; Schoolstub email delivery is configured and a fictional sender/link rehearsal passed; see the dated migration evidence below. See [hosted release evidence](live-workspace.md#ticket-distribution-release--december-2-2026).

## Organizer flow

From Attendees, open **Prepare ticket batch**, then **Generate missing tickets**. The transaction validates the whole selected roster (1–200 distinct attendees), locks attendees in stable order and returns new credentials once. Active tickets and departed attendees are skipped, never silently replaced. Print the batch or save it as PDF, then confirm that the tickets were saved before closing. Each ticket has its attendee name, roster ID, event/date/venue and QR code. Printing does not record delivery or grant clearance.

Open **Share ticket** for an issued batch ticket, or issue/replace a ticket in attendee details. Copy the private mobile link, or confirm one recipient email and send. Since December 6, 2026, tickets are issued by the server and can be emailed again later from attendee details or **Email tickets** (bulk email from the saved contact emails, with a preview and one confirmation). Tickets issued earlier cannot be recovered and must be replaced to be emailed. If generation succeeded but its response was lost, retrying the same batch returns the same tickets and creates only missing ones.

For a wrong recipient, stop retrying and replace the ticket. Its old link and QR immediately fail validation. Replacement does not undo attendance or send another message automatically. Printouts, screenshots and emails cannot be remotely erased; door validation rejects revoked credentials.

## Mobile ticket

`/ticket#code=...` uses the existing opaque QR credential in the URL fragment. Fragments are not sent in HTTP URL requests; the page sends the credential to the scoped `mobile_ticket` RPC over HTTPS. Possession reveals only the attendee's name/roster ID and event name/date/venue. It grants no organizer/volunteer access and reveals no contacts, clearance notes or attendance history. It is a bearer link: anyone it is forwarded to can view that ticket.

The mobile page has no login requirement, stores no credential in browser storage, uses no-referrer/no-store responses and revalidates on refresh, visibility return and connectivity changes. When offline or when that check cannot reach the service, it still shows the QR, labelled as not re-checked and without attendee or event details; a database rejection removes it. Attendees can download the QR image, save it to Photos or take a screenshot before travel. This is not an offline web app or an Apple/Google Wallet pass. Door writes still require connectivity. Ticket pages do not claim payment, agreement completion or admission eligibility.

## Email service

The server-only Next.js route `/api/tickets/email` is the ticket delivery pipeline (December 6, 2026; see [decisions](decisions.md)). It uses Resend's HTTPS send API. It validates the Supabase bearer session with Auth, checks origin and input, and invokes narrow service-only database functions to recheck active organizer membership and the current ticket. The browser never sends a ticket credential: the server re-derives it from `TICKET_CREDENTIAL_SECRET`. The client cannot forge a provider acknowledgment. The service-role key and provider key never enter client code.

Server environment variables (production only until an isolated staging provider/database exists):

- `SUPABASE_SERVICE_ROLE_KEY`: secret for the Schoolstub Supabase project.
- `RESEND_API_KEY`: sending key for the approved Resend account/domain.
- `TICKET_EMAIL_FROM`: verified sender, for example `Schoolstub <tickets@example.test>` (fictional example).
- `TICKET_APP_ORIGIN`: canonical HTTPS origin, without a trailing slash, used in emailed links.
- `TICKET_CREDENTIAL_SECRET` (and optional `TICKET_CREDENTIAL_KEY_VERSION`): derives recoverable ticket credentials; required for issuing and email. See [live workspace](live-workspace.md#ticket-delivery-pipeline--december-6-2026-not-applied).

Without all required configuration, the UI says email is not configured and the server returns 503 without contacting the provider. Printing and link copying remain available. Do not put real secrets in `.env.example`, commits, chat or browser code. Configure through the hosting provider's secret inputs. Disable email click tracking for bearer links and verify that the provider preserves URL fragments; no analytics/tracking should be added to ticket pages.

Before live sending, verify the sender domain using the provider's DNS instructions, confirm access and billing expectations, and send a fictional ticket to an explicitly authorized test recipient. Confirm the link opens, QR scans, revocation invalidates it and failure handling works. Do not enable an unverified sender or promise inbox delivery from an API acceptance response.

### Retry and audit behavior

The paragraphs below describe the original single-email receipts (`ticket_emails`), which remain as history. Deliveries since December 6, 2026 use `ticket_deliveries`: the delivery ID is the provider idempotency key, the message is rebuilt identically from saved facts, rate limits pause instead of failing, and an interrupted bulk send resumes from saved records after a reload. The 23-hour retry window and the acceptance-only status still apply.


A request UUID is retained while the email result is uncertain. The server records recipient, actor, ticket ID, immutable event/attendee names, creation time and a hash binding the exact request to recipient/credential/sender/origin. No plaintext ticket credential or email body is stored in the database. The provider necessarily receives the recipient and private ticket link.

Retries use the same Resend idempotency key and immutable body. Pending requests older than 23 hours are rejected before sending, within Resend's documented 24-hour idempotency window. Already acknowledged requests return acceptance without sending again. There is a maximum of three new email requests per attendee and 500 per event per hour, enforced transactionally. These limits include uncertain/failed attempts. A provider success followed by a lost database acknowledgment can be retried with the same request.

The UI locks recipient editing and navigation while uncertain. Explicit **Stop retrying and review ticket** acknowledges that an email may already have been sent; it does not retract it. Closing the browser loses the in-memory email retry context; the database receipt persists, but automatic background retries and reload recovery for email are not implemented. Do not automatically create a fresh send after an uncertain result or expired retry window.

“Accepted by provider” is the only positive email status in this release. Delivery, bounce and complaint webhooks, contact verification, inbox tracking and automatic background dispatch are not implemented. The attendee’s **Email attempts** section shows the latest 20 recipients and accepted/unconfirmed states, with manual refresh. Receipts are organizer-readable under RLS; only the server can reserve or acknowledge them. Retention/deletion of recipient receipts must be agreed before a real pilot.

References: [Resend send API](https://resend.com/docs/api-reference/emails/send-email), [idempotency window](https://resend.com/docs/dashboard/emails/idempotency-keys).

## Release acceptance

Apply `20261202230847_ticket_distribution.sql` once after checking actual hosted migration history; its generated timestamp precedes the existing recovery filename, but it does not replace or depend on recovery functions. Deploy the matching UI. Verify organization/volunteer isolation, hash-only credentials, existing-ticket preservation, whole-batch rollback on foreign attendee, replacement and revocation, mobile privacy, multi-page printing and correct email recipient. Preserve ticket and email audit records on rollback; disable email configuration if sending must be stopped.

One fictional Nightlight email was accepted by the provider during setup; inbox delivery was not confirmed. No physical phone/printer test has been performed for this feature. Use fictional data until the pilot is approved.

Local verification: Node 22 typecheck and production build, 22 unit/database tests and 44 desktop/mobile browser journeys passed (66 total). Browser coverage includes decoded batch QR pixels, print-only card visibility, unsaved-ticket navigation protection, mobile download/revocation and stable email retry requests/history. Desktop batch and mobile-ticket screenshots inspected. Provider requests were mocked; no hosted migration, real email, physical phone or printer verification was performed.

## Pilot email plan

Use Resend Free for the first pilot, with sending spread across days to respect the account-wide daily allowance. Checked December 6, 2026 in Resend's documentation: the free plan allows 100 emails a day and 3,000 a month, shared with every other app in the same Resend team, and the API allows about 5 requests a second per team. When the cap is reached Resend answers 429 (`daily_quota_exceeded`); bulk email then pauses and can be resumed the next day with the same saved deliveries. Reserve room for tests and retries; 200 initial messages cannot all be sent in one day on a 100/day allowance. Automatic scheduling and account-wide daily budget controls are not implemented. Schoolstub domain registration, sender verification and production secrets are configured. An authorized-recipient test of the new sender was reported delivered by Resend; its app-host ticket link resolved correctly.


## Initial Nightlight setup — superseded December 2, 2026

`nightlighttickets.com` is registered through Vercel for one year at a $12.03 base price, with auto-renew off. It is connected to the Nightlight project and serves `/organizer` over HTTPS. Resend verified the domain with its supplied DKIM TXT and `rsend`/`send` CNAME records; DMARC is initially `p=none`. Receiving and tracking were not enabled. This sending setup does not create an inbox at `tickets@nightlighttickets.com`.

GitHub login reused the owner's existing Resend workspace. Additional teams were marked as a paid feature, so this setup uses a Nightlight-specific domain and sending-only API key restricted to it. Free-plan sending allowances are shared with the other applications in that workspace; do not assume the whole daily allowance is available to Nightlight.

At initial setup Vercel Production received sensitive `RESEND_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` values, plus `TICKET_EMAIL_FROM=Nightlight <tickets@nightlighttickets.com>` and `TICKET_APP_ORIGIN=https://nightlighttickets.com`. Preview/development do not receive these settings. The server credential currently uses the legacy service-role key; replace it with a supported Supabase secret key and verify its RPC behavior before the dashboard's announced early-2027 legacy-key retirement. Never copy either credential into repository docs or test artifacts.

All 44 synthetic browser journeys passed on the custom domain before email activation. Final email acceptance is recorded separately in the live workspace.

## Schoolstub sender migration — December 2, 2026

The approved replacement sender is `Schoolstub <tickets@schoolstub.com>`, with canonical emailed links at `https://app.schoolstub.com`. Resend reports the domain verified and ready; DKIM and sending records are configured, with DMARC initially `p=none`. The old Nightlight sender domain and sending key have been removed from Resend; the registered backup domain remains. Production sender/origin settings have been updated for the next deployment. A new sending-only key restricted to schoolstub.com is installed as a sensitive Production secret. Production deployment `dpl_5VyRMAUaFo1J3RhKMaCt4GAMA5Fm` activated these settings. A fresh fictional ticket sent to the authorized test recipient was accepted by the app and reported delivered by Resend. The visible email used the Schoolstub sender and preserved its app-host fragment link; the mobile page resolved the correct attendee. Inbox placement, physical QR scanning and printer acceptance remain unverified.

A sender/origin change alters the immutable email-request hash. Before sending again after migration, review any prior unconfirmed attempt in the organizer receipts/provider logs; do not blindly replay or recreate an uncertain email. Previously accepted receipts remain historical evidence. Existing ticket credentials and provider idempotency keys keep their legacy format.

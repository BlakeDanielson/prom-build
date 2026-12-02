# Product and engineering decisions

Record durable decisions here with their reason; update current progress in `current-state.md`.

- **November 29, 2026 — Proceed with development.** Blake authorized the live platform, superseding the earlier requirement to wait for two pilot commitments. Real-event acceptance and organizer approvals remain separate.
- **Separate demo and hosted behavior.** `/` remains a synthetic demonstration. `/organizer` and `/door` use hosted authorization and persistence and fail closed when unconfigured. This prevents simulated agreements/messages from being mistaken for live features.
- **Organizer and volunteer roles differ.** Organizers use accounts and memberships; volunteers use named, event-scoped, expiring bearer passes. A pass label is not verified personal identity.
- **Confirmation precedes attendance changes.** Check-in/out mode stays explicit. Checkout is final, no re-entry or corrections yet. Duplicate scans must never toggle direction.
- **Connectivity required.** Block offline saves; uncertain responses retry the same operation UUID. No offline queue or durable cross-reload retry state is promised.
- **Opaque credentials.** Tickets and passes contain random credentials, stored as hashes and disclosed once. Replacement invalidates the prior ticket without resetting attendance. Ticket issuance does not prove payment or agreement eligibility.
- **Current capacity is 200.** The original 800-person pilot target needs a separate schema, performance and operational review before being offered.
- **December 2, 2026 — Event workspace plus focused scanner.** Overview, Attendees, Team, Activity and Settings separate preparation from event-night operation. Tickets/history belong with the attendee. The scanner follows scan → confirm → saved → next. Implemented in PR #6.
- **No payment processing in v1.** Ticket funds stay with the organizer's existing provider. Parent messaging follows verified contact/consent and a reliable notification outbox.
- **Public repository, synthetic test data.** Keep private sales material, student records and credentials outside source control. GitHub is the shared code history; chats provide context, while repository docs carry durable decisions.

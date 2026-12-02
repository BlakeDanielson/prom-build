# Product and engineering decisions

Record durable decisions here with their reason; update current progress in `current-state.md`.

- **November 29, 2026 — Proceed with development.** Blake authorized the live platform, superseding the earlier requirement to wait for two pilot commitments. Real-event acceptance and organizer approvals remain separate.
- **Separate demo and hosted behavior.** `/` remains a synthetic demonstration. `/organizer` and `/door` use hosted authorization and persistence and fail closed when unconfigured. This prevents simulated agreements/messages from being mistaken for live features.
- **Organizer and volunteer roles differ.** Organizers use accounts and memberships; volunteers use named, event-scoped, expiring bearer passes. A pass label is not verified personal identity.
- **Confirmation precedes attendance changes.** Check-in/out mode stays explicit. Checkout is final, no re-entry or corrections yet. Duplicate scans must never toggle direction.
- **Connectivity required.** Block offline saves; uncertain responses retry the same operation UUID. No offline queue is supported. The recovery/export change adds explicit same-tab reload recovery; tab closure or cleared storage is not covered.
- **Opaque credentials.** Tickets and passes contain random credentials, stored as hashes and disclosed once. Replacement invalidates the prior ticket without resetting attendance. Ticket issuance does not prove payment or agreement eligibility.
- **Current capacity is 200.** The original 800-person pilot target needs a separate schema, performance and operational review before being offered.
- **December 2, 2026 — Event workspace plus focused scanner.** Overview, Attendees, Team, Activity and Settings separate preparation from event-night operation. Tickets/history belong with the attendee. The scanner follows scan → confirm → saved → next. Implemented in PR #6.
- **No payment processing in v1.** Ticket funds stay with the organizer's existing provider. Parent messaging follows verified contact/consent and a reliable notification outbox.
- **Public repository, synthetic test data.** Keep private sales material, student records and credentials outside source control. GitHub is the shared code history; chats provide context, while repository docs carry durable decisions.

- **December 2, 2026 — Free pilot first.** Blake wants a free first pilot, with no organizer selected yet and April as the expected season. Use April 2027 as a tentative planning target, not an event booking. The previous $500 pilot package is superseded. A later $1-per-paid-ticket fee remains under consideration; no fee collection or checkout is authorized by this proposal.
- **December 2, 2026 — Organizer-recorded clearance.** Implement a default-pending admission review tied to the attendee, separate from ticket issuance. Only organizers change it, with an audit reason. Door staff receive status only. Enforce clearance for every new check-in at the database, while allowing checkout and replay of already committed actions. This records a human organizer’s review of their external requirements, not an electronic signature or automatic decision. Hosted rollout remains pending.

- **December 2, 2026 — Settle interrupted attendance before continuing.** Persist only request identifiers before sending. Recovery serializes with writes and either confirms a committed action or records a cancellation that rejects late writes. An absent log alone is insufficient proof that a request cannot still commit. Recovery remains scoped to the original authorized operator; ticket credentials are not persisted for recovery. Hosted rollout pending.
- **Organizer closeout includes the whole roster.** Export a fresh database snapshot with no-shows, current admission status and UTC attendance/operator history; omit review notes and bearer credentials. Protect spreadsheet users from formula interpretation. The export is not an attendance correction or payment report.

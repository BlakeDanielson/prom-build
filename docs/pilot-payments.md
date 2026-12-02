# Optional ticket purchasing through Schoolstub

Approved December 2, 2026. Planning and acceptance scope only; neither Stripe nor Square is implemented. The pilot range is 20–200 attendees. This decision supersedes the external-payments-only scope, while preserving external ticket sellers as an option.

## Delivery order

1. Ask the pilot organizer who receives ticket proceeds (school, district, PTO or booster organization), who is authorized to connect the account, which provider they use, and whether a new provider is permitted.
2. Implement Stripe Connect with hosted checkout first. Select account configuration deliberately, including processing fees, dispute support and negative-balance responsibility. Connect the receiving organization's account; do not route school proceeds through Blake's personal account.
3. Keep orders, individual attendee tickets and payment status independent of the provider. Add Square through a provider adapter for groups that prefer it. Do not promise a Square launch date until its integration is implemented and tested.
4. Enable integrated sales only for an event whose chosen provider has passed acceptance. Otherwise use the organizer's existing ticket seller.

## Initial scope

- US organizations, USD, general admission, supported cards/wallets, and complimentary tickets.
- Server-owned prices, currency, organization and event IDs; no client-controlled amount or destination account.
- One buyer may purchase multiple tickets; preserve separate attendee records and inventory limits.
- Explicit order/payment states, temporary capacity reservations and expiry. Handle concurrent last-ticket purchases, abandoned checkout and delayed confirmations without overselling.
- Verified provider notifications and idempotent fulfillment. Duplicate or out-of-order notifications cannot issue duplicate tickets. A successful browser redirect alone never proves payment.
- Ticket retrieval and delivery with retry records; do not lose a paid order when email delivery fails.
- Organizer-authorized refunds with recorded results, including partial refunds and the corresponding ticket/admission consequences. Preserve attendance history; settle the policy for already-used tickets before launch.
- Reconciliation reports for sales, fees, refunds and payouts. Provider credentials and financial operations must remain server-side and organization-scoped.
- Payment, guardian permission and admission clearance remain separate. Existing tickets do not automatically become proof of payment.

## First-pilot commercial terms

Schoolstub's platform fee is waived. The organizer covers payment processing fees. Confirm refund/cancellation policy, fee treatment, statement descriptor, payout timing, customer support, dispute ownership, applicable tax treatment and school approvals before sales begin. No later platform fee is finalized by this approval.

## Acceptance before ticket sales

Demonstrate successful/failed/abandoned checkout; multiple attendees in one purchase; duplicate notifications; last-ticket contention; delayed payment confirmation; email failure and retrieval; refunds and ticket revocation; disconnected/restricted provider account; cross-organization denial; and matching sales/refund/payout totals. Record provider test-mode evidence separately from authorized live verification. Account approval and payout eligibility must be confirmed for the actual receiving organization before live sales.

The website may invite discussion of payment options and describe Stripe and Square as planned. It must not present working purchase controls or imply either integration is already available.

## References

- [Stripe Connect direct charges](https://docs.stripe.com/connect/direct-charges)
- [Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment)
- [Square application fees](https://developer.squareup.com/docs/payments-api/take-payments-and-collect-fees)

Recheck provider requirements during implementation; these links are planning references, not evidence of completed integration.

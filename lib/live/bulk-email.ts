// Planning and wording for bulk ticket email. The database makes the final decision for each
// attendee when the send is recorded; this preview explains to the organizer what will happen.

export type DeliveryStatus = 'queued' | 'sending' | 'accepted' | 'failed' | 'uncertain';
export type OverviewDelivery = {
  id: string;
  ticket_id: string;
  recipient: string;
  status: DeliveryStatus;
  expired: boolean;
  attempts: number;
  last_error: string | null;
  created_at: string;
  accepted_at: string | null;
  current: boolean;
};
export type OverviewAttendee = {
  id: string;
  name: string;
  external_id: string;
  email: string | null;
  withdrawn: boolean;
  departed: boolean;
  ticket: { id: string; recoverable: boolean } | null;
  emailed: boolean;
  delivery: OverviewDelivery | null;
};
export type DeliveryOverview = {
  used: number;
  limit: number;
  archived: boolean;
  attendees: OverviewAttendee[];
};

export type PlanSkip =
  | 'no_email'
  | 'withdrawn'
  | 'departed'
  | 'legacy_ticket'
  | 'unfinished'
  | 'already_emailed'
  | 'unconfirmed';
export type BulkPlan = {
  newTicket: OverviewAttendee[];
  existing: OverviewAttendee[];
  skipped: { attendee: OverviewAttendee; reason: PlanSkip }[];
  shared: { email: string; names: string[] }[];
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const statuses = ['queued', 'sending', 'accepted', 'failed', 'uncertain'];

export function parseOverview(value: unknown): DeliveryOverview {
  const v = value as DeliveryOverview;
  if (
    !v ||
    !Array.isArray(v.attendees) ||
    typeof v.used !== 'number' ||
    typeof v.limit !== 'number'
  )
    throw new Error('Overview unavailable');
  for (const a of v.attendees) {
    if (!a || !uuid.test(a.id) || typeof a.name !== 'string') throw new Error('Invalid attendee');
    if (a.delivery && (!uuid.test(a.delivery.id) || !statuses.includes(a.delivery.status)))
      throw new Error('Invalid delivery');
  }
  return v;
}

/** A delivery that may still be sent with its original ID: resume it rather than start another. */
export function unfinished(a: OverviewAttendee): boolean {
  const d = a.delivery;
  return (
    !!d &&
    d.current &&
    (d.status === 'queued' || d.status === 'sending' || (d.status === 'uncertain' && !d.expired))
  );
}

export function planBulkEmail(attendees: OverviewAttendee[], resend: boolean): BulkPlan {
  const plan: BulkPlan = { newTicket: [], existing: [], skipped: [], shared: [] };
  for (const a of attendees) {
    const skip = (reason: PlanSkip) => plan.skipped.push({ attendee: a, reason });
    if (a.withdrawn) skip('withdrawn');
    else if (a.departed) skip('departed');
    else if (!a.email) skip('no_email');
    else if (a.ticket && !a.ticket.recoverable) skip('legacy_ticket');
    else if (unfinished(a)) skip('unfinished');
    else if (a.ticket && a.emailed && !resend) skip('already_emailed');
    else if (
      a.ticket &&
      !resend &&
      a.delivery?.current &&
      a.delivery.status === 'uncertain' &&
      a.delivery.expired
    )
      skip('unconfirmed');
    else if (a.ticket) plan.existing.push(a);
    else plan.newTicket.push(a);
  }
  const byEmail = new Map<string, string[]>();
  for (const a of [...plan.newTicket, ...plan.existing]) {
    const key = a.email!.toLowerCase();
    byEmail.set(key, [...(byEmail.get(key) ?? []), a.name]);
  }
  plan.shared = [...byEmail.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([email, names]) => ({ email, names: names.sort((a, b) => a.localeCompare(b)) }));
  return plan;
}

export const skipLabels: Record<string, string> = {
  no_email: 'No email saved',
  withdrawn: 'Withdrawn',
  departed: 'Checked out',
  legacy_ticket: 'Older ticket: replace it on the attendee page to email it',
  unfinished: 'An earlier send is not finished: resume it above',
  already_emailed: 'Already emailed (choose “Re-send” to send again)',
  unconfirmed: 'Earlier email unconfirmed for over 23 hours (choose “Re-send” to send again)',
  ticket_changed: 'Ticket changed since the preview',
  attendee_limit: 'Emailed 3 times in the last hour',
  organization_limit: 'Organization email limit reached',
};

export const statusLabels: Record<string, string> = {
  queued: 'Waiting to send',
  sending: 'Sending',
  accepted: 'Accepted by the email service',
  failed: 'Not sent',
  uncertain: 'Unconfirmed',
};

export const errorLabels: Record<string, string> = {
  cancelled: 'discarded',
  ticket_revoked: 'ticket replaced or revoked',
  withdrawn: 'attendee withdrawn',
  departed: 'attendee checked out',
  archived: 'event archived',
  retry_window_expired: 'too old to retry safely',
  credential_mismatch: 'server ticket key changed',
  rate_limited: 'email service limit, waiting',
};

export function deliverySummary(d: OverviewDelivery | null): string {
  if (!d) return 'Not emailed';
  const base = statusLabels[d.status] ?? d.status;
  const why = d.status !== 'accepted' && d.last_error ? errorLabels[d.last_error] : '';
  return `${base}${why ? ` (${why})` : ''}${d.current ? '' : ' · for an earlier ticket'}`;
}

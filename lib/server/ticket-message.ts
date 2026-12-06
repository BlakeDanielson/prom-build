/**
 * The ticket email. It carries only ticket-card fields (attendee name, event name, date and venue)
 * and the private link. Every value is escaped in the HTML part, and the same inputs always produce
 * the same message, so a retry sends an identical payload.
 */
export type TicketMessageInput = {
  attendeeName: string;
  eventName: string;
  eventDate: string;
  venue: string;
  link: string;
  /**
   * Optional extra links shown under the ticket link, for later delivery options such as an
   * "Add to Apple Wallet" or "Add to Google Wallet" link. Each must be an https URL.
   */
  extraLinks?: { label: string; url: string }[];
};

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const oneLine = (value: string) => value.replace(/[\r\n\t]+/g, ' ').trim();

export function formatEventDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function ticketMessage(input: TicketMessageInput) {
  const name = oneLine(input.attendeeName),
    event = oneLine(input.eventName),
    venue = oneLine(input.venue),
    when = formatEventDate(input.eventDate),
    extras = (input.extraLinks ?? []).filter((l) => /^https:\/\/[^\s]+$/.test(l.url));
  const subject = `Your ticket for ${event}`;
  const text = `${name},\n\nYour private ticket for ${event} (${when} · ${venue}):\n${input.link}${extras.map((l) => `\n${oneLine(l.label)}: ${l.url}`).join('')}\n\nOpen on your phone and save the QR image before the event. Keep this link private. Admission still requires organizer clearance and an identity check. Contact your organizer if this reached the wrong person.`;
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1d2433;line-height:1.5">
<p>${escapeHtml(name)},</p>
<p>Your private ticket for <strong>${escapeHtml(event)}</strong><br>${escapeHtml(when)} · ${escapeHtml(venue)}</p>
<p><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 18px;background:#1d2433;color:#ffffff;text-decoration:none;border-radius:8px">Open your ticket</a></p>${extras.map((l) => `\n<p><a href="${escapeHtml(l.url)}">${escapeHtml(oneLine(l.label))}</a></p>`).join('')}
<p>Open on your phone and save the QR image before the event. Keep this link private. Admission still requires organizer clearance and an identity check. Contact your organizer if this reached the wrong person.</p>
</body></html>`;
  return { subject, text, html };
}

import { validTicketCredential } from './tickets';
import { appLinkOrigin } from './links';
export function ticketLink(origin: string, credential: string): string {
  if (!validTicketCredential(credential)) throw new Error('Invalid ticket');
  const url = new URL('/ticket', appLinkOrigin(origin));
  url.hash = new URLSearchParams({ code: credential }).toString();
  return url.toString();
}
export function ticketEmail(value: string): string {
  const email = value.trim();
  if (
    email.length > 254 ||
    !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)
  )
    throw new Error('Enter one valid email address.');
  return email;
}
export type DistributedTicket = {
  id: string;
  name: string;
  external_id: string;
  credential: string;
};
export function parseTicketBatch(
  value: unknown,
  ids: string[],
): { issued: DistributedTicket[]; skipped: { id: string; reason: string }[] } {
  const data = value as { issued: DistributedTicket[]; skipped: { id: string; reason: string }[] };
  if (!data || !Array.isArray(data.issued) || !Array.isArray(data.skipped))
    throw new Error('Batch unavailable');
  const seen = new Set<string>();
  for (const row of [...data.issued, ...data.skipped]) {
    if (!row || !ids.includes(row.id) || seen.has(row.id)) throw new Error('Invalid batch');
    seen.add(row.id);
  }
  for (const row of data.issued)
    if (
      typeof row.name !== 'string' ||
      typeof row.external_id !== 'string' ||
      !validTicketCredential(row.credential)
    )
      throw new Error('Invalid ticket');
  for (const row of data.skipped)
    if (!['active_ticket', 'departed', 'withdrawn'].includes(row.reason))
      throw new Error('Invalid skip');
  if (seen.size !== ids.length) throw new Error('Incomplete batch');
  return data;
}

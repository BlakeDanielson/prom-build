/** Pure policy shared by the durable worker and its fault-injection tests. No provider IO. */
export type Facts = { checked_in_at: string | null; checked_out_at: string | null };
export type NoticeKind = 'arrival' | 'departure' | 'correction' | 'late' | 'enrollment';
export function sourceValid(kind: NoticeKind, source: Facts, current: Facts): boolean {
  if (kind === 'enrollment') return true;
  const same = (a: string | null, b: string | null) =>
    a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);
  if (kind === 'arrival')
    return source.checked_in_at !== null && same(source.checked_in_at, current.checked_in_at);
  if (kind === 'departure')
    return source.checked_out_at !== null && same(source.checked_out_at, current.checked_out_at);
  return (
    same(source.checked_in_at, current.checked_in_at) &&
    same(source.checked_out_at, current.checked_out_at)
  );
}
// Twilio Messages ValidityPeriod: 1–36000 seconds. Never round a remaining lifetime up.
export function validitySeconds(deadline: number, now: number): number | null {
  const remaining = Math.floor((deadline - now) / 1000);
  return remaining < 1 ? null : Math.min(36000, remaining);
}
export type Receipt =
  'accepted' | 'queued' | 'sending' | 'sent' | 'delivered' | 'undelivered' | 'failed';
export function reduceReceipt(
  previous: Receipt | null,
  incoming: Receipt,
): { status: Receipt; conflict: boolean } {
  const terminal = (s: Receipt) => ['delivered', 'undelivered', 'failed'].includes(s);
  if (previous && terminal(previous))
    return { status: previous, conflict: terminal(incoming) && incoming !== previous };
  const rank: Record<Receipt, number> = {
    accepted: 0,
    queued: 1,
    sending: 2,
    sent: 3,
    delivered: 4,
    undelivered: 4,
    failed: 4,
  };
  return {
    status: previous && rank[previous] > rank[incoming] ? previous : incoming,
    conflict: false,
  };
}
export function retryAt(
  attempt: number,
  now: number,
  deadline: number,
  retryAfterSeconds = 0,
): number | null {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= 5) return null;
  const time = now + Math.max([5, 30, 120, 300][attempt - 1], retryAfterSeconds) * 1000;
  return validitySeconds(deadline, time) === null ? null : time;
}
const gsm = new Set(
  Array.from(
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
  ),
);
const extended = new Set(Array.from('^{}\\[~]|€\f'));
export function smsSegments(body: string): {
  encoding: 'GSM-7' | 'UCS-2';
  units: number;
  segments: number;
} {
  let units = 0;
  for (const c of body) {
    if (gsm.has(c)) units++;
    else if (extended.has(c)) units += 2;
    else
      return {
        encoding: 'UCS-2',
        units: body.length,
        segments: body.length <= 70 ? 1 : Math.ceil(body.length / 67),
      };
  }
  return { encoding: 'GSM-7', units, segments: units <= 160 ? 1 : Math.ceil(units / 153) };
}
export function noticeBody(
  kind: NoticeKind,
  name: string,
  event: string,
  facts: Facts,
  timezone: string,
): string {
  for (const value of [name, event])
    if (!value.trim() || value.length > 80 || /[\x00-\x1f\x7f]/.test(value))
      throw new Error('Review display names');
  if (kind === 'enrollment') {
    const body = `Schoolstub: You opted into arrival and departure updates for ${name} at ${event}. Messages may be delayed. Departure does not confirm pickup or arrival home. STOP to stop; HELP for support.`;
    if (smsSegments(body).segments > 4) throw new Error('Review shorter display names');
    return body;
  }
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  const time = (value: string | null) =>
    value ? formatter.format(new Date(value)) : 'not recorded';
  const intro =
    kind === 'correction'
      ? 'Schoolstub correction'
      : kind === 'late'
        ? 'Schoolstub late record'
        : 'Schoolstub';
  const fact =
    kind === 'arrival'
      ? `arrival ${time(facts.checked_in_at)}`
      : kind === 'departure'
        ? `departure ${time(facts.checked_out_at)}`
        : `arrival ${time(facts.checked_in_at)}; departure ${time(facts.checked_out_at)}`;
  const body = `${intro}: ${name} at ${event}: ${fact}.${kind !== 'arrival' ? ' This does not confirm pickup or arrival home.' : ''} STOP to stop.`;
  if (smsSegments(body).segments > 4)
    throw new Error('Review shorter display names; message exceeds four segments');
  return body;
}

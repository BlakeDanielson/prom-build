export type PendingAttendance = {
  version: 1;
  eventId: string;
  attendeeId: string;
  action: 'check_in' | 'check_out' | 'reconcile';
  requestId: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parsePendingAttendance(raw: string, eventId: string): PendingAttendance {
  const value = JSON.parse(raw);
  if (
    !value ||
    value.version !== 1 ||
    value.eventId !== eventId ||
    !uuid.test(value.eventId) ||
    !uuid.test(value.attendeeId) ||
    !uuid.test(value.requestId) ||
    !['check_in', 'check_out', 'reconcile'].includes(value.action) ||
    Object.keys(value).some(
      (key) => !['version', 'eventId', 'attendeeId', 'action', 'requestId'].includes(key),
    )
  ) {
    throw new Error('Unrecognized recovery record');
  }
  return value;
}
export async function attendanceRecoveryKey(
  eventId: string,
  token: string | null,
  organizerId?: string,
): Promise<string> {
  if (!uuid.test(eventId)) throw new Error('Event unavailable');
  if (token) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const scope = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    return `nightlight-recovery:v1:${eventId}:pass:${scope}`;
  }
  if (!organizerId || !uuid.test(organizerId)) throw new Error('Organizer unavailable');
  return `nightlight-recovery:v1:${eventId}:organizer:${organizerId}`;
}
export function readPendingAttendance(
  storage: Storage,
  key: string,
  eventId: string,
): PendingAttendance | null {
  const raw = storage.getItem(key);
  return raw === null ? null : parsePendingAttendance(raw, eventId);
}
export function persistPendingAttendance(storage: Storage, key: string, marker: PendingAttendance) {
  const clean = parsePendingAttendance(JSON.stringify(marker), marker.eventId);
  const previous = readPendingAttendance(storage, key, marker.eventId);
  if (
    previous &&
    (previous.requestId !== clean.requestId ||
      previous.attendeeId !== clean.attendeeId ||
      previous.action !== clean.action)
  ) {
    throw new Error('Resolve the previous request first');
  }
  const raw = JSON.stringify(clean);
  storage.setItem(key, raw);
  if (storage.getItem(key) !== raw) throw new Error('Recovery storage unavailable');
}
export function clearPendingAttendance(storage: Storage, key: string, requestId?: string) {
  // Tabs sharing a volunteer pass share its marker: a finished request never clears a newer one.
  const raw = requestId ? storage.getItem(key) : null;
  if (raw !== null && JSON.parse(raw)?.requestId !== requestId) return;
  storage.removeItem(key);
  if (storage.getItem(key) !== null) throw new Error('Recovery storage unavailable');
}
// A volunteer pass is kept in localStorage, so its marker is too: a discarded tab must not
// reopen the door with its unresolved save forgotten. Organizer markers stay with their tab.
export const recoveryStorage = (token: string | null) => (token ? localStorage : sessionStorage);

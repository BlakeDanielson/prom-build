export type AdmissionStatus = 'pending' | 'cleared' | 'hold';
export const admissionLabel: Record<AdmissionStatus, string> = {
  pending: 'Needs review',
  cleared: 'Cleared',
  hold: 'On hold',
};
export function admissionStatus(value: unknown): AdmissionStatus {
  return value === 'cleared' || value === 'hold' ? value : 'pending';
}
/** Latest review per attendee from the append-only review history; no review means pending. */
export function latestReviews(rows: { attendee_id: string; status: string; version: number }[]) {
  const latest = new Map<string, { status: AdmissionStatus; version: number }>();
  for (const row of rows)
    if ((latest.get(row.attendee_id)?.version ?? 0) < row.version)
      latest.set(row.attendee_id, { status: admissionStatus(row.status), version: row.version });
  return latest;
}

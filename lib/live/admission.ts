export type AdmissionStatus = 'pending' | 'cleared' | 'hold';
export const admissionLabel: Record<AdmissionStatus, string> = {
  pending: 'Needs review',
  cleared: 'Cleared',
  hold: 'On hold',
};
export function admissionStatus(value: unknown): AdmissionStatus {
  return value === 'cleared' || value === 'hold' ? value : 'pending';
}

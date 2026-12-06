export function validTicketCredential(value: string): boolean {
  return /^nightlight:v1:[a-f0-9]{64}$/.test(value);
}

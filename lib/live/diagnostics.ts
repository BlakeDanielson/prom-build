// Problem reports carry fixed vocabulary and identifiers only: never names, roster IDs,
// credentials, pass tokens, email addresses, review notes or page URLs.
export const problemAreas = [
  'door.refresh',
  'door.lookup',
  'door.save',
  'door.recover',
  'door.storage',
  'ticket.check',
  'email.send',
  'organizer.api',
  'client.unhandled',
] as const;
export type ProblemArea = (typeof problemAreas)[number];
export const problemRoles = ['volunteer', 'organizer', 'public'] as const;
export type ProblemRole = (typeof problemRoles)[number];
export type ProblemReport = {
  area: ProblemArea;
  // A database/API error code, or one of: network, timeout, invalid_response, withdrawn, error.
  code: string;
  role: ProblemRole;
  online: boolean;
  eventId?: string;
  requestId?: string;
  // Only for organizer.api: which call failed, e.g. rpc.issue_ticket or table.attendees.
  operation?: string;
  // Only for client.unhandled, and always redacted.
  detail?: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const codePattern = /^[A-Za-z0-9_]{1,24}$/;
const operationPattern = /^(rpc|table|auth)\.[a-z_]{1,48}$/;

/** Reduces any thrown value or API error to a short code. Messages are never used. */
export function problemCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && codePattern.test(code)) return code;
  // supabase-js reports a failed fetch as an error without a code.
  return 'network';
}

/** Removes anything that could identify a person or grant access, then truncates. */
export function redactDetail(value: unknown): string {
  return String(value ?? '')
    .replace(/nightlight:v1:[a-f0-9]*/gi, '[ticket]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+){0,2}/g, '[token]')
    .replace(/[A-Za-z0-9_-]{24,}/g, '[redacted]')
    .replace(/[?#][^\s'")]*/g, '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .slice(0, 160);
}

/** Strict server-side validation. Unknown fields are dropped; anything malformed is rejected. */
export function parseProblemReport(value: unknown): ProblemReport | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (!problemAreas.includes(input.area as ProblemArea)) return null;
  if (!problemRoles.includes(input.role as ProblemRole)) return null;
  if (typeof input.code !== 'string' || !codePattern.test(input.code)) return null;
  if (typeof input.online !== 'boolean') return null;
  const report: ProblemReport = {
    area: input.area as ProblemArea,
    code: input.code,
    role: input.role as ProblemRole,
    online: input.online,
  };
  for (const key of ['eventId', 'requestId'] as const) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== 'string' || !uuid.test(input[key])) return null;
    report[key] = input[key].toLowerCase();
  }
  if (input.operation !== undefined) {
    if (
      report.area !== 'organizer.api' ||
      typeof input.operation !== 'string' ||
      !operationPattern.test(input.operation)
    )
      return null;
    report.operation = input.operation;
  }
  if (input.detail !== undefined) {
    if (report.area !== 'client.unhandled' || typeof input.detail !== 'string') return null;
    report.detail = redactDetail(input.detail);
  }
  return report;
}

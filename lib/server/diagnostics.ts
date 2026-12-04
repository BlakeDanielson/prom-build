import { parseProblemReport } from '../live/diagnostics';
const empty = (status: number) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
const device = (agent: string | null) =>
  !agent
    ? 'unknown'
    : /iPhone|iPad|iPod/.test(agent)
      ? 'ios'
      : /Android/.test(agent)
        ? 'android'
        : 'other';

/** One structured line per server-side or client-reported problem, for the host's log search. */
export function logProblem(source: 'client' | 'server', fields: Record<string, unknown>) {
  console.error(
    JSON.stringify({
      type: 'schoolstub_problem',
      source,
      release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'local',
      ...fields,
    }),
  );
}

/**
 * Accepts anonymous reports because door volunteers have no account. It therefore trusts nothing:
 * same-origin only, small bodies, fixed vocabulary, and no free text except a redacted error name.
 */
export async function receiveProblemReport(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return empty(403);
  let body: string;
  try {
    body = await request.text();
  } catch {
    return empty(400);
  }
  if (body.length > 1024) return empty(413);
  let report;
  try {
    report = parseProblemReport(JSON.parse(body));
  } catch {
    return empty(400);
  }
  if (!report) return empty(400);
  logProblem('client', { ...report, device: device(request.headers.get('user-agent')) });
  return empty(204);
}

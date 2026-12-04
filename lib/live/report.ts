'use client';
import { parseProblemReport, redactDetail, type ProblemReport } from './diagnostics';

// Reporting is best effort and must never affect attendance: it does not block, throw, retry
// indefinitely or persist anything. Reports raised without a connection wait in memory only.
const REPEAT_MS = 30000;
const MAX_PER_PAGE = 40;
const MAX_WAITING = 20;
const lastSent = new Map<string, number>();
let waiting: ProblemReport[] = [];
let sent = 0;
let listening = false;

function send(report: ProblemReport) {
  if (sent >= MAX_PER_PAGE) return;
  sent++;
  void fetch('/api/diagnostics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
    keepalive: true,
    credentials: 'omit',
    cache: 'no-store',
  }).catch(() => {});
}
function flush() {
  if (!navigator.onLine) return;
  const queued = waiting;
  waiting = [];
  queued.forEach(send);
}

export function reportProblem(input: ProblemReport) {
  try {
    if (typeof window === 'undefined') return;
    // Validate locally with the server's rules so a malformed report is never sent.
    const report = parseProblemReport(input);
    if (!report) return;
    const key = `${report.area}|${report.operation ?? ''}|${report.code}`;
    const now = Date.now();
    if (now - (lastSent.get(key) ?? -REPEAT_MS) < REPEAT_MS) return;
    lastSent.set(key, now);
    if (!listening) {
      listening = true;
      window.addEventListener('online', flush);
    }
    if (navigator.onLine) send(report);
    else if (waiting.length < MAX_WAITING) waiting.push(report);
  } catch {
    // Diagnostics must never surface to the operator.
  }
}

/** Reports otherwise-invisible script failures with a redacted message. */
export function reportUnhandled(error: unknown) {
  const named = error as { name?: unknown; message?: unknown } | null;
  reportProblem({
    area: 'client.unhandled',
    code: 'error',
    role: 'public',
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    detail: redactDetail(`${String(named?.name ?? 'Error')}: ${String(named?.message ?? error)}`),
  });
}

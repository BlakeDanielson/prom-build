import { receiveProblemReport } from '@/lib/server/diagnostics';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  return receiveProblemReport(request);
}

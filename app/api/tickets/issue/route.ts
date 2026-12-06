import { handleTicketIssue, issueEnvironment } from '@/lib/server/ticket-issue';
export const runtime = 'nodejs';
export const maxDuration = 30;
export async function GET() {
  return Response.json(
    { available: !!issueEnvironment() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
export async function POST(request: Request) {
  return handleTicketIssue(request);
}

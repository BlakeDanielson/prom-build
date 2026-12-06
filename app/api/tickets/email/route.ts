import { emailAvailable, handleTicketEmail } from '@/lib/server/ticket-delivery';
export const runtime = 'nodejs';
// Bulk sends arrive in small chunks; each request stops starting new emails after 20 seconds.
export const maxDuration = 60;
export async function GET() {
  return Response.json(
    { available: emailAvailable() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
export async function POST(request: Request) {
  return handleTicketEmail(request);
}

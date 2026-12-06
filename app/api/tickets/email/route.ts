import { emailConfig, sendTicketEmail } from '@/lib/server/ticket-email';
export const runtime = 'nodejs';
export async function GET() {
  return Response.json(
    { available: !!emailConfig() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
export async function POST(request: Request) {
  return sendTicketEmail(request);
}

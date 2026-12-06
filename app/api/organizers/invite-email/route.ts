import { inviteEmailConfig, sendInviteEmail } from '@/lib/server/invite-email';
export const runtime = 'nodejs';
export async function GET() {
  return Response.json(
    { available: !!inviteEmailConfig() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
export async function POST(request: Request) {
  return sendInviteEmail(request);
}

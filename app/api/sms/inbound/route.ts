import { smsWebhook } from '@/lib/server/sms/webhook';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  return smsWebhook(request, 'inbound');
}

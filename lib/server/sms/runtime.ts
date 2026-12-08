import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';
import type { ProviderConfig } from './provider';
export const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
export const token = /^[a-f\d]{64}$/;
export function smsConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const encryption = process.env.SMS_ENCRYPTION_KEY,
    digest = process.env.SMS_DIGEST_KEY,
    origin = process.env.SMS_APP_ORIGIN;
  if (
    !url ||
    !key ||
    !secret ||
    !encryption ||
    !digest ||
    !origin ||
    !token.test(encryption) ||
    !token.test(digest)
  )
    return null;
  try {
    const u = new URL(origin);
    if (u.protocol !== 'https:' || u.origin !== origin) return null;
  } catch {
    return null;
  }
  return {
    url,
    key,
    secret,
    origin,
    encryption: Buffer.from(encryption, 'hex'),
    digest: Buffer.from(digest, 'hex'),
  };
}
export function providerConfig(): ProviderConfig | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID,
    authToken = process.env.TWILIO_AUTH_TOKEN,
    serviceSid = process.env.TWILIO_MESSAGING_SERVICE_SID,
    verifySid = process.env.TWILIO_VERIFY_SERVICE_SID,
    callbackOrigin = process.env.SMS_APP_ORIGIN;
  if (
    !accountSid ||
    !/^AC[\da-f]{32}$/i.test(accountSid) ||
    !authToken ||
    !serviceSid ||
    !/^MG[\da-f]{32}$/i.test(serviceSid) ||
    (verifySid !== undefined && verifySid !== '' && !/^VA[\da-f]{32}$/i.test(verifySid)) ||
    !callbackOrigin ||
    !smsConfig()
  )
    return null;
  return { accountSid, authToken, serviceSid, verifySid: verifySid || '', callbackOrigin };
}
export function smsAdmin(config: NonNullable<ReturnType<typeof smsConfig>>) {
  return createClient(config.url, config.secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export type Rpc = <T = any>(name: string, args?: Record<string, unknown>) => Promise<T>;
export function rpcClient(config: NonNullable<ReturnType<typeof smsConfig>>): Rpc {
  const db = smsAdmin(config);
  return async <T>(name: string, args?: Record<string, unknown>) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(error.code);
    return data as T;
  };
}
export function reply(status: number, message: string, data: Record<string, unknown> = {}) {
  return Response.json(
    { message, ...data },
    { status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } },
  );
}
export async function smallJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
    throw new Error('Invalid request');
  const text = await request.text();
  if (text.length > 4096) throw new Error('Invalid request');
  const value = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid request');
  return value;
}
export function sameOrigin(request: Request, origin: string) {
  return request.headers.get('origin') === origin && new URL(request.url).origin === origin;
}
export function safeSecret(actual: string | null, expected: string | undefined) {
  if (!actual || !expected || expected.length < 32) return false;
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

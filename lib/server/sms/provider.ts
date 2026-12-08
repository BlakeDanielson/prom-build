import twilio from 'twilio';
import { validitySeconds } from './policy';
export type ProviderConfig = {
  accountSid: string;
  authToken: string;
  serviceSid: string;
  verifySid: string;
  callbackOrigin: string;
};
export type SendOutcome =
  | { outcome: 'provider_accepted'; sid: string }
  | { outcome: 'acceptance_unknown' | 'definitive_failure' | 'expired'; sid: null }
  | { outcome: 'retry_due'; sid: null; retryAfter: number };
export interface SmsProvider {
  send(input: {
    attemptId: string;
    phone: string;
    body: string;
    deadline: number;
  }): Promise<SendOutcome>;
  status?(sid: string): Promise<{ sid: string; status: string; error: string | null } | null>;
  startVerification(phone: string): Promise<string>;
  checkVerification(sid: string, code: string): Promise<boolean>;
}
/** No SDK retries. A transport error, 5xx or malformed ACK is ambiguous, never safe to repost. */
export function twilioProvider(config: ProviderConfig, fetcher: typeof fetch = fetch): SmsProvider {
  const headers = {
    Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64')}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  async function post(url: string, params: Record<string, string>) {
    return fetcher(url, {
      method: 'POST',
      headers,
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
  }
  return {
    async send(input) {
      const validity = validitySeconds(input.deadline, Date.now());
      if (validity === null) return { outcome: 'expired', sid: null };
      try {
        const response = await post(
          `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`,
          {
            To: input.phone,
            MessagingServiceSid: config.serviceSid,
            Body: input.body,
            StatusCallback: `${config.callbackOrigin}/api/sms/status?attempt=${input.attemptId}`,
            ValidityPeriod: String(validity),
            ContentRetention: 'discard',
            AddressRetention: 'obfuscate',
          },
        );
        // Documented explicit rejections can terminate; even these are not automatically retried here.
        if (response.status === 429) {
          const wait = Number(response.headers.get('retry-after'));
          return {
            outcome: 'retry_due',
            sid: null,
            retryAfter: Number.isFinite(wait) ? Math.min(36000, Math.max(0, Math.ceil(wait))) : 0,
          };
        }
        if ([400, 401, 403, 404].includes(response.status))
          return { outcome: 'definitive_failure', sid: null };
        if (!response.ok) return { outcome: 'acceptance_unknown', sid: null };
        const result = await response.json();
        return typeof result.sid === 'string' &&
          /^SM[\da-f]{32}$/i.test(result.sid) &&
          result.account_sid === config.accountSid
          ? { outcome: 'provider_accepted', sid: result.sid }
          : { outcome: 'acceptance_unknown', sid: null };
      } catch {
        return { outcome: 'acceptance_unknown', sid: null };
      }
    },
    async status(sid) {
      if (!/^SM[\da-f]{32}$/i.test(sid)) return null;
      try {
        const response = await fetcher(
          `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages/${sid}.json`,
          { headers, signal: AbortSignal.timeout(10000), redirect: 'error' },
        );
        if (!response.ok) return null;
        const result = await response.json();
        return result.sid === sid && result.account_sid === config.accountSid
          ? {
              sid,
              status: result.status,
              error: result.error_code ? String(result.error_code) : null,
            }
          : null;
      } catch {
        return null;
      }
    },
    async startVerification(phone) {
      const response = await post(
        `https://verify.twilio.com/v2/Services/${config.verifySid}/Verifications`,
        { To: phone, Channel: 'sms', Locale: 'en' },
      );
      if (!response.ok) throw new Error('Verification unavailable');
      const result = await response.json();
      if (typeof result.sid !== 'string' || !/^VE[\da-f]{32}$/i.test(result.sid))
        throw new Error('Verification unavailable');
      return result.sid;
    },
    async checkVerification(sid, code) {
      const response = await post(
        `https://verify.twilio.com/v2/Services/${config.verifySid}/VerificationCheck`,
        { VerificationSid: sid, Code: code },
      );
      if (!response.ok) return false;
      const result = await response.json();
      return result.status === 'approved' && result.sid === sid;
    },
  };
}
export function validTwilioSignature(
  config: ProviderConfig,
  url: string,
  params: Record<string, string>,
  signature: string,
): boolean {
  return twilio.validateRequest(config.authToken, signature, url, params);
}

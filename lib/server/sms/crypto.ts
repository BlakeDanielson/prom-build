import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, createHash } from 'node:crypto';
export function normalizePhone(input: string): string {
  if (!/^[+\d().\s-]+$/.test(input)) throw new Error('Enter a US phone number');
  const digits = input.replace(/\D/g, '');
  const national = digits.length === 11 && digits[0] === '1' ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(national)) throw new Error('Enter a US phone number');
  const phone = parsePhoneNumberFromString(`+1${national}`);
  if (!phone || phone.country !== 'US' || !phone.isValid())
    throw new Error('Enter a US phone number');
  return phone.number;
}
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
export function opaqueToken(): string {
  return randomBytes(32).toString('hex');
}
export function phoneDigest(phone: string, key: Buffer): string {
  if (key.length !== 32) throw new Error('Invalid digest key');
  return createHmac('sha256', key).update(normalizePhone(phone)).digest('hex');
}
export function encryptPhone(phone: string, key: Buffer, endpointId: string): string {
  if (key.length !== 32) throw new Error('Invalid encryption key');
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(endpointId));
  const encrypted = Buffer.concat([cipher.update(normalizePhone(phone), 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    encrypted.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
  ].join('.');
}
export function decryptPhone(value: string, key: Buffer, endpointId: string): string {
  const [version, iv, encrypted, tag, extra] = value.split('.');
  if (version !== 'v1' || extra || !iv || !encrypted || !tag)
    throw new Error('Invalid encrypted endpoint');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(endpointId));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return normalizePhone(
    Buffer.concat([
      decipher.update(Buffer.from(encrypted, 'base64url')),
      decipher.final(),
    ]).toString('utf8'),
  );
}

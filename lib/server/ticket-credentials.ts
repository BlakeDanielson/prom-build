import { createHash, createHmac, randomUUID } from 'node:crypto';
import { validTicketCredential } from '../live/tickets';

/**
 * Recoverable ticket credentials (owner decision, December 6, 2026).
 *
 * credential = 'nightlight:v1:' + hex(HMAC-SHA256(secret for key version, ticket id + ':' + version))
 *
 * The format matches the older random credentials, so the scanner, mobile page and printed QR codes
 * are unchanged. The database stores only sha256 of the hex part and never sees the credential or the
 * secret. The secret is read only here, on the server; it has no default and is never logged.
 *
 * TICKET_CREDENTIAL_SECRET        current secret (at least 32 characters)
 * TICKET_CREDENTIAL_KEY_VERSION   its version, a whole number 1–32767 (1 when unset)
 * TICKET_CREDENTIAL_SECRET_V<n>   an earlier secret, kept after rotation to re-derive older tickets
 */
export type CredentialKeys = { version: number; secrets: ReadonlyMap<number, string> };

const MIN_SECRET = 32;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function credentialKeys(
  env: Record<string, string | undefined> = process.env,
): CredentialKeys | null {
  const secret = env.TICKET_CREDENTIAL_SECRET,
    rawVersion = env.TICKET_CREDENTIAL_KEY_VERSION?.trim() || '1';
  if (!secret || secret.length < MIN_SECRET || !/^[1-9][0-9]{0,4}$/.test(rawVersion)) return null;
  const version = Number(rawVersion);
  if (version > 32767) return null;
  const secrets = new Map<number, string>();
  for (const [name, value] of Object.entries(env)) {
    const match = /^TICKET_CREDENTIAL_SECRET_V([1-9][0-9]{0,4})$/.exec(name);
    if (match && value && value.length >= MIN_SECRET && Number(match[1]) <= 32767)
      secrets.set(Number(match[1]), value);
  }
  secrets.set(version, secret);
  return { version, secrets };
}

export function deriveCredential(keys: CredentialKeys, ticketId: string, version: number): string {
  if (!uuid.test(ticketId)) throw new Error('Invalid ticket id');
  const secret = keys.secrets.get(version);
  if (!secret) throw new Error('Ticket key unavailable');
  const hex = createHmac('sha256', secret)
    .update(`${ticketId.toLowerCase()}:${version}`)
    .digest('hex');
  return `nightlight:v1:${hex}`;
}

/** sha256 of the credential's hex part, as hex: exactly what tickets.token_hash stores. */
export function credentialHash(credential: string): string {
  if (!validTicketCredential(credential)) throw new Error('Invalid ticket');
  return createHash('sha256')
    .update(credential.slice('nightlight:v1:'.length), 'utf8')
    .digest('hex');
}

/** The id, hash and version the database needs to save a new recoverable ticket. */
export function ticketMaterial(keys: CredentialKeys, ticketId: string = randomUUID()) {
  const credential = deriveCredential(keys, ticketId, keys.version);
  return { ticketId, keyVersion: keys.version, hash: credentialHash(credential), credential };
}

/** Re-derives a saved ticket's credential, refusing to return one that the database would reject. */
export function recoverCredential(
  keys: CredentialKeys,
  ticketId: string,
  version: number,
  storedHash: string,
): string {
  const credential = deriveCredential(keys, ticketId, version);
  if (credentialHash(credential) !== storedHash.toLowerCase())
    throw new Error('Ticket key does not match');
  return credential;
}

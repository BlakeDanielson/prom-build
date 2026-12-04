export const APP_ORIGIN = 'https://app.schoolstub.com';
export const reserved = new Set([
  'app',
  'www',
  'api',
  'admin',
  'auth',
  'mail',
  'support',
  'billing',
  'status',
]);
export function normalizeHost(raw: string | null): string | null {
  if (!raw || raw.length > 260 || /[\s/@\\,#?]/.test(raw)) return null;
  const match = raw.toLowerCase().match(/^([a-z0-9.-]+)(?::([0-9]{1,5}))?$/);
  if (!match || (match[2] && Number(match[2]) > 65535)) return null;
  const host = match[1];
  if (host.split('.').some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    return null;
  return host;
}
export function isAppHost(host: string): boolean {
  const allowed = [
    'app.schoolstub.com',
    'prom-build.vercel.app',
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ...(process.env.APP_LEGACY_HOSTS ?? '').split(','),
  ];
  if (!process.env.VERCEL) allowed.push('localhost', '127.0.0.1');
  return allowed.filter(Boolean).includes(host);
}
export function isPublicHost(host: string): boolean {
  if (
    host === 'nightlighttickets.com' ||
    host === 'schoolstub.com' ||
    host.endsWith('.vercel.app') ||
    host === 'localhost' ||
    host.endsWith('.localhost')
  )
    return false;
  if (host.endsWith('.schoolstub.com')) {
    const label = host.slice(0, -15);
    return !label.includes('.') && !reserved.has(label);
  }
  return host.includes('.'); // Custom hosts still require an active verified database mapping.
}
export function publicSlug(path: string): string | null {
  if (path === '/') return '';
  const match = path.match(/^\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
  return match &&
    match[1].length <= 80 &&
    !['organizer', 'door', 'ticket', 'api', 'sites', 'staff'].includes(match[1])
    ? match[1]
    : null;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function staffContext(
  params: URLSearchParams,
): { site: string; event: string | null } | null | 'invalid' {
  if (!params.has('site'))
    return params.has('event') || params.has('returnTo') || params.has('next') ? 'invalid' : null;
  const site = params.get('site')!,
    event = params.get('event');
  if (
    params.getAll('site').length !== 1 ||
    params.getAll('event').length > 1 ||
    !uuid.test(site) ||
    (event !== null && !uuid.test(event)) ||
    params.has('returnTo') ||
    params.has('next')
  )
    return 'invalid';
  return { site, event };
}
export function staffLink(site: string, event?: string): string {
  if (!uuid.test(site) || (event && !uuid.test(event))) throw new Error('Invalid staff context');
  const params = new URLSearchParams({ site });
  if (event) params.set('event', event);
  return `${APP_ORIGIN}/organizer?${params}#`;
}

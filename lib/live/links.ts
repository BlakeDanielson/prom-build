// Keep legacy hosts operational, but issue new production links on the app host.
// Local development and preview deployments retain their own origin.
export function appLinkOrigin(origin: string): string {
  const url = new URL(origin);
  return ['prom-build.vercel.app', 'nightlighttickets.com', 'app.schoolstub.com'].includes(
    url.hostname,
  )
    ? 'https://app.schoolstub.com'
    : url.origin;
}

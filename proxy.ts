import { NextRequest, NextResponse } from 'next/server';
import { isAppHost, isPublicHost, normalizeHost, publicSlug } from './lib/public/routing';
export function proxy(request: NextRequest) {
  const host = normalizeHost(request.headers.get('host')),
    path = request.nextUrl.pathname;
  const deny = () =>
    new NextResponse('This page is unavailable.', {
      status: 404,
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex',
        'Referrer-Policy': 'no-referrer',
      },
    });
  if (!host || path === '/sites' || path.startsWith('/sites/')) return deny();
  const headers = new Headers(request.headers);
  headers.delete('x-schoolstub-host');
  if (isAppHost(host)) return NextResponse.next({ request: { headers } });
  if (!isPublicHost(host) || !['GET', 'HEAD'].includes(request.method) || publicSlug(path) === null)
    return deny();
  headers.set('x-schoolstub-host', host);
  // Public rendering receives neither private cookies nor bearer Authorization headers.
  headers.delete('cookie');
  headers.delete('authorization');
  const url = new URL(request.url);
  url.pathname = '/sites' + (path === '/' ? '' : path);
  url.search = '';
  const response = NextResponse.rewrite(url, { request: { headers } });
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'] };

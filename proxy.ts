import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  // The API returns data and people's files, never a page of ours, so nothing in an answer may run.
  if (request.nextUrl.pathname.startsWith('/api/')) {
    const response = NextResponse.next();
    response.headers.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
    return response;
  }
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const development = process.env.NODE_ENV === 'development';
  // Meta's own sign-in script runs on these two pages, which show no customer data.
  const meta = ['/connect/whatsapp', '/connect/messenger'].includes(request.nextUrl.pathname);
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' ${development ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    ...(meta ? ["connect-src 'self' https://*.facebook.com", 'frame-src https://*.facebook.com'] : []),
    // Under strict-dynamic the script rule no longer covers a file of ours, so the service worker is named here.
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = { matcher: '/((?!_next/static|_next/image).*)' };

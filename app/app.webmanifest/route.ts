import type { MetadataRoute } from 'next';
import { ar, en } from '../language';
import { brandHere } from '../title';

export const dynamic = 'force-dynamic';

/** A browser asks for this without cookies, so the page that names it says which language it wants. */
export async function GET(request: Request) {
  const locale = new URL(request.url).searchParams.get('lang') === 'ar' ? 'ar' : 'en';
  const t = locale === 'ar' ? ar : en;
  const name = (await brandHere())?.name ?? t.brand;
  const icon = (size: number, purpose: 'any' | 'maskable' = 'any') => ({
    src: `/icons/${purpose === 'any' ? 'app' : purpose}-${size}.png`,
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose,
  });
  const manifest: MetadataRoute.Manifest = {
    id: '/',
    name,
    short_name: name,
    description: t.loginText,
    lang: locale,
    dir: locale === 'ar' ? 'rtl' : 'ltr',
    start_url: '/today',
    scope: '/',
    display: 'standalone',
    background_color: '#edf2ec',
    theme_color: '#0b2a24',
    icons: [icon(192), icon(512), icon(192, 'maskable'), icon(512, 'maskable')],
  };
  return Response.json(manifest, {
    headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' },
  });
}

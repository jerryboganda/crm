import type { MetadataRoute } from 'next';
import { placeOf } from '../../src/places';
import { platformLook } from '../../src/platform-look';
import { ar, en } from '../language';

export const dynamic = 'force-dynamic';

/** A browser asks for this without cookies, so the page that names it says which language it wants. */
export async function GET(request: Request) {
  const locale = new URL(request.url).searchParams.get('lang') === 'ar' ? 'ar' : 'en';
  const t = locale === 'ar' ? ar : en;
  const here = (await placeOf(request.headers).catch(() => undefined))?.brand;
  const look = await platformLook();
  const name = here?.name ?? look.names[locale];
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
    background_color: '#f6f3ec',
    theme_color: '#1c1438',
    icons:
      look.icon && !here
        ? (['any', 'maskable'] as const).map((purpose) => ({
            src: `/api/look/${look.icon}`,
            sizes: '512x512',
            type: 'image/png',
            purpose,
          }))
        : [icon(192), icon(512), icon(192, 'maskable'), icon(512, 'maskable')],
  };
  return Response.json(manifest, {
    headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' },
  });
}

import type { MetadataRoute } from 'next';

/** Only the front page is for search engines. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/$', disallow: '/' } };
}

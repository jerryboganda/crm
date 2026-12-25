import type { MetadataRoute } from 'next';

/** Search engines may read the front page and what the service says about data. Meta checks that it can read them too. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: ['/$', '/privacy$', '/terms$', '/data-deletion$'], disallow: '/' },
  };
}

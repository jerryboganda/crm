import type { NextConfig } from 'next';

const headers = [
  { key: 'x-content-type-options', value: 'nosniff' },
  { key: 'x-frame-options', value: 'DENY' },
  { key: 'referrer-policy', value: 'same-origin' },
  { key: 'permissions-policy', value: 'camera=(), geolocation=(), microphone=(self), payment=()' },
  { key: 'cross-origin-opener-policy', value: 'same-origin' },
];
if (process.env.NODE_ENV === 'production')
  headers.push({ key: 'strict-transport-security', value: 'max-age=31536000; includeSubDomains' });

export default {
  distDir: process.env.CRM_DIST_DIR ?? (process.env.STARTUP_DB === 'memory://' ? '.next-fixture' : '.next'),
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'nodemailer'],
  devIndicators: false,
  // Without this a request over 10 MB would be cut short before the upload route sees it.
  experimental: { proxyClientMaxBodySize: '17mb' },
  poweredByHeader: false,
  // Only the image build sets this. `npm run types` and the build in the test run still check them.
  typescript: { ignoreBuildErrors: process.env.CRM_TYPES_CHECKED === '1' },
  headers: async () => [
    { source: '/:path*', headers },
    {
      // Meta's window reports back to these pages, and Meta checks which site opened it.
      source: '/connect/:kind(whatsapp|messenger)',
      headers: [
        { key: 'cross-origin-opener-policy', value: 'same-origin-allow-popups' },
        { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' },
      ],
    },
  ],
} satisfies NextConfig;

import type { NextConfig } from 'next';

export default {
  distDir: process.env.CRM_DIST_DIR ?? (process.env.STARTUP_DB === 'memory://' ? '.next-fixture' : '.next'),
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  devIndicators: false,
} satisfies NextConfig;

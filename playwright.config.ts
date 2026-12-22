import { defineConfig } from '@playwright/test';

const postgres = !!process.env.CRM_TEST_DATABASE_URL;
const mail = process.env.CRM_TEST_AUTH_MAIL_DIR;
// Separate ports and build folders let the three suites run at the same time.
const [port, distDir] = mail
  ? [3102, '.next-fixture-auth']
  : postgres
    ? [3103, '.next-fixture-postgres']
    : [3101, '.next-fixture'];
const origin = `http://127.0.0.1:${port}`;
process.env.CRM_TEST_ORIGIN = origin;

export default defineConfig({
  testDir: 'tests',
  testMatch: mail ? '**/auth-verified.spec.ts' : undefined,
  testIgnore: mail
    ? []
    : ['**/auth-verified.spec.ts', postgres ? '**/storage.spec.ts' : '**/postgres.spec.ts'],
  workers: 1,
  use: { baseURL: origin },
  // In-process specs open their own database, so they can run beside a server suite.
  webServer:
    process.env.CRM_TEST_SERVER === 'none'
      ? undefined
      : {
          command: `npx next dev --hostname 127.0.0.1 --port ${port}`,
          url: `${origin}/api/health`,
          timeout: 90_000,
          env: {
            APP_ORIGIN: origin,
            CRM_DIST_DIR: distDir,
            STARTUP_DB: 'memory://',
            AUTH_SECRET: 'local-test-only-fixed-random-looking-31ef8a8b',
            CRM_DATABASE_URL: process.env.CRM_TEST_DATABASE_URL ?? '',
            CRM_AUTH_DATABASE_URL: process.env.CRM_TEST_AUTH_DATABASE_URL ?? '',
            CRM_LOCAL_AUTH_MAIL_DIR: mail ?? '',
          },
        },
});

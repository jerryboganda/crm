import { defineConfig } from '@playwright/test';

const postgres = !!process.env.CRM_TEST_DATABASE_URL;
const mail = process.env.CRM_TEST_AUTH_MAIL_DIR;
const port = mail ? 3102 : 3101;
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'tests',
  testMatch: mail ? '**/auth-verified.spec.ts' : undefined,
  testIgnore: mail
    ? []
    : ['**/auth-verified.spec.ts', postgres ? '**/storage.spec.ts' : '**/postgres.spec.ts'],
  workers: 1,
  use: { baseURL: origin },
  webServer: {
    command: `npx next dev --hostname 127.0.0.1 --port ${port}`,
    url: `${origin}/api/health`,
    timeout: 90_000,
    env: {
      APP_ORIGIN: origin,
      STARTUP_DB: 'memory://',
      AUTH_SECRET: 'local-test-only-fixed-random-looking-31ef8a8b',
      CRM_DATABASE_URL: process.env.CRM_TEST_DATABASE_URL ?? '',
      CRM_AUTH_DATABASE_URL: process.env.CRM_TEST_AUTH_DATABASE_URL ?? '',
      CRM_LOCAL_AUTH_MAIL_DIR: mail ?? '',
    },
  },
});

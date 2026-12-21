import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:3101' },
  webServer: {
    command: 'npx next dev --hostname 127.0.0.1 --port 3101',
    url: 'http://127.0.0.1:3101/api/health',
    timeout: 90_000,
    env: {
      APP_ORIGIN: 'http://127.0.0.1:3101',
      STARTUP_DB: 'memory://',
      AUTH_SECRET: 'local-test-only-fixed-random-looking-31ef8a8b',
    },
  },
});

import { createECDH, createHash } from 'node:crypto';
import { defineConfig } from '@playwright/test';

const postgres = !!process.env.CRM_TEST_DATABASE_URL;
const mail = process.env.CRM_TEST_AUTH_MAIL_DIR;
const production = process.env.CRM_TEST_PRODUCTION === '1';
const deployed = !!process.env.CRM_DEPLOYED_URL;
// A plan on offer puts every new business on a trial, so these run on their own once the rest is done.
const billing = process.env.CRM_TEST_BILLING === '1';
const paid = ['**/platform.spec.ts', '**/billing-screens.spec.ts'];
// Separate ports and build folders let the three suites run at the same time. The shift does it for a second checkout.
const shift = Number(process.env.CRM_TEST_PORT_SHIFT ?? 0);
const at = (number: number) => number + shift;
/** Each shift builds in folders of its own, so parts of one suite can run side by side in one checkout. */
const folder = (name: string) => (shift ? `${name}-${shift}` : name);
const [suitePort, distDir] = production
  ? [3104, '.next-production']
  : mail
    ? [3102, '.next-fixture-auth']
    : postgres
      ? [3103, '.next-fixture-postgres']
      : [3101, '.next-fixture'];
const port = at(suitePort);
const origin = `http://127.0.0.1:${port}`;
process.env.CRM_TEST_ORIGIN = origin;

export const stripePort = at(3109);
export const mailPort = at(3105);
/** The stand-in OpenCode Console and inference gateway that the linked-account screens point at. */
export const openCodePort = at(3111);
/** The stand-in for the `ai-cli` helper container that the linked-account screens point at. */
export const aiCliPort = at(3112);
export const aiCliToken = 'local-ai-cli-token';

const local = {
  STARTUP_DB: 'memory://',
  AUTH_SECRET: 'local-test-only-fixed-random-looking-31ef8a8b',
};
/** Made from a constant, because this file runs again in every worker and all of them need the same pair. */
const phoneKeys = createECDH('prime256v1');
phoneKeys.setPrivateKey(createHash('sha256').update(local.AUTH_SECRET).digest());
/** A second app that has a message server, so screens can be tested both with and without one. */
export const live = {
  origin: `http://127.0.0.1:${at(3106)}`,
  chatwootPort: at(3107),
  metaPort: at(3108),
  platformToken: 'live-screens-platform-token',
};
const liveServer = {
  command: `npx next dev --hostname 127.0.0.1 --port ${at(3106)}`,
  url: `${live.origin}/api/health`,
  timeout: 90_000,
  env: {
    ...local,
    APP_ORIGIN: live.origin,
    CRM_DIST_DIR: folder('.next-fixture-live'),
    CRM_DATABASE_URL: '',
    CRM_AUTH_DATABASE_URL: '',
    CRM_CHATWOOT_URL: `http://127.0.0.1:${live.chatwootPort}`,
    CRM_CHATWOOT_PLATFORM_TOKEN: live.platformToken,
    CRM_TELEGRAM_API: `http://127.0.0.1:${live.chatwootPort}`,
    CRM_WORKER: 'inline',
    CRM_META_APP_ID: '1234567890',
    CRM_META_CONFIG_ID: '9876543210',
    CRM_META_PAGES_CONFIG_ID: '5556667778',
    CRM_META_APP_SECRET: 'local-only-app-secret',
    CRM_META_GRAPH_URL: `http://127.0.0.1:${live.metaPort}`,
  },
};

/** A third app that sends no mail, where people join by links handed to them. */
export const byLink = { origin: `http://127.0.0.1:${at(3110)}` };
const linkServer = {
  command: `npx next dev --hostname 127.0.0.1 --port ${at(3110)}`,
  url: `${byLink.origin}/api/health`,
  timeout: 90_000,
  env: {
    ...local,
    APP_ORIGIN: byLink.origin,
    CRM_DIST_DIR: '.next-fixture-links',
    CRM_LOCAL_AUTH: 'links',
    CRM_DATABASE_URL: process.env.CRM_TEST_DATABASE_URL ?? '',
    CRM_AUTH_DATABASE_URL: process.env.CRM_TEST_AUTH_DATABASE_URL ?? '',
  },
};

/** These specs share the live app and the one port its stand-in message server has, so they take turns. */
const withLive = '**/live-*.spec.ts';
const usesLive = !(production || mail || deployed || billing || postgres);
const ignored =
  production || mail || deployed
    ? []
    : [
        '**/deployed.spec.ts',
        '**/production.spec.ts',
        '**/auth-verified.spec.ts',
        '**/links.spec.ts',
        ...(postgres ? ['**/storage.spec.ts', '**/upgrade.spec.ts', withLive] : ['**/postgres.spec.ts']),
        ...(postgres && !billing ? paid : []),
      ];

export default defineConfig({
  testDir: 'tests',
  // The computers at GitHub are slower, and each page is built there when it is first opened.
  timeout: process.env.CI ? 60_000 : 30_000,
  // Work done by the worker shows after a few seconds. Screens without a stream ask every 15, so this stays below that.
  expect: { timeout: 10_000 },
  testMatch: deployed
    ? '**/deployed.spec.ts'
    : production
      ? '**/production.spec.ts'
      : mail
        ? ['**/auth-verified.spec.ts', '**/links.spec.ts']
        : billing
          ? paid
          : undefined,
  testIgnore: ignored,
  projects: usesLive
    ? [
        { name: 'main', testIgnore: [...ignored, withLive] },
        { name: 'live', testMatch: withLive, workers: 1 },
      ]
    : undefined,
  // Each spec file makes its own people and workspaces, so files can share a server.
  workers: production || mail || billing ? 1 : process.env.CI ? 2 : 4,
  // A service worker would answer page loads that a spec wants to answer itself. The phone app's own spec allows it.
  use: { baseURL: origin, serviceWorkers: 'block' },
  // In-process specs open their own database, so they can run beside a server suite.
  webServer:
    deployed || process.env.CRM_TEST_SERVER === 'none'
      ? undefined
      : [
          {
            command: `npx next ${production ? 'start' : 'dev'} --hostname 127.0.0.1 --port ${port}`,
            url: `${origin}/api/health`,
            timeout: 90_000,
            env: production
              ? {
                  APP_ORIGIN: 'https://crm.example.test',
                  // There is one build, made by scripts/test-production.mjs.
                  CRM_DIST_DIR: distDir,
                  CRM_SIGNUP: 'open',
                  AUTH_SECRET: 'local-test-only-fixed-random-looking-31ef8a8b',
                  CRM_CREDENTIAL_KEYS: `1:${Buffer.alloc(32, 7).toString('base64')}`,
                  CRM_DATABASE_URL: process.env.CRM_TEST_DATABASE_URL ?? '',
                  CRM_AUTH_DATABASE_URL: process.env.CRM_TEST_AUTH_DATABASE_URL ?? '',
                  CRM_SMTP_URL: `smtp://127.0.0.1:${mailPort}`,
                  CRM_MAIL_FROM: 'Sales workspace <no-reply@example.test>',
                  CRM_S3_ENDPOINT: 'http://127.0.0.1:9000',
                  CRM_S3_BUCKET: 'crm-files',
                  CRM_S3_ACCESS_KEY: 'unused',
                  CRM_S3_SECRET_KEY: 'unused',
                  CRM_TRUSTED_PROXIES: '172.18.0.0/16',
                }
              : {
                  APP_ORIGIN: origin,
                  CRM_DIST_DIR: folder(distDir),
                  ...local,
                  CRM_DATABASE_URL: process.env.CRM_TEST_DATABASE_URL ?? '',
                  CRM_AUTH_DATABASE_URL: process.env.CRM_TEST_AUTH_DATABASE_URL ?? '',
                  CRM_LOCAL_AUTH_MAIL_DIR: mail ?? '',
                  // On PostgreSQL the specs run queued work themselves, because they share one queue.
                  CRM_WORKER: postgres && !mail ? '' : 'jobs',
                  ...(billing && {
                    CRM_STRIPE_SECRET_KEY: 'sk_test_local_only',
                    CRM_STRIPE_WEBHOOK_SECRET: 'whsec_local_only',
                    CRM_STRIPE_API: `http://127.0.0.1:${stripePort}`,
                  }),
                  CRM_VAPID_PUBLIC_KEY: phoneKeys.getPublicKey('base64url'),
                  CRM_VAPID_PRIVATE_KEY: phoneKeys.getPrivateKey('base64url'),
                  CRM_CLIENT_DOMAIN: 'clients.localhost',
                  CRM_DOMAIN_TARGET: 'clients.localhost',
                  CRM_DNS_SERVERS: `127.0.0.1:${port + 1000}`,
                  CRM_OPENCODE_URL: `http://127.0.0.1:${openCodePort}`,
                  CRM_AI_CLI_URL: `http://127.0.0.1:${aiCliPort}`,
                  CRM_AI_CLI_TOKEN: aiCliToken,
                },
          },
          ...(production || mail || postgres ? [] : [liveServer]),
          // Only the operator script can make the first link, and it needs a database server.
          ...(mail && postgres ? [linkServer] : []),
        ],
});

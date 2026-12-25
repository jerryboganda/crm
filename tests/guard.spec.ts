import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { person } from './people';
import { productionProblems, proxyList, signupOpen } from '../src/config';
import { scoped } from '../src/db';
import { listInbox } from '../src/inbox';
import { clientAddress, limit, take } from '../src/limits';
import { poolSizes } from '../src/postgres';
import { overview } from '../src/reports/overview';
import { actExports } from '../src/exports';
import { actWorkspace, readWorkspace } from '../src/workspace';

const salesFile = {
  action: 'request' as const,
  kind: 'sales' as const,
  filters: { grain: 'day' as const },
  fullContacts: false,
};
type Person = Awaited<ReturnType<typeof person>>;
const create = async (owner: Person, name: string) =>
  (
    (await actWorkspace(owner, '', {
      action: 'create',
      name,
      locale: 'en',
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'education',
    })) as { id: string }
  ).id;
const log = (workspace: string, action: string) =>
  scoped(
    '',
    workspace,
    async (tx) =>
      (
        await tx.query<{ actor: string; subject: string }>(
          'select actor,subject from tenant_audit where action=$1 order by occurred_at,id',
          [action],
        )
      ).rows,
  );

test('1.09 · refused reads, exports and changes are recorded in the workspace they targeted', async () => {
  const [owner, outsider, agent] = await Promise.all(['Owner', 'Outsider', 'Agent'].map(person));
  const target = await create(owner, 'Audited business');
  const own = await create(outsider, 'Other business');
  await scoped(owner.id, target, (tx) =>
    tx.query("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'agent','Agent')", [
      target,
      agent.id,
    ]),
  );
  const conversation = (await listInbox(owner.id, target, {})).rows[0].conversation;
  const denied = { status: 403 };

  await expect(readWorkspace(outsider.id, target)).rejects.toMatchObject(denied);
  await expect(actExports(outsider.id, target, salesFile)).rejects.toMatchObject(denied);
  await expect(actExports(agent.id, target, salesFile)).rejects.toMatchObject(denied);
  await expect(overview(agent.id, target, { grain: 'day' })).rejects.toMatchObject(denied);
  await expect(
    actWorkspace(agent, target, { action: 'invite', email: 'x@example.test', role: 'agent' }),
  ).rejects.toMatchObject(denied);
  await expect(
    actWorkspace(agent, target, { action: 'assign', conversation, member: agent.id }),
  ).rejects.toMatchObject(denied);
  await expect(
    actWorkspace(agent, target, {
      action: 'reply',
      conversation,
      text: 'Hidden conversation',
      lastMessage: null,
      request: crypto.randomUUID(),
    }),
  ).rejects.toMatchObject({ status: 404 });

  const rows = await log(target, 'access.denied');
  expect(rows.filter(({ actor }) => actor === outsider.id).map(({ subject }) => subject)).toEqual([
    'read',
    'export.request',
  ]);
  expect(rows.filter(({ actor }) => actor === agent.id).map(({ subject }) => subject)).toEqual([
    'export.request',
    'report.view',
    'invite',
    'assign',
    `reply:${conversation}`,
  ]);
  expect(await log(own, 'access.denied')).toEqual([]);

  await overview(owner.id, target, { grain: 'day' });
  expect(await log(target, 'report.viewed')).toHaveLength(1);
});

test('1.09 · one refused account cannot flood another business audit log', async () => {
  const [owner, outsider] = await Promise.all(['Flood owner', 'Flood outsider'].map(person));
  const target = await create(owner, 'Quiet business');
  for (let batch = 0; batch < 11; batch++)
    await Promise.all(
      Array.from({ length: 10 }, () => readWorkspace(outsider.id, target).catch(() => undefined)),
    );
  const { length } = await log(target, 'access.denied');
  expect(length).toBeGreaterThanOrEqual(100);
  expect(length).toBeLessThanOrEqual(110);
  await expect(readWorkspace(outsider.id, crypto.randomUUID())).rejects.toMatchObject({ status: 403 });
});

test('1.09 · limits count concurrent requests, reset, and stay separate for each person', async () => {
  const key = `test:${crypto.randomUUID()}`;
  const results = await Promise.all(Array.from({ length: 8 }, () => take(key, 5, 1)));
  expect(results.filter(({ allowed }) => allowed)).toHaveLength(5);
  expect((await take(`${key}:other`, 5, 1)).allowed).toBe(true);
  await expect.poll(async () => (await take(key, 5, 1)).allowed, { timeout: 5000 }).toBe(true);
  const user = crypto.randomUUID();
  for (let count = 0; count < 10; count++) await limit('export', user);
  await expect(limit('export', user)).rejects.toMatchObject({ status: 429, code: 'tooMany' });
  await limit('export', crypto.randomUUID());
});

test('1.09 · the caller address comes from the nearest untrusted hop', () => {
  const from = (chain: string, trusted = '') =>
    clientAddress(new Headers({ 'x-forwarded-for': chain }), proxyList(trusted));
  expect(from('203.0.113.9')).toBe('203.0.113.9');
  expect(from('1.1.1.1, 203.0.113.9')).toBe('203.0.113.9');
  expect(from('1.1.1.1, 203.0.113.9, 172.18.0.2', '172.18.0.0/16')).toBe('203.0.113.9');
  expect(from('203.0.113.9, 2400:cb00::1, 172.18.0.2', '172.18.0.0/16,2400:cb00::/32')).toBe('203.0.113.9');
  expect(from('203.0.113.9, junk')).toBe('unknown');
  expect(clientAddress(new Headers())).toBe('unknown');
  for (const bad of ['0.0.0.0/0', 'example.com', '10.0.0.0/33', '10.0.0.0/8/1'])
    expect(() => proxyList(bad)).toThrow();
});

test('PH-H3 · one process has enough database connections for fifty people, and the server can change how many', () => {
  expect(poolSizes({})).toEqual({ data: 20, identity: 10 });
  expect(poolSizes({ CRM_DATABASE_POOL: '40', CRM_AUTH_DATABASE_POOL: '15' })).toEqual({
    data: 40,
    identity: 15,
  });
  expect(() => poolSizes({ CRM_DATABASE_POOL: '0' })).toThrow('CRM_DATABASE_POOL');
});

test('S1.05 · production refuses to start with missing, shared or development settings', () => {
  const previous = process.env.NODE_ENV;
  const env = {
    APP_ORIGIN: 'https://crm.example.test',
    AUTH_SECRET: 'a'.repeat(32),
    CRM_DATABASE_URL: 'postgresql://crm_runtime:one@database:5432/crm',
    CRM_AUTH_DATABASE_URL: 'postgresql://crm_identity:two@database:5432/crm',
    CRM_CREDENTIAL_KEYS: `1:${randomBytes(32).toString('base64')}`,
    CRM_SMTP_URL: 'smtps://user:secret-value@mail.example.test',
    CRM_MAIL_FROM: 'Conversation Sales <no-reply@example.test>',
    CRM_S3_ENDPOINT: 'http://files:9000',
    CRM_S3_BUCKET: 'crm-files',
    CRM_S3_ACCESS_KEY: 'key',
    CRM_S3_SECRET_KEY: 'secret-value',
    CRM_TRUSTED_PROXIES: '172.18.0.0/16',
  };
  Object.assign(process.env, { NODE_ENV: 'production' });
  try {
    expect(productionProblems(env)).toEqual([]);
    expect(signupOpen()).toBe(false);
    for (const [name, value] of [
      ['APP_ORIGIN', 'http://crm.example.test'],
      ['APP_ORIGIN', 'https://crm.example.test/app'],
      ['AUTH_SECRET', 'short'],
      ['CRM_AUTH_DATABASE_URL', env.CRM_DATABASE_URL],
      ['CRM_CREDENTIAL_KEYS', '1:c2hvcnQ='],
      ['CRM_SMTP_URL', 'https://mail.example.test'],
      ['CRM_MAIL_FROM', 'a@example.test\r\nBcc: b@example.test'],
      ['CRM_S3_ENDPOINT', 'http://files.example.test:9000'],
      ['CRM_TRUSTED_PROXIES', undefined],
      ['CRM_DATABASE_POOL', 'many'],
      ['CRM_DATABASE_POOL', '1'],
      ['CRM_AUTH_DATABASE_POOL', '2.5'],
    ] as const)
      expect(productionProblems({ ...env, [name]: value }), `${name}=${value}`).toEqual([name]);
    expect(productionProblems({ ...env, CRM_LOCAL_AUTH_MAIL_DIR: '.data/mail' })).toEqual([
      'CRM_LOCAL_AUTH_MAIL_DIR (remove)',
    ]);
    // Without a mail account people join by link, and registration cannot be open.
    const quiet = { ...env, CRM_SMTP_URL: '', CRM_MAIL_FROM: undefined };
    expect(productionProblems(quiet)).toEqual([]);
    expect(productionProblems({ ...quiet, CRM_SIGNUP: 'open' })).toEqual(['CRM_SIGNUP (needs CRM_SMTP_URL)']);
    expect(productionProblems({ ...env, CRM_MAIL_FROM: '' })).toEqual(['CRM_MAIL_FROM']);
    expect(productionProblems({ ...env, CRM_LOCAL_AUTH: 'links' })).toEqual(['CRM_LOCAL_AUTH (remove)']);
    const meta = 'CRM_META_APP_ID, CRM_META_CONFIG_ID and CRM_META_APP_SECRET';
    const signIn = { CRM_META_APP_ID: '1234567890', CRM_META_CONFIG_ID: '9876543210' };
    expect(productionProblems({ ...env, ...signIn })).toEqual([meta]);
    expect(productionProblems({ ...env, ...signIn, CRM_META_APP_SECRET: 'secret-value' })).toEqual([]);
    expect(productionProblems({}).join()).not.toContain('secret-value');
  } finally {
    Object.assign(process.env, { NODE_ENV: previous });
    if (previous === undefined) delete (process.env as Record<string, string>).NODE_ENV;
  }
});

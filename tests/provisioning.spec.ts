import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { fakeChatwoot, type Fault } from './fake-chatwoot';
import { asOwner, person, takesTurns } from './people';
import { productionProblems } from '../src/config';
import { scoped } from '../src/db';
import { credentialsFor, integrations } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { provisionChatwoot } from '../src/provisioning';
import { actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);

const platformToken = 'platform-token-that-no-client-may-see';
let chatwoot: Awaited<ReturnType<typeof fakeChatwoot>>;
type Person = Awaited<ReturnType<typeof person>>;

test.beforeAll(async () => {
  chatwoot = await fakeChatwoot(platformToken);
  process.env.CRM_CHATWOOT_URL = chatwoot.url;
  process.env.CRM_CHATWOOT_PLATFORM_TOKEN = platformToken;
});
test.afterAll(async () => {
  delete process.env.CRM_CHATWOOT_URL;
  delete process.env.CRM_CHATWOOT_PLATFORM_TOKEN;
  await chatwoot.close();
});

const create = async (owner: Person, name: string) =>
  (
    (await actWorkspace(owner, '', {
      action: 'create',
      name,
      locale: 'ar',
      currency: 'EGP',
      timeZone: 'Africa/Cairo',
      template: 'retail',
    })) as { id: string }
  ).id;
const team = (owner: Person, workspace: string, name: string) =>
  actWorkspace(owner, workspace, { action: 'team', name, members: [owner.id] }) as Promise<{ id: string }>;
const work = () => runJobs({ 'chatwoot.provision': provisionChatwoot }, 64);
const retry = (workspace: string) =>
  scoped('', workspace, (tx) => tx.query('update jobs set run_at=now() where failed_at is null'));
const lastError = (workspace: string) =>
  scoped('', workspace, async (tx) => (await tx.query('select last_error from jobs')).rows);
const status = async (owner: Person, workspace: string) =>
  (await integrations(owner.id, workspace)).messaging;
const owned = (workspace: string) => {
  const accounts = chatwoot.accounts.filter(
    ({ custom_attributes }) => custom_attributes.crm_workspace === workspace,
  );
  const of = (kind: keyof typeof chatwoot.items) =>
    chatwoot.items[kind].filter(({ account_id }) => account_id === accounts[0]?.id);
  return { accounts, teams: of('teams'), inboxes: of('inboxes'), webhooks: of('webhooks') };
};

test('S1.02 · each business gets its own message account, teams, inbox and secrets', async () => {
  const owner = await person('Provisioned owner');
  const [first, second] = [await create(owner, 'First shop'), await create(owner, 'Second shop')];
  const sales = await team(owner, first, 'Sales');
  expect(await status(owner, first)).toBe('waiting');
  await work();
  for (const workspace of [first, second]) {
    expect(await lastError(workspace)).toEqual([]);
    expect(await status(owner, workspace)).toBe('connected');
    const { accounts, inboxes, webhooks } = owned(workspace);
    expect(accounts).toMatchObject([{ locale: 'ar' }]);
    expect(inboxes).toHaveLength(1);
    expect(webhooks[0].url).toContain(`/api/webhooks/chatwoot/${workspace}`);
    await scoped('', workspace, async (tx) => {
      const signing = await credentialsFor(tx, workspace, 'chatwoot');
      const api = await credentialsFor(tx, workspace, 'chatwoot', 'api');
      expect(signing).toMatchObject({ external_id: String(accounts[0].id), secrets: [webhooks[0].secret] });
      expect(api!.secrets).toEqual([
        chatwoot.users.find(({ accounts: reach }) => reach.has(accounts[0].id))!.access_token,
      ]);
      const { rows } = await tx.query<{ external_id: string }>('select external_id from channels');
      expect(rows).toEqual([{ external_id: String(inboxes[0].id) }]);
    });
  }
  expect(owned(first).accounts[0].id).not.toBe(owned(second).accounts[0].id);
  expect(chatwoot.users.map(({ accounts }) => accounts.size)).toEqual([1, 1]);
  expect(owned(first).teams).toMatchObject([{ name: `crm-${sales.id}`, description: 'Sales' }]);
  expect(owned(second).teams).toEqual([]);

  await team(owner, first, 'After sales');
  await work();
  expect(owned(first).teams).toHaveLength(2);
  expect(owned(first).webhooks).toHaveLength(1);
});

test('S1.02 · a failure at any request, before or after it takes effect, resumes without duplicates', async () => {
  const owner = await person('Unlucky owner');
  const measured = await create(owner, 'Measured');
  await team(owner, measured, 'One');
  chatwoot.failAt(0, 'refuse');
  await work();
  const steps = chatwoot.requests.length;
  expect(steps).toBe(10);
  for (const kind of ['refuse', 'lose-answer'] satisfies Fault[])
    for (let at = 1; at <= steps; at++) {
      const owner = await person('Unlucky owner');
      const workspace = await create(owner, `${kind} ${at}`);
      await team(owner, workspace, 'One');
      chatwoot.failAt(at, kind);
      await work();
      expect(await status(owner, workspace), `${kind} at ${at}`).toBe('waiting');
      chatwoot.recover();
      await retry(workspace);
      await work();
      expect(await status(owner, workspace)).toBe('connected');
      const { accounts, teams, inboxes, webhooks } = owned(workspace);
      expect([accounts, teams, inboxes, webhooks].map(({ length }) => length)).toEqual([1, 1, 1, 1]);
      expect(
        chatwoot.users.filter(({ email }) => email === `workspace-${workspace}@crm.invalid`),
      ).toHaveLength(1);
    }
});

test('S1.02 · the platform token never reaches a client, a client record or a client account call', async () => {
  const owner = await person('Curious owner');
  const workspace = await create(owner, 'Curious shop');
  chatwoot.failAt(1, 'refuse');
  await work();
  chatwoot.recover();
  const answers = [await readWorkspace(owner.id, workspace), await integrations(owner.id, workspace)];
  await retry(workspace);
  await work();
  answers.push(await readWorkspace(owner.id, workspace), await integrations(owner.id, workspace));
  const records = await scoped('', workspace, async (tx) => {
    const tables = [
      'jobs',
      'integrations',
      'integration_credentials',
      'chatwoot_provisioning',
      'tenant_audit',
    ];
    return Promise.all(tables.map(async (table) => (await tx.query(`select * from ${table}`)).rows));
  });
  const api = chatwoot.users.at(-1)!.access_token;
  expect(JSON.stringify(answers)).not.toContain(api);
  for (const secret of [platformToken, api])
    expect(JSON.stringify([answers[0], records])).not.toContain(secret);
  expect(JSON.stringify(answers)).not.toContain(platformToken);
  const accountCalls = chatwoot.requests.filter(({ call }) => !call.includes('/platform/'));
  expect(accountCalls.length).toBeGreaterThan(0);
  expect(accountCalls.every(({ token }) => token === api)).toBe(true);
});

test('S1.02 · disconnecting stops work under way, and the owner can connect the same account again', async () => {
  const owner = await person('Pausing owner');
  const workspace = await create(owner, 'Pausing shop');
  await work();
  const { connected } = await integrations(owner.id, workspace);
  await team(owner, workspace, 'Late team');
  await integrations(owner.id, workspace, { action: 'disconnect', id: connected[0].id });
  await work();
  expect(await status(owner, workspace)).toBe('absent');
  await team(owner, workspace, 'Later team');
  await work();
  expect(await status(owner, workspace)).toBe('absent');
  const asked = await integrations(owner.id, workspace, { action: 'provision-chatwoot' });
  expect(asked.messaging).toBe('waiting');
  await work();
  expect(await status(owner, workspace)).toBe('connected');
  expect(owned(workspace).accounts).toHaveLength(1);
  expect((await integrations(owner.id, workspace)).connected[0].external_id).toBe(connected[0].external_id);
});

test('PH-C13 · a business connected earlier starts to hear when a visitor is typing, with the same secret', async () => {
  const owner = await person('Earlier owner');
  const workspace = await create(owner, 'Earlier shop');
  await work();
  const [hook] = owned(workspace).webhooks;
  const { secret, subscriptions } = hook;
  expect(subscriptions).toContain('conversation_typing_on');
  hook.subscriptions = ['message_created', 'message_updated'];
  const upgrade = readFileSync('migrations/036-customer-typing.sql', 'utf8');
  const from = upgrade.indexOf('alter table jobs no force');
  expect(from).toBeGreaterThan(0);
  for (const step of upgrade.slice(from).split(';')) if (step.trim()) await asOwner(step);
  // The old app may still be running, so the new one gets time to start.
  await work();
  expect(owned(workspace).webhooks[0].subscriptions).toHaveLength(2);
  await retry(workspace);
  await work();
  expect(owned(workspace).webhooks).toHaveLength(1);
  expect(owned(workspace).webhooks[0]).toMatchObject({ id: hook.id, secret, subscriptions });
  expect(await lastError(workspace)).toEqual([]);
});

test('S1.02 · half a message service configuration is reported before the app starts', () => {
  const problem = 'CRM_CHATWOOT_URL and CRM_CHATWOOT_PLATFORM_TOKEN';
  expect(productionProblems({ CRM_CHATWOOT_URL: 'https://chat.example.com/' })).toContain(problem);
  expect(
    productionProblems({ CRM_CHATWOOT_URL: 'http://chat.example.com', CRM_CHATWOOT_PLATFORM_TOKEN: 'x' }),
  ).toContain(problem);
  expect(productionProblems({})).not.toContain(problem);
  const inside = { CRM_CHATWOOT_URL: 'http://chat:3000', CRM_CHATWOOT_PLATFORM_TOKEN: 'x' };
  expect(productionProblems(inside)).toContain('CRM_CHATWOOT_PUBLIC_URL');
  expect(
    productionProblems({ ...inside, CRM_CHATWOOT_PUBLIC_URL: 'https://chat.example.com' }),
  ).not.toContain('CRM_CHATWOOT_PUBLIC_URL');
});

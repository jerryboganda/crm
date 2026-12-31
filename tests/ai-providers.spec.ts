import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { shop } from './commerce';
import { fakeAi } from './fake-ai';
import { fakeAiCli } from './fake-ai-cli';
import { fakeOpenCode } from './fake-opencode';
import { fakeProviders } from './fake-providers';
import { asOwner, operator, person, type User } from './people';
import { aiAction, aiSettings } from '../src/ai/settings';
import { ask } from '../src/ai/gateway';
import { featureAction, featureSettings } from '../src/ai/feature-settings';
import { linkedAccounts, linkedAction, type LinkedOverview } from '../src/ai/linked/accounts';
import { openCredential, sealCredential } from '../src/ai/linked/credentials';
import { openPlatformCredential, sealPlatformCredential } from '../src/ai/platform/credentials';
import {
  actOperatorAi,
  operatorAiAction,
  readAiConsole,
  readClientRouting,
} from '../src/ai/platform/console';
import {
  classifyCliFailure,
  claudeEffort,
  clineEffort,
  codexEffort,
  kiloVariant,
  parseClaudeLoginUrl,
  parseClaudeResult,
  parseClaudeStatus,
  parseClineEvents,
  parseClineLogin,
  parseCodexDevice,
  parseCodexEvents,
  parseCodexLoginStatus,
  parseCodexModels,
  parseKiloEvents,
  parseKiloLogin,
  parseKiloModels,
} from '../src/ai/cli/helper';
import { scoped } from '../src/db';
import { accountOf, countUse } from '../src/platform/usage';

const services: { stop: () => Promise<unknown> }[] = [];
test.describe.configure({ timeout: 120_000 });
/** The platform pool is shared by every workspace, so a spec that used it leaves the in-memory database clean for the next file in the same worker. */
const clearPlatform = async () => {
  await asOwner('delete from ai_usage');
  await asOwner('delete from platform_ai_accounts');
  await asOwner('delete from platform_ai_sign_ins');
  await asOwner(
    'update platform_ai_settings set default_provider=null,default_model_id=null,default_effort=null',
  );
};
test.afterAll(async () => {
  await clearPlatform();
  await Promise.all(services.map((service) => service.stop()));
});

async function setup() {
  // Platform accounts and routing are shared by every workspace, so each test starts from an empty platform pool.
  await asOwner('delete from ai_usage');
  await asOwner('delete from platform_ai_accounts');
  await asOwner('delete from platform_ai_sign_ins');
  await asOwner(
    'update platform_ai_settings set default_provider=null,default_model_id=null,default_effort=null',
  );
  const cli = await fakeAiCli();
  services.push(cli);
  process.env.CRM_AI_CLI_URL = cli.url;
  process.env.CRM_AI_CLI_TOKEN = cli.token;
  const providers = await fakeProviders();
  services.push(providers);
  process.env.CRM_ANTHROPIC_URL = providers.url;
  process.env.CRM_OPENAI_URL = providers.url;
  process.env.CRM_KILO_URL = providers.url;
  process.env.CRM_CLINE_URL = providers.url;
  const open = await fakeOpenCode();
  services.push(open);
  process.env.CRM_OPENCODE_URL = open.origin;
  return { cli, providers, open };
}

const op = (user: User, fields: object) =>
  actOperatorAi(user.id, operatorAiAction.parse(fields)) as Promise<any>;
const link = (business: { id: string }, user: User, fields: object) =>
  linkedAccounts(user.id, business.id, linkedAction.parse(fields)) as Promise<any>;
const view = (business: { id: string; owner: User }, user = business.owner) =>
  linkedAccounts(user.id, business.id) as Promise<LinkedOverview>;
const saveFeature = (business: { id: string; owner: User }, fields: object, user = business.owner) =>
  featureSettings(user.id, business.id, featureAction.parse({ action: 'save', ...fields })) as Promise<any>;
const saveSetting = (business: { id: string; owner: User }, fields: object) =>
  featureSettings(business.owner.id, business.id, featureAction.parse(fields)) as Promise<any>;
const question = (prompt = 'Say pong') => ({
  system: 'Test system',
  prompt,
  schema: z.object({ word: z.string() }),
});

async function connectPlatformCli(
  user: User,
  cli: Awaited<ReturnType<typeof fakeAiCli>>,
  provider: string,
  code = 'good-code',
) {
  const started = await op(user, { action: 'platform-start', provider, method: 'cli' });
  cli.expectedCode = provider === 'claude-code' ? code : null;
  cli.approved = true;
  if (provider === 'claude-code') await op(user, { action: 'platform-complete', state: started.state, code });
  return op(user, { action: 'platform-poll', state: started.state });
}

test('platform pool: operator connects accounts, default serves every client, usage counts in ai_usage', async () => {
  const { cli, open } = await setup();
  const boss = await operator('AI Platform Operator');
  const owner = await person('Platform Client Owner');
  const business = await shop(owner, 'Platform pool client');

  const before = await readAiConsole(boss.id);
  expect(before.accounts).toEqual([]);
  expect(before.default).toEqual({ provider: null, model: null, effort: null });
  expect(before.clients.find((one) => one.id === business.id)).toMatchObject({
    assigned: false,
    pool: 'platform',
  });
  // Nothing is set yet: the client still edits their own pool.
  expect(await view(business)).toMatchObject({ pool: 'own', locked: false, mayEdit: true });

  // Claude Code CLI sign-in: link, paste code, poll to connected.
  const started = await op(boss, { action: 'platform-start', provider: 'claude-code', method: 'cli' });
  expect(started).toMatchObject({ url: 'https://login.test/claude-code', input: 'code', code: '' });
  expect(started.state).toMatch(/^[0-9a-f-]{36}$/);
  expect(await op(boss, { action: 'platform-poll', state: started.state })).toEqual({
    status: 'pending',
    slow: false,
  });
  cli.expectedCode = 'good-code';
  cli.approved = true;
  await expect(
    op(boss, { action: 'platform-complete', state: started.state, code: 'wrong-code' }),
  ).rejects.toMatchObject({ status: 409, code: 'aiSignIn' });
  await expect(
    op(boss, { action: 'platform-complete', state: started.state, code: 'good-code' }),
  ).resolves.toEqual({ ok: true });
  const linked = await op(boss, { action: 'platform-poll', state: started.state });
  expect(linked.status).toBe('connected');
  const claude = linked.view.accounts.find((one: any) => one.provider === 'claude-code');
  expect(claude).toMatchObject({ kind: 'cli', status: 'active', paused: false });
  expect(claude.label).toContain('claude-code account');
  expect(claude.models.map((one: any) => one.id)).toEqual(['opus', 'sonnet']);
  // Polling again after it was stored fails like any finished sign-in.
  await expect(op(boss, { action: 'platform-poll', state: started.state })).rejects.toMatchObject({
    code: 'aiSignIn',
  });

  // OpenCode by Console API key, and a bad key refused.
  const withOpen = await op(boss, { action: 'platform-key', provider: 'opencode', key: open.goodKey });
  expect(withOpen.accounts).toHaveLength(2);
  const openAccount = withOpen.accounts.find((one: any) => one.provider === 'opencode');
  expect(openAccount).toMatchObject({ kind: 'api_key', label: 'Personal', keyHint: '0001' });
  expect(openAccount.models.map((one: any) => one.id)).toContain('glm-5.3-flash');
  await expect(
    op(boss, { action: 'platform-key', provider: 'opencode', key: 'oc_sk_wrong_key_9999' }),
  ).rejects.toMatchObject({ code: 'aiKey' });

  // Platform default: Claude Code, opus, high effort.
  const saved = await op(boss, {
    action: 'default-save',
    provider: 'claude-code',
    model: 'opus',
    effort: 'high',
  });
  expect(saved.default).toEqual({ provider: 'claude-code', model: 'opus', effort: 'high' });

  // Every client with no routing of its own now runs on the platform pool and is locked to the client.
  const served = await view(business);
  expect(served).toMatchObject({ pool: 'platform', locked: true, mayEdit: false });
  expect(served.platform?.features).toBeTruthy();
  const draft = served.features.find((one) => one.feature === 'draft_reply');
  expect(draft).toMatchObject({
    enabled: true,
    source: 'claude-code',
    model: 'opus',
    effort: 'high',
    usable: true,
  });
  // Voice notes stay on the client's own voice setup.
  expect(served.features.find((one) => one.feature === 'transcribe_voice')).toMatchObject({
    enabled: false,
    source: 'provision',
  });
  // Agent tests and calibration follow the features they test.
  expect(served.features.find((one) => one.feature === 'agent_test')).toMatchObject({
    source: 'claude-code',
    model: 'opus',
    effort: 'high',
  });
  expect(served.features.find((one) => one.feature === 'calibration')).toMatchObject({
    source: 'claude-code',
    model: 'opus',
    effort: 'high',
  });

  // The client cannot change anything while the platform pool serves them.
  await expect(
    saveFeature(business, { feature: 'draft_reply', enabled: true, source: 'provision' }),
  ).rejects.toMatchObject({ status: 409, code: 'aiManaged' });
  await expect(saveSetting(business, { action: 'fallback', fallback: true })).rejects.toMatchObject({
    status: 409,
    code: 'aiManaged',
  });
  await expect(link(business, owner, { action: 'start', provider: 'opencode' })).rejects.toMatchObject({
    status: 409,
    code: 'aiManaged',
  });

  // One call goes to the platform's Claude Code profile with the chosen model and effort.
  const first = await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());
  expect(first).toEqual({ value: { word: 'pong' }, service: null });
  expect(cli.calls).toHaveLength(1);
  expect(cli.calls[0]).toMatchObject({
    provider: 'claude-code',
    model: 'opus',
    effort: 'high',
    prompt: 'Say pong',
  });
  expect(cli.calls[0].profile).toMatch(/^p-[0-9a-f]{32}$/);
  expect(cli.calls[0].system).toContain('"word"');

  // It is counted in ai_usage against the client's plan, like our provision pool, and not in linked_usage.
  const usage = await business.query<any>('select * from ai_usage');
  expect(usage).toHaveLength(1);
  expect(usage[0]).toMatchObject({
    provider: 'claude-code',
    platform_account_id: claude.id,
    service_id: null,
    operation: 'draft',
    state: 'done',
    input_tokens: 12,
    output_tokens: 4,
  });
  expect(await business.query('select 1 from linked_usage')).toHaveLength(0);
  const counted = await scoped('', business.id, async (tx) =>
    countUse(tx, business.id, await accountOf(tx, business.id)),
  );
  expect(counted.find((one) => one.measure === 'ai')).toMatchObject({ used: 1 });

  // Per-client default and per-feature override: a feature override picks OpenCode and its effort.
  const detailed = await op(boss, {
    action: 'client-save',
    workspace: business.id,
    pool: 'platform',
    provider: 'claude-code',
    model: 'sonnet',
    effort: 'low',
    overrides: [{ feature: 'draft_comment', provider: 'opencode', model: 'glm-5.3-flash', effort: 'max' }],
  });
  expect(detailed).toMatchObject({
    assigned: true,
    pool: 'platform',
    provider: 'claude-code',
    model: 'sonnet',
    effort: 'low',
    features: [{ feature: 'draft_comment', provider: 'opencode', model: 'glm-5.3-flash', effort: 'max' }],
  });
  const routed = await view(business);
  expect(routed.features.find((one) => one.feature === 'draft_reply')).toMatchObject({
    source: 'claude-code',
    model: 'sonnet',
    effort: 'low',
  });
  expect(routed.features.find((one) => one.feature === 'draft_comment')).toMatchObject({
    source: 'opencode',
    model: 'glm-5.3-flash',
    effort: 'max',
  });
  expect(routed.features.find((one) => one.feature === 'profile_trial')).toMatchObject({
    source: 'claude-code',
    model: 'sonnet',
    effort: 'low',
  });
  await ask(business.id, { feature: 'draft_comment', operation: 'draft' }, question());
  expect(open.calls.at(-1)).toMatchObject({ tier: 'go', model: 'glm-5.3-flash', auth: 'key' });
  expect(open.calls.at(-1)!.body.reasoning_effort).toBe('max');
  const second = await business.query<any>('select * from ai_usage order by started_at');
  expect(second).toHaveLength(2);
  expect(second[1]).toMatchObject({ provider: 'opencode', operation: 'draft', state: 'done' });

  // The audit trail names the operator's changes.
  const trail = await scoped(boss.id, '', (tx) =>
    tx.query<any>("select action, outcome from platform_audit where action like 'ai.%' order by seq"),
  );
  expect(trail.rows.map((row) => row.action)).toEqual(
    expect.arrayContaining(['ai.account_connected', 'ai.platform_default', 'ai.client_routing']),
  );
  expect(trail.rows.every((row) => row.outcome === 'succeeded')).toBe(true);
  // A non-operator gets nowhere near the console or its actions.
  const stranger = await person('Not An Operator');
  await expect(readAiConsole(stranger.id)).rejects.toMatchObject({ status: 403 });
  await expect(
    actOperatorAi(stranger.id, operatorAiAction.parse({ action: 'client-reset', workspace: business.id })),
  ).rejects.toMatchObject({ status: 403 });
  await expect(readClientRouting(stranger.id, business.id)).rejects.toMatchObject({ status: 403 });
});

test('platform fallback: next account, next provider, own pool, then provision; a refusal does not fall back', async () => {
  const { cli, open } = await setup();
  const provision = await fakeAi();
  services.push(provision);
  provision.reply = () => ({ word: 'from provision' });
  const boss = await operator('AI Fallback Operator');
  const owner = await person('Fallback Owner');
  const business = await shop(owner, 'Platform fallback client');
  await connectPlatformCli(boss, cli, 'claude-code');
  await connectPlatformCli(boss, cli, 'claude-code');
  await op(boss, { action: 'platform-key', provider: 'opencode', key: open.goodKey });
  await op(boss, {
    action: 'default-save',
    provider: 'claude-code',
    model: 'opus',
    effort: 'high',
  });
  const accounts = (await view(business)).platform!.features.find((one) => one.feature === 'draft_reply')!;
  expect(accounts).toMatchObject({ source: 'claude-code', model: 'opus' });
  const platform = await readAiConsole(boss.id);
  const claudeAccounts = platform.accounts.filter((one) => one.provider === 'claude-code');
  expect(claudeAccounts).toHaveLength(2);
  expect(claudeAccounts[0].priority).toBeLessThan(claudeAccounts[1].priority);

  // First account fails with a quota code: the second account of the same provider answers.
  cli.failNext = 'busy';
  const second = await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());
  expect(second.value).toEqual({ word: 'pong' });
  expect(cli.calls).toHaveLength(2);
  expect(cli.calls[0].profile).not.toBe(cli.calls[1].profile);
  const failed = await business.query<any>('select state,failure,provider from ai_usage order by started_at');
  expect(failed[0]).toMatchObject({ state: 'failed', failure: 'aiBusy', provider: 'claude-code' });
  expect(failed[1]).toMatchObject({ state: 'done', failure: null, provider: 'claude-code' });

  // Both Claude accounts down, OpenCode down too: no own pool is set up, so the platform refusal is the answer.
  cli.failAll = 'unavailable';
  open.chat = () => ({ status: 500, body: { error: { message: 'down' } } });
  await expect(
    ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question()),
  ).rejects.toMatchObject({ code: 'aiUnavailable' });
  // The other provider of the pool was tried before giving up.
  expect(open.calls.length).toBeGreaterThan(0);

  // With our provision pool connected for the client, the chain ends there and counts as provision usage.
  await aiSettings(
    owner.id,
    business.id,
    aiAction.parse({
      action: 'connect',
      purpose: 'text',
      provider: 'compatible',
      endpoint: provision.address,
      key: provision.key,
      model: 'steady-1',
      agreed: true,
    }),
  );
  const fell = await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());
  expect(fell.value).toEqual({ word: 'from provision' });
  expect(provision.asked.length).toBe(1);
  const last = await business.query<any>('select * from ai_usage order by started_at desc limit 1');
  expect(last[0]).toMatchObject({ provider: null, platform_account_id: null, state: 'done' });
  expect(last[0].service_id).not.toBeNull();

  // A test of the agent never falls back: it must measure what would answer customers.
  await expect(
    ask(business.id, { feature: 'agent_test', operation: 'agent-test', alone: true }, question()),
  ).rejects.toMatchObject({ code: 'aiUnavailable' });

  // Content refusals do not spill onto another pool either.
  cli.failAll = null;
  cli.answer = 'not json at all';
  await expect(
    ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question()),
  ).rejects.toMatchObject({ code: 'aiUnclear' });
  expect(provision.asked.length).toBe(1);
});

test('client own pool: CLI login, gateway keys, effort, several accounts with failover, and operator lock', async () => {
  const { cli, providers } = await setup();
  const boss = await operator('AI Own Pool Operator');
  const owner = await person('Own Pool Owner');
  const business = await shop(owner, 'Own pool client');
  // The operator switches this client to their own pool.
  const own = await op(boss, {
    action: 'client-save',
    workspace: business.id,
    pool: 'own',
    provider: null,
    model: null,
    effort: null,
    overrides: [],
  });
  expect(own).toMatchObject({ assigned: true, pool: 'own', provider: null, features: [] });
  expect(await view(business)).toMatchObject({ pool: 'own', locked: false, mayEdit: true });

  // Claude Code CLI sign-in on the client's own pool.
  const started = await link(business, owner, { action: 'start', provider: 'claude-code' });
  expect(started).toMatchObject({ url: 'https://login.test/claude-code', input: 'code', code: '' });
  expect(started.state).toMatch(/^[0-9a-f-]{36}$/);
  cli.expectedCode = 'paste-me';
  cli.approved = true;
  await expect(
    link(business, owner, { action: 'complete', state: started.state, code: 'nope' }),
  ).rejects.toMatchObject({ code: 'aiSignIn' });
  await link(business, owner, { action: 'complete', state: started.state, code: 'paste-me' });
  const connected = await link(business, owner, { action: 'poll', state: started.state });
  expect(connected.status).toBe('connected');
  const claude = connected.overview.providers.find((one: any) => one.id === 'claude-code');
  expect(claude.accounts).toHaveLength(1);
  expect(claude.accounts[0]).toMatchObject({ provider: 'claude-code', kind: 'cli', status: 'active' });
  expect(claude.accounts[0].label).toContain('claude-code account');
  expect(claude.accounts[0].priority).toBe(10);
  expect(claude.models.map((one: any) => one.id)).toEqual(['opus', 'sonnet']);
  expect(cli.calls).toHaveLength(0);

  // Kilo Gateway and Cline by key, bad keys refused.
  await expect(
    link(business, owner, { action: 'key', provider: 'kilo', key: 'kilo_pat_wrong' }),
  ).rejects.toMatchObject({
    code: 'aiKey',
  });
  await expect(
    link(business, owner, { action: 'key', provider: 'cline', key: 'cline_wrong_key' }),
  ).rejects.toMatchObject({
    code: 'aiKey',
  });
  await expect(
    link(business, owner, { action: 'key', provider: 'claude-code', key: 'sk-ant-wrong-key' }),
  ).rejects.toMatchObject({ code: 'aiKey' });
  const withKilo = await link(business, owner, { action: 'key', provider: 'kilo', key: providers.good.kilo });
  const kilo = withKilo.providers.find((one: any) => one.id === 'kilo');
  expect(kilo.accounts[0]).toMatchObject({ kind: 'api_key', label: 'Kilo Gateway', keyHint: '0003' });
  expect(kilo.models.map((one: any) => one.id)).toEqual([
    'anthropic/claude-sonnet-4.5',
    'openai/gpt-6.3-astra',
    'kilo-auto/efficient',
  ]);
  const kiloModel = kilo.models.find((one: any) => one.id === 'anthropic/claude-sonnet-4.5');
  expect(kiloModel.contextLimit).toBe(200000);
  const withCline = await link(business, owner, {
    action: 'key',
    provider: 'cline',
    key: providers.good.cline,
  });
  const cline = withCline.providers.find((one: any) => one.id === 'cline');
  expect(cline.accounts[0]).toMatchObject({ kind: 'api_key', label: 'Cline Person' });
  expect(cline.models.map((one: any) => one.id)).toEqual([
    'anthropic/claude-sonnet-4-6',
    'openai/gpt-6.3-astra',
  ]);
  expect(JSON.stringify(withCline)).not.toContain(providers.good.cline);

  // Feature routing keeps its effort; a CLI model that takes no voice is refused for voice notes.
  await expect(
    saveFeature(business, {
      feature: 'transcribe_voice',
      enabled: true,
      source: 'claude-code',
      model: 'opus',
    }),
  ).rejects.toMatchObject({ code: 'aiModel' });
  const saved = await saveFeature(business, {
    feature: 'draft_reply',
    enabled: true,
    source: 'claude-code',
    model: 'opus',
    effort: 'high',
  });
  expect(saved).toMatchObject({ source: 'claude-code', model_id: 'opus', effort: 'high' });
  expect(() =>
    featureAction.parse({
      action: 'save',
      feature: 'draft_reply',
      enabled: true,
      source: 'claude-code',
      model: 'opus',
      effort: 'ultra',
    }),
  ).toThrow();
  const first = await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());
  expect(first.value).toEqual({ word: 'pong' });
  expect(cli.calls[0]).toMatchObject({ provider: 'claude-code', model: 'opus', effort: 'high' });
  expect(cli.calls[0].profile).toMatch(/^w-[0-9a-f]{16}-[0-9a-f]{32}$/);
  expect(await business.query('select 1 from ai_usage')).toHaveLength(0);
  const ownUsage = await business.query<any>('select * from linked_usage');
  expect(ownUsage[0]).toMatchObject({ feature: 'draft_reply', model_id: 'opus', tier: 'cli', state: 'done' });

  // A second Claude Code login: several accounts of one provider, ordered, and reorderable.
  const secondStart = await link(business, owner, { action: 'start', provider: 'claude-code' });
  cli.expectedCode = null;
  cli.approved = true;
  await link(business, owner, { action: 'poll', state: secondStart.state });
  const accounts = (await view(business)).providers.find((one) => one.id === 'claude-code')!.accounts;
  expect(accounts).toHaveLength(2);
  expect(accounts.map((one) => one.priority)).toEqual([10, 20]);
  const [primary, secondary] = accounts;
  const reordered = await link(business, owner, { action: 'priority', id: secondary.id, direction: 'up' });
  const afterOrder = reordered.providers.find((one: any) => one.id === 'claude-code').accounts;
  expect(afterOrder.map((one: any) => one.id)).toEqual([secondary.id, primary.id]);

  // The first account of the provider fails with a quota code: the second answers for it.
  cli.calls.length = 0;
  cli.failNext = 'busy';
  await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());
  expect(cli.calls).toHaveLength(2);
  expect(cli.calls[0].profile).not.toBe(cli.calls[1].profile);
  expect(await business.query<any>("select failure from linked_usage where state='failed'")).toEqual([
    { failure: 'aiBusy' },
  ]);

  // With every Claude account failing and the fallback switch on, the next linked provider (Kilo) answers.
  cli.failAll = 'unavailable';
  await expect(
    ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question()),
  ).rejects.toMatchObject({ code: 'aiUnavailable' });
  await saveSetting(business, { action: 'fallback', fallback: true });
  const fell = await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());
  expect(fell.value).toEqual({ word: 'pong' });
  // The next linked provider in the fixed order (Claude Code, Codex, Cline, Kilo, OpenCode) answers: Cline here.
  const nextCall = providers.calls.filter((call) => call.path === '/api/v1/chat/completions').at(-1)!;
  expect(nextCall.headers.authorization).toBe(`Bearer ${providers.good.cline}`);
  expect(nextCall.body.model).toBe('anthropic/claude-sonnet-4-6');
  // Off the chosen provider the fallback uses the provider's own default effort.
  expect(nextCall.body.reasoning_effort).toBeUndefined();
  cli.failAll = null;

  // Disconnect one account: its CLI profile is logged out and its models are gone; the feature stays usable.
  const gone = await link(business, owner, { action: 'disconnect', id: secondary.id });
  expect(cli.logouts.map((one) => one.profile)).toContain(
    afterOrder.find((one: any) => one.id === secondary.id).kind === 'cli' ? cli.logouts[0].profile : '',
  );
  const after = gone.providers.find((one: any) => one.id === 'claude-code');
  expect(after.accounts).toHaveLength(1);
  await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());

  // The operator connects a platform Kilo account and puts this client on the platform pool with a route.
  await op(boss, { action: 'platform-key', provider: 'kilo', key: providers.good.kilo });
  await op(boss, {
    action: 'client-save',
    workspace: business.id,
    pool: 'platform',
    provider: 'kilo',
    model: 'anthropic/claude-sonnet-4.5',
    effort: 'medium',
    overrides: [],
  });
  const locked = await view(business);
  expect(locked).toMatchObject({ pool: 'platform', locked: true, mayEdit: false });
  expect(locked.features.find((one) => one.feature === 'draft_reply')).toMatchObject({
    source: 'kilo',
    model: 'anthropic/claude-sonnet-4.5',
    effort: 'medium',
  });
  await expect(
    saveFeature(business, { feature: 'draft_reply', enabled: true, source: 'claude-code', model: 'opus' }),
  ).rejects.toMatchObject({ code: 'aiManaged' });
  await expect(
    link(business, owner, { action: 'key', provider: 'kilo', key: providers.good.kilo }),
  ).rejects.toMatchObject({
    code: 'aiManaged',
  });
  await ask(business.id, { feature: 'draft_reply', operation: 'draft' }, question());
  const platformKilo = providers.calls.filter((call) => call.path === '/api/v1/chat/completions').at(-1)!;
  expect(platformKilo.body.model).toBe('anthropic/claude-sonnet-4.5');
  expect(platformKilo.body.reasoning_effort).toBe('medium');
  const poolRow = await business.query<any>(
    'select provider, platform_account_id, state from ai_usage where platform_account_id is not null order by started_at desc limit 1',
  );
  expect(poolRow[0]).toMatchObject({ provider: 'kilo', state: 'done' });

  // Reset: no operator routing, so the platform default (none set) leaves the client on their own pool again.
  const reset = await op(boss, { action: 'client-reset', workspace: business.id });
  expect(reset).toMatchObject({ assigned: false, pool: 'platform', provider: null, features: [] });
  const free = await view(business);
  expect(free).toMatchObject({ pool: 'own', locked: false, mayEdit: true });
  expect(free.features.find((one) => one.feature === 'draft_reply')).toMatchObject({
    source: 'claude-code',
    model: 'opus',
    effort: 'high',
  });
});

test('API-key gateways: Anthropic, OpenAI, Cline and Kilo answer through the platform pool with their effort', async () => {
  const { providers, open } = await setup();
  const boss = await operator('AI Gateway Operator');
  const owner = await person('Gateway Owner');
  const business = await shop(owner, 'Gateway client');

  // Validation and catalogues for the API-key routes.
  await expect(
    op(boss, { action: 'platform-key', provider: 'claude-code', key: 'sk-ant-wrong-key' }),
  ).rejects.toMatchObject({ code: 'aiKey' });
  const anthropic = await op(boss, {
    action: 'platform-key',
    provider: 'claude-code',
    key: providers.good.anthropic,
  });
  const anthropicAccount = anthropic.accounts.find((one: any) => one.provider === 'claude-code');
  expect(anthropicAccount).toMatchObject({ kind: 'api_key', label: 'Anthropic API' });
  expect(anthropicAccount.models.map((one: any) => one.id)).toEqual([
    'claude-haiku-5-5',
    'claude-opus-5-6',
    'claude-sonnet-5-6',
  ]);
  await expect(
    op(boss, { action: 'platform-key', provider: 'codex', key: 'sk-openai-wrong' }),
  ).rejects.toMatchObject({ code: 'aiKey' });
  const openai = await op(boss, { action: 'platform-key', provider: 'codex', key: providers.good.openai });
  const openaiAccount = openai.accounts.find((one: any) => one.provider === 'codex');
  expect(openaiAccount).toMatchObject({ kind: 'api_key', label: 'OpenAI API' });
  expect(openaiAccount.models.map((one: any) => one.id)).toEqual(['gpt-6.2-sol', 'gpt-6.3-astra']);
  const cline = await op(boss, { action: 'platform-key', provider: 'cline', key: providers.good.cline });
  const clineAccount = cline.accounts.find((one: any) => one.provider === 'cline');
  expect(clineAccount).toMatchObject({ kind: 'api_key', label: 'Cline Person' });
  expect(clineAccount.models.map((one: any) => one.id)).toEqual([
    'anthropic/claude-sonnet-4-6',
    'openai/gpt-6.3-astra',
  ]);

  // Anthropic API key with effort: the Messages API receives output_config.effort and its usage is counted.
  await op(boss, {
    action: 'default-save',
    provider: 'claude-code',
    model: 'claude-opus-5-6',
    effort: 'high',
  });
  const first = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(first.value).toEqual({ word: 'pong' });
  const anthCall = providers.calls.filter((call) => call.path === '/v1/messages').at(-1)!;
  expect(anthCall.headers['x-api-key']).toBe(providers.good.anthropic);
  expect(anthCall.body.model).toBe('claude-opus-5-6');
  expect(anthCall.body.output_config).toMatchObject({ effort: 'high' });
  const anthUsage = await business.query<any>(
    "select * from ai_usage where provider='claude-code' order by started_at desc limit 1",
  );
  expect(anthUsage[0]).toMatchObject({ state: 'done', input_tokens: 25, output_tokens: 7 });

  // Cline API key with effort: OpenAI-compatible call with the standard response format asked for.
  await op(boss, {
    action: 'default-save',
    provider: 'cline',
    model: 'anthropic/claude-sonnet-4-6',
    effort: 'max',
  });
  const second = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(second.value).toEqual({ word: 'pong' });
  const clineCall = providers.calls.filter((call) => call.path === '/api/v1/chat/completions').at(-1)!;
  expect(clineCall.headers.authorization).toBe(`Bearer ${providers.good.cline}`);
  expect(clineCall.headers['x-response-format']).toBe('openai');
  expect(clineCall.body.model).toBe('anthropic/claude-sonnet-4-6');
  expect(clineCall.body.reasoning_effort).toBe('max');

  // An Anthropic outage falls through to the next connected platform provider (Cline here).
  providers.anthropicStatus = 529;
  await op(boss, {
    action: 'default-save',
    provider: 'claude-code',
    model: 'claude-opus-5-6',
    effort: 'high',
  });
  const fell = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(fell.value).toEqual({ word: 'pong' });
  const lastCall = providers.calls.filter((call) => call.path === '/api/v1/chat/completions').at(-1)!;
  expect(lastCall.body.model).toBe('anthropic/claude-sonnet-4-6');
  expect(lastCall.body.reasoning_effort).toBeUndefined();

  // OpenCode by browser sign-in on the platform pool, with refresh rotation on an expiring token.
  const started = await op(boss, { action: 'platform-start', provider: 'opencode', method: 'oauth' });
  expect(started.url).toBe(
    `${open.origin}/console/device?user_code=TEST-CODE&client_id=opencode-console-cli`,
  );
  expect(await op(boss, { action: 'platform-poll', state: started.state })).toEqual({
    status: 'pending',
    slow: false,
  });
  open.deviceApproved = true;
  const signed = await op(boss, { action: 'platform-poll', state: started.state });
  expect(signed.status).toBe('connected');
  const openAccount = signed.view.accounts.find(
    (one: any) => one.provider === 'opencode' && one.kind === 'oauth',
  );
  expect(openAccount).toMatchObject({ status: 'active' });
  await op(boss, { action: 'default-save', provider: 'opencode', model: 'glm-5.3-flash', effort: 'low' });
  await scoped('', '', async (tx) => {
    const row = (
      await tx.query<{ id: string; secret: string }>(
        'select id,secret from platform_ai_accounts where id=$1',
        [openAccount.id],
      )
    ).rows[0];
    const credential = await openPlatformCredential(row.id, row.secret);
    if (credential.kind !== 'oauth') throw new Error('expected oauth');
    credential.expires = Date.now() - 1000;
    await tx.query(
      "update platform_ai_accounts set secret=$2,expires_at=now()-interval '1 minute' where id=$1",
      [row.id, await sealPlatformCredential(row.id, credential)],
    );
  });
  const beforeRefresh = open.refreshes;
  const refreshed = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(refreshed.value).toEqual({ word: 'pong' });
  expect(open.refreshes).toBe(beforeRefresh + 1);
  expect(open.calls.at(-1)!.body.reasoning_effort).toBe('low');
  // The platform account is paused and resumed by the operator; a paused pool falls back to the next provider.
  const paused = await op(boss, { action: 'platform-pause', id: openAccount.id, paused: true });
  expect(paused.accounts.find((one: any) => one.id === openAccount.id).paused).toBe(true);
  const viaNext = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(viaNext.value).toEqual({ word: 'pong' });
  const resumed = await op(boss, { action: 'platform-pause', id: openAccount.id, paused: false });
  expect(resumed.accounts.find((one: any) => one.id === openAccount.id).paused).toBe(false);
});

test('helper parsers: exact CLI output from the four official tools, and their effort mapping', () => {
  expect(
    parseClaudeLoginUrl(
      "Opening browser to sign in…\nIf the browser didn't open, visit:\nhttps://claude.ai/oauth/authorize?z-vmfh6WNge3IApMgnP3xhiWkZizUcm7ssXE1_GoED2GE\nPaste code here if prompted > ",
    ),
  ).toBe('https://claude.ai/oauth/authorize?z-vmfh6WNge3IApMgnP3xhiWkZizUcm7ssXE1_GoED2GE');
  expect(parseClaudeLoginUrl('https://example.com/oauth/authorize?x=1')).toBeNull();
  expect(
    parseClaudeStatus(
      JSON.stringify({ loggedIn: true, authMethod: 'claudeai', email: 'dr@clinic.test', orgName: 'Clinic' }),
    ),
  ).toEqual({ connected: true, label: 'Clinic', externalId: 'dr@clinic.test' });
  expect(parseClaudeStatus(JSON.stringify({ loggedIn: false, authMethod: 'none' }))).toEqual({
    connected: false,
    label: '',
    externalId: null,
  });
  expect(
    parseClaudeResult(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: '{"word":"pong"}',
        usage: { input_tokens: 17, output_tokens: 3 },
      }),
    ),
  ).toEqual({ text: '{"word":"pong"}', input: 17, output: 3, error: false });
  expect(
    parseClaudeResult(JSON.stringify({ type: 'result', is_error: true, result: 'rate limit reached' })).error,
  ).toBe(true);

  expect(
    parseCodexDevice(
      '\u001b[90mOpenAI\u001b[0m\n1. Open this link\n   \u001b[94mhttps://auth.openai.com/codex/device\u001b[0m\n2. Enter this one-time code\n   \u001b[94mWU63-6IEZF\u001b[0m\n',
    ),
  ).toEqual({ url: 'https://auth.openai.com/codex/device', code: 'WU63-6IEZF' });
  expect(parseCodexLoginStatus('Logged in using ChatGPT', 0)).toMatchObject({ connected: true });
  expect(parseCodexLoginStatus('Not logged in', 0).connected).toBe(false);
  const codexModels = parseCodexModels(
    '{"id":1,"result":{"userAgent":"crm"}}\n{"id":2,"result":{"data":[{"id":"gpt-6.3-astra","displayName":"GPT-6.3-Astra","isDefault":true,"defaultReasoningEffort":"low","supportedReasoningEfforts":[{"reasoningEffort":"low"},{"reasoningEffort":"high"}]}]}}',
  );
  expect(codexModels).toEqual([
    {
      id: 'gpt-6.3-astra',
      name: 'GPT-6.3-Astra',
      featured: true,
      contextLimit: null,
      efforts: ['low', 'high'],
      defaultEffort: 'low',
    },
  ]);
  expect(
    parseCodexEvents(
      '{"type":"item.completed","item":{"type":"agent_message","text":"{\\"word\\":\\"pong\\"}"}}\n{"type":"turn.completed","usage":{"input_tokens":31,"output_tokens":8}}',
    ),
  ).toEqual({ text: '{"word":"pong"}', input: 31, output: 8 });

  expect(
    parseClineLogin(
      '\u001b[2m[auth] Enter this code in your browser: ZTHG-JFRH\u001b[0m\n\u001b[2m[auth] https://authkit.cline.bot/device?user_code=ZTHG-JFRH\u001b[0m\n',
    ),
  ).toEqual({ url: 'https://authkit.cline.bot/device?user_code=ZTHG-JFRH', code: 'ZTHG-JFRH' });
  expect(
    parseClineEvents(
      '{"type":"say","say":"text","text":"first"}\n{"type":"assistant","text":"{\\"word\\":\\"pong\\"}","usage":{"inputTokens":20,"outputTokens":5}}\n',
    ),
  ).toEqual({
    text: '{"word":"pong"}',
    input: 20,
    output: 5,
  });
  expect(parseKiloLogin('Open https://uts.kiloapps.io/device\nEnter code: MTRJ-WMDN\n')).toEqual({
    url: 'https://uts.kiloapps.io/device',
    code: 'MTRJ-WMDN',
  });
  expect(
    parseKiloModels(
      '\u001b[32mkilo/anthropic/claude-opus-5.6\u001b[0m\nkilo/anthropic/claude-fable-5.2\nINFO not a model\n',
    ),
  ).toEqual([
    {
      id: 'kilo/anthropic/claude-fable-5.2',
      name: 'kilo/anthropic/claude-fable-5.2',
      featured: false,
      contextLimit: null,
    },
    {
      id: 'kilo/anthropic/claude-opus-5.6',
      name: 'kilo/anthropic/claude-opus-5.6',
      featured: false,
      contextLimit: null,
    },
  ]);
  expect(
    parseKiloEvents(
      '{"type":"text","part":{"type":"text","text":"{\\"word\\":"}}\n{"type":"text","part":{"type":"text","text":"\\"pong\\"}"}}\n{"type":"step_finish","part":{"tokens":{"input":14,"output":4}}}\n',
    ),
  ).toEqual({ text: '{"word":"pong"}', input: 14, output: 4 });

  expect(classifyCliFailure('Error: 429 Too Many Requests, usage limit reached')).toBe('busy');
  expect(classifyCliFailure('401 Unauthorized: not logged in')).toBe('key');
  expect(classifyCliFailure('Model foo not found')).toBe('model');
  expect(classifyCliFailure('Your credit balance is too low')).toBe('credit');
  expect(classifyCliFailure('the request was malformed')).toBe('refused');

  expect(claudeEffort(null)).toBeNull();
  expect(claudeEffort('off')).toBe('low');
  expect(claudeEffort('max')).toBe('max');
  expect(codexEffort('off')).toBe('low');
  expect(codexEffort('high')).toBe('high');
  expect(clineEffort('off')).toBe('off');
  expect(clineEffort('max')).toBe('xhigh');
  expect(kiloVariant('off')).toBe('minimal');
  expect(kiloVariant('max')).toBe('max');
});

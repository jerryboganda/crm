import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { shop, type Shop } from './commerce';
import { fakeAi } from './fake-ai';
import { fakeOpenCode, type FakeOpenCode } from './fake-opencode';
import { person, takesTurns } from './people';
import { aiAction, aiSettings } from '../src/ai/settings';
import { ask, listen } from '../src/ai/gateway';
import { featureAction, featureSettings } from '../src/ai/feature-settings';
import { linkedAccounts, linkedAction, type LinkedOverview } from '../src/ai/linked/accounts';
import { openCredential, sealCredential } from '../src/ai/linked/credentials';
import { scoped } from '../src/db';

const services: { stop: () => Promise<unknown> }[] = [];
test.afterAll(() => Promise.all(services.map((service) => service.stop())));

// While another spec sets an AI of the service, that one would serve these businesses too.
takesTurns(test);

async function openCode() {
  const fake = await fakeOpenCode();
  services.push(fake);
  process.env.CRM_OPENCODE_URL = fake.origin;
  return fake;
}

const linkKey = (business: Shop, fake: FakeOpenCode, key = fake.goodKey, user = business.owner) =>
  linkedAccounts(user.id, business.id, linkedAction.parse({ action: 'key', key })) as Promise<any>;
const view = (business: Shop, user = business.owner) =>
  linkedAccounts(user.id, business.id) as Promise<LinkedOverview>;
const act = (business: Shop, fields: object, user = business.owner) =>
  linkedAccounts(user.id, business.id, linkedAction.parse(fields)) as Promise<any>;
const saveFeature = (business: Shop, fields: object, user = business.owner) =>
  featureSettings(user.id, business.id, featureAction.parse({ action: 'save', ...fields }));
const save = (business: Shop, fields: object, user = business.owner) =>
  featureSettings(user.id, business.id, featureAction.parse(fields));
const question = (prompt = 'Say pong') => ({
  system: 'Test system',
  prompt,
  schema: z.object({ word: z.string() }),
});
const audit = (business: Shop, sql: string, values: unknown[] = []) =>
  scoped('', business.id, (tx) => tx.query(sql, values));

async function expire(business: Shop) {
  await scoped('', business.id, async (tx) => {
    const row = (
      await tx.query<{ id: string; secret: string }>(
        "select id,secret from linked_accounts where provider='opencode'",
      )
    ).rows[0];
    const credential = await openCredential(business.id, row.id, row.secret);
    if (credential.kind !== 'oauth') throw new Error('Expected a sign-in credential');
    credential.expires = Date.now() - 1000;
    const sealed = await sealCredential(business.id, row.id, credential);
    await tx.query("update linked_accounts set secret=$2,expires_at=now()-interval '1 minute' where id=$1", [
      row.id,
      sealed,
    ]);
  });
}

test('linked account: a key links once, lists Go and Console chat models, and never comes back', async () => {
  const fake = await openCode();
  const owner = await person('OpenCode Owner');
  const manager = await person('OpenCode Manager');
  const agent = await person('OpenCode Agent');
  const business = await shop(owner, 'OpenCode key house');
  await business.join(manager, 'manager');
  await business.join(agent, 'agent');

  await expect(linkKey(business, fake, fake.goodKey, manager)).rejects.toMatchObject({ status: 403 });
  await expect(linkKey(business, fake, 'oc_sk_wrong_key_9999')).rejects.toMatchObject({ code: 'aiKey' });

  const linked = await linkKey(business, fake);
  expect(linked.account).toMatchObject({
    provider: 'opencode',
    kind: 'api_key',
    label: 'Personal',
    status: 'active',
    paused: false,
    keyHint: '0001',
  });
  expect(JSON.stringify(linked)).not.toContain(fake.goodKey);
  const ids = linked.models.map((model: any) => [model.id, model.tier, model.audio]);
  expect(ids).toEqual([
    ['glm-5.3-flash', 'go', false],
    ['mimo-v2.6-flash', 'go', true],
    ['mimo-v2.6-pro', 'go', true],
    ['paid-audio', 'console', true],
    ['paid-chat', 'console', false],
  ]);
  expect(linked.features).toHaveLength(8);
  expect(linked.features.every((row: any) => row.source === 'provision' && row.model === null)).toBe(true);

  const seenByManager = await view(business, manager);
  expect(seenByManager).toMatchObject({
    mayEdit: false,
    account: { status: 'active' },
    usage: [],
    meters: { weekly: { percent: 40 } },
  });
  await expect(linkedAccounts(agent.id, business.id)).rejects.toMatchObject({ status: 403 });
  await expect(act(business, { action: 'pause', paused: true }, manager)).rejects.toMatchObject({
    status: 403,
  });

  const stored = await business.query<{ secret: string }>('select secret from linked_accounts');
  expect(stored[0].secret).not.toContain(fake.goodKey);
  const trails = await business.query<{ action: string }>(
    "select action from tenant_audit where action like 'linked.%' order by action",
  );
  expect(trails.map(({ action }) => action)).toEqual(['linked.connected']);
});

test('features route through OpenCode without provision usage or caps, and voice uses audio chat models', async () => {
  const fake = await openCode();
  const owner = await person('OpenCode Routing');
  const business = await shop(owner, 'OpenCode routing house');
  await linkKey(business, fake);

  await expect(
    saveFeature(business, {
      feature: 'profile_trial',
      enabled: true,
      source: 'opencode',
      model: 'free-chat',
    }),
  ).rejects.toMatchObject({ code: 'aiModel' });
  await expect(
    saveFeature(business, {
      feature: 'transcribe_voice',
      enabled: true,
      source: 'opencode',
      model: 'paid-chat',
    }),
  ).rejects.toMatchObject({ code: 'aiModel' });
  await saveFeature(business, {
    feature: 'profile_trial',
    enabled: true,
    source: 'opencode',
    model: 'glm-5.3-flash',
  });

  const first = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(first).toMatchObject({ value: { word: 'pong' }, service: null });
  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0]).toMatchObject({ tier: 'go', model: 'glm-5.3-flash', auth: 'key' });
  expect(fake.calls[0].session).toMatch(/^ses_/);

  const usage = await business.query<any>('select * from linked_usage order by started_at');
  expect(usage).toHaveLength(1);
  expect(usage[0]).toMatchObject({
    feature: 'profile_trial',
    model_id: 'glm-5.3-flash',
    tier: 'go',
    state: 'done',
    input_tokens: 17,
    output_tokens: 3,
    billing_source: 'go-plus',
  });
  expect(Number(usage[0].cost)).toBe(0);
  expect(Number(usage[0].list_cost)).toBe(0.000012);
  expect(Number(usage[0].allowance)).toBe(0.000025);
  expect(await business.query('select 1 from ai_usage')).toHaveLength(0);

  // A Console (pay-as-you-go) model goes to the Console base, and the session id stays with its subject.
  await saveFeature(business, {
    feature: 'draft_reply',
    enabled: true,
    source: 'opencode',
    model: 'paid-chat',
  });
  const second = await ask(
    business.id,
    { feature: 'draft_reply', operation: 'draft', subject: business.conversation },
    question(),
  );
  expect(second.value).toEqual({ word: 'pong' });
  expect(fake.calls[1]).toMatchObject({ tier: 'console', model: 'paid-chat', auth: 'key' });
  const session = fake.calls[1].session;
  await ask(
    business.id,
    { feature: 'draft_reply', operation: 'draft', subject: business.conversation },
    question(),
  );
  expect(fake.calls[2].session).toBe(session);

  // Reply checks: the row is enabled through OpenCode too, and the legacy mirror follows for older screens.
  await saveFeature(business, {
    feature: 'check_reply',
    enabled: true,
    source: 'opencode',
    model: 'paid-chat',
    mode: 'silent',
  });
  const mirrors = await business.query<{ drafts: boolean; voice: boolean; checks: string }>(
    'select drafts,voice,checks from ai_settings',
  );
  expect(mirrors[0]).toMatchObject({ drafts: false, voice: false, checks: 'silent' });

  // Voice: an audio-capable Console model, transcript read from reasoning when content is empty.
  await saveFeature(business, {
    feature: 'transcribe_voice',
    enabled: true,
    source: 'opencode',
    model: 'paid-audio',
  });
  fake.transcriptIn = 'reasoning';
  fake.heard = 'اكتب هذه الملاحظة';
  const heard = await listen(business.id, crypto.randomUUID(), new Uint8Array(4500).fill(7), []);
  expect(heard).toMatchObject({ text: 'اكتب هذه الملاحظة', seconds: 3, service: null });
  const audioCall = fake.calls.at(-1)!;
  expect(audioCall).toMatchObject({ tier: 'console', model: 'paid-audio' });
  const parts = audioCall.body.messages[0].content;
  expect(parts[1].type).toBe('input_audio');
  expect(parts[1].input_audio.format).toBe('ogg');
  const voicing = await business.query<any>("select * from linked_usage where feature='transcribe_voice'");
  expect(voicing[0]).toMatchObject({ state: 'done', audio_seconds: 3 });

  const overview = await view(business);
  expect(overview.usage).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ feature: 'profile_trial', calls: 1, tokens: 20 }),
      expect.objectContaining({ feature: 'draft_reply', calls: 2 }),
      expect.objectContaining({ feature: 'transcribe_voice', calls: 1, seconds: 3 }),
    ]),
  );
  expect(overview.meters?.weekly?.percent).toBe(40);
});

test('device sign-in: poll, refresh rotation under concurrency, broken refresh, disconnect revokes', async () => {
  const fake = await openCode();
  const owner = await person('OpenCode Device');
  const business = await shop(owner, 'OpenCode device house');

  const started = await act(business, { action: 'start' });
  expect(started.url).toBe(
    `${fake.origin}/console/device?user_code=TEST-CODE&client_id=opencode-console-cli`,
  );
  expect(started.code).toBe('TEST-CODE');
  expect(started.state).toMatch(/^[0-9a-f-]{36}$/);
  const pendingRow = await business.query<{ secret: string }>('select secret from linked_sign_ins');
  expect(pendingRow[0].secret).not.toContain(fake.deviceCode);

  await expect(act(business, { action: 'poll', state: started.state })).resolves.toEqual({
    status: 'pending',
    slow: false,
  });
  fake.deviceSlow = true;
  await expect(act(business, { action: 'poll', state: started.state })).resolves.toEqual({
    status: 'pending',
    slow: true,
  });
  fake.deviceSlow = false;
  fake.deviceApproved = true;
  const polled = await act(business, { action: 'poll', state: started.state });
  expect(polled.status).toBe('connected');
  expect(polled.overview.account).toMatchObject({
    kind: 'oauth',
    label: 'Personal',
    status: 'active',
    keyHint: '',
  });
  expect(await business.query('select 1 from linked_sign_ins')).toHaveLength(0);
  await expect(act(business, { action: 'poll', state: started.state })).rejects.toMatchObject({
    code: 'aiSignIn',
  });

  await saveFeature(business, {
    feature: 'profile_trial',
    enabled: true,
    source: 'opencode',
    model: 'glm-5.3-flash',
  });
  await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(fake.calls[0]).toMatchObject({ tier: 'go', auth: 'oauth' });

  // Two calls at once on an expiring access token rotate the single-use refresh token only once.
  await expire(business);
  const before = fake.refreshes;
  const asks = await Promise.all([
    ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
    ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
  ]);
  expect(asks.map((one) => one.value)).toEqual([{ word: 'pong' }, { word: 'pong' }]);
  expect(fake.refreshes).toBe(before + 1);

  // A refresh the Console refuses marks the account for reconnection, with its configuration kept.
  await expire(business);
  fake.refreshTokens.clear();
  await expect(
    ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
  ).rejects.toMatchObject({ code: 'aiKey' });
  const broken = await business.query<any>(
    "select status,secret,failure from linked_accounts where provider='opencode'",
  );
  expect(broken[0]).toMatchObject({ status: 'needs_reconnect', secret: null, failure: 'aiKey' });
  const row = await business.query<any>("select * from ai_feature_settings where feature='profile_trial'");
  expect(row[0]).toMatchObject({ enabled: true, source: 'opencode', model_id: 'glm-5.3-flash' });
  const unusable = await view(business);
  expect(unusable.features.find((one: any) => one.feature === 'profile_trial')).toMatchObject({
    usable: false,
    reason: 'aiKey',
  });

  // Relinking by key restores the same row without touching the feature.
  await linkKey(business, fake);
  const restored = await view(business);
  expect(restored.account).toMatchObject({ status: 'active', kind: 'api_key' });
  await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());

  // Signing in again replaces the key; disconnecting that sign-in revokes it at OpenCode and clears the credential.
  const second = await act(business, { action: 'start' });
  fake.deviceApproved = true;
  await act(business, { action: 'poll', state: second.state });
  expect((await view(business)).account).toMatchObject({ kind: 'oauth', status: 'active' });
  const revokedBefore = fake.revocations;
  const gone = await act(business, { action: 'disconnect' });
  expect(fake.revocations).toBe(revokedBefore + 1);
  expect(gone.account).toMatchObject({ status: 'disconnected', paused: false });
  expect(gone.models).toEqual([]);
  expect(gone.features.find((one: any) => one.feature === 'profile_trial')).toMatchObject({
    enabled: true,
    source: 'opencode',
    model: 'glm-5.3-flash',
    usable: false,
    reason: 'aiNotConnected',
  });
  await expect(
    ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
  ).rejects.toMatchObject({ code: 'aiNotConnected' });
});

test('fallback: off by default, fires on outages and quota only, and pause stops the pool', async () => {
  const fake = await openCode();
  const provision = await fakeAi();
  services.push(provision);
  provision.reply = () => ({ word: 'from provision' });
  const owner = await person('OpenCode Fallback');
  const business = await shop(owner, 'OpenCode fallback house');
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
  await linkKey(business, fake);
  await saveFeature(business, {
    feature: 'profile_trial',
    enabled: true,
    source: 'opencode',
    model: 'glm-5.3-flash',
  });

  const busy = () => ({ status: 429, body: { error: { type: 'rate_limit', message: 'busy' } } });
  fake.chat = busy;
  await expect(
    ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
  ).rejects.toMatchObject({ code: 'aiBusy' });
  expect(provision.asked).toHaveLength(0);

  await save(business, { action: 'fallback', fallback: true });
  const fell = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
  expect(fell.value).toEqual({ word: 'from provision' });
  expect(provision.asked).toHaveLength(1);
  const used = await business.query<any>("select operation,state from ai_usage where operation<>'test'");
  expect(used).toEqual([{ operation: 'preview', state: 'done' }]);

  const cases: [string, object, string][] = [
    [
      'credit',
      { status: 402, body: { error: { type: 'invalid_request_error', message: 'balance is empty' } } },
      'aiCredit',
    ],
    [
      'entitlement',
      { status: 403, body: { error: { type: 'permission_error', message: 'Model access is disabled' } } },
      'aiModel',
    ],
    ['outage', { status: 500, body: { error: { message: 'down' } } }, 'aiUnavailable'],
  ];
  for (const [name, reply, code] of cases) {
    const before = provision.asked.length;
    fake.chat = () => reply as any;
    const result = await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());
    expect(result.value, name).toEqual({ word: 'from provision' });
    expect(provision.asked.length, name).toBe(before + 1);
    const last = await business.query<any>(
      'select failure from linked_usage order by started_at desc limit 1',
    );
    expect(last[0].failure, name).toBe(code);
  }

  // Refusals and unreadable answers do not spill onto our provision.
  for (const reply of [
    { status: 400, body: { error: { type: 'invalid_request_error', message: 'bad input' } } },
    { status: 200, body: { choices: [{ finish_reason: 'content-filter', message: { content: '' } }] } },
    { status: 200, body: { choices: [{ finish_reason: 'stop', message: { content: 'not json' } }] } },
  ]) {
    const before = provision.asked.length;
    fake.chat = () => reply as any;
    await expect(
      ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
    ).rejects.toBeInstanceOf(Error);
    expect(provision.asked.length).toBe(before);
  }
  fake.chat = () => undefined;

  // Pause is the owner's choice, so nothing falls back while it stands.
  await act(business, { action: 'pause', paused: true });
  const calls = fake.calls.length;
  const asked = provision.asked.length;
  await expect(
    ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
  ).rejects.toMatchObject({ code: 'aiPaused' });
  expect(fake.calls.length).toBe(calls);
  expect(provision.asked.length).toBe(asked);
  await act(business, { action: 'pause', paused: false });
  await ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question());

  // A selected model that disappears from the catalogue keeps the row and refuses with aiModel.
  await save(business, { action: 'fallback', fallback: false });
  fake.go = false;
  await act(business, { action: 'refresh' });
  const gone = await view(business);
  expect(gone.features.find((one: any) => one.feature === 'profile_trial')).toMatchObject({
    usable: false,
    reason: 'aiModel',
  });
  await expect(
    ask(business.id, { feature: 'profile_trial', operation: 'preview' }, question()),
  ).rejects.toMatchObject({ code: 'aiModel' });
});

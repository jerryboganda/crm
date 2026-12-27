import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { liveAgents } from './agent-shop';
import { passTopics } from './agent-pass';
import { fakeOpenCode } from './fake-opencode';
import { asOwner, takesTurns } from './people';
import { calibrations } from '../src/ai/calibration';
import { answersByItself } from '../src/ai/mode';
import { keepDraft } from '../src/ai/drafts';
import { ask, listen } from '../src/ai/gateway';
import { businessData, dataAction } from '../src/closure';
import { featureAction, featureSettings } from '../src/ai/feature-settings';
import { linkedAccounts, linkedAction, type LinkedOverview } from '../src/ai/linked/accounts';
import { sealCredential } from '../src/ai/linked/credentials';
import { aiAction, aiSettings } from '../src/ai/settings';
import { agentTopics, topicAction } from '../src/ai/topics';
import { versionsNow } from '../src/ai/versions';
import { scoped } from '../src/db';
import { migrate } from '../src/migrations';

takesTurns(test);
const { live, open, hears, chat: agentChat } = liveAgents(test);
type At = Awaited<ReturnType<typeof open>>;
const servers: { stop: () => Promise<unknown> }[] = [];
test.afterAll(() => Promise.all(servers.map((server) => server.stop())));

const linked = (at: At, action?: object) =>
  linkedAccounts(at.owner.id, at.workspace, action && linkedAction.parse(action)) as Promise<LinkedOverview>;
const feature = (at: At, fields: object) =>
  featureSettings(at.owner.id, at.workspace, featureAction.parse(fields));
const uses = (at: At, name: string, model: string | null, more: object = {}) =>
  feature(at, {
    ...{ action: 'save', feature: name, enabled: true },
    ...{ source: model ? 'opencode' : 'provision', model, ...more },
  });
const topics = (at: At) => agentTopics(at.owner.id, at.workspace);
const modelNow = async (at: At) => (await scoped('', at.workspace, versionsNow)).model;
const question = { system: 'Test', prompt: 'Say pong', schema: z.object({ word: z.string() }) };
const need = { feature: 'agent_reply', operation: 'agent' } as const;

/** A shop whose agent answers alone through its own service, with an OpenCode account linked beside it. */
async function opened(name: string) {
  const at = await open(name);
  const fake = await fakeOpenCode();
  servers.push(fake);
  process.env.CRM_OPENCODE_URL = fake.origin;
  await linked(at, { action: 'key', key: fake.goodKey });
  return { at, fake };
}

test('PH-Q3 · another model for the agent ends every pass, wherever that model is served', async () => {
  const { at } = await opened('Switched bikes');
  expect(await topics(at)).toMatchObject({ mode: 'automatic' });
  // The same choice once more changes nothing.
  await uses(at, 'agent_reply', null);
  expect(await topics(at)).toMatchObject({ mode: 'automatic' });

  await uses(at, 'agent_reply', 'glm-5.3-flash');
  expect(await topics(at)).toMatchObject({ mode: 'drafts', topics: [{ tested: false, approvedAt: null }] });

  await passTopics(at.workspace, { where: "route<>'team'" });
  await asOwner('update ai_settings set automatic=true where workspace_id=$1', [at.workspace]);
  expect(await topics(at)).toMatchObject({ mode: 'automatic' });
  await uses(at, 'agent_reply', 'paid-chat');
  expect(await topics(at)).toMatchObject({ mode: 'drafts', topics: [{ tested: false, approvedAt: null }] });
});

test('PH-Q3 · the test conversations are always answered by the model that answers customers', async () => {
  const { at, fake } = await opened('Same model bikes');
  await expect(uses(at, 'agent_test', 'paid-chat')).rejects.toMatchObject({ code: 'aiTestModel' });
  await uses(at, 'agent_reply', 'glm-5.3-flash');
  const row = (await linked(at)).features.find((one) => one.feature === 'agent_test');
  expect(row).toMatchObject({ source: 'opencode', model: 'glm-5.3-flash', usable: true });
  await ask(at.workspace, { feature: 'agent_test', operation: 'agent-test' }, question);
  expect(fake.calls.filter(({ path }) => path.includes('chat')).at(-1)).toMatchObject({
    model: 'glm-5.3-flash',
  });
  expect(await modelNow(at)).toContain('glm-5.3-flash');
  // It can still be switched off on its own.
  await uses(at, 'agent_test', 'glm-5.3-flash', { enabled: false });
  expect((await linked(at)).features.find((one) => one.feature === 'agent_test')).toMatchObject({
    enabled: false,
  });
});

test('PH-Q3 · an answer that nobody reads first never falls back to a model that was not tested', async () => {
  const { at, fake } = await opened('Steady model bikes');
  await uses(at, 'agent_reply', 'glm-5.3-flash');
  await feature(at, { action: 'fallback', fallback: true });
  at.service.reply = () => ({ word: 'from the other one' });
  fake.chat = () => ({ status: 500, body: { error: { message: 'down' } } });
  const before = at.service.asked.length;
  await expect(ask(at.workspace, { ...need, alone: true }, question)).rejects.toMatchObject({
    code: 'aiUnavailable',
  });
  expect(at.service.asked.length).toBe(before);
  // A suggestion is read by a person, so another model may write it.
  expect((await ask(at.workspace, need, question)).value).toEqual({ word: 'from the other one' });

  await asOwner("update linked_accounts set status='needs_reconnect',secret=null where workspace_id=$1", [
    at.workspace,
  ]);
  await expect(ask(at.workspace, { ...need, alone: true }, question)).rejects.toMatchObject({
    code: 'aiKey',
  });
});

test('PH-W1 · what the operator stops, and a plan that ended, stop a linked account as well', async () => {
  const { at, fake } = await opened('Held bikes');
  await uses(at, 'agent_reply', 'glm-5.3-flash');
  await uses(at, 'transcribe_voice', 'mimo-v2.6-flash');
  await ask(at.workspace, need, question);
  const calls = fake.calls.length;
  await asOwner(
    "insert into service_pauses (workspace_id,target,reason,paused_by) values ($1,'ai','Too many complaints','operator')",
    [at.workspace],
  );
  await expect(ask(at.workspace, need, question)).rejects.toMatchObject({ code: 'aiHeld' });
  expect(fake.calls.length).toBe(calls);
  await asOwner('delete from service_pauses where workspace_id=$1', [at.workspace]);
  expect((await ask(at.workspace, need, question)).value).toEqual({ word: 'pong' });

  // Paid by hand, and over for longer than the week that is allowed.
  await asOwner(
    `insert into subscriptions (workspace_id,customer_id,live,source,status,price_id,seats,period_start,period_end)
     values ($1,'manual:ended',true,'manual','active','by-hand',5,now()-interval '60 days',now()-interval '30 days')`,
    [at.workspace],
  );
  const asked = fake.calls.length;
  await expect(ask(at.workspace, need, question)).rejects.toMatchObject({ code: 'planEnded' });
  expect(fake.calls.length).toBe(asked);
});

test('PH-Q3 · removing a service that the agent does not use leaves the agent alone', async () => {
  const { at } = await opened('Two service bikes');
  await uses(at, 'agent_reply', 'glm-5.3-flash');
  await passTopics(at.workspace, { where: "route<>'team'" });
  await asOwner('update ai_settings set automatic=true where workspace_id=$1', [at.workspace]);
  const ai = (action: object) => aiSettings(at.owner.id, at.workspace, aiAction.parse(action));
  const waiting = () =>
    live.query<{ state: string }>(at.workspace, 'select state from messages where by_ai order by created_at');
  await asOwner(
    `insert into messages (workspace_id,id,conversation_id,direction,text,state,by_ai,automated)
     select workspace_id,gen_random_uuid(),id,'outgoing','Written by the agent','queued',true,true from conversations
     where workspace_id=$1 limit 1`,
    [at.workspace],
  );
  await asOwner(
    `insert into jobs (workspace_id,kind,subject) select workspace_id,'message.send',id::text from messages
     where workspace_id=$1 and by_ai on conflict do nothing`,
    [at.workspace],
  );
  await ai({ action: 'disconnect', purpose: 'text' });
  expect(await topics(at)).toMatchObject({ mode: 'automatic', topics: [{ tested: true }] });
  expect(await waiting()).toEqual([{ state: 'queued' }]);

  // Its own account is another matter: what waited stays here, and a new account has to earn the topics again.
  await linked(at, { action: 'disconnect' });
  expect(await waiting()).toEqual([{ state: 'failed' }]);
  expect(await topics(at)).toMatchObject({ mode: 'off', topics: [{ tested: false, approvedAt: null }] });
  expect(await live.query(at.workspace, 'select automatic from ai_settings')).toEqual([{ automatic: false }]);
});

test('PH-B02 · findings of a model that nobody measured go back to being a trial', async () => {
  const { at } = await opened('Measured bikes');
  await uses(at, 'check_reply', null, { mode: 'silent' });
  await asOwner("update ai_feature_settings set mode='on' where workspace_id=$1 and feature='check_reply'", [
    at.workspace,
  ]);
  await uses(at, 'check_reply', 'paid-chat', { mode: 'on' });
  expect((await linked(at)).features.find((one) => one.feature === 'check_reply')).toMatchObject({
    ...{ source: 'opencode', model: 'paid-chat', mode: 'silent' },
  });
  // The accuracy test measures the model that checks replies, so a pass of another one proves nothing.
  await expect(uses(at, 'check_reply', 'paid-chat', { mode: 'on' })).rejects.toMatchObject({
    code: 'aiNotMeasured',
  });
  await calibrations(at.owner.id, at.workspace, true);
  expect(await live.query(at.workspace, 'select model_id from ai_calibrations')).toEqual([
    { model_id: 'paid-chat' },
  ]);
});

test('PH-H7 · a server that ran linked accounts before the other steps of the same number still gets those', async () => {
  const names = readdirSync('migrations')
    .filter((file) => /^\d{3}-.+\.sql$/.test(file))
    .sort();
  const early = names.filter((file) => file < '170' || file === '170-linked-ai-accounts.sql');
  expect(early.length).toBeLessThan(names.length - 5);
  const db = await PGlite.create();
  await db.exec('create table schema_migrations (id text primary key)');
  for (const name of early) {
    await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
  }
  await db.transaction((tx) =>
    migrate({
      query: (sql, args) => tx.query(sql, args as unknown[]) as never,
      exec: (sql) => tx.exec(sql),
    }),
  );
  const { rows } = await db.query<{ id: string }>('select id from schema_migrations order by id');
  expect(rows.map(({ id }) => `${id}.sql`)).toEqual(names);
  await db.close();
});

const alone = (at: At) => scoped('', at.workspace, answersByItself);
/** The agent answers customers alone with a model of the linked account. */
async function onLinked(name: string) {
  const made = await opened(name);
  await uses(made.at, 'agent_reply', 'glm-5.3-flash');
  await passTopics(made.at.workspace, { where: "route<>'team'" });
  await asOwner('update ai_settings set automatic=true where workspace_id=$1', [made.at.workspace]);
  expect(await alone(made.at)).toBe(true);
  return made;
}

test('PH-Q3 · pausing everything stops the linked account too, and a new key does not lift a pause', async () => {
  const { at, fake } = await onLinked('Paused bikes');
  const ai = (paused: boolean) =>
    aiSettings(at.owner.id, at.workspace, aiAction.parse({ action: 'pause', paused }));
  await ai(true);
  expect(await alone(at)).toBe(false);
  expect(await topics(at)).toMatchObject({ mode: 'off', paused: true });
  const calls = fake.calls.length;
  await expect(ask(at.workspace, need, question)).rejects.toMatchObject({ code: 'aiPaused' });
  expect(fake.calls.length).toBe(calls);
  await ai(false);
  expect(await alone(at)).toBe(true);

  await linked(at, { action: 'pause', paused: true });
  expect((await linked(at, { action: 'key', key: fake.goodKey })).account).toMatchObject({ paused: true });
  expect(await alone(at)).toBe(false);
  // The same workspace at OpenCode, so what was tested is still what answers.
  await linked(at, { action: 'pause', paused: false });
  expect(await alone(at)).toBe(true);
  fake.orgId = 'org_of_somebody_else';
  await linked(at, { action: 'key', key: fake.goodKey });
  expect(await alone(at)).toBe(false);
  expect(await topics(at)).toMatchObject({ mode: 'drafts', topics: [{ tested: false, approvedAt: null }] });
});

test('PH-Q1 · off stays off when the account that was broken works again', async () => {
  const { at, fake } = await onLinked('Broken bikes');
  await asOwner("update linked_accounts set status='needs_reconnect',secret=null where workspace_id=$1", [
    at.workspace,
  ]);
  expect(await topics(at)).toMatchObject({ mode: 'off' });
  await agentTopics(at.owner.id, at.workspace, topicAction.parse({ action: 'mode', mode: 'off' }));
  await linked(at, { action: 'key', key: fake.goodKey });
  expect(await topics(at)).toMatchObject({ mode: 'off' });
  expect(await alone(at)).toBe(false);
});

test('PH-C10 · what a model thinks is never the certain words of a customer', async () => {
  const { at, fake } = await opened('Thinking bikes');
  await uses(at, 'transcribe_voice', 'mimo-v2.6-flash');
  const says = (message: object, finish = 'stop') =>
    (fake.chat = () => ({ status: 200, body: { choices: [{ finish_reason: finish, message }] } }));
  const hear = () => listen(at.workspace, crypto.randomUUID(), new Uint8Array([79, 103, 103, 83]), []);
  says({ content: 'I would like a bike' });
  expect(await hear()).toMatchObject({ text: 'I would like a bike', guessed: false });
  says({ content: '', reasoning: 'They want a bike' });
  expect(await hear()).toMatchObject({ text: 'They want a bike', guessed: true });
  says({ content: 'I would like a bi' }, 'length');
  expect(await hear()).toMatchObject({ guessed: true });
});

test('PH-H5 · what an old key still does changes nothing about the new one', async () => {
  const { at, fake } = await opened('Replaced bikes');
  await uses(at, 'agent_reply', 'glm-5.3-flash');
  let late: Promise<unknown> = Promise.resolve();
  fake.chat = () => ({ status: 401, body: { error: { message: 'old key' } } });
  // The new key arrives after the old one was used and before its refusal is noted.
  const old = await live.query<{ secret: string }>(at.workspace, 'select secret from linked_accounts');
  const calling = ask(at.workspace, need, question).catch((error) => error);
  late = linked(at, { action: 'key', key: fake.goodKey });
  await Promise.all([calling, late]);
  const now = await live.query<{ secret: string; status: string }>(
    at.workspace,
    'select secret,status from linked_accounts',
  );
  if (now[0].secret) expect(now[0].secret).not.toBe(old[0].secret);
  // A refusal of the key that is in use does end it.
  await linked(at, { action: 'key', key: fake.goodKey });
  await expect(ask(at.workspace, need, question)).rejects.toMatchObject({ code: 'aiKey' });
  expect(await live.query(at.workspace, 'select status,secret from linked_accounts')).toEqual([
    { status: 'needs_reconnect', secret: null },
  ]);
  // A refusal that says nothing about the key does not.
  await linked(at, { action: 'key', key: fake.goodKey });
  fake.chat = () => ({ status: 403, body: { error: { message: 'Blocked by a firewall' } } });
  await expect(ask(at.workspace, need, question)).rejects.toMatchObject({ code: 'aiRefused' });
  expect(await live.query(at.workspace, 'select status from linked_accounts')).toEqual([
    { status: 'active' },
  ]);
});

test('PH-H5 · closing a business takes its linked account away', async () => {
  const { at } = await onLinked('Closing bikes');
  const [{ name }] = (await asOwner('select name from workspaces where id=$1', [at.workspace])).rows as {
    name: string;
  }[];
  await businessData(at.owner.id, at.workspace, dataAction.parse({ action: 'close', name }));
  expect(
    (await asOwner('select status,secret from linked_accounts where workspace_id=$1', [at.workspace])).rows,
  ).toEqual([{ status: 'disconnected', secret: null }]);
  expect(await alone(at)).toBe(false);
});

test('PH-H6 · an account whose sign-in ended is told as trouble with AI, and connecting it again ends that', async () => {
  const { at, fake } = await onLinked('Troubled bikes');
  const trouble = async () =>
    (
      (await asOwner('select code from health_changes() where workspace_id=$1 and opened', [at.workspace]))
        .rows as {
        code: string;
      }[]
    ).map(({ code }) => code);
  expect(await trouble()).not.toContain('ai');
  await asOwner("update linked_accounts set status='needs_reconnect',secret=null where workspace_id=$1", [
    at.workspace,
  ]);
  expect(await trouble()).toContain('ai');
  await linked(at, { action: 'key', key: fake.goodKey });
  expect(await trouble()).not.toContain('ai');
  await asOwner(
    `insert into linked_usage (workspace_id,account_id,feature,model_id,tier,state,failure,finished_at)
     select workspace_id,id,'agent_reply','glm-5.3-flash','go','failed','aiCredit',now() from linked_accounts,generate_series(1,5)
     where workspace_id=$1`,
    [at.workspace],
  );
  expect(await trouble()).toContain('ai');
});

test('PH-Q3 · what another model suggested to staff is no example of the agent', async () => {
  const { at } = await opened('Two model bikes');
  await uses(at, 'draft_reply', 'glm-5.3-flash');
  await hears(at, 'Hello');
  const { id: chat } = await agentChat(at);
  const [{ id: asked }] = await live.query<{ id: string }>(
    at.workspace,
    "select id from messages where direction='incoming'",
  );
  const { topics: known } = (await topics(at)) as { topics: { id: string }[] };
  const kept = (by: string | null) =>
    scoped('', at.workspace, (tx) =>
      keepDraft(tx, at.workspace, {
        ...{ id: crypto.randomUUID(), conversation: chat, by, service: null, topicId: known[0].id },
        ...{ text: 'We have three.', language: 'en', sources: [], help: null, question: null },
        ...{ introducesAs: null, lookupMs: 0, totalMs: 0 },
        ...(by ? {} : { answers: asked }),
      }),
    );
  // What nobody asked for says which message it answers.
  await kept(at.owner.id);
  expect(await topics(at)).toMatchObject({ topics: [{ examples: 0 }] });
  await kept(null);
  expect(await topics(at)).toMatchObject({ topics: [{ examples: 1 }] });
});

test('PH-H5 · a refresh that is still under way brings no account back that was disconnected', async () => {
  test.skip(!process.env.CRM_TEST_OWNER_URL, 'needs two connections at once');
  const { at, fake } = await opened('Refreshed bikes');
  await uses(at, 'agent_reply', 'glm-5.3-flash');
  const [{ id }] = await live.query<{ id: string }>(at.workspace, 'select id from linked_accounts');
  fake.refreshTokens.add('rt_ending');
  const ending = await sealCredential(at.workspace, id, {
    ...{ kind: 'oauth', access: 'at_ended', refresh: 'rt_ending' },
    ...{ expires: Date.now() - 1000, orgId: fake.orgId },
  });
  await asOwner(
    "update linked_accounts set credential_kind='oauth',secret=$2,expires_at=now() where workspace_id=$1",
    [at.workspace, ending],
  );
  fake.whileRefreshing = async () => {
    await linked(at, { action: 'disconnect' });
  };
  await expect(ask(at.workspace, need, question)).rejects.toMatchObject({ code: 'aiUnavailable' });
  expect(fake.refreshes).toBe(1);
  expect(await live.query(at.workspace, 'select status,secret from linked_accounts')).toEqual([
    { status: 'disconnected', secret: null },
  ]);
});

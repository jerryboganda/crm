import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { fakeChatwoot } from './fake-chatwoot';
import { asOwner, person, takesTurns } from './people';
import { readAll } from './records-of';
import { catchUp } from '../src/catch-up';
import { channelAction, channelSettings } from '../src/channel-settings';
import { scoped } from '../src/db';
import { confirmHook, receiveWhatsapp } from '../src/history';
import { runJobs } from '../src/jobs';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { handlers } from '../src/worker';
import { actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);

let server: Awaited<ReturnType<typeof fakeChatwoot>>;
const calls: { path: string; token: string; body: any }[] = [];
let refuse: string | undefined;
const meta = createServer(async (request, response) => {
  let text = '';
  for await (const part of request) text += part;
  calls.push({ path: request.url!, token: request.headers.authorization ?? '', body: JSON.parse(text) });
  const bad = refuse && request.url!.endsWith(refuse);
  response.writeHead(bad ? 400 : 200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(bad ? { error: { code: 100 } } : { success: true }));
});

test.beforeAll(async () => {
  server = await fakeChatwoot('channels-platform-token');
  await new Promise<void>((resolve) => meta.listen(0, '127.0.0.1', resolve));
  process.env.CRM_CHATWOOT_URL = server.url;
  process.env.CRM_TELEGRAM_API = server.url;
  process.env.CRM_CHATWOOT_PUBLIC_URL = 'https://chat.example.test';
  process.env.CRM_CHATWOOT_PLATFORM_TOKEN = 'channels-platform-token';
  process.env.CRM_META_GRAPH_URL = `http://127.0.0.1:${(meta.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  for (const name of [
    'CRM_CHATWOOT_URL',
    'CRM_TELEGRAM_API',
    'CRM_CHATWOOT_PUBLIC_URL',
    'CRM_CHATWOOT_PLATFORM_TOKEN',
    'CRM_META_GRAPH_URL',
  ])
    delete process.env[name];
  await server.close();
  meta.close();
});

const work = async () => {
  for (let round = 0; round < 3; round++) await runJobs(handlers, 64);
};
async function shop(name: string) {
  const owner = await person(`${name} owner`);
  const { id: workspace } = (await actWorkspace(owner, '', {
    action: 'create',
    name,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  })) as { id: string };
  await work();
  const act = (action: object) => channelSettings(owner.id, workspace, channelAction.parse(action));
  return { owner, workspace, act };
}
const appSecret = 'a1b2c3d4'.repeat(4);
const signInWith = {
  CRM_META_APP_ID: '1234567890',
  CRM_META_CONFIG_ID: '9876543210',
  CRM_META_APP_SECRET: 'local-only-app-secret',
};
const number = () => `+2012${Math.floor(1e7 + Math.random() * 8.9e7)}`;
const whatsapp = (phone: string) => ({
  action: 'connect-whatsapp',
  name: 'Shop number',
  phone,
  phoneNumberId: '123456789',
  businessAccountId: '987654321',
  token: 'synthetic-provider-token',
  appSecret,
  number: { use: 'unused' },
});
const find = (settings: Awaited<ReturnType<typeof channelSettings>>, kind: string) =>
  settings.channels.find((channel) => channel.kind === kind)!;

test('0.02 · an owner connects channels, and every kind lists its keeper, approval and test account', async () => {
  const { owner, workspace, act } = await shop('Channel shop');
  await act({ action: 'connect-web', name: 'Website', site: 'https://shop.example.com', greeting: 'Hello' });
  await act({ action: 'connect-web', name: 'Website', site: 'https://shop.example.com', greeting: 'Hello' });
  await act({ action: 'connect-telegram', name: 'Bot', token: `1234567:${'A'.repeat(35)}` });
  const mail = { host: 'mail.example.com', port: 993, user: 'help', password: 'synthetic-password' };
  await act({
    action: 'connect-email',
    name: 'Help desk',
    address: 'Help@example.com',
    incoming: mail,
    outgoing: { ...mail, port: 587 },
  });
  const settings = await act({
    action: 'channel-access',
    kind: 'instagram',
    owner: owner.id,
    approval: 'submitted',
    testAccount: '@shop.test',
  });
  expect(settings.channels.map(({ kind, address }) => [kind, address])).toEqual([
    ['email', 'help@example.com'],
    ['telegram', 'bot_1234567'],
    ['test', null],
    ['web', 'https://shop.example.com'],
  ]);
  expect(find(settings, 'web').snippet).toContain('<script>');
  expect(settings.access).toHaveLength(7);
  expect(settings.access).toContainEqual({
    kind: 'instagram',
    owner: owner.id,
    approval: 'submitted',
    testAccount: '@shop.test',
  });
  expect(settings.access.filter(({ approval }) => approval === 'none')).toHaveLength(6);
  const stored = await scoped('', workspace, async (tx) =>
    Promise.all(['channels', 'jobs', 'tenant_audit'].map((table) => tx.query(`select * from ${table}`))),
  );
  expect(JSON.stringify([settings, stored])).not.toMatch(/synthetic-password|A{35}/);

  const agent = await person('Channel agent');
  await asOwner("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'agent','Agent')", [
    workspace,
    agent.id,
  ]);
  await expect(channelSettings(agent.id, workspace)).rejects.toMatchObject({ status: 403 });
  for (const host of ['127.0.0.1', 'localhost', 'db.internal', 'chatwoot'])
    expect(
      channelAction.safeParse({
        action: 'connect-email',
        name: 'x',
        address: 'a@example.com',
        incoming: { ...mail, host },
        outgoing: mail,
      }).success,
      host,
    ).toBe(false);
});

test('S1.07 · a number another business holds is refused, and removing it lets the next owner connect', async () => {
  const [first, second] = [await shop('Number one'), await shop('Number two')];
  const phone = number();
  const connected = await first.act(whatsapp(phone));
  await expect(second.act(whatsapp(phone))).rejects.toMatchObject({ code: 'channelRefused' });
  await first.act({ action: 'remove-channel', id: find(connected, 'whatsapp').id });
  await work();
  await catchUp({ workspace_id: first.workspace } as never);
  expect(find(await channelSettings(first.owner.id, first.workspace), 'whatsapp')).toBeUndefined();
  expect(find(await second.act(whatsapp(phone)), 'whatsapp').address).toBe(phone);
});

test('B.059 · signing in with Meta connects a number, renews it, and never takes one from another business', async () => {
  const [first, second] = [await shop('Sign-in one'), await shop('Sign-in two')];
  const phone = number();
  const back = (code: string, channel: string | null = null, phoneApp = false) => ({
    action: 'sign-in-whatsapp',
    code,
    businessAccountId: '987654321',
    phoneNumberId: phoneApp ? null : '123456789',
    phoneApp,
    channel,
    number: phoneApp ? { use: 'stays' } : { use: 'unused' },
  });
  server.signIns.set('code-one', phone);
  expect((await channelSettings(first.owner.id, first.workspace)).signIn).toBeNull();
  await expect(first.act(back('code-one'))).rejects.toMatchObject({ code: 'signInOff' });
  Object.assign(process.env, signInWith);
  try {
    const joined = await first.act(back('code-one', null, true));
    const channel = find(joined, 'whatsapp');
    expect([channel.address, channel.state]).toEqual([phone, 'connected']);
    expect(joined.signIn).toMatch(/^http/);
    expect(JSON.stringify(joined)).not.toContain('key-from');

    // A code works once, and a number that is taken stays where it is.
    await expect(first.act(back('code-one'))).rejects.toMatchObject({ code: 'signInRefused' });
    server.signIns.set('code-two', phone);
    await expect(second.act(back('code-two'))).rejects.toMatchObject({ code: 'signInRefused' });
    await expect(second.act(back('code-two', channel.id))).rejects.toMatchObject({ code: 'missing' });
    expect(find(await channelSettings(second.owner.id, second.workspace), 'whatsapp')).toBeUndefined();

    // Meta ends old sign-ins. The same number comes back on the same channel, with its name and team kept.
    await first.act({ action: 'channel', id: channel.id, name: 'Front desk', team: null });
    const inbox = server.items.inboxes.find(({ phone_number }) => phone_number === phone)!;
    inbox.reauthorization_required = true;
    await catchUp({ workspace_id: first.workspace } as never);
    expect(find(await channelSettings(first.owner.id, first.workspace), 'whatsapp').state).toBe('attention');
    server.signIns.set('code-three', number());
    await expect(first.act(back('code-three', channel.id))).rejects.toMatchObject({ code: 'signInRefused' });
    server.signIns.set('code-four', phone);
    const renewed = await first.act(back('code-four', channel.id));
    expect(renewed.channels.filter(({ kind }) => kind === 'whatsapp')).toMatchObject([
      { id: channel.id, name: 'Front desk', state: 'connected' },
    ]);
    expect(inbox.provider_config.api_key).toBe('key-from-code-four');

    const agent = await person('Sign-in agent');
    await asOwner("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'agent','Agent')", [
      first.workspace,
      agent.id,
    ]);
    await expect(
      channelSettings(agent.id, first.workspace, channelAction.parse(back('code-five'))),
    ).rejects.toMatchObject({ status: 403 });
    const kept = await scoped('', first.workspace, async (tx) =>
      Promise.all(['channels', 'jobs', 'tenant_audit'].map((table) => tx.query(`select * from ${table}`))),
    );
    expect(JSON.stringify(kept)).not.toMatch(/code-(one|two|three|four|five)/);
  } finally {
    for (const name of Object.keys(signInWith)) delete process.env[name];
  }
});

const signed = (body: string, secret = appSecret) =>
  new Request('http://127.0.0.1/hook', {
    headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` },
  });
const chunk = (history: object, extra: object[] = []) =>
  JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: '987654321', changes: [{ field: 'history', value: { history: [history] } }, ...extra] }],
  });

async function importing(name: string) {
  const at = await shop(name);
  const channel = find(await at.act(whatsapp(number())), 'whatsapp').id;
  calls.length = 0;
  await at.act({ action: 'import-history', id: channel, agreed: true });
  await work();
  const history = async () => find(await channelSettings(at.owner.id, at.workspace), 'whatsapp').history!;
  const { id } = await history();
  const receive = (body: string, secret?: string) =>
    receiveWhatsapp(at.workspace, id, signed(body, secret), Buffer.from(body));
  return { ...at, channel, id, history, receive };
}

test('S2.06 · an authorised import stores past chats once and starts nothing', async () => {
  const at = await importing('History shop');
  expect(calls.map(({ path }) => path)).toEqual([
    '/987654321/subscribed_apps',
    '/123456789',
    '/123456789/smb_app_data',
  ]);
  expect(calls[2]).toMatchObject({
    token: 'Bearer synthetic-provider-token',
    body: { messaging_product: 'whatsapp', sync_type: 'history' },
  });
  const { verify_token } = calls[1].body.webhook_configuration;
  const confirm = (token: string) =>
    confirmHook(
      at.workspace,
      at.id,
      new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '42' }),
    );
  expect(await (await confirm(verify_token)).text()).toBe('42');
  await expect(confirm('guess')).rejects.toMatchObject({ status: 403 });
  await expect(at.act({ action: 'import-history', id: at.channel, agreed: true })).rejects.toMatchObject({
    code: 'historyAsked',
  });

  const month = Math.floor(Date.now() / 1000) - 30 * 86_400;
  const thread = (id: string) => ({
    id,
    messages: [
      {
        from: '201000000009',
        id: 'wamid.one',
        timestamp: String(month),
        type: 'text',
        text: { body: 'Old question' },
      },
      {
        from: '201200000000',
        id: 'wamid.two',
        timestamp: String(month + 60),
        type: 'text',
        text: { body: 'Old answer' },
        history_context: { status: 'READ' },
      },
      { from: '201000000009', id: 'wamid.three', timestamp: String(month + 90), type: 'media_placeholder' },
    ],
  });
  const second = chunk({
    metadata: { phase: 1, chunk_order: 2, progress: 100 },
    threads: [thread('201000000009')],
  });
  await at.receive(chunk({ metadata: { progress: 40 }, threads: [{ ...thread('120363-group@g.us') }] }));
  expect(await at.history()).toMatchObject({ state: 'running', progress: 40, messages: 0 });
  await at.receive(second);
  await at.receive(second);
  expect(await at.history()).toMatchObject({ state: 'done', progress: 100, messages: 3 });
  await expect(at.receive(second, 'wrong-secret')).rejects.toMatchObject({ status: 401 });

  const [record] = (await readAll(at.owner.id, at.workspace)).filter(({ conversation }) => conversation.kind);
  expect(record.messages.map(({ text, direction, imported }) => [text, direction, imported])).toEqual([
    ['Old question', 'incoming', true],
    ['Old answer', 'outgoing', true],
    ['', 'incoming', true],
  ]);
  expect(record.messages[2].files).toMatchObject([{ failure: 'historyFile' }]);
  const summary = await readWorkspace(at.owner.id, at.workspace);
  expect(summary.notices).toEqual([]);
  const quiet = await scoped('', at.workspace, async (tx) => ({
    alerts: (
      await tx.query(
        'select 1 from inbox_escalations e join conversations c on c.id=e.conversation_id where c.imported',
      )
    ).rows,
    sends: (await tx.query("select 1 from jobs where kind in ('message.send','away.reply','queue.drain')"))
      .rows,
    chat: (await tx.query('select waiting_since,first_reply_at,assignee from conversations where imported'))
      .rows,
  }));
  expect(quiet).toEqual({
    alerts: [],
    sends: [],
    chat: [{ waiting_since: null, first_reply_at: null, assignee: null }],
  });
  const wide = new URLSearchParams({
    from: new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10),
    through: new Date().toISOString().slice(0, 10),
  });
  const report = await overview(at.owner.id, at.workspace, reportFilters(wide));
  expect(report.buckets.reduce((sum, { enquiries }) => sum + Number(enquiries), 0)).toBe(1);

  const live = server.items.inboxes.at(-1)!;
  const chat = server.chat(live.account_id, live.id, {
    id: 77,
    name: 'Old friend',
    phone_number: '+201000000009',
  });
  server.addMessage(chat, { content: 'Old question', source_id: 'wamid.one' });
  server.addMessage(chat, { content: 'I am back' });
  await catchUp({ workspace_id: at.workspace } as never);
  const again = (await readAll(at.owner.id, at.workspace)).filter(({ conversation }) => conversation.kind);
  expect(again).toHaveLength(1);
  expect(again[0].messages.map(({ text }) => text)).toEqual(['Old question', 'Old answer', '', 'I am back']);
  // Only the message that arrived after connecting is new work.
  const [revived] = await scoped(
    '',
    at.workspace,
    async (tx) =>
      (
        await tx.query<{ waiting: boolean }>(
          'select waiting_since is not null waiting from conversations where id=$1',
          [again[0].conversation.id],
        )
      ).rows,
  );
  expect(revived).toEqual({ waiting: true });
});

test('S2.06 · a refusal by the number’s owner is shown, and other deliveries still reach the message server', async () => {
  const at = await importing('Refusing shop');
  const other = { field: 'messages', value: { messages: [{ id: 'wamid.live' }] } };
  await at.receive(chunk({ errors: [{ code: 2593109, title: 'History sync is turned off' }] }, [other]));
  expect(await at.history()).toMatchObject({ state: 'refused', failure: 'historyDeclined', messages: 0 });
  expect(server.relayed.at(-1)).toMatchObject({
    url: expect.stringMatching(/^\/webhooks\/whatsapp\/\+2012/),
    body: { entry: [{ changes: [{ field: 'history' }, { field: 'messages' }] }] },
  });

  refuse = '/smb_app_data';
  const second = await importing('Late shop');
  refuse = undefined;
  expect(await second.history()).toMatchObject({ state: 'failed', failure: 'historyRefused' });
  // Meta cannot open the private address this app uses, so it is given the public one.
  expect(calls.at(-1)!.body.webhook_configuration.override_callback_uri).toMatch(
    /^https:\/\/chat\.example\.test\/webhooks\/whatsapp\//,
  );
  await asOwner("update channels set connected_at=now()-interval '2 days' where id=$1", [second.channel]);
  await expect(
    second.act({ action: 'import-history', id: second.channel, agreed: true }),
  ).rejects.toMatchObject({
    code: 'historyLate',
  });
});

test('C5 · a Telegram bot that another system uses is left alone unless the owner says to move it', async () => {
  const { act } = await shop('Bot shop');
  const token = `7654321:${'D'.repeat(35)}`;
  const connect = { action: 'connect-telegram', name: 'Sales bot', token };
  server.botHooks.set(token, 'https://bots.example.org/hook');
  const before = server.requests.length;
  await expect(act(connect)).rejects.toMatchObject({ code: 'botInUse' });
  // Nothing was asked of the message server, so the other system still gets the bot's messages.
  expect(server.requests.slice(before).filter(({ call }) => call.startsWith('POST'))).toEqual([]);
  const settings = await act({ ...connect, takeOver: true });
  expect(settings.channels.filter(({ kind }) => kind === 'telegram')).toHaveLength(1);
});

import { expect, test } from '@playwright/test';
import { liveShops } from './live-shop';
import { asOwner, takesTurns, type User } from './people';
import { readAll } from './records-of';
import { catchUp } from '../src/catch-up';
import { channelAction, channelSettings, type ChannelSettings } from '../src/channel-settings';
import { readConversation } from '../src/records';
import { actWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
type Shop = Awaited<ReturnType<typeof live.shop>>;

const by =
  ({ workspace }: Shop, who: User) =>
  (action: object) =>
    channelSettings(who.id, workspace, channelAction.parse(action));
const act = (at: Shop, action: object) => by(at, at.owner)(action);
const phone = () => `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`;
const keys = (number: string, plan: object) => ({
  action: 'connect-whatsapp',
  name: 'Second number',
  phone: number,
  phoneNumberId: '123456789',
  businessAccountId: '987654321',
  token: 'synthetic-provider-token',
  appSecret: 'a1b2c3d4'.repeat(4),
  number: plan,
});
const view = (at: Shop) => channelSettings(at.owner.id, at.workspace);
const whatsapp = (settings: ChannelSettings) => settings.channels.find(({ kind }) => kind === 'whatsapp')!;
const states = (settings: ChannelSettings) =>
  Object.fromEntries(whatsapp(settings).checks[0].steps.map(({ step, state }) => [step, state]));

test('PH-H1 · a channel is pending until a person has seen all six steps work, with the message behind each', async () => {
  const at = await live.shop('Proof shop');
  const { id } = whatsapp(await view(at));
  const check = (step: string, worked = true, note = '') =>
    act(at, { action: 'check-channel', id, step, surface: null, worked, note });

  expect(states(await view(at))).toEqual({
    ...{ in: 'waiting', text: 'waiting', image: 'waiting' },
    ...{ name: 'ready', phone: 'waiting', failure: 'waiting' },
  });
  expect(whatsapp(await view(at)).checks[0]).toMatchObject({
    proven_at: null,
    account: at.inbox.phone_number,
  });
  // Nobody can confirm what never happened, and a step that went wrong needs words.
  await expect(check('in')).rejects.toMatchObject({ code: 'checkNoProof' });
  await expect(check('in', false)).rejects.toMatchObject({ code: 'checkNote' });

  const { event } = await at.says('Do you have this in blue?');
  await at.deliver(event);
  const { id: answer } = await live.reply(at, 'Yes, we do.');
  await live.work();
  // Sent is not yet arrived.
  expect(states(await view(at))).toMatchObject({ in: 'ready', text: 'waiting' });
  await live.arrive(at);
  expect(states(await view(at))).toMatchObject({
    in: 'ready',
    text: 'ready',
    phone: 'ready',
    image: 'waiting',
  });
  const ready = whatsapp(await view(at)).checks[0].steps.find(({ step }) => step === 'text')!;
  expect(ready.proof).toMatchObject({ message: answer, conversation: (await live.only(at)).conversation.id });

  await live.query(
    at.workspace,
    `insert into attachments (workspace_id,id,conversation_id,message_id,uploaded_by,name,media_type,byte_count,ready_at)
     select workspace_id,gen_random_uuid(),conversation_id,id,actor,'bag.png','image/png',10,now() from messages where id=$1`,
    [answer],
  );
  const lost = await live.reply(at, 'This one cannot arrive.');
  await live.work();
  const sent = live.server.messages.find(({ content }) => content === 'This one cannot arrive.')!;
  Object.assign(sent, { status: 'failed', content_attributes: { external_error: '131026: Undeliverable' } });
  const chat = live.server.conversations.find(({ id }) => id === sent.conversation_id)!;
  await at.deliver(live.server.event('message_updated', chat, sent));
  expect((await live.state(at, lost.id)).failure).toBe('refused:131026');

  for (const step of ['in', 'text', 'image', 'phone', 'failure']) await check(step);
  expect(whatsapp(await view(at)).checks[0].proven_at).toBeNull();
  await check('name', false, 'The customer saw an old name.');
  expect(states(await view(at)).name).toBe('failed');
  const done = whatsapp(await check('name')).checks[0];
  expect(done.proven_at).not.toBeNull();
  expect(done.steps.every(({ by, at }) => by && at)).toBe(true);
  // What showed a step stays one press away after it was confirmed, in the list too.
  const { conversation } = await live.only(at);
  expect(done.steps.find(({ step }) => step === 'text')!.proof).toMatchObject({
    message: answer,
    conversation: conversation.id,
  });
  expect(done.past.find(({ step }) => step === 'text')!.conversation).toBe(conversation.id);
  // The defect, its fix and the new try stay in order.
  expect(done.past.filter(({ step }) => step === 'name')).toMatchObject([
    { worked: true, account: at.inbox.phone_number },
    { worked: false, note: 'The customer saw an old name.' },
  ]);

  const again = whatsapp(await act(at, { action: 'restart-checks', id })).checks[0];
  expect(again.proven_at).toBeNull();
  expect(again.steps.find(({ step }) => step === 'in')!.state).toBe('waiting');
  expect(again.past).toHaveLength(7);
  // Nothing about it stops the work.
  await live.reply(at, 'We still answer.');
  await live.work();
  expect(live.sentTimes('We still answer.')).toBe(1);
});

test('PH-H1 · only an owner checks a channel, another account behind it starts it again, and forgetting a customer empties the note', async () => {
  const at = await live.shop('Guard shop');
  const { id } = whatsapp(await view(at));
  const agent = await live.colleague(at, 'Guard agent', 'manager');
  const step = { action: 'check-channel', id, step: 'in', surface: null, worked: true, note: 'Mona wrote' };
  await at.deliver((await at.says('Hello')).event);
  await expect(by(at, agent)(step)).rejects.toMatchObject({ status: 403 });
  await expect(act(at, { ...step, surface: 'instagram' })).rejects.toMatchObject({ code: 'closed' });
  const other = await live.shop('Guard neighbour');
  await expect(act(other, step)).rejects.toMatchObject({ code: 'missing' });
  await act(at, step);
  expect(states(await view(at)).in).toBe('passed');

  const { conversation } = await live.only(at);
  await asOwner('update conversations set erased_at=now() where id=$1', [conversation.id]);
  expect(whatsapp(await view(at)).checks[0].past).toMatchObject([{ step: 'in', note: null }]);

  at.inbox.phone_number = phone();
  await catchUp({ workspace_id: at.workspace } as never);
  expect(states(await view(at)).in).toBe('waiting');
});

test('PH-C14 · a number is asked about before it is touched, and moving one needs a recorded approval', async () => {
  const at = await live.shop('Number shop');
  const { number: _, ...unasked } = keys(phone(), { use: 'stays' });
  expect(channelAction.safeParse(unasked).success).toBe(false);
  for (const plan of [{ use: 'moves' }, { use: 'moves', approvedBy: 'Salma Adel', agreed: false }])
    expect(channelAction.safeParse(keys(phone(), plan)).success).toBe(false);

  // The approval is on record even when connecting fails after it.
  const taken = await live.shop('Number neighbour');
  const plan = { use: 'moves', approvedBy: 'Salma Adel', agreed: true };
  await expect(act(at, keys(taken.inbox.phone_number, plan))).rejects.toMatchObject({
    code: 'channelRefused',
  });
  const moves = () =>
    live.query(
      at.workspace,
      'select phone,approver,recorded_by,channel_id from number_moves order by recorded_at',
    );
  expect(await moves()).toEqual([
    { phone: taken.inbox.phone_number, approver: 'Salma Adel', recorded_by: at.owner.id, channel_id: null },
  ]);

  const mine = phone();
  const settings = await act(at, keys(mine, plan));
  const moved = settings.channels.find(({ address }) => address === mine)!;
  expect(moved.phone_use).toBe('moves');
  expect(moved.move).toMatchObject({ approver: expect.any(String), at: expect.any(String) });
  expect((await moves())[1]).toMatchObject({ phone: mine, channel_id: moved.id });

  // A number that was here before the question existed can be described later.
  const old = settings.channels.find(({ address }) => address === at.inbox.phone_number)!;
  expect(old.phone_use).toBeNull();
  const said = await act(at, { action: 'channel-number', id: old.id, number: { use: 'stays' } });
  expect(said.channels.find(({ id }) => id === old.id)!.phone_use).toBe('stays');
  // Only the app on the phone can prove a number that stays there.
  await at.deliver((await at.says('Hi')).event);
  await live.reply(at, 'From this service');
  await live.work();
  await live.arrive(at);
  const steps = async () => (await view(at)).channels.find(({ id }) => id === old.id)!.checks[0].steps;
  expect((await steps()).find(({ step }) => step === 'phone')!.state).toBe('waiting');
  const chat = live.server.chat(at.account, at.inbox.id, at.customer);
  const echo = live.server.addMessage(chat, {
    content: 'From the phone',
    message_type: 'outgoing',
    status: 'sent',
    content_attributes: { external_echo: true },
  });
  await at.deliver(live.server.event('message_created', chat, echo));
  expect((await steps()).find(({ step }) => step === 'phone')!.state).toBe('ready');
});

test('PH-C14 · signing in stops before the number is registered when it would leave a phone it should stay on', async () => {
  const at = await live.shop('Coexist shop');
  const number = phone();
  live.server.signIns.set('coexist-code', number);
  const back = (more: object) => ({
    ...{ action: 'sign-in-whatsapp', code: 'coexist-code', businessAccountId: '987654321' },
    ...{ phoneNumberId: null, phoneApp: false, channel: null },
    ...more,
  });
  const settings = {
    CRM_META_APP_ID: '1234567890',
    CRM_META_CONFIG_ID: '9876543210',
    CRM_META_APP_SECRET: 'local-only-app-secret',
  };
  Object.assign(process.env, settings);
  try {
    await expect(act(at, back({}))).rejects.toMatchObject({ code: 'numberAsk' });
    await expect(act(at, back({ number: { use: 'stays' } }))).rejects.toMatchObject({
      code: 'numberWouldMove',
    });
    // The code was never used, so the same sign-in still works.
    const joined = await act(at, back({ phoneApp: true, number: { use: 'stays' } }));
    expect(joined.channels.find(({ address }) => address === number)!.phone_use).toBe('stays');
  } finally {
    for (const name of Object.keys(settings)) delete process.env[name];
  }
});

test('PH-C14 · signing in again never takes a number off the phone it stays on, and asks when nobody has said', async () => {
  const at = await live.shop('Renewed coexist shop');
  const { id } = whatsapp(await view(at));
  live.server.signIns.set('again-code', at.inbox.phone_number);
  const again = (more: object = {}) => ({
    ...{ action: 'sign-in-whatsapp', code: 'again-code', businessAccountId: '987654321' },
    ...{ phoneNumberId: '123456789', phoneApp: false, channel: id },
    ...more,
  });
  const settings = {
    CRM_META_APP_ID: '1234567890',
    CRM_META_CONFIG_ID: '9876543210',
    CRM_META_APP_SECRET: 'local-only-app-secret',
  };
  Object.assign(process.env, settings);
  try {
    await expect(act(at, again())).rejects.toMatchObject({ code: 'numberAsk' });
    await act(at, { action: 'channel-number', id, number: { use: 'stays' } });
    await expect(act(at, again())).rejects.toMatchObject({ code: 'numberWouldMove' });
    // The code was not used up by either, and the app's own number goes through.
    expect(whatsapp(await act(at, again({ phoneApp: true }))).phone_use).toBe('stays');
    live.server.signIns.set('again-code', at.inbox.phone_number);
    await act(at, { action: 'channel-number', id, number: { use: 'unused' } });
    expect(whatsapp(await act(at, again())).phone_use).toBe('unused');
  } finally {
    for (const name of Object.keys(settings)) delete process.env[name];
  }
});

test('PH-H1 · a number that now stays on its phone, and an account with a new name, have to be seen again', async () => {
  const at = await live.shop('Changed shop');
  const { id } = whatsapp(await view(at));
  const check = (step: string) =>
    act(at, { action: 'check-channel', id, step, surface: null, worked: true, note: '' });
  await at.deliver((await at.says('Hello')).event);
  await check('in');
  await check('name');
  // Naming no phone changes nothing about what was seen.
  await act(at, { action: 'channel-number', id, number: { use: 'unused' } });
  expect(states(await view(at))).toMatchObject({ in: 'passed', name: 'passed' });
  await live.query(at.workspace, "update channels set address='+201099999999' where id=$1", [id]);
  expect(states(await view(at))).toMatchObject({ in: 'passed', name: 'ready' });
  await act(at, { action: 'channel-number', id, number: { use: 'stays' } });
  expect(states(await view(at))).toMatchObject({ in: 'waiting', phone: 'waiting' });
});

test('PH-C6 · TikTok is off with a reason and a date, and the owner can write their own', async () => {
  const at = await live.shop('Clip shop');
  const card = (settings: ChannelSettings) => settings.access.find(({ kind }) => kind === 'tiktok')!;
  expect(card(await view(at))).toEqual({
    ...{ kind: 'tiktok', owner: null, approval: 'none', testAccount: null },
    checkedOn: '2026-12-25',
  });
  const base = {
    action: 'channel-access',
    kind: 'tiktok',
    owner: null,
    approval: 'refused',
    testAccount: '',
  };
  const saved = card(await act(at, { ...base, reason: 'The account is registered in a closed region.' }));
  const { today } = (
    await live.query<{ today: string }>(
      at.workspace,
      "select (now() at time zone 'Africa/Cairo')::date::text today",
    )
  )[0];
  expect(saved).toMatchObject({ reason: 'The account is registered in a closed region.', checkedOn: today });
  // Saving the rest of the card later keeps the reason and its date.
  expect(card(await act(at, base))).toMatchObject({ reason: saved.reason, checkedOn: today });

  // One that an operator opened on the message server is shown for what it is, with TikTok's own two days to answer.
  const inbox = live.server.addInbox(at.account, {
    ...{ name: 'Clip account', channel_type: 'Channel::Tiktok', business_id: 'clip-business' },
  });
  await catchUp({ workspace_id: at.workspace } as never);
  const channel = (await view(at)).channels.find(({ kind }) => kind === 'tiktok')!;
  expect(channel.address).toBe('Clip account');
  const chat = live.server.chat(at.account, inbox.id, { ...at.customer, id: 77, phone_number: undefined });
  const old = new Date(Date.now() - 30 * 3_600_000);
  await live.query(at.workspace, "update channels set connected_at=now()-interval '9 days' where id=$1", [
    channel.id,
  ]);
  await at.deliver(
    live.server.event(
      'message_created',
      chat,
      live.server.addMessage(chat, { content: 'Hi', created_at: old }),
    ),
  );
  const { conversation } = await live.only(at);
  const read = await readConversation(at.owner.id, at.workspace, conversation.id);
  expect(new Date(read.conversation.window_until!).getTime()).toBeGreaterThan(Date.now() + 17 * 3_600_000);
});

test('PH-C6 · the greeting of the website chat changes on the message server first', async () => {
  const at = await live.shop('Greeting shop');
  const web = {
    action: 'connect-web',
    name: 'Website',
    site: 'https://greeting.example.com',
    greeting: 'Hello',
  };
  const site = (settings: ChannelSettings) => settings.channels.find(({ kind }) => kind === 'web')!;
  const first = site(await act(at, web));
  expect(first.greeting).toBe('Hello');
  const inbox = live.server.items.inboxes.find(({ website_url }) => website_url === web.site)!;
  const changed = await act(at, { action: 'channel-greeting', id: first.id, greeting: 'We answer today' });
  expect([site(changed).greeting, inbox.welcome_tagline]).toEqual(['We answer today', 'We answer today']);
  await expect(
    act(at, { action: 'channel-greeting', id: whatsapp(changed).id, greeting: 'x' }),
  ).rejects.toMatchObject({ code: 'missing' });
  // Words that somebody changed on the message server show up here.
  inbox.welcome_tagline = 'Changed there';
  await catchUp({ workspace_id: at.workspace } as never);
  expect(site(await view(at)).greeting).toBe('Changed there');
  live.server.items.inboxes.splice(live.server.items.inboxes.indexOf(inbox), 1);
  await expect(
    act(at, { action: 'channel-greeting', id: first.id, greeting: 'Too late' }),
  ).rejects.toMatchObject({ code: 'channelGone' });
});

test('PH-C4 · new keys go to the channel that is already here, with its chats', async () => {
  const at = await live.shop('Renewal shop');
  await at.deliver((await at.says('Before the new key')).event);
  const { id } = whatsapp(await view(at));
  at.inbox.reauthorization_required = true;
  await catchUp({ workspace_id: at.workspace } as never);
  expect(whatsapp(await view(at)).state).toBe('attention');
  const renewed = await act(at, keys(at.inbox.phone_number, { use: 'unused' }));
  expect(renewed.channels.filter(({ kind }) => kind === 'whatsapp')).toMatchObject([
    { id, state: 'connected' },
  ]);
  expect(at.inbox.provider_config).toMatchObject({ api_key: 'synthetic-provider-token' });
  await at.deliver((await at.says('After the new key')).event);
  expect((await live.only(at)).conversation).toBeTruthy();

  const bot = { action: 'connect-telegram', name: 'Bot', token: `2234567:${'B'.repeat(35)}` };
  const telegram = (settings: ChannelSettings) => settings.channels.filter(({ kind }) => kind === 'telegram');
  const [first] = telegram(await act(at, bot));
  const again = await act(at, { ...bot, token: `2234567:${'C'.repeat(35)}`, channel: first.id });
  expect(telegram(again)).toMatchObject([{ id: first.id }]);
});

test('PH-B06 · two numbers of one business work side by side, and each reply leaves from the number written to', async () => {
  const at = await live.shop('Two number shop');
  const second = phone();
  await act(at, keys(second, { use: 'unused' }));
  const inbox = live.server.items.inboxes.find(({ phone_number }) => phone_number === second)!;
  await at.deliver((await at.says('To the first number')).event);
  const chat = live.server.chat(at.account, inbox.id, at.customer);
  await at.deliver(
    live.server.event(
      'message_created',
      chat,
      live.server.addMessage(chat, { content: 'To the second number' }),
    ),
  );
  const records = (await readAll(at.owner.id, at.workspace)).filter(({ conversation }) => conversation.kind);
  expect(records).toHaveLength(2);
  expect(new Set(records.map(({ conversation }) => conversation.contact_id)).size).toBe(1);
  const accounts = [];
  for (const { conversation, latest } of records) {
    const { account } = (await readConversation(at.owner.id, at.workspace, conversation.id)).conversation;
    accounts.push(account);
    await actWorkspace(at.owner, at.workspace, {
      action: 'reply',
      conversation: conversation.id,
      text: `Answer from ${account}`,
      lastMessage: latest,
      request: crypto.randomUUID(),
    });
  }
  await live.work();
  expect(accounts.sort()).toEqual([at.inbox.phone_number, second].sort());
  for (const [number, box] of [
    [at.inbox.phone_number, at.inbox.id],
    [second, inbox.id],
  ]) {
    const [sent] = live.server.messages.filter(({ content }) => content === `Answer from ${number}`);
    const from = live.server.conversations.find(({ id }) => id === sent.conversation_id)!;
    expect(from.inbox_id).toBe(box);
  }
});

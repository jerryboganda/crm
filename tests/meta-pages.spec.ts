import { createHash, createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { fakeMeta, type MetaPage } from './fake-meta';
import { liveShops } from './live-shop';
import { asOwner, operator, takesTurns } from './people';
import { uploadAttachment } from '../src/attachments';
import { catchUp } from '../src/catch-up';
import { channelAction, channelSettings, type ChannelSettings } from '../src/channel-settings';
import { receiveMeta } from '../src/meta-events';
import { actBusinesses, businessAction } from '../src/platform/businesses';
import { readConversation } from '../src/records';
import { seal } from '../src/vault';
import { actWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
type Shop = Awaited<ReturnType<typeof live.shop>>;
let meta: Awaited<ReturnType<typeof fakeMeta>>;
const settings: Record<string, string> = {
  CRM_META_APP_ID: '1234567890',
  CRM_META_CONFIG_ID: '9876543210',
  CRM_META_PAGES_CONFIG_ID: '5556667778',
  CRM_META_APP_SECRET: 'local-only-app-secret',
};
test.beforeAll(async () => {
  meta = await fakeMeta();
  Object.assign(process.env, settings, { CRM_META_GRAPH_URL: meta.url });
});
test.afterAll(async () => {
  for (const name of [...Object.keys(settings), 'CRM_META_GRAPH_URL']) delete process.env[name];
  await meta.close();
});

const digits = (length = 12) =>
  `${1 + Math.floor(Math.random() * 9)}${Array.from({ length: length - 1 }, () => Math.floor(Math.random() * 10)).join('')}`;
const page = (name: string, username?: string): MetaPage => ({
  id: digits(),
  name,
  ...(username && { instagram: { id: digits(15), username } }),
});
/** Somebody who comes back from Meta's window, with the Pages they manage. */
function person(...pages: MetaPage[]) {
  const code = `code-${crypto.randomUUID()}`;
  const id = digits(16);
  meta.people.set(code, { id, pages });
  live.server.pages.set(
    `person-${code}`,
    pages.map(({ id, name }) => ({ id, name })),
  );
  return { code, id };
}
const act = ({ owner, workspace }: Shop, action: object) =>
  channelSettings(owner.id, workspace, channelAction.parse(action));
const view = ({ owner, workspace }: Shop) => channelSettings(owner.id, workspace);
const messengers = (seen: ChannelSettings) => seen.channels.filter(({ kind }) => kind === 'messenger');
async function join(at: Shop, chosen: MetaPage, who = person(chosen)) {
  const { offered } = await act(at, { action: 'list-pages', code: who.code });
  const seen = await act(at, { action: 'sign-in-page', ticket: offered!.ticket, page: chosen.id });
  return { offered: offered!, seen, who };
}

const delivery = (body: string, secret = settings.CRM_META_APP_SECRET) =>
  receiveMeta(
    new Request('http://127.0.0.1/api/webhooks/meta', {
      method: 'POST',
      body,
      headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` },
    }),
  );
const event = (object: string, account: string, ...messaging: object[]) =>
  JSON.stringify({ object, entry: [{ id: account, time: Date.now(), messaging }] });
const from = (sender: string, account: string, rest: object, ago = 0) => ({
  ...{ sender: { id: sender }, recipient: { id: account }, timestamp: Date.now() - ago },
  ...rest,
});
/** The message server reports the message that it made out of a delivery. */
async function arrives(
  at: Shop,
  inbox: number,
  mid: string,
  content: string,
  fields: object = {},
  type?: string,
) {
  const chat = live.server.chat(at.account, inbox, {
    ...{ id: Math.floor(Math.random() * 1e9), name: 'Mona Adel' },
  });
  if (type) chat.additional_attributes = { type };
  await at.deliver(
    live.server.event(
      'message_created',
      chat,
      live.server.addMessage(chat, { content, source_id: mid, ...fields }),
    ),
  );
  const [row] = await live.query<{ id: string }>(
    at.workspace,
    'select id from conversations where external_id=$1',
    [chat.id],
  );
  return readConversation(at.owner.id, at.workspace, row.id);
}
const inboxOf = ({ id }: MetaPage) => live.server.items.inboxes.find(({ page_id }) => page_id === id)!;
const touches = (at: Shop, conversation: string) =>
  live.query(
    at.workspace,
    'select source,medium,campaign,campaign_ref,evidence from touches where conversation_id=$1',
    [conversation],
  );
const relayed = (url: string) => live.server.relayed.filter((one) => one.url === url).length;

test('PH-W8 · an owner signs in with Meta, chooses a Page, and the Page and its Instagram account are connected', async () => {
  const at = await live.shop('Page shop');
  const [shop, club] = [page('Harbour Bicycles', 'harbour.bicycles'), page('Harbour Club')];
  const { offered, seen, who } = await join(at, shop, person(shop, club));
  expect(offered.pages).toEqual([
    { id: shop.id, name: 'Harbour Bicycles', instagram: 'harbour.bicycles', state: 'free' },
    { id: club.id, name: 'Harbour Club', instagram: null, state: 'free' },
  ]);
  const [channel] = messengers(seen);
  expect(channel).toMatchObject({
    ...{ address: 'Harbour Bicycles', state: 'connected', linked_name: 'harbour.bicycles', referrals: true },
    checks: [
      { surface: null, account: 'Harbour Bicycles', proven_at: null },
      { surface: 'instagram', account: '@harbour.bicycles', proven_at: null },
    ],
  });
  expect(meta.subscribed.at(-1)).toMatchObject({
    page: shop.id,
    fields: expect.arrayContaining(['messages', 'message_echoes', 'messaging_referrals']),
  });
  // No key of the person or the Page reaches the browser or this database.
  const stored = await live.query(at.workspace, 'select * from channels');
  const log = await live.query(at.workspace, 'select * from tenant_audit');
  expect(JSON.stringify([offered.pages, seen, stored, log])).not.toMatch(/person-|key-of|code-/);
  expect(offered.ticket).not.toContain('person-');
  expect(await live.query(at.workspace, 'select account,person from meta_grants')).toEqual([
    { account: shop.id, person: who.id },
  ]);
});

test('PH-W8 · a choice opens only for the person who signed in, and a Page of another business stays there', async () => {
  const at = await live.shop('Choice shop');
  const other = await live.shop('Choice neighbour');
  const mine = page('Choice page');
  const who = person(mine);
  const { offered } = await act(at, { action: 'list-pages', code: who.code });
  const pick = { action: 'sign-in-page', ticket: offered!.ticket, page: mine.id };
  await expect(act(other, pick)).rejects.toMatchObject({ code: 'signInOld' });
  await expect(act(at, { ...pick, page: digits() })).rejects.toMatchObject({ code: 'pageNotYours' });
  await expect(act(at, { action: 'list-pages', code: 'used-code' })).rejects.toMatchObject({
    code: 'signInRefused',
  });
  await act(at, pick);
  const again = await act(other, { action: 'list-pages', code: person(mine).code });
  expect(again.offered!.pages).toMatchObject([{ state: 'elsewhere' }]);
  await expect(
    act(other, { action: 'sign-in-page', ticket: again.offered!.ticket, page: mine.id }),
  ).rejects.toMatchObject({ code: 'channelOwned' });
  // It stops before the message server opens a second inbox that nobody here would ever see.
  expect(live.server.items.inboxes.filter(({ page_id }) => page_id === mine.id)).toHaveLength(1);
  const late = await seal(
    `pages:${at.workspace}:${at.owner.id}`,
    JSON.stringify({ token: `person-${who.code}`, until: Date.now() - 1 }),
  );
  await expect(act(at, { ...pick, ticket: late })).rejects.toMatchObject({ code: 'signInOld' });
  const agent = await live.colleague(at, 'Choice manager', 'manager');
  await expect(
    channelSettings(agent.id, at.workspace, channelAction.parse({ action: 'list-pages', code: 'x' })),
  ).rejects.toMatchObject({ status: 403 });
});

test('PH-C4 · signing in again renews the Page that is here and keeps its chats', async () => {
  const at = await live.shop('Renewed page shop');
  const mine = page('Old name');
  const [first] = messengers((await join(at, mine)).seen);
  const { conversation } = await arrives(at, inboxOf(mine).id, 'mid.before', 'Before');
  inboxOf(mine).reauthorization_required = true;
  await catchUp({ workspace_id: at.workspace } as never);
  expect(messengers(await view(at))[0].state).toBe('attention');

  const stranger = person(page('Somebody else'));
  await expect(
    act(at, { action: 'renew-page', code: stranger.code, channel: first.id }),
  ).rejects.toMatchObject({ code: 'pageNotYours' });
  const { code } = person({ ...mine, name: 'New name' });
  const renewed = messengers(await act(at, { action: 'renew-page', code, channel: first.id }));
  expect(renewed).toMatchObject([{ id: first.id, state: 'connected', address: 'New name' }]);
  await catchUp({ workspace_id: at.workspace } as never);
  expect(messengers(await view(at))).toMatchObject([{ id: first.id, address: 'New name' }]);
  expect((await readConversation(at.owner.id, at.workspace, conversation.id)).conversation).toMatchObject({
    live: true,
    account: 'New name',
  });
  // Choosing it from the list instead of pressing "sign in again" does the same.
  const { offered, seen } = await join(at, mine);
  expect(offered.pages[0].state).toBe('here');
  expect(messengers(seen).map(({ id }) => id)).toEqual([first.id]);
});

test('PH-C4 · the screen knows when Meta does not report adverts, and messages work all the same', async () => {
  const at = await live.shop('Quiet page shop');
  meta.refuseReferrals(true);
  try {
    expect(messengers((await join(at, page('Quiet page'))).seen)[0]).toMatchObject({
      state: 'connected',
      referrals: false,
    });
  } finally {
    meta.refuseReferrals(false);
  }
});

test('PH-C4 · an advert on Messenger is remembered with the message it led to, and the message goes on once', async () => {
  const at = await live.shop('Advert shop');
  const mine = page('Advert page');
  await join(at, mine);
  const [customer, before] = [digits(16), relayed('/bot')];
  const body = event(
    'page',
    mine.id,
    from(customer, mine.id, {
      message: {
        ...{ mid: 'mid.advert', text: 'Is this still there?' },
        referral: {
          source: 'ADS',
          type: 'OPEN_THREAD',
          ad_id: '120210000000000001',
          ref: 'spring',
          ads_context_data: { ad_title: 'Spring bicycles' },
        },
      },
    }),
  );
  await expect(delivery(body, 'wrong')).rejects.toMatchObject({ status: 401 });
  expect(relayed('/bot')).toBe(before);
  expect(await delivery(body)).toEqual({ status: 'received' });
  expect(await delivery(body)).toEqual({ status: 'duplicate' });
  expect(relayed('/bot')).toBe(before + 1);

  const { conversation, messages } = await arrives(
    at,
    inboxOf(mine).id,
    'mid.advert',
    'Is this still there?',
  );
  expect(messages[0].context).toEqual({ kind: 'ad', title: 'Spring bicycles' });
  expect(await touches(at, conversation.id)).toEqual([
    {
      source: 'meta',
      medium: 'ad',
      campaign: 'spring',
      campaign_ref: '120210000000000001',
      evidence: 'platform',
    },
  ]);
  // Once used, nothing about the person stays in the holding place.
  expect(await live.query(at.workspace, 'select person,message_ref,details from meta_events')).toEqual([
    { person: null, message_ref: null, details: null },
  ]);
});

test('PH-C4 · a link that opened the chat waits for the next message of that person only', async () => {
  const at = await live.shop('Link shop');
  const mine = page('Link page');
  await join(at, mine);
  const [customer, stranger] = [digits(16), digits(16)];
  const opened = { referral: { source: 'SHORTLINK', type: 'OPEN_THREAD', ref: 'shop-window' } };
  await delivery(event('page', mine.id, from(customer, mine.id, opened, 5000)));
  await delivery(
    event('page', mine.id, from(stranger, mine.id, { message: { mid: 'mid.other', text: 'Hi' } })),
  );
  await delivery(
    event('page', mine.id, from(customer, mine.id, { message: { mid: 'mid.next', text: 'Hello' } })),
  );
  const other = await arrives(at, inboxOf(mine).id, 'mid.other', 'Hi');
  expect([other.messages[0].context, await touches(at, other.conversation.id)]).toEqual([null, []]);
  const { conversation, messages } = await arrives(at, inboxOf(mine).id, 'mid.next', 'Hello');
  expect(messages[0].context).toEqual({ kind: 'link', title: 'shop-window' });
  expect(await touches(at, conversation.id)).toEqual([
    {
      source: 'facebook',
      medium: 'referral',
      campaign: 'shop-window',
      campaign_ref: null,
      evidence: 'platform',
    },
  ]);
});

test('PH-C5 · a story reply on Instagram keeps its story, and the chat says which account it is about', async () => {
  const at = await live.shop('Story shop');
  const mine = page('Story page', 'story.shop');
  await join(at, mine);
  const [customer, before] = [digits(16), relayed('/webhooks/instagram')];
  const account = mine.instagram!.id;
  const story = { url: 'https://cdn.example.com/story.jpg', id: '180000000000001' };
  await delivery(
    event(
      'instagram',
      account,
      from(customer, account, { message: { mid: 'mid.story', text: 'Lovely!', reply_to: { story } } }),
    ),
  );
  expect(relayed('/webhooks/instagram')).toBe(before + 1);
  const direct = 'instagram_direct_message';
  const first = await arrives(at, inboxOf(mine).id, 'mid.story', 'Lovely!', {}, direct);
  expect(first.messages[0].context).toEqual({ kind: 'story_reply', url: story.url });
  expect(first.conversation).toMatchObject({
    kind: 'messenger',
    surface: 'instagram',
    account: '@story.shop',
  });

  // What the message server says itself works without the receiver, and an address that is not https is left out.
  const mention = {
    content_attributes: { image_type: 'story_mention' },
    attachments: [{ id: 1, file_type: 'story_mention', external_url: 'http://plain.example.com/x.jpg' }],
  };
  const second = await arrives(at, inboxOf(mine).id, 'mid.mention', '', mention, direct);
  expect(second.messages[0].context).toEqual({ kind: 'story_mention' });

  const lists = messengers(await view(at))[0].checks;
  const incoming = (surface: 'instagram' | null) =>
    lists.find((list) => list.surface === surface)!.steps.find(({ step }) => step === 'in')!.state;
  expect([incoming(null), incoming('instagram')]).toEqual(['waiting', 'ready']);

  // Forgetting the customer forgets the story too.
  await asOwner('update conversations set erased_at=now() where id=$1', [first.conversation.id]);
  expect(
    await live.query(at.workspace, 'select context from messages where conversation_id=$1', [
      first.conversation.id,
    ]),
  ).toEqual([{ context: null }]);
});

test('PH-C5 · an Instagram chat through a Page takes the files that Instagram takes', async () => {
  const at = await live.shop('Picture shop');
  const mine = page('Picture page', 'picture.shop');
  await join(at, mine);
  const { id: inbox } = inboxOf(mine);
  const direct = await arrives(at, inbox, 'mid.files', 'Hi', {}, 'instagram_direct_message');
  const own = await arrives(at, inbox, 'mid.files2', 'Hi');
  const upload = (chat: string, reply: boolean) =>
    uploadAttachment(
      new Request('http://127.0.0.1/up', {
        method: 'POST',
        body: 'size,price\n26,120',
        headers: { 'x-file-name': 'list.csv', ...(reply && { 'x-reply': '1' }) },
      }),
      at.owner.id,
      at.workspace,
      chat,
    );
  await expect(upload(direct.conversation.id, true)).rejects.toMatchObject({ code: 'fileNotCarried' });
  const kept = await upload(direct.conversation.id, false);
  await expect(
    actWorkspace(at.owner, at.workspace, {
      ...{ action: 'reply', conversation: direct.conversation.id, text: 'Look', files: [kept.id] },
      ...{ lastMessage: direct.messages.at(-1)!.id, request: crypto.randomUUID() },
    } as never),
  ).rejects.toMatchObject({ code: 'fileNotCarried' });
  expect(await upload(own.conversation.id, true)).toMatchObject({ sendable: true });
});

test('PH-C5 · an Instagram check belongs to its account, and starting it again leaves the Page alone', async () => {
  const at = await live.shop('Two account shop');
  const mine = page('Two account page', 'first.account');
  const [{ id }] = messengers((await join(at, mine)).seen);
  const inbox = inboxOf(mine).id;
  await arrives(at, inbox, 'mid.page', 'To the Page');
  await arrives(at, inbox, 'mid.insta', 'To Instagram', {}, 'instagram_direct_message');
  for (const surface of [null, 'instagram'])
    await act(at, { action: 'check-channel', id, step: 'in', surface, worked: true, note: '' });
  const states = async () =>
    messengers(await view(at))[0].checks.map(({ steps }) => steps.find(({ step }) => step === 'in')!.state);
  expect(await states()).toEqual(['passed', 'passed']);
  await act(at, { action: 'restart-checks', id, surface: 'instagram' });
  expect(await states()).toEqual(['passed', 'waiting']);

  await arrives(at, inbox, 'mid.insta2', 'Again', {}, 'instagram_direct_message');
  await live.query(at.workspace, "update channels set linked_checks_from=now()-interval '1 minute'");
  await act(at, { action: 'check-channel', id, step: 'in', surface: 'instagram', worked: true, note: '' });
  await join(at, mine);
  expect(await states()).toEqual(['passed', 'passed']);
  const other = { ...mine, instagram: { id: digits(15), username: 'second.account' } };
  await join(at, other);
  expect(await states()).toEqual(['passed', 'waiting']);
});

test('PH-C5 · an advert that cannot be kept does not hold up the message it came with', async () => {
  const at = await live.shop('Long advert shop');
  const mine = page('Long advert page');
  await join(at, mine);
  const referral = { source: 'ADS', ad_id: '4455', ref: 'x'.repeat(9000) };
  const body = event(
    'page',
    mine.id,
    from(digits(16), mine.id, { message: { mid: 'mid.long', text: 'Hi', referral } }),
  );
  const before = relayed('/bot');
  expect(await delivery(body)).toEqual({ status: 'received' });
  expect(relayed('/bot')).toBe(before + 1);
});

test('PH-C5 · a chat from before this service told the two apart is marked with its next Instagram message', async () => {
  const at = await live.shop('Older chat shop');
  const mine = page('Older page', 'older.account');
  await join(at, mine);
  const chat = live.server.chat(at.account, inboxOf(mine).id, { id: 4242, name: 'Mona Adel' });
  const say = async (content: string) =>
    at.deliver(live.server.event('message_created', chat, live.server.addMessage(chat, { content })));
  await say('Before');
  chat.additional_attributes = { type: 'instagram_direct_message' };
  await say('After');
  expect(
    await live.query(at.workspace, 'select surface from conversations where channel_id is not null'),
  ).toEqual([{ surface: 'instagram' }]);
});

test('PH-C5 · while the message server is away Meta is asked to send again, and nothing is counted twice', async () => {
  const at = await live.shop('Outage shop');
  const mine = page('Outage page');
  await join(at, mine);
  const body = event(
    'page',
    mine.id,
    from(digits(16), mine.id, {
      message: { mid: 'mid.late', text: 'Hi', referral: { source: 'ADS', ad_id: '99887766' } },
    }),
  );
  const before = relayed('/bot');
  live.server.stopHooks(true);
  try {
    await expect(delivery(body)).rejects.toMatchObject({ status: 503 });
  } finally {
    live.server.stopHooks(false);
  }
  expect(await delivery(body)).toEqual({ status: 'received' });
  expect(relayed('/bot')).toBe(before + 1);
  expect(await live.query(at.workspace, 'select 1 from meta_events')).toHaveLength(1);
});

test('PH-C5 · a repeat that comes while the first try is still open is asked for again, so a crash loses nothing', async () => {
  const at = await live.shop('Crash shop');
  const mine = page('Crash page');
  await join(at, mine);
  const body = event(
    'page',
    mine.id,
    from(digits(16), mine.id, { message: { mid: 'mid.crash', text: 'Hi' } }),
  );
  // The app stopped after it noted the delivery and before it passed it on.
  const digest = createHash('sha256').update(body).digest('hex');
  await asOwner('insert into meta_deliveries (digest) values ($1)', [digest]);
  const before = relayed('/bot');
  await expect(delivery(body)).rejects.toMatchObject({ status: 503 });
  expect(relayed('/bot')).toBe(before);
  await asOwner("update meta_deliveries set tried_at=now()-interval '1 minute' where digest=$1", [digest]);
  expect(await delivery(body)).toEqual({ status: 'received' });
  expect(await delivery(body)).toEqual({ status: 'duplicate' });
  expect(relayed('/bot')).toBe(before + 1);
});

test('PH-C5 · a WhatsApp delivery goes to the address of its number, and its advert travels with the message', async () => {
  const at = await live.shop('Same door shop');
  const phone = at.inbox.phone_number;
  const referral = {
    source_url: 'https://fb.me/x',
    source_id: '55566677',
    source_type: 'ad',
    headline: 'Bags',
    ctwa_clid: 'click-1',
  };
  const value = {
    metadata: { display_phone_number: phone.slice(1), phone_number_id: '1' },
    messages: [
      { id: 'wamid.1', from: '201000000001', timestamp: String(Math.floor(Date.now() / 1000)), referral },
    ],
  };
  await delivery(
    JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: '1', changes: [{ field: 'messages', value }] }],
    }),
  );
  expect(relayed(`/webhooks/whatsapp/${phone}`)).toBe(1);
  const { conversation, messages } = await arrives(at, at.inbox.id, 'wamid.1', 'Hi', {
    content_attributes: { referral },
  });
  expect(messages[0].context).toEqual({ kind: 'ad', title: 'Bags', url: 'https://fb.me/x' });
  expect(await touches(at, conversation.id)).toHaveLength(1);
});

test('PH-W1, PH-C4 · two Pages connected at the same moment do not go over the limit', async () => {
  const at = await live.shop('Limited pages');
  const boss = await operator('Page operator');
  const { channels } = await view(at);
  await actBusinesses(
    boss.id,
    businessAction.parse({
      ...{ action: 'limits', workspace: at.workspace, seats: null, numbers: null },
      channels: channels.filter(({ kind }) => String(kind) !== 'test').length + 1,
    }),
  );
  const [one, two] = [page('First Page'), page('Second Page')];
  const { code } = person(one, two);
  const { offered } = await act(at, { action: 'list-pages', code });
  const results = await Promise.allSettled(
    [one, two].map(({ id }) => act(at, { action: 'sign-in-page', ticket: offered!.ticket, page: id })),
  );
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
    reason: { code: 'planChannels' },
  });
  expect(messengers(await view(at))).toHaveLength(1);
});

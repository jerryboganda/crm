import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { conversionWhy } from '../app/ui/conversion-words';
import { act, sell } from './commerce';
import { fakeMeta } from './fake-meta';
import { liveShops } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import { merchantEvent } from '../src/connector';
import { conversationConsent } from '../src/consent';
import {
  actConversions,
  conversionAction,
  conversionFilters,
  readConversions,
  type LoggedConversion,
} from '../src/conversions';
import { conversionReasons } from '../src/conversion-events';
import { sendConversion } from '../src/conversion-sending';
import { scoped } from '../src/db';
import { commerceKey } from '../src/integrations';
import { attemptsAllowed } from '../src/jobs';
import { receiveMerchant, signMerchant } from '../src/merchant';
import { hashedEmail, hashedPhone, valueOf } from '../src/meta-conversions';
import { orderEvidence } from '../src/reports/evidence';

takesTurns(test);
const live = liveShops(test);
let meta: Awaited<ReturnType<typeof fakeMeta>>;
test.beforeAll(async () => {
  meta = await fakeMeta();
  process.env.CRM_META_GRAPH_URL = meta.url;
});
test.afterAll(async () => {
  delete process.env.CRM_META_GRAPH_URL;
  await meta.close();
});

const token = 'a-token-from-events-manager';
const digits = () => String(Math.floor(1e14 + Math.random() * 8e14));
const usual = {
  ...{ action: 'save', on: true, website: 'crm', chat: true, needsConsent: false },
  ...{ contactDetails: false, testCode: null },
};
const browser = {
  address: 'https://shop.example.test/thanks?email=mona@example.test',
  userAgent: 'Mozilla/5.0 (Example)',
  ...{ ip: '192.0.2.7', fbp: 'fb.1.1766700000000.1098115397', adsConsent: true },
};
const click = { source_type: 'ad', source_id: '1201', ctwa_clid: 'click-from-the-ad' };

/** A bicycle shop with a live WhatsApp number that reports its sales to a dataset of its own. */
async function reporting(name: string, changes: object = {}) {
  const at = await live.shop(name);
  const dataset = digits();
  at.inbox.provider_config = { business_account_id: '555000111', phone_number_id: '777' };
  const change = (action: object, by: User = at.owner) =>
    actConversions(by, at.workspace, conversionAction.parse(action));
  const set = (more: object = {}) => change({ ...usual, dataset, ...changes, ...more });
  await set({ token });
  const log = async (show = 'all') =>
    (await readConversions(at.owner.id, at.workspace, conversionFilters.parse({ show }))).rows;
  const told = () => meta.events.filter((one) => one.dataset === dataset);
  const query = <T>(sql: string, args: unknown[] = []) => live.query<T>(at.workspace, sql, args);
  const key = await scoped('', at.workspace, (tx) => commerceKey(tx, at.workspace));
  const report = async (fields: object) => {
    const raw = JSON.stringify({ id: crypto.randomUUID(), occurredAt: new Date().toISOString(), ...fields });
    const time = String(Math.floor(Date.now() / 1000));
    return (await receiveMerchant(at.workspace, time, signMerchant(key, time, raw), raw)).status;
  };
  /** A customer who writes, and an offer that has reached them. */
  const offer = async (referral: object | null = click, amount = 12_550) => {
    const contact = { id: Math.floor(Math.random() * 1e9), name: 'Mona Adel', phone_number: '+201000000001' };
    const { event } = await at.says(
      'Is the blue bicycle still there?',
      referral ? { content_attributes: { referral } } : {},
      contact,
    );
    await at.deliver(event);
    const [chat] = await query<{ id: string }>(
      'select id from conversations where source_person=$1 order by created_at desc',
      [contact.id],
    );
    const sku = `BIKE-${crypto.randomUUID().slice(0, 6)}`;
    await act(at.owner, at.workspace, { action: 'product', sku, name: 'Blue bicycle', amount });
    const [product] = await query<{ id: string }>('select id from products where sku=$1', [sku]);
    const { id: opportunity } = await act(at.owner, at.workspace, {
      ...{ action: 'opportunity', conversation: chat.id, name: 'Bicycle' },
    });
    const quote = await act(at.owner, at.workspace, { action: 'quote', opportunity, product: product.id });
    await asOwner("update orders set sent_at=now()-interval '1 minute' where workspace_id=$1 and ref=$2", [
      at.workspace,
      quote.ref,
    ]);
    return { ref: quote.ref as string, amount, conversation: chat.id };
  };
  const pays = (sale: { ref: string; amount: number }, more: object = {}) =>
    report({
      ...{ event: 'payment', ref: sale.ref, orderId: `shop-${sale.ref.slice(0, 8)}` },
      ...{ amount: sale.amount, currency: 'GBP', browser, ...more },
    });
  const paysInChat = async (sale: { ref: string }, paidAt = new Date(), reference = crypto.randomUUID()) => {
    const { id: payment } = (await sell(at.owner, at.workspace, {
      ...{ action: 'record-payment', ref: sale.ref, method: 'bank', reference },
      ...{ paidAt: paidAt.toISOString(), note: 'Saw the receipt' },
    })) as { id: string };
    await sell(at.owner, at.workspace, { action: 'review-payment', payment, approve: true });
    return reference;
  };
  /** Runs what is due and what waits for another try. Forgetting a browser is not due for two days. */
  const work = async (rounds = 3, forgets = false) => {
    await query(
      "update jobs set run_at=now() where failed_at is null and (kind<>'conversion.forget' or $1)",
      [forgets],
    );
    await live.work(rounds);
  };
  return { ...at, dataset, change, set, log, told, query, report, offer, pays, paysInChat, work };
}
const outcome = ({ state, reason }: LoggedConversion) => [state, reason];

test('PH-T4 · personal details are hashed the way Meta documents, and money is told in whole units', () => {
  // Both come from the examples in Meta's documentation of customer information parameters.
  expect(hashedEmail(' John_Smith@gmail.com ')).toBe(
    '62a14e44f765419d10fea99367361a727c12365e2520f32218d505ed9aa0f62f',
  );
  expect(hashedPhone('+1 (650) 555-1212')).toBe(
    'e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176',
  );
  expect([valueOf(12_550, 'GBP'), valueOf(500, 'JPY'), valueOf(1_234, 'KWD')]).toEqual([125.5, 500, 1.234]);
});

test('PH-T4 · every reason why nothing was told has its own sentence', () => {
  expect(Object.keys(conversionWhy).sort()).toEqual([...conversionReasons].sort());
});

test('PH-T9 · a sale is followed from the ad to the payment, and the payment notice that comes again adds no sale and no event', async () => {
  const at = await reporting('Trace', { testCode: 'TEST123' });
  const sale = await at.offer();
  await at.work();
  expect(at.told()).toEqual([]);

  const notice = {
    ...{ id: 'evt-1', event: 'payment', ref: sale.ref, orderId: 'shop-1001' },
    ...{ occurredAt: new Date().toISOString(), amount: sale.amount, currency: 'GBP', browser },
  };
  expect(await at.report(notice)).toBe('applied');
  expect(await at.report(notice)).toBe('duplicate');
  expect(await at.report({ ...notice, id: 'evt-2' })).toBe('ignored');
  await at.work();
  expect(await at.report({ ...notice, id: 'evt-3' })).toBe('ignored');
  await at.work();

  expect(await at.query('select status from orders where settled_at is not null')).toEqual([
    { status: 'paid' },
  ]);
  expect(await orderEvidence(at.owner.id, at.workspace, sale.ref)).toMatchObject({
    ...{ verdict: 'ad', payment: { by: 'website', reference: 'shop-1001' } },
    visits: [{ ad_id: '1201', click_id: 'click-from-the-ad' }],
    reported: [{ name: 'Purchase', state: 'sent', test: true }],
  });
  expect(at.told()).toHaveLength(1);
  const [{ body, token: sent }] = at.told();
  expect(sent).toBe(token);
  const [{ settled_at }] = await at.query<{ settled_at: Date }>('select settled_at from orders');
  // Exactly this and nothing else: no words of the chat, no name, no reference of the offer or its payment.
  expect(body).toEqual({
    test_event_code: 'TEST123',
    data: [
      {
        ...{ event_name: 'Purchase', event_id: 'shop-1001' },
        event_time: Math.floor(new Date(settled_at).getTime() / 1000),
        ...{ action_source: 'website', event_source_url: 'https://shop.example.test/thanks' },
        user_data: {
          ...{ client_user_agent: browser.userAgent, client_ip_address: browser.ip, fbp: browser.fbp },
          ctwa_clid: 'click-from-the-ad',
        },
        custom_data: { currency: 'GBP', value: 125.5 },
      },
    ],
  });
  expect(await at.log()).toMatchObject([
    {
      ...{ ref: sale.ref, event_id: 'shop-1001', state: 'sent', test: true, trace: 'trace-yes' },
      matched: ['client_ip_address', 'client_user_agent', 'ctwa_clid', 'fbp'],
    },
  ]);
  // The browser has served its purpose.
  expect(
    await at.query("select 1 from merchant_events where payload->>'id'='evt-1' and payload ? 'browser'"),
  ).toEqual([]);
});

test('PH-T4 · a payment that a colleague confirms in the chat is told as a chat sale, without a word of the chat or the receipt', async () => {
  const at = await reporting('In the chat');
  const sale = await at.offer();
  const waiting = (await sell(at.owner, at.workspace, {
    ...{ action: 'record-payment', ref: sale.ref, method: 'bank', reference: 'SLIP-77001' },
    ...{ paidAt: new Date().toISOString(), note: 'Receipt with her name on it' },
  })) as { id: string };
  await at.work();
  // Nobody has confirmed it yet.
  expect([at.told(), await at.log()]).toEqual([[], []]);
  await sell(at.owner, at.workspace, { action: 'review-payment', payment: waiting.id, approve: true });
  await at.work();
  const [event] = await at.log();
  expect(event).toMatchObject({
    state: 'sent',
    place: 'chat',
    channel: 'whatsapp',
    matched: ['ctwa_clid', 'whatsapp_business_account_id'],
  });
  expect(at.told()).toHaveLength(1);
  const { data } = at.told()[0].body;
  expect(data).toEqual([
    {
      ...{ event_name: 'Purchase', event_id: event.event_id, event_time: expect.any(Number) },
      ...{ action_source: 'business_messaging', messaging_channel: 'whatsapp' },
      user_data: { whatsapp_business_account_id: '555000111', ctwa_clid: 'click-from-the-ad' },
      custom_data: { currency: 'GBP', value: 125.5 },
    },
  ]);
  const said = JSON.stringify(at.told());
  for (const secret of ['SLIP-77001', 'Mona', 'blue bicycle', 'Receipt', sale.ref, '201000000001'])
    expect(said).not.toContain(secret);
});

test('PH-T4 · nothing is told about a sale before it is switched on, and each sale that is not told says why', async () => {
  const at = await reporting('Reasons', { on: false });
  await at.pays(await at.offer());
  await at.work();
  expect([at.told(), await at.log()]).toEqual([[], []]);

  await at.set({ on: true });
  const why = async (referral: object | null, pay: 'chat' | 'website', more: object = {}, paidAt?: Date) => {
    const sale = await at.offer(referral);
    if (pay === 'chat') await at.paysInChat(sale, paidAt);
    else await at.pays(sale, more);
    await at.work();
    return outcome((await at.log())[0]);
  };
  expect(await why(null, 'chat')).toEqual(['skipped', 'noMetaVisit']);
  expect(await why({ source_type: 'ad', source_id: '9' }, 'chat')).toEqual(['skipped', 'clickMissing']);
  expect(await why(click, 'website', { browser: undefined })).toEqual(['skipped', 'browserMissing']);
  expect(await why(null, 'website', { browser: { address: browser.address, userAgent: 'Example' } })).toEqual(
    ['skipped', 'nothingToMatch'],
  );
  expect(await why(click, 'website', { browser: { ...browser, adsConsent: false } })).toEqual([
    'skipped',
    'optedOut',
  ]);
  const demo = await at.offer();
  await act(at.owner, at.workspace, { action: 'sandbox-payment', ref: demo.ref });
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['skipped', 'practice']);
  await at.set({ on: true, chat: false });
  expect(await why(click, 'chat')).toEqual(['skipped', 'chatOff']);
  await at.set({ on: true });
  at.inbox.provider_config = {};
  expect(await why(click, 'chat')).toEqual(['skipped', 'accountMissing']);
  expect(at.told()).toEqual([]);
  expect((await at.log('not_sent')).length).toBe(8);
  expect(await at.log('sent')).toEqual([]);
});

test('PH-T4 · a sale from too long ago is not told, because Meta refuses it or can no longer join it to the Pixel', async () => {
  const at = await reporting('Late');
  const [chat, site] = [await at.offer(), await at.offer()];
  await at.paysInChat(chat);
  await at.pays(site);
  await asOwner(
    `update conversion_events set occurred_at=now()-case place when 'chat' then interval '7 days' else interval '2 days' end
     where workspace_id=$1`,
    [at.workspace],
  );
  await at.work();
  expect((await at.log()).map(outcome)).toEqual([
    ['skipped', 'tooOld'],
    ['skipped', 'tooOld'],
  ]);
  expect(at.told()).toEqual([]);
});

test('PH-T4 · without the customer’s permission nothing is told, and a no in any chat counts before every yes', async () => {
  const at = await reporting('Permission', { needsConsent: true });
  const sell = async (purpose?: string, status?: string) => {
    const sale = await at.offer();
    if (purpose)
      await conversationConsent(at.owner.id, at.workspace, sale.conversation, {
        ...{ purpose, status, source: 'Asked in the shop' },
      } as never);
    await at.paysInChat(sale);
    await at.work();
    return outcome((await at.log())[0]);
  };
  expect(await sell()).toEqual(['skipped', 'noConsent']);
  expect(await sell('ads', 'opt-out')).toEqual(['skipped', 'optedOut']);
  expect(await sell('marketing', 'opt-in')).toEqual(['skipped', 'noConsent']);
  expect(await sell('ads', 'opt-in')).toEqual(['sent', null]);
  await at.set({ needsConsent: false });
  expect(await sell()).toEqual(['sent', null]);
  // Who wants no marketing at all has not agreed to this either.
  expect(await sell('marketing', 'opt-out')).toEqual(['skipped', 'optedOut']);
  expect(at.told()).toHaveLength(2);
});

test('PH-T4 · email addresses and phone numbers go only when the owner allows it, and only hashed', async () => {
  const at = await reporting('Details', { contactDetails: true });
  await at.pays(await at.offer(null));
  // An advert of the last seven days that brought no click can be found by the number.
  await at.paysInChat(await at.offer({ source_type: 'ad', source_id: '9' }));
  await at.work();
  const [first, second] = at.told().map(({ body }) => body.data[0].user_data);
  const ph = [hashedPhone('201000000001')];
  expect([first, second].find((one) => 'client_user_agent' in one)).toMatchObject({ ph });
  expect([first, second].find((one) => !('client_user_agent' in one))).toEqual({
    whatsapp_business_account_id: '555000111',
    ph,
  });
  expect(JSON.stringify(at.told())).not.toContain('201000000001');
});

test('PH-T4 · Messenger and Instagram sales name the page or account and the customer there, and no other channel is told', async () => {
  const at = await reporting('Pages');
  const page = async (kind: string, surface: string | null) => {
    const sale = await at.offer({ source: 'ADS', ad_id: '1301' });
    await asOwner(
      `update channels set kind=$2,asset=$3,linked_id=$4 where workspace_id=$1 and kind in ('whatsapp','messenger','telegram')`,
      [at.workspace, kind, `${kind}:${at.dataset}`, kind === 'messenger' ? '17841400000' : null],
    );
    await asOwner('update conversations set surface=$2 where id=$1', [sale.conversation, surface]);
    await at.paysInChat(sale);
    await at.work();
    await asOwner(
      "update channels set kind='whatsapp',linked_id=null where workspace_id=$1 and asset like '%:'||$2",
      [...[at.workspace, at.dataset]],
    );
    return outcome((await at.log())[0]);
  };
  expect(await page('messenger', null)).toEqual(['sent', null]);
  expect(await page('messenger', 'instagram')).toEqual(['sent', null]);
  expect(await page('telegram', null)).toEqual(['skipped', 'channelNotMeta']);
  expect(at.told().map(({ body }) => [body.data[0].messaging_channel, body.data[0].user_data])).toEqual([
    ['messenger', { page_id: at.dataset, page_scoped_user_id: expect.stringMatching(/^at-meta-\d+$/) }],
    [
      'instagram',
      { instagram_business_account_id: '17841400000', ig_sid: expect.stringMatching(/^at-meta-/) },
    ],
  ]);
});

test('PH-T5 · one side tells each website sale: ours carries the order number, and is silent when the website tells it', async () => {
  const at = await reporting('One owner', { website: 'website' });
  expect(await at.pays(await at.offer(), { orderId: 'shop-1' })).toBe('applied');
  await at.work();
  expect((await at.log()).map(outcome)).toEqual([['skipped', 'websiteSends']]);
  // What the website says about a browser is not even kept while nobody here needs it.
  expect(await at.query("select 1 from merchant_events where payload ? 'browser'")).toEqual([]);
  // A sale that never touched the website still has nobody else to tell it.
  await at.paysInChat(await at.offer());
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['sent', null]);
  await at.set({ website: 'crm' });
  await at.pays(await at.offer(), { orderId: 'shop-2' });
  await at.work();
  expect(at.told().map(({ body }) => [body.data[0].event_name, body.data[0].event_id])).toEqual([
    ['Purchase', expect.stringMatching(/^[0-9a-f-]{36}$/)],
    ['Purchase', 'shop-2'],
  ]);
});

test('PH-T5 · a chat sale whose answer was lost is never sent again by itself, and the owner settles it', async () => {
  const at = await reporting('Lost answer');
  meta.failEvents('lost');
  await at.paysInChat(await at.offer());
  for (let round = 0; round < 3; round++) await at.work();
  expect(at.told()).toHaveLength(1);
  const [event] = await at.log();
  expect(outcome(event)).toEqual(['unsure', 'unanswered']);
  await expect(at.change({ action: 'again', event: event.id })).rejects.toMatchObject({
    code: 'conversionSettled',
  });
  await at.change({ action: 'settle', event: event.id, arrived: true });
  await at.work();
  expect(await at.log()).toMatchObject([{ state: 'sent', settled_by: 'Lost answer owner' }]);
  expect(at.told()).toHaveLength(1);

  meta.failEvents('lost');
  await at.paysInChat(await at.offer());
  await at.work();
  const [other] = await at.log();
  await at.change({ action: 'settle', event: other.id, arrived: false });
  await at.work();
  // The same number again, so whoever looks at Meta finds one sale under it.
  expect(
    at
      .told()
      .slice(1)
      .map(({ body }) => body.data[0].event_id),
  ).toEqual([other.event_id, other.event_id]);
  expect(outcome((await at.log())[0])).toEqual(['sent', null]);
});

test('PH-T5 · a website sale whose answer was lost goes again under the same name and number, which Meta counts once', async () => {
  const at = await reporting('Lost on the website');
  meta.failEvents('lost', 'closed');
  expect(await at.pays(await at.offer(), { orderId: 'shop-5' })).toBe('applied');
  for (let round = 0; round < 3; round++) await at.work();
  expect(
    at.told().map(({ answer, body }) => [answer, body.data[0].event_name, body.data[0].event_id]),
  ).toEqual([
    ['lost', 'Purchase', 'shop-5'],
    ['taken', 'Purchase', 'shop-5'],
  ]);
  expect((await at.log()).map(outcome)).toEqual([['sent', null]]);

  // Once two days are over a repeat would count anew, so it stays open for a person.
  meta.failEvents('lost');
  expect(await at.pays(await at.offer(), { orderId: 'shop-6' })).toBe('applied');
  await at.work(1);
  expect(outcome((await at.log())[0])).toEqual(['queued', 'unanswered']);
  await asOwner("update conversion_events set occurred_at=now()-interval '3 days' where event_id='shop-6'");
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['unsure', 'unanswered']);
  expect(at.told()).toHaveLength(3);
});

test('PH-T5 · a worker that stopped in the middle leaves the event to a person, and a busy Meta is asked again', async () => {
  const at = await reporting('Stopped');
  meta.failEvents('closed', 'closed');
  await at.paysInChat(await at.offer());
  for (let round = 0; round < 3; round++) await at.work();
  expect((await at.log()).map(outcome)).toEqual([['sent', null]]);
  expect(at.told()).toHaveLength(1);

  await at.paysInChat(await at.offer());
  const [event] = await at.log();
  await asOwner("update conversion_events set state='sending',attempted_at=now() where id=$1", [event.id]);
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['unsure', 'unanswered']);
  expect(at.told()).toHaveLength(1);

  meta.failEvents('closed');
  await at.paysInChat(await at.offer());
  const [last] = await at.log();
  await sendConversion({
    ...{ workspace_id: at.workspace, id: 'x', kind: 'conversion.send', subject: last.id },
    attempts: attemptsAllowed,
  });
  expect(outcome((await at.log())[0])).toEqual(['failed', 'busy']);
});

test('PH-T4 · when Meta refuses the token the owner is told, and a new token sends what was refused', async () => {
  const at = await reporting('Token');
  meta.failEvents({ code: 190 });
  await at.paysInChat(await at.offer());
  await at.work();
  expect(await at.log()).toMatchObject([
    { state: 'failed', reason: 'token', answer_code: 190, trace: 'trace-no' },
  ]);
  const view = () => readConversions(at.owner.id, at.workspace, conversionFilters.parse({}));
  expect(await view()).toMatchObject({ failure: 'token' });
  const issues = () =>
    at.query("select code from sales_issues where kind='connection' and resolved_at is null");
  expect(await issues()).toEqual([{ code: 'conversionsRefused' }]);
  await at.set({ token: 'another-token-from-events-manager' });
  await at.work();
  expect((await at.log()).map(outcome)).toEqual([['sent', null]]);
  expect(at.told().at(-1)!.token).toBe('another-token-from-events-manager');
  expect(await view()).toMatchObject({ failure: null });
  expect(await issues()).toEqual([]);
  // A refusal of one event can be tried again by hand.
  meta.failEvents({ code: 100 });
  await at.paysInChat(await at.offer());
  await at.work();
  const [refused] = await at.log();
  expect(outcome(refused)).toEqual(['failed', 'refused']);
  await at.change({ action: 'again', event: refused.id });
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['sent', null]);
});

test('PH-T4 · a chat sale that is paid back in full is told as returned, and every other refund says why it is not', async () => {
  const at = await reporting('Refunds');
  const back = async (ref: string, amount: number) => {
    await sell(at.owner, at.workspace, {
      ...{ action: 'record-refund', ref, amount, reference: crypto.randomUUID(), reason: 'Brought it back' },
    });
    await at.work();
  };
  const chat = await at.offer();
  await at.paysInChat(chat);
  await at.work();
  await back(chat.ref, 550);
  expect((await at.log()).map(outcome)).toEqual([
    ['skipped', 'partialRefund'],
    ['sent', null],
  ]);
  await back(chat.ref, 12_000);
  expect(at.told().map(({ body }) => [body.data[0].event_name, body.data[0].custom_data])).toEqual([
    ['Purchase', { currency: 'GBP', value: 125.5 }],
    ['OrderReturned', { currency: 'GBP', value: 125.5 }],
  ]);
  const site = await at.offer();
  await at.pays(site, { orderId: 'shop-9' });
  await at.work();
  const refund = {
    event: 'refund',
    orderId: 'shop-9',
    refundId: 'r-1',
    amount: site.amount,
    currency: 'GBP',
  };
  expect(await at.report(refund)).toBe('applied');
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['skipped', 'websiteRefund']);
  // Money that went back before anything was told leaves nothing to tell.
  const quick = await at.offer();
  await at.paysInChat(quick);
  await back(quick.ref, quick.amount);
  expect(outcome((await at.log())[0])).toEqual(['skipped', 'refunded']);
  expect(at.told()).toHaveLength(3);
});

test('PH-T5 · a payment recorded by hand that turns out to be the website’s own keeps one event', async () => {
  const at = await reporting('Same money');
  const sale = await at.offer();
  await at.paysInChat(sale);
  expect(await at.pays(sale, { orderId: 'shop-7' })).toBe('needs_review');
  const [issue] = await at.query<{ id: string }>("select id from sales_issues where code='paidManually'");
  await sell(at.owner, at.workspace, { action: 'resolve', issue: issue.id, as: 'same' });
  await at.work();
  expect(await at.log()).toMatchObject([{ place: 'website', event_id: 'shop-7', state: 'sent' }]);
  expect(at.told()).toHaveLength(1);
});

test('PH-T4 · only the owner sees or changes this, the token is never shown, and no other business is touched', async () => {
  const at = await reporting('Guarded');
  await at.paysInChat(await at.offer());
  await at.work();
  const [manager, stranger] = [
    await live.colleague(at, 'Guard manager', 'manager'),
    await person('Stranger'),
  ];
  const [event] = await at.log();
  const filters = conversionFilters.parse({});
  for (const user of [manager, stranger]) {
    await expect(readConversions(user.id, at.workspace, filters)).rejects.toMatchObject({ status: 403 });
    for (const action of [{ action: 'remove' }, { action: 'try' }, { action: 'again', event: event.id }])
      await expect(at.change(action, user)).rejects.toMatchObject({ status: 403 });
  }
  const seen = JSON.stringify(await readConversions(at.owner.id, at.workspace, filters));
  expect(seen).not.toContain(token);
  expect(JSON.stringify(await at.query('select secret from conversion_settings'))).not.toContain(token);
  expect(JSON.stringify(await at.query('select detail from tenant_audit'))).not.toContain(token);

  const other = await reporting('Neighbour');
  await expect(other.change({ action: 'again', event: event.id })).rejects.toMatchObject({ status: 404 });
  expect(await other.log()).toEqual([]);

  // Trying it out needs a test code and tells Meta nothing about anybody but the owner.
  await expect(at.change({ action: 'try' })).rejects.toMatchObject({ code: 'conversionTestCode' });
  await at.set({ testCode: 'TEST9' });
  expect(await at.change({ action: 'try' })).toMatchObject({ tried: { took: true } });
  expect(at.told().at(-1)!.body).toMatchObject({
    test_event_code: 'TEST9',
    data: [{ event_name: 'TestEvent', user_data: { em: [hashedEmail(at.owner.email)] } }],
  });
  await at.change({ action: 'remove' });
  expect(await at.query('select 1 from conversion_settings')).toEqual([]);
  await expect(at.set()).rejects.toMatchObject({ code: 'conversionTokenNeeded' });
});

test('PH-T4 · a removed customer is not told about, and the browser of a payment goes with them and after two days', async () => {
  const at = await reporting('Forgotten');
  const sale = await at.offer();
  await at.pays(sale, { id: 'evt-gone', orderId: 'shop-3' });
  await at.pays(await at.offer(), { id: 'evt-old', orderId: 'shop-4', amount: 1 });
  const kept = () =>
    at.query("select payload->>'id' id from merchant_events where payload ? 'browser' order by 1");
  expect(await kept()).toEqual([{ id: 'evt-gone' }, { id: 'evt-old' }]);
  const [{ contact_id }] = await at.query<{ contact_id: string }>(
    'select contact_id from conversations where id=$1',
    [sale.conversation],
  );
  await scoped(at.owner.id, at.workspace, (tx) => tx.query('select forget_customer($1)', [contact_id]));
  expect(await kept()).toEqual([{ id: 'evt-old' }]);
  await at.work();
  expect((await at.log()).map(outcome)).toEqual([['skipped', 'erased']]);
  expect(await kept()).toEqual([{ id: 'evt-old' }]);
  await at.work(1, true);
  expect(await kept()).toEqual([]);
  expect(at.told()).toEqual([]);
});

test('PH-T4 · what a website says about the browser is taken only as documented, and never stops a payment', () => {
  const read = (given: unknown) => {
    const event = merchantEvent.parse({
      ...{ id: 'e', event: 'payment', occurredAt: new Date().toISOString(), orderId: 'o' },
      ...{ amount: 1, currency: 'GBP', browser: given },
    });
    return 'browser' in event ? event.browser : undefined;
  };
  expect(read(browser)).toEqual({ ...browser, address: 'https://shop.example.test/thanks' });
  expect(read({ ...browser, ip: 'somewhere', fbp: 'made up' })).toEqual({
    ...{ address: 'https://shop.example.test/thanks', userAgent: browser.userAgent, adsConsent: true },
  });
  for (const wrong of ['text', { address: 'javascript:alert(1)', userAgent: 'x' }, { userAgent: 'x' }])
    expect(read(wrong)).toBeUndefined();
});

test('PH-T5 · a website sale that was left open because the dataset changed still knows its browser when the owner sends it', async () => {
  const at = await reporting('Moved');
  meta.failEvents('lost');
  expect(await at.pays(await at.offer(), { orderId: 'shop-10' })).toBe('applied');
  await at.work(1);
  const elsewhere = digits();
  await at.set({ dataset: elsewhere });
  await at.work();
  const [event] = await at.log();
  expect(outcome(event)).toEqual(['unsure', 'unanswered']);
  await at.change({ action: 'settle', event: event.id, arrived: false });
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['sent', null]);
  expect(meta.events.filter((one) => one.dataset === elsewhere)).toHaveLength(1);
});

test('PH-T4 · a return names the click that led to the sale, not one that came after it', async () => {
  const at = await reporting('Later click');
  const sale = await at.offer();
  await at.paysInChat(sale);
  await at.work();
  await asOwner(
    `insert into touches select (jsonb_populate_record(t,jsonb_build_object('id',gen_random_uuid(),'click_id','a-later-click',
       'occurred_at',now()))).* from touches t where workspace_id=$1`,
    [at.workspace],
  );
  await sell(at.owner, at.workspace, {
    ...{
      action: 'record-refund',
      ref: sale.ref,
      amount: sale.amount,
      reference: 'back-1',
      reason: 'Returned',
    },
  });
  await at.work();
  expect(at.told().map(({ body }) => [body.data[0].event_name, body.data[0].user_data.ctwa_clid])).toEqual([
    ['Purchase', 'click-from-the-ad'],
    ['OrderReturned', 'click-from-the-ad'],
  ]);
});

test('PH-T4 · a WhatsApp sale needs only its business account and click, not a number stored here', async () => {
  const at = await reporting('No asset');
  const sale = await at.offer();
  await asOwner('update channels set asset=null where workspace_id=$1', [at.workspace]);
  await at.paysInChat(sale);
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['sent', null]);
});

test('PH-T5 · nothing is put in line again while reporting is off, so the event is not lost', async () => {
  const at = await reporting('Off for now');
  meta.failEvents({ code: 100 });
  await at.paysInChat(await at.offer());
  await at.work();
  const [event] = await at.log();
  await at.set({ on: false });
  await expect(at.change({ action: 'again', event: event.id })).rejects.toMatchObject({
    code: 'conversionsOff',
  });
  expect(outcome((await at.log())[0])).toEqual(['failed', 'refused']);
  await at.set();
  await at.change({ action: 'again', event: event.id });
  await at.work();
  expect(outcome((await at.log())[0])).toEqual(['sent', null]);
});

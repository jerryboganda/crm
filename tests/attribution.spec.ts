import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { fakeSite } from './fake-site';
import { liveShops } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import { accountAction, actAccount } from '../src/accounts';
import { catchUp } from '../src/catch-up';
import { merchantEvent } from '../src/connector';
import { integrationAction, integrations } from '../src/integrations';
import { startPayment } from '../src/pay';
import { campaignReport } from '../src/reports/campaigns';
import { matchAction, matchOrder, orderEvidence } from '../src/reports/evidence';
import { reportFilters } from '../src/reports/filters';
import { recordFilters, reportRecords, type Measure } from '../src/reports/records';
import { actSpend, spendAction, type SpendPreview } from '../src/reports/spend';
import { recordTouch, touchFromAddress, touchFromReferral, type Touch } from '../src/touches';
import { scoped } from '../src/db';

takesTurns(test);
const live = liveShops(test);

const days = (count: number) => new Date(Date.now() - count * 86_400_000);
const range = { from: days(60).toISOString().slice(0, 10), through: days(0).toISOString().slice(0, 10) };
const report = (user: User, { id }: Shop, query: Record<string, string> = {}) =>
  campaignReport(user.id, id, reportFilters(new URLSearchParams({ ...range, ...query })));
const rows = async ({ id, owner }: Shop, measure: Measure, query: Record<string, string> = {}) =>
  (await reportRecords(owner.id, id, recordFilters.parse({ ...range, measure, ...query }))).rows.map(
    ({ id: row }) => row,
  );
const evidence = ({ id, owner }: Shop, ref: string, user = owner) => orderEvidence(user.id, id, ref);
const match = async ({ id, owner }: Shop, data: object, user = owner) =>
  matchOrder(user.id, id, matchAction.parse(data));

/** One more customer with a first message, `ago` days back. */
async function customer(business: Shop, name: string, ago: number, contact = crypto.randomUUID()) {
  const conversation = crypto.randomUUID();
  await asOwner(
    'insert into contacts (workspace_id,id,name,created_at) values ($1,$2,$3,$4) on conflict do nothing',
    [business.id, contact, name, days(ago)],
  );
  await asOwner(
    'insert into conversations (workspace_id,id,contact_id,channel,created_at) values ($1,$2,$3,$4,$5)',
    [business.id, conversation, contact, 'Demo inbox', days(ago)],
  );
  await asOwner(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
     values ($1,gen_random_uuid(),$2,'incoming','Hello',$3)`,
    [business.id, conversation, days(ago)],
  );
  return { contact, conversation };
}

const paidAd = { source: 'meta', medium: 'ad', campaign: 'Spring', evidence: 'platform' } as const;
const visit = (business: Shop, conversation: string, ago: number, touch: Touch) =>
  scoped('', business.id, (tx) => recordTouch(tx, business.id, conversation, touch, days(ago).toISOString()));

/** A paid order as the payment event leaves it, moved to the day the test needs. */
async function sold(business: Shop, conversation: string, ago: number, amount = 10_000) {
  const { owner, id } = business;
  const sku = `BIKE-${crypto.randomUUID().slice(0, 6)}`;
  await act(owner, id, { action: 'product', sku, name: 'City bicycle', amount });
  const [product] = await business.query<{ id: string }>('select id from products where sku=$1', [sku]);
  const deal = (await act(owner, id, { action: 'opportunity', conversation, name: 'Bicycle' })).id as string;
  const quote = await act(owner, id, { action: 'quote', opportunity: deal, product: product.id });
  await asOwner("update orders set sent_at=now()-interval '1 minute' where ref=$1", [quote.ref]);
  const paid = { event: 'payment', ref: quote.ref, orderId: `shop-${quote.ref}`, amount, currency: 'GBP' };
  expect(await business.event(paid as never)).toBe('applied');
  await asOwner('update opportunities set created_at=$2,qualified_at=$2 where id=$1', [deal, days(ago)]);
  await asOwner('update orders set settled_at=$2 where ref=$1', [quote.ref, days(ago)]);
  return { deal, ref: quote.ref as string };
}

test('PH-T2 · an arrival keeps its advert, ad set, campaign, click and link tags, and nothing that names a person', () => {
  expect(
    touchFromReferral({
      ...{ source_type: 'ad', source_id: '1201', ctwa_clid: 'click-1', headline: 'Spring bicycles' },
      source_url: 'https://fb.me/x?phone=12025550101',
    }),
  ).toEqual({
    ...{ source: 'facebook', medium: 'ad', campaign_ref: '1201', ad_id: '1201', headline: 'Spring bicycles' },
    ...{ source_url: 'https://fb.me/x', click_id: 'click-1', click_kind: 'ctwa_clid', evidence: 'platform' },
  });
  expect(touchFromReferral({ source_type: 'post', source_id: '77' })).toMatchObject({
    ...{ medium: 'post', campaign_ref: '77' },
    ad_id: undefined,
  });
  expect(
    touchFromReferral({ source: 'ADS', ad_id: 1301, ads_context_data: { ad_title: 'Helmets' } }),
  ).toMatchObject({ ad_id: '1301', headline: 'Helmets' });

  const tagged = touchFromAddress(
    'https://shop.example.test/bikes?utm_source=Facebook&utm_medium=cpc&utm_campaign=Spring&utm_term=city&utm_content=blue&campaign_id=1&adset_id=2&ad_id=3&fbclid=F-1&email=sam@example.test',
  );
  expect(tagged).toEqual({
    ...{ source: 'facebook', medium: 'cpc', campaign: 'Spring', campaign_ref: undefined },
    ...{ ad_campaign_id: '1', adset_id: '2', ad_id: '3', utm_term: 'city', utm_content: 'blue' },
    ...{
      click_id: 'F-1',
      click_kind: 'fbclid',
      landing: 'https://shop.example.test/bikes',
      evidence: 'link',
    },
  });
  // Facebook marks every link that leaves it, so its mark alone is no proof of an advert.
  expect(touchFromAddress('https://shop.example.test/?fbclid=F-2')).toMatchObject({
    ...{ source: 'meta', medium: undefined, click_kind: 'fbclid' },
  });
  expect(touchFromAddress('https://shop.example.test/?gclid=G-1&gad_campaignid=9')).toMatchObject({
    ...{ source: 'google', medium: 'ad', ad_campaign_id: '9', click_kind: 'gclid' },
  });

  const event = merchantEvent.parse({
    ...{ id: 'e1', event: 'checkout', occurredAt: '2026-12-01T09:05:00Z', ref: '1'.repeat(32) },
    visit: { address: 'https://shop.example.test/pay?utm_source=google&utm_medium=cpc&name=Sam' },
  });
  expect(event).toMatchObject({
    visit: { address: 'https://shop.example.test/pay?utm_source=google&utm_medium=cpc' },
  });
  // A payment is never refused for an address that cannot be read.
  expect(
    merchantEvent.parse({
      ...{ id: 'e2', event: 'payment', occurredAt: '2026-12-01T09:05:00Z', orderId: 'o1' },
      ...{ amount: 100, currency: 'GBP', visit: { address: 'not an address' } },
    }),
  ).toMatchObject({ id: 'e2' });
});

test('PH-T2 · a click on the same advert weeks later is another visit, and the same report twice is one', async () => {
  const business = await shop(await person('Visit owner'), 'Visits');
  const { conversation } = business;
  const click = { ...paidAd, ad_id: '1201' };
  await visit(business, conversation, 40, click);
  await visit(business, conversation, 40, click);
  await visit(business, conversation, 5, click);
  const counted = async () =>
    (await business.query('select 1 from touches where conversation_id=$1', [conversation])).length;
  expect(await counted()).toBe(2);
  // The same click id is the same click, whenever somebody reports it.
  await visit(business, conversation, 4, { ...click, click_id: 'c-1', click_kind: 'ctwa_clid' });
  await visit(business, conversation, 1, { ...click, click_id: 'c-1', click_kind: 'ctwa_clid' });
  expect(await counted()).toBe(3);
  // A paid link after an unpaid one with the same campaign is no repeat. The page of a chat stays the same page.
  const page = { source: 'facebook', campaign: 'Spring', evidence: 'link' } as const;
  await visit(business, conversation, 3, page);
  await visit(business, conversation, 1, page);
  await visit(business, conversation, 1, { ...page, medium: 'cpc' });
  expect(await counted()).toBe(5);
});

test('PH-T2 · a chat found by catching up keeps the page it was opened on', async () => {
  const at = await live.shop('Caught up');
  const chat = live.server.chat(at.account, at.inbox.id, { id: 990_001, name: 'Mona Adel' });
  chat.additional_attributes = {
    referer: 'https://shop.example.test/?utm_source=tiktok&utm_medium=cpc&utm_campaign=Summer',
  };
  live.server.addMessage(chat, { content: 'Do you repair bicycles?' });
  await catchUp({ workspace_id: at.workspace } as never);
  expect(await live.query(at.workspace, 'select source,medium,campaign from touches')).toEqual([
    { source: 'tiktok', medium: 'cpc', campaign: 'Summer' },
  ]);
});

test('PH-T2, PH-T3 · tags travel to the website and back, and a sign-in link belongs to its deal', async () => {
  const owner = await person('Site owner');
  const business = await shop(owner, 'Site');
  const site = await fakeSite();
  try {
    site.key = business.key;
    site.offers = [{ id: 'BIKE', name: 'City bicycle', amount: 9000, currency: 'GBP' }];
    await integrations(
      owner.id,
      business.id,
      integrationAction.parse({ action: 'commerce-site', endpoint: site.address, paymentLink: null }),
    );
    const [first, second] = [await business.deal('City bicycle'), await business.deal('Helmet')];
    const ask = (more: object = {}) =>
      actAccount(
        owner.id,
        business.id,
        accountAction.parse({ action: 'ask', contact: business.contact, ...more }),
      );
    await ask();
    await ask({ opportunity: first });
    await expect(ask({ opportunity: crypto.randomUUID() })).rejects.toMatchObject({ status: 404 });
    // With two open deals nobody can say which one an unnamed link is for.
    expect(
      await business.query('select opportunity_id deal from account_requests order by created_at'),
    ).toEqual([{ deal: null }, { deal: first }]);
    const registered =
      'https://shop.example.test/join?utm_source=facebook&utm_medium=cpc&utm_campaign=Spring';
    await business.event({
      ...{ event: 'registration', account: { id: 'sam' }, link: site.links.at(-1)!.link },
      visit: { address: `${registered}&email=sam@example.test` },
    });

    await act(owner, business.id, { action: 'stage', opportunity: second, stage: 'Lost', reason: 'price' });
    const list = await import('../src/offers').then(({ listOffers }) =>
      listOffers(owner.id, business.id, { conversation: business.conversation }),
    );
    const quote = await business.offer(first, { product: list.offers[0].product });
    const onward = new URL((await startPayment(quote.ref, '?utm_source=google&gclid=G-7&phone=1202555'))!);
    expect(Object.fromEntries(onward.searchParams)).toEqual({ utm_source: 'google', gclid: 'G-7' });
    const paid = { ref: quote.ref, orderId: 'shop-1', amount: 9000, currency: 'GBP' };
    const visited = 'https://shop.example.test/pay?utm_source=google&gclid=G-7';
    await business.event({ event: 'checkout', ref: quote.ref, visit: { address: visited } });
    expect(
      await business.event({ event: 'payment', ...paid, visit: { address: `${visited}&name=Sam` } }),
    ).toBe('applied');
    expect(JSON.stringify(await business.query('select payload from merchant_events'))).not.toMatch(
      /name=Sam|email=sam/,
    );

    const seen = await evidence(business, quote.ref);
    expect(seen.visits.map(({ source, campaign, click_kind }) => [source, campaign, click_kind])).toEqual([
      ['facebook', 'Spring', null],
      ['google', null, 'gclid'],
    ]);
    expect(seen).toMatchObject({
      ...{ verdict: 'ad', journey: 'google', customer: { id: business.contact } },
      ...{ first: seen.visits[0].id, last: seen.visits[1].id, credited: seen.visits[1].id },
      registrations: [{ sentAt: expect.any(Date), usedAt: expect.any(Date) }],
      offer: { sentAt: expect.any(Date), openedAt: expect.any(Date) },
      payment: { by: 'website', reference: 'shop-1' },
      deal: { id: first, name: 'City bicycle' },
    });
  } finally {
    await site.stop();
  }
});

test('PH-T1, PH-T3 · conversations, qualified deals and paid orders are counted apart, and so is each kind of proof', async () => {
  const owner = await person('Proof owner');
  const business = await shop(owner, 'Proofs');
  const arrive = async (name: string, ago: number, touch?: Touch) => {
    const { conversation } = await customer(business, name, ago);
    if (touch) await visit(business, conversation, ago, touch);
    return conversation;
  };
  const link = { evidence: 'link' } as const;
  const orders: Record<string, string> = {};
  for (const [name, ago, touch] of [
    ['ad', 12, paidAd],
    ['late', 50, paidAd],
    ['post', 12, { source: 'facebook', medium: 'post', evidence: 'platform' }],
    ['search', 12, { source: 'google', medium: 'organic', ...link }],
    ['friend', 12, { source: 'friend', evidence: 'told' }],
    ['untagged', 12, { source: 'facebook', ...link }],
    ['nothing', 12, undefined],
  ] as [string, number, Touch | undefined][])
    orders[name] = (await sold(business, await arrive(name, ago, touch), 10)).ref;
  // An advert that brought a question and no sale yet, and one that brought a deal nobody has qualified.
  await arrive('asks', 9, paidAd);
  const { id: open } = await act(owner, business.id, {
    ...{ action: 'opportunity', name: 'Asks for a price' },
    conversation: await arrive('wants', 9, paidAd),
  });
  expect(open).toBeTruthy();
  // This customer already wanted to buy when the advert was opened, so it did not bring the deal.
  const ready = await arrive('ready', 12);
  orders.ready = (await sold(business, ready, 10)).ref;
  await visit(business, ready, 3, paidAd);
  // What happened after the payment cannot have brought it, unless the customer says so.
  const [{ conversation: silent }] = await business.query<{ conversation: string }>(
    `select p.conversation_id conversation from orders o join quotes q on q.id=o.quote_id
       join opportunities p on p.id=q.opportunity_id where o.ref=$1`,
    [orders.nothing],
  );
  await visit(business, silent, 2, { source: 'google', medium: 'organic', ...link });

  const seen = await report(owner, business);
  expect(seen).toMatchObject({
    started: 4,
    qualifiedByAd: 1,
    proof: { ad: 1, late: 1, organic: 2, other: 1, unknown: 3 },
  });
  expect(await rows(business, 'started')).toHaveLength(4);
  expect(await rows(business, 'qualifiedByAd')).toHaveLength(1);
  const of = async (measure: Measure) => (await rows(business, measure)).sort();
  expect(await of('advertised')).toEqual([orders.ad]);
  expect(await of('late')).toEqual([orders.late]);
  expect(await of('organic')).toEqual([orders.post, orders.search].sort());
  expect(await of('otherSource')).toEqual([orders.friend]);
  expect(await of('unknownSource')).toEqual([orders.untagged, orders.nothing, orders.ready].sort());
  expect(await evidence(business, orders.nothing)).toMatchObject({
    ...{ verdict: 'unknown', journey: 'unknown', first: null, last: null, credited: null, visits: [] },
  });
  // The first message, the deal, the offer and the payment each stand with their date.
  expect(await evidence(business, orders.ad)).toMatchObject({
    ...{ verdict: 'ad', campaign: 'Spring', window: 30 },
    conversation: { channel: 'Demo inbox', startedAt: expect.any(Date) },
    deal: { qualifiedAt: expect.any(Date) },
    payment: { at: expect.any(Date), by: 'website' },
  });
});

test('PH-T7 · the last paid click inside the window of the business gets the credit, across every chat of the customer', async () => {
  const [owner, manager] = await Promise.all(['Window owner', 'Window manager'].map(person));
  const business = await shop(owner, 'Window');
  await business.join(manager, 'manager');
  const one = await customer(business, 'Sam', 55);
  const other = await customer(business, 'Sam', 20, one.contact);
  await visit(business, one.conversation, 55, { source: 'instagram', medium: 'post', evidence: 'platform' });
  await visit(business, other.conversation, 20, { ...paidAd, campaign: 'Spring' });
  await visit(business, one.conversation, 12, {
    ...{ source: 'google', medium: 'cpc', campaign: 'Autumn', evidence: 'link' },
  });
  await visit(business, one.conversation, 11, { source: 'newsletter', medium: 'email', evidence: 'link' });
  const { ref } = await sold(business, one.conversation, 10);
  const verdict = async () => {
    const { verdict: found, campaign, window, visits, first, last } = await evidence(business, ref);
    const named = (id: string | null) => visits.find((row) => row.id === id)?.source;
    return [found, campaign, window, named(first), named(last)];
  };
  expect(await verdict()).toEqual(['ad', 'Autumn', 30, 'instagram', 'newsletter']);
  expect(await rows(business, 'orders', { first: 'organic', last: 'campaign' })).toEqual([ref]);
  expect(await rows(business, 'orders', { first: 'google' })).toEqual([]);
  expect((await report(owner, business)).ends).toEqual(
    expect.arrayContaining([
      { journey: 'organic', first: 1, last: 0 },
      { journey: 'campaign', first: 0, last: 1 },
    ]),
  );

  const setWindow = async (user: User, length: number) =>
    act(user, business.id, { action: 'attribution-window', days: length });
  await expect(setWindow(manager, 7)).rejects.toMatchObject({ status: 403 });
  await expect(setWindow(owner, 0)).rejects.toThrow();
  await setWindow(owner, 1);
  expect(await verdict()).toEqual(['late', null, 1, 'instagram', 'newsletter']);
  expect(await report(owner, business)).toMatchObject({ windowDays: 1, proof: { ad: 0, late: 1 } });
  const [log] = await business.query(
    "select detail from tenant_audit where action='workspace.attribution-window'",
  );
  expect(log).toEqual({ detail: { before: { days: 30 }, after: { days: 1 } } });
});

test('PH-T3 · a manager matches an order by hand with a reason, sees who decided what, and can take it back', async () => {
  const [owner, manager, agent] = await Promise.all(
    ['Match owner', 'Match manager', 'Match agent'].map(person),
  );
  const business = await shop(owner, 'Match');
  await business.join(manager, 'manager');
  await business.join(agent, 'agent');
  const { conversation, contact } = await customer(business, 'Mona', 15);
  const { ref } = await sold(business, conversation, 10);
  await expect(evidence(business, ref, agent)).rejects.toMatchObject({ status: 403 });
  await expect(evidence(business, '0'.repeat(32))).rejects.toMatchObject({ status: 404 });
  await expect(match(business, { ref, choice: 'organic', seen: null })).rejects.toThrow();
  const because = { ref, reason: 'She showed me the ad on her phone' };
  await expect(
    match(business, { ...because, choice: 'campaign', campaign: crypto.randomUUID(), seen: null }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(match(business, { ...because, choice: 'organic', seen: null }, agent)).rejects.toMatchObject({
    status: 403,
  });

  const spring = { platform: 'meta', name: 'Spring' };
  await match(business, { ...because, choice: 'campaign', named: spring, seen: null }, manager);
  const matched = await evidence(business, ref);
  expect(matched).toMatchObject({
    ...{ verdict: 'ad', byHand: true, journey: 'meta', campaign: 'Spring', proof: 'person', credited: null },
    decisions: [{ choice: 'campaign', campaign: 'Spring', reason: because.reason, by: 'Match manager' }],
  });
  expect(await report(owner, business)).toMatchObject({
    proof: { ad: 1, unknown: 0 },
    campaigns: [{ name: 'Spring', orders: 1, proof: 'confirmed' }],
  });
  // Somebody who still looks at the page from before that decision must look again.
  await expect(match(business, { ...because, choice: 'unknown', seen: null })).rejects.toMatchObject({
    status: 409,
    code: 'sourceChanged',
  });
  await match(business, { ...because, choice: 'organic', seen: matched.decisions[0].id });
  const organic = await evidence(business, ref);
  expect(organic).toMatchObject({ verdict: 'organic', byHand: true, journey: 'organic', campaign: null });
  expect(await rows(business, 'matched')).toEqual([ref]);
  await match(business, { ...because, choice: 'automatic', seen: organic.decisions[0].id });
  const undone = await evidence(business, ref);
  expect(undone).toMatchObject({ verdict: 'unknown', byHand: false });
  expect(undone.decisions.map(({ choice }) => choice)).toEqual(['automatic', 'organic', 'campaign']);
  expect(
    await business.query(
      "select action from tenant_audit where action like 'order.source%' or action='report.evidence'",
    ),
  ).toEqual(expect.arrayContaining([{ action: 'order.source_matched' }, { action: 'report.evidence' }]));

  // The words about a customer go when the customer is removed. The decision itself stays with the sale.
  await visit(business, conversation, 14, {
    ...{ source: 'google', medium: 'cpc', utm_term: 'near me', evidence: 'link' },
  });
  await scoped(owner.id, business.id, (tx) => tx.query('select forget_customer($1)', [contact]));
  expect(await business.query('select distinct reason from order_sources')).toEqual([{ reason: '[erased]' }]);
  expect(await business.query('select utm_term,landing from touches')).toEqual([
    { utm_term: null, landing: null },
  ]);
});

test('PH-T1 · a supervisor of one team opens the evidence of that team only, and no other business sees any', async () => {
  const [owner, lead, stranger] = await Promise.all(['Team owner', 'Team lead', 'Stranger'].map(person));
  const business = await shop(owner, 'Teams');
  const elsewhere = await shop(stranger, 'Elsewhere');
  await business.join(lead, 'manager');
  const { id: team } = await act(owner, business.id, { action: 'team', name: 'North', members: [lead.id] });
  await act(owner, business.id, { action: 'member', member: lead.id, scope: 'teams' });
  const mine = await customer(business, 'In the team', 12);
  const other = await customer(business, 'Outside', 12);
  await visit(business, mine.conversation, 12, paidAd);
  const [inside, outside] = [
    await sold(business, mine.conversation, 10),
    await sold(business, other.conversation, 10),
  ];
  await asOwner('update conversations set team_id=$2,assignee=null where id=$1', [mine.conversation, team]);
  await asOwner('update conversations set assignee=$2 where id=$1', [other.conversation, owner.id]);
  expect(await evidence(business, inside.ref, lead)).toMatchObject({ verdict: 'ad' });
  await expect(evidence(business, outside.ref, lead)).rejects.toMatchObject({ status: 404 });
  const secret = await match(business, {
    ...{ ref: outside.ref, choice: 'campaign', named: { platform: 'google', name: 'Secret' } },
    ...{ reason: 'Told on the phone', seen: null },
  });
  expect(secret).toEqual({ ref: outside.ref });
  const [{ id: hidden }] = await business.query<{ id: string }>(
    "select id from campaigns where name='Secret'",
  );
  const reach = { ref: inside.ref, choice: 'campaign', reason: 'Any', seen: null };
  // A campaign that brought this team nobody is not theirs to see, and a new one concerns the whole business.
  await expect(match(business, { ...reach, campaign: hidden }, lead)).rejects.toMatchObject({ status: 404 });
  await expect(
    match(business, { ...reach, named: { platform: 'google', name: 'New' } }, lead),
  ).rejects.toMatchObject({ status: 403 });
  await match(business, { ...reach, choice: 'unknown' }, lead);
  await expect(evidence(elsewhere, inside.ref)).rejects.toMatchObject({ status: 404 });
  await expect(orderEvidence(stranger.id, business.id, inside.ref)).rejects.toMatchObject({ status: 403 });
});

test('PH-T7 · the platform’s own numbers stand beside ours, with what explains the difference', async () => {
  const owner = await person('Compare owner');
  const business = await shop(owner, 'Compare');
  const spend = (data: object) => actSpend(owner.id, business.id, spendAction.parse(data));
  const load = async (csv: string) => {
    const preview = (await spend({ action: 'preview', csv })) as SpendPreview;
    expect(preview.issues).toEqual([]);
    return { preview, done: await spend({ action: 'commit', csv, revision: preview.revision }) };
  };
  const day = (ago: number) => days(ago).toISOString().slice(0, 10);
  const { conversation } = await customer(business, 'Sam', 12);
  await visit(business, conversation, 12, paidAd);
  await sold(business, conversation, 10);
  expect(await report(owner, business)).toMatchObject({ platforms: [] });
  const cost = `source,campaign,date,amount\nmeta,Spring,${day(12)},20.00\n`;
  await load(cost);
  expect((await report(owner, business)).platforms).toEqual([]);

  const head = 'source,campaign,date,amount,conversations,purchases,purchase_value';
  const full = `${head}\nmeta,Spring,${day(12)},20.00,9,2.5,250.00\nmeta,Spring,${day(11)},5.00,,,\n`;
  const { preview } = await load(full);
  // The same cost with new results is a change to that day.
  expect(preview.counts).toEqual({ add: 1, update: 1, unchanged: 0 });
  // A later file with costs alone leaves the results that are here.
  await load(cost);
  const seen = await report(owner, business);
  expect(seen.platforms).toEqual([
    {
      family: 'meta',
      ...{ days: 1, conversations: 9, purchases: 2.5 },
      value: expect.objectContaining({ grossMinor: 25_000 }),
      ours: expect.objectContaining({ conversations: 1, orders: 1 }),
    },
  ]);
  expect(seen.platforms[0].ours.receipts.netMinor).toBe(10_000);
  expect(seen).toMatchObject({ periodDays: 61, reasons: { late: 0, matched: 0, unknown: 0, refunds: 0 } });
  // One part of the business against the platform's whole would explain nothing.
  expect((await report(owner, business, { staff: owner.id })).platforms).toEqual([]);
  expect(
    await spend({ action: 'preview', csv: `${head}\nmeta,Spring,${day(12)},20.00,-1,x,1.234\n` }),
  ).toMatchObject({
    status: 'invalid',
    issues: [{ field: 'conversations' }, { field: 'purchases' }, { field: 'purchase_value' }],
  });
});

test('PH-T1 · orders of a campaign that nobody has claimed can be opened, also when a link names it by id only', async () => {
  const owner = await person('Unclaimed owner');
  const business = await shop(owner, 'Unclaimed');
  const orders: string[] = [];
  for (const [name, touch] of [
    ['Spring one', paidAd],
    ['Spring two', { ...paidAd, campaign: 'spring' }],
    ['Google spring', { ...paidAd, source: 'google' }],
    ['By id', touchFromAddress('https://shop.example.test/?gclid=G-9&gad_campaignid=901')!],
    ['No name', touchFromAddress('https://shop.example.test/?gclid=G-10')!],
  ] as [string, Touch][]) {
    const { conversation } = await customer(business, name, 12);
    await visit(business, conversation, 12, touch);
    orders.push((await sold(business, conversation, 10)).ref);
  }
  const { campaigns } = await report(owner, business);
  expect(
    campaigns.map(({ family, name, orders: count }) => `${family} ${name.toLowerCase()} ${count}`).sort(),
  ).toEqual(['google  1', 'google 901 1', 'google spring 1', 'meta spring 2']);
  const behind = async (family: string, name: string) =>
    rows(business, 'advertised', {
      came: campaigns.find((row) => row.family === family && row.name.toLowerCase() === name)!.key,
    });
  expect((await behind('meta', 'spring')).sort()).toEqual([orders[0], orders[1]].sort());
  expect(await behind('google', 'spring')).toEqual([orders[2]]);
  expect(await behind('google', '901')).toEqual([orders[3]]);
  expect(await behind('google', '')).toEqual([orders[4]]);
});

test('PH-T1, PH-T7 · a qualified deal and its paid order follow the same rule about the ad', async () => {
  const owner = await person('Same rule owner');
  const business = await shop(owner, 'Same rule');
  // The ad was opened in another chat of the same customer.
  const one = await customer(business, 'Sam', 12);
  const other = await customer(business, 'Sam', 11, one.contact);
  await visit(business, one.conversation, 12, paidAd);
  const { deal } = await sold(business, other.conversation, 10);
  // This click was too old before the deal was there.
  const late = await customer(business, 'Mona', 55);
  await visit(business, late.conversation, 55, paidAd);
  await sold(business, late.conversation, 10);
  expect(await report(owner, business)).toMatchObject({ qualifiedByAd: 1, proof: { ad: 1, late: 1 } });
  expect(await rows(business, 'qualifiedByAd')).toEqual([deal]);
});

test('PH-T3 · a website opened without any tag proves no source', async () => {
  const owner = await person('Untagged owner');
  const business = await shop(owner, 'Untagged');
  const { conversation } = await customer(business, 'Sam', 12);
  await visit(business, conversation, 12, touchFromAddress('https://shop.example.test/')!);
  const { ref } = await sold(business, conversation, 10);
  expect(await evidence(business, ref)).toMatchObject({ verdict: 'unknown', journey: 'direct' });
  expect(await rows(business, 'unknownSource')).toEqual([ref]);
});

test('PH-T2 · a visit counts when its event comes late, or from a website whose clock is slow', async () => {
  const owner = await person('Clock owner');
  const business = await shop(owner, 'Clocks');
  const sell = async () => {
    const deal = await business.deal('City bicycle');
    const [product] = await business.query<{ id: string; amount: number }>('select id,amount from products');
    const { ref, offer } = await business.offer(deal, { product: product.id });
    return {
      ref,
      paid: { event: 'payment', ref, orderId: `shop-${ref}`, amount: offer.amount, currency: 'GBP' },
    };
  };
  const tagged = (click: string) => ({
    address: `https://shop.example.test/?utm_source=google&utm_medium=cpc&gclid=${click}`,
  });
  const clicks = async (ref: string) =>
    (await evidence(business, ref)).visits.map(({ click_id }) => click_id);

  const first = await sell();
  const before = new Date().toISOString();
  expect(await business.event(first.paid as never)).toBe('applied');
  await business.event({ event: 'checkout', ref: first.ref, occurredAt: before, visit: tagged('G-1') });
  expect(await clicks(first.ref)).toEqual(['G-1']);

  const second = await sell();
  // Half a minute behind the time at which this app sent the offer.
  const slow = new Date(Date.now() - 30_000).toISOString();
  expect(await business.event({ ...second.paid, occurredAt: slow, visit: tagged('G-2') } as never)).toBe(
    'applied',
  );
  expect(await evidence(business, second.ref)).toMatchObject({ verdict: 'ad' });
});

test('PH-T2 · erasing a customer takes the click out of the stored events of a renewal too', async () => {
  const owner = await person('Forget owner');
  const business = await shop(owner, 'Forget');
  const { conversation, contact } = await customer(business, 'Mona', 12);
  const { ref } = await sold(business, conversation, 10);
  const renewal = {
    ...{ event: 'payment', kind: 'renewal', orderId: 'renewal-1', parentOrderId: `shop-${ref}` },
    ...{ amount: 5000, currency: 'GBP' },
    visit: { address: 'https://shop.example.test/?utm_source=google&gclid=G-renewal' },
  };
  expect(await business.event(renewal as never)).toBe('applied');
  const stored = async () => JSON.stringify(await business.query('select payload from merchant_events'));
  expect(await stored()).toContain('G-renewal');
  await scoped(owner.id, business.id, (tx) => tx.query('select forget_customer($1)', [contact]));
  expect(await stored()).not.toContain('G-renewal');
});

test('PH-T1 · the evidence of a customer with very many visits still shows the ones that decide', async () => {
  const owner = await person('Many owner');
  const business = await shop(owner, 'Many');
  const { conversation } = await customer(business, 'Sam', 40);
  await visit(business, conversation, 40, { source: 'instagram', medium: 'post', evidence: 'platform' });
  await visit(business, conversation, 39, paidAd);
  await asOwner(
    `insert into touches (workspace_id,conversation_id,source,medium,campaign,evidence,occurred_at)
     select $1,$2,'newsletter','email','Issue '||n,'link',now()-interval '39 days'+n*interval '1 hour' from generate_series(1,230) n`,
    [business.id, conversation],
  );
  const { ref } = await sold(business, conversation, 10);
  const { visits, first, last, credited, verdict } = await evidence(business, ref);
  expect(verdict).toBe('ad');
  const shown = visits.map(({ id }) => id);
  expect(shown).toHaveLength(200);
  expect(shown[0]).toBe(first);
  expect(shown).toContain(credited);
  expect(shown.at(-1)).toBe(last);
});

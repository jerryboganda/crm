import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { act, sell, shop, type Shop } from './commerce';
import { fakeSite } from './fake-site';
import { asOwner, person, takesTurns } from './people';
import { actAccount, accountAction } from '../src/accounts';
import { merchantEvent, paymentLink, siteAddress } from '../src/connector';
import { integrationAction, integrations } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { listOffers } from '../src/offers';
import { readPayPage, startPayment } from '../src/pay';
import { reconcile, scheduleReconcile } from '../src/reconcile';
import { changeContact, contactChange } from '../src/records';
import { readRepairs } from '../src/repair';
import { readWorkspace } from '../src/workspace';
import { received } from './whole';

takesTurns(test);

type Site = Awaited<ReturnType<typeof fakeSite>>;
const sites: Site[] = [];
test.afterAll(async () => {
  await Promise.all(sites.map((site) => site.stop()));
});

const connect = (business: Shop, fields: object) =>
  integrations(
    business.owner.id,
    business.id,
    integrationAction.parse({ action: 'commerce-site', endpoint: null, paymentLink: null, ...fields }),
  );
async function connected(name: string) {
  const business = await shop(await person(`${name} owner`), name);
  const site = await fakeSite();
  sites.push(site);
  site.key = business.key;
  site.offers = [
    {
      id: 'PACK-3M',
      name: 'Three month pack',
      amount: 9000,
      regularAmount: 12000,
      currency: 'GBP',
      region: 'United Kingdom',
      inclusions: ['Two mock tests', 'One tutor call'],
      validUntil: '2040-01-01T00:00:00Z',
    },
    { id: 'BOOK', name: 'Tutor session', amount: 3000, currency: 'GBP', kind: 'top_up' },
  ];
  await connect(business, { endpoint: site.address });
  return { business, site };
}
const jobs = () => runJobs({ 'sales.reconcile': reconcile }, 50);
const accounts = (business: Shop, data: object) =>
  actAccount(business.owner.id, business.id, accountAction.parse(data)) as Promise<any>;
const offersOf = (business: Shop, account?: string) =>
  listOffers(business.owner.id, business.id, { conversation: business.conversation, account });

test('0.08 · the published sample events are valid and keep the same identifiers through a sale', async () => {
  const samples = JSON.parse(readFileSync('docs/connector-events.json', 'utf8')) as {
    id: string;
    event: string;
  }[];
  for (const sample of samples) expect(merchantEvent.parse(sample), sample.id).toMatchObject(sample);
  expect(new Set(samples.map(({ event }) => event))).toEqual(
    new Set(['registration', 'checkout', 'payment', 'activation', 'refund', 'dispatch', 'expiry']),
  );
  const guide = readFileSync('docs/CONNECTOR.md', 'utf8');
  for (const { event } of samples) expect(guide).toContain(`\`${event}\``);
});

test('OET is one client: no product code names it', () => {
  const named: string[] = [];
  for (const root of ['src', 'app'])
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }))
      if (
        /\.(ts|tsx|css|mjs)$/.test(file) &&
        /\bOET\b|hesham|fawaterak|tutor book/i.test(readFileSync(`${root}/${file}`, 'utf8'))
      )
        named.push(`${root}/${file}`);
  expect(named).toEqual([]);
});

test('2.02 · offers show what the website says now, and nothing is quoted when it does not answer', async () => {
  const { business, site } = await connected('Live prices');
  const list = await offersOf(business);
  expect(list).toMatchObject({ from: 'site', account: null });
  expect(Date.now() - Date.parse(list.checked_at)).toBeLessThan(10_000);
  expect(list.offers[0]).toMatchObject({
    name: 'Three month pack',
    amount: 9000,
    regular_amount: 12000,
    currency: 'GBP',
    region: 'United Kingdom',
    inclusions: ['Two mock tests', 'One tutor call'],
    blocked: null,
  });
  const [pack, session] = list.offers;
  const first = await business.deal('Course');

  // The price moves on the website between looking and quoting. The customer gets the new one.
  site.offers[0].amount = 8500;
  const quote = await act(business.owner, business.id, {
    action: 'quote',
    opportunity: first,
    product: pack.product,
  });
  expect(quote.offer).toEqual({ name: 'Three month pack', amount: 8500, currency: 'GBP' });
  expect(site.quotes[0]).toMatchObject({ ref: quote.ref, returnUrl: quote.url });
  const { orders } = await business.chat();
  expect(orders[0]).toMatchObject({ managed: true, amount: 8500 });

  site.offers[0].validUntil = '2020-01-01T00:00:00Z';
  expect((await offersOf(business)).offers[0].blocked).toBe('priceExpired');
  const again = { action: 'quote', opportunity: first, product: pack.product };
  await expect(act(business.owner, business.id, again)).rejects.toMatchObject({ code: 'priceExpired' });

  site.down = true;
  await expect(offersOf(business)).rejects.toMatchObject({ status: 502, code: 'siteUnavailable' });
  await expect(
    act(business.owner, business.id, { ...again, product: session.product }),
  ).rejects.toMatchObject({ code: 'siteUnavailable' });
  expect((await business.chat()).orders).toHaveLength(1);
  site.down = false;
  site.key = 'another key';
  await expect(offersOf(business)).rejects.toMatchObject({ code: 'siteUnavailable' });
});

test('2.02 · each account gets its own eligibility, and two accounts must be chosen between', async () => {
  const { business, site } = await connected('Eligibility');
  site.accounts = [
    { id: 'enrolled', hint: 'Sam, course member', phone: '+12025550101' },
    { id: 'guest', hint: 'Sam, no course', phone: '+12025550101' },
  ];
  site.refused.set('guest', { BOOK: 'Needs an active course' });
  for (const account of ['enrolled', 'guest']) {
    await accounts(business, { action: 'ask', contact: business.contact, account });
    await business.event({ event: 'registration', account: { id: account }, link: site.links.at(-1)!.link });
  }
  const linked = (await business.chat()).accounts;
  expect(linked).toHaveLength(2);
  const open = await offersOf(business);
  expect(open.account).toBeNull();
  const session = open.offers.find(({ sku }) => sku === 'BOOK')!;
  const seen = await Promise.all(
    linked.map(async ({ id }) => (await offersOf(business, id)).offers.find(({ sku }) => sku === 'BOOK')!),
  );
  expect(seen.map(({ blocked, reason }) => [blocked, reason])).toEqual([
    [null, null],
    ['notEligible', 'Needs an active course'],
  ]);
  const opportunity = await business.deal('Tutor');
  const quote = { action: 'quote', opportunity, product: session.product };
  await expect(act(business.owner, business.id, quote)).rejects.toMatchObject({ code: 'chooseAccount' });
  await expect(act(business.owner, business.id, { ...quote, account: linked[1].id })).rejects.toMatchObject({
    code: 'notEligible',
  });
  await act(business.owner, business.id, { ...quote, account: linked[0].id });
  expect(site.quotes.at(-1)!.account).toBe('enrolled');
});

test('2.01 · a shared phone asks for a choice, and only a sign-in or a confirmed email links an account', async () => {
  const { business, site } = await connected('Linking');
  site.accounts = [
    { id: 'mother', hint: 'mona.salem@family.example, 01005550123', phone: '+12025550101' },
    { id: 'son', hint: 'omar.salem@family.example', phone: '+12025550101' },
    { id: 'mail', hint: 'sam@home.example', email: 'sam@home.example' },
  ];
  const [phone] = (await business.chat()).contact.identities;
  const found = await accounts(business, { action: 'find', contact: business.contact, identity: phone.id });
  expect(found).toEqual({
    linked: false,
    choices: [
      { id: 'mother', hint: 'm•••@f•••.example, ••••••••123' },
      { id: 'son', hint: 'o•••@f•••.example' },
    ],
  });
  expect((await business.chat()).accounts).toEqual([]);

  // Even one match on a phone is not proof of who is writing.
  site.accounts.splice(1, 1);
  expect(
    await accounts(business, { action: 'find', contact: business.contact, identity: phone.id }),
  ).toMatchObject({ linked: false, choices: [{ id: 'mother' }] });

  const asked = await accounts(business, { action: 'ask', contact: business.contact, account: 'mother' });
  const { link } = site.links[0];
  expect(asked.url).toBe(`https://shop.example.test/link/${link}`);
  // The customer signs in to a different account than the one staff picked.
  expect(await business.event({ event: 'registration', account: { id: 'son' }, link })).toBe('needs_review');
  expect(await business.event({ event: 'registration', account: { id: 'mother' }, link })).toBe(
    'needs_review',
  );
  expect((await business.chat()).accounts).toEqual([]);
  await accounts(business, { action: 'ask', contact: business.contact });
  const signedIn = {
    event: 'registration' as const,
    account: { id: 'mother', hint: 'mona.salem@family.example' },
    link: site.links[1].link,
  };
  expect(await business.event(signedIn)).toBe('applied');
  const [account] = (await business.chat()).accounts;
  expect(account).toMatchObject({ method: 'sign-in', hint: 'm•••@f•••.example' });
  expect(JSON.stringify(await business.chat())).not.toContain('mother');

  // A typed email proves nothing. One the customer confirmed does.
  await changeContact(
    business.owner.id,
    business.id,
    business.contact,
    contactChange.parse({ action: 'add-email', value: 'sam@home.example' }),
  );
  const email = (await business.chat()).contact.identities.find(({ kind }) => kind === 'email')!;
  const byEmail = { action: 'find', contact: business.contact, identity: email.id };
  expect(await accounts(business, byEmail)).toMatchObject({ linked: false, choices: [{ id: 'mail' }] });
  await business.query("update contact_identities set verified_at=now() where kind='email'");
  expect(await accounts(business, byEmail)).toEqual({ linked: true, choices: [] });

  await accounts(business, { action: 'unlink', account: account.id });
  expect((await business.chat()).accounts).toMatchObject([{ method: 'email' }]);
  const log = await business.query<{ action: string }>(
    "select action from tenant_audit where action like 'account.%' order by occurred_at,id",
  );
  expect(log.map(({ action }) => action)).toEqual(
    expect.arrayContaining(['account.searched', 'account.requested', 'account.linked', 'account.unlinked']),
  );
  // A sign-up that no one here asked for says nothing about any customer.
  expect(await business.event({ event: 'registration', account: { id: 'stranger' } })).toBe('ignored');
});

test('2.04 · the checkout link carries only an opaque reference and opens the website checkout', async () => {
  const { business, site } = await connected('Checkout link');
  await act(business.owner, business.id, {
    action: 'heard-from',
    conversation: business.conversation,
    source: 'instagram',
    campaign: 'January intake',
  });
  const opportunity = await business.deal('Course');
  const { offers } = await offersOf(business);
  const draft = await act(business.owner, business.id, {
    action: 'quote',
    opportunity,
    product: offers[0].product,
  });
  expect(new URL(draft.url).pathname).toBe(`/pay/${draft.ref}`);
  expect(new URL(draft.url).search + new URL(draft.url).hash).toBe('');
  expect(await readPayPage(draft.ref)).toBeNull();
  await business.say(draft.url);

  const page = (await readPayPage(draft.ref))!;
  expect(page).toMatchObject({
    state: 'open',
    online: true,
    amount: 9000,
    business: { name: 'Checkout link' },
  });
  expect(JSON.stringify(page)).not.toMatch(/Sam Example|2025550101|January intake/);
  expect(await startPayment(draft.ref)).toBe(`https://shop.example.test/checkout/${draft.ref}`);
  expect(JSON.stringify(site.quotes)).not.toMatch(/Sam Example|2025550101|January intake/);
  const [kept] = await business.query(
    `select t.source,t.campaign,t.evidence,p.sales_owner,o.opened_at is not null opened from orders o
     join touches t on t.id=o.touch_id join quotes q on q.id=o.quote_id join opportunities p on p.id=q.opportunity_id`,
  );
  expect(kept).toEqual({
    source: 'instagram',
    campaign: 'January intake',
    evidence: 'told',
    sales_owner: business.owner.id,
    opened: true,
  });
  await business.event({
    event: 'payment',
    ref: draft.ref,
    orderId: 'order-1',
    amount: 9000,
    currency: 'GBP',
  });
  expect((await readPayPage(draft.ref))!.state).toBe('paid');
  expect(await startPayment(draft.ref)).toBeNull();
  expect(await readPayPage('0'.repeat(32))).toBeNull();
  expect(await readPayPage('not a reference')).toBeNull();
});

test('2.09 · the daily check picks up what never arrived, once, and names what it cannot match', async () => {
  const { business, site } = await connected('Reconcile');
  await jobs();
  expect(
    (await readWorkspace(business.owner.id, business.id)).products!.map(({ sku, managed }) => [sku, managed]),
  ).toEqual([
    ['BOOK', true],
    ['PACK-3M', true],
    ['SAMPLE-001', false],
  ]);
  const { offers } = await offersOf(business);
  const quote = await business.offer(await business.deal('Course'), { product: offers[0].product });
  const base = { ref: quote.ref, orderId: 'order-9', currency: 'GBP', occurredAt: new Date().toISOString() };
  site.events = [
    { ...base, id: 'late-refund', event: 'refund', refundId: 'r1', amount: 1000 },
    { ...base, id: 'late-access', event: 'activation' },
    { ...base, id: 'lost-payment', event: 'payment', amount: 9000 },
    { ...base, id: 'stray', event: 'payment', ref: '9'.repeat(32), orderId: 'order-stray', amount: 500 },
    { nonsense: true },
  ];
  await sell(business.owner, business.id, { action: 'reconcile' });
  await jobs();
  expect(await business.order(quote.ref)).toMatchObject({ status: 'fulfilled', refunded: 1000 });
  await sell(business.owner, business.id, { action: 'reconcile' });
  await jobs();
  expect(await business.order(quote.ref)).toMatchObject({ status: 'fulfilled', refunded: 1000 });
  const { issues } = await readRepairs(business.owner.id, business.id);
  expect(issues.map(({ kind, code }) => `${kind}:${code}`).sort()).toEqual([
    'connection:unreadableEvents',
    'payment:unknownOrder',
  ]);

  // The stray payment is attached by hand to the deal it belongs to, and counted once.
  const stray = issues.find(({ kind }) => kind === 'payment')!;
  const other = await business.deal('Walk-in');
  await expect(
    sell(business.owner, business.id, { action: 'resolve', issue: stray.id, as: 'count' }),
  ).rejects.toMatchObject({ code: 'chooseDeal' });
  await sell(business.owner, business.id, {
    action: 'resolve',
    issue: stray.id,
    as: 'count',
    opportunity: other,
  });
  expect(await business.stage(other)).toBe('Paid');
  await expect(
    sell(business.owner, business.id, {
      action: 'resolve',
      issue: stray.id,
      as: 'count',
      opportunity: other,
    }),
  ).rejects.toMatchObject({ code: 'closed' });
  expect(await received(business.owner.id, business.id)).toEqual({
    sales: 2,
    net: [{ currency: 'GBP', amount: 8500 }],
  });

  // Due once a day, and a website that stays silent becomes a question for the owner.
  await scheduleReconcile(Date.now() + 1e9);
  const due = () => business.query("select kind from jobs where kind='sales.reconcile'");
  expect(await due()).toEqual([]);
  await business.query("update integrations set synced_at=now()-interval '25 hours' where kind='commerce'");
  await scheduleReconcile(Date.now() + 2e9);
  // It is the turn of the shops of other tests too, and enough of them would take every place in one round.
  await asOwner("delete from jobs where kind='sales.reconcile' and workspace_id<>$1", [business.id]);
  expect(await due()).toHaveLength(1);
  site.down = true;
  for (let attempt = 0; attempt < 3; attempt++) {
    await jobs();
    await business.query("update jobs set run_at=now() where kind='sales.reconcile'");
  }
  const codes = (await readRepairs(business.owner.id, business.id)).issues.map(({ code }) => code);
  expect(codes).toEqual(['unreadableEvents', 'status']);
  const { connected: links } = await integrations(business.owner.id, business.id);
  expect(links[0]).toMatchObject({ kind: 'commerce', sync_failure: 'status:503' });
  site.down = false;
  site.events.pop();
  await jobs();
  // Answering again closes its own question. The event nobody could read stays until a person has dealt with it.
  const [unread, ...rest] = (await readRepairs(business.owner.id, business.id)).issues;
  expect([unread.code, rest]).toEqual(['unreadableEvents', []]);
  await sell(business.owner, business.id, {
    action: 'resolve',
    issue: unread.id,
    as: 'close',
    reason: 'The website fixed its export',
  });
  expect((await readRepairs(business.owner.id, business.id)).issues).toEqual([]);
});

test('S1.04 · website and payment addresses must be safe, and leaving a website retires its items', async () => {
  for (const address of [
    'http://shop.example.test',
    'https://user:pass@shop.example.test',
    'https://shop.example.test/api?key=1',
    'ftp://shop.example.test',
    'http://127.0.0.1.example.test',
  ])
    expect(siteAddress.safeParse(address).success, address).toBe(false);
  expect(siteAddress.parse('https://shop.example.test/crm/')).toBe('https://shop.example.test/crm');
  for (const link of ['https://pay.example.test/{ref}?amount={amount}', 'https://pay.example.test/?r={ref}'])
    expect(paymentLink.safeParse(link).success, link).toBe(true);
  for (const link of [
    'https://pay.example.test/',
    'http://pay.example.test/{ref}',
    'https://{ref}.example.test/',
    'x{ref}',
  ])
    expect(paymentLink.safeParse(link).success, link).toBe(false);

  const { business } = await connected('Leaving');
  await jobs();
  const edit = { action: 'product', sku: 'BOOK', name: 'Mine now', amount: 100 };
  await expect(act(business.owner, business.id, edit)).rejects.toMatchObject({ code: 'managedOnSite' });
  await connect(business, { paymentLink: 'https://pay.example.test/{ref}?amount={amount}' });
  const { products } = await readWorkspace(business.owner.id, business.id);
  expect(products!.map(({ sku }) => sku)).toEqual(['SAMPLE-001']);
  await act(business.owner, business.id, edit);
  const quote = await business.offer(await business.deal('Simple'), { product: products![0].id });
  expect(await startPayment(quote.ref)).toBe(`https://pay.example.test/${quote.ref}?amount=100.00`);
});

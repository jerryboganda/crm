import { expect, test } from '@playwright/test';
import { act, sales, shop, type Shop } from './commerce';
import { asOwner, person } from './people';
import { recordTouch } from '../src/touches';
import { scoped } from '../src/db';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { readActivity } from '../src/activity';
import { readWorkspace } from '../src/workspace';

const day = 86_400_000;
const visit = (business: Shop, daysAgo: number, touch: Parameters<typeof recordTouch>[3]) =>
  scoped('', business.id, (tx) =>
    recordTouch(
      tx,
      business.id,
      business.conversation,
      touch,
      new Date(Date.now() - daysAgo * day).toISOString(),
    ),
  );
const only = async (business: Shop, id: string) =>
  (await business.chat()).opportunities.find((deal) => deal.id === id)!;

/** A bicycle shop with an owner, a supervisor and two reps. The first rep holds the only chat. */
async function bikes() {
  const [owner, lead, sam, kit] = await Promise.all(
    ['Olive Owner', 'Mia Lead', 'Sam Rep', 'Kit Rep'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop');
  await business.join(lead, 'manager');
  await business.join(sam, 'agent');
  await business.join(kit, 'agent');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: sam.id,
    note: 'Better placed to help',
  });
  return { ...business, lead, sam, kit };
}

test('PH-D2 · a new deal belongs to whoever holds the chat, and remembers the visit that brought the customer this time', async () => {
  const business = await bikes();
  const { sam, lead } = business;
  await visit(business, 40, { source: 'facebook', medium: 'ad', campaign: 'Winter', evidence: 'platform' });
  const first = await business.deal('City bike', lead);
  expect(await only(business, first)).toMatchObject({
    owner: { id: sam.id, name: 'Sam Rep' },
    source: { source: 'facebook', campaign: 'Winter', evidence: 'platform' },
    next: null,
  });
  // A later visit starts the next deal and leaves the earlier one as it was.
  await visit(business, 0, { source: 'tiktok', medium: 'ad', campaign: 'Spring', evidence: 'link' });
  const second = await act(sam, business.id, {
    action: 'opportunity',
    conversation: business.conversation,
    name: 'Tandem',
    followup: { due: '2040-01-01T10:00:00Z', note: 'Ask about the size' },
  });
  expect((await only(business, first)).source).toMatchObject({ source: 'facebook' });
  expect(await only(business, second.id)).toMatchObject({
    source: { source: 'tiktok', campaign: 'Spring' },
    next: { note: 'Ask about the size', owner: 'Sam Rep' },
  });
  expect(new Date((await only(business, second.id)).next!.due).toISOString()).toBe(
    '2040-01-01T10:00:00.000Z',
  );
  // The chat moves on and the deal stays, until an owner or manager says otherwise.
  await act(lead, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: business.kit.id,
    note: 'Better placed to help',
  });
  expect((await only(business, first)).owner).toMatchObject({ id: sam.id });
  expect((await sales(business.owner, business.id, { owner: sam.id })).rows).toHaveLength(2);
  expect((await sales(business.owner, business.id, { owner: business.kit.id })).rows).toHaveLength(0);
});

test('PH-D2 · staff correct where one deal or every open deal came from, and the log keeps both', async () => {
  const business = await bikes();
  const { sam } = business;
  const [one, two, over] = [
    await business.deal('City bike', sam),
    await business.deal('Tandem', sam),
    await business.deal('Helmet', sam),
  ];
  await act(sam, business.id, { action: 'stage', opportunity: over, stage: 'Lost', reason: 'price' });
  const heard = { action: 'heard-from', conversation: business.conversation };
  await act(sam, business.id, { ...heard, source: 'friend', opportunity: one });
  expect((await only(business, one)).source).toEqual({ source: 'friend', campaign: null, evidence: 'told' });
  expect((await only(business, two)).source).toBeNull();
  await act(sam, business.id, { ...heard, source: 'google', campaign: 'Bikes near me' });
  for (const id of [one, two])
    expect((await only(business, id)).source).toMatchObject({ source: 'google', campaign: 'Bikes near me' });
  expect((await only(business, over)).source).toBeNull();
  // Saying the same again changes nothing, and going back to an earlier answer finds the visit already noted.
  await act(sam, business.id, { ...heard, source: 'google', campaign: 'Bikes near me' });
  await act(sam, business.id, { ...heard, source: 'friend', opportunity: two });
  const visits = await business.query('select 1 from touches');
  expect(visits).toHaveLength(2);
  const log = await business.query<{ subject: string }>(
    "select subject from tenant_audit where action='opportunity.source' order by occurred_at",
  );
  expect(log.map(({ subject }) => subject).sort()).toEqual([one, one, two, two].sort());
  await expect(
    act(sam, business.id, { ...heard, source: 'friend', opportunity: crypto.randomUUID() }),
  ).rejects.toMatchObject({ status: 404 });
});

test('PH-D2 · only an owner or manager gives an open deal to somebody else, with a reason that stays in the chat', async () => {
  const business = await bikes();
  const { owner, lead, sam, kit } = business;
  const deal = await business.deal('City bike', sam);
  const give = (who: typeof owner, to: typeof owner, reason?: string) =>
    act(who, business.id, { action: 'deal-owner', opportunity: deal, to: to.id, reason });
  await expect(give(sam, kit, 'Mine is full')).rejects.toMatchObject({ status: 403 });
  expect(() => give(lead, kit)).toThrow();
  const books = await person('Bea Books');
  await business.join(books, 'finance');
  await expect(give(lead, books, 'She asked')).rejects.toMatchObject({ status: 404 });
  await expect(give(lead, await person('Stranger'), 'She asked')).rejects.toMatchObject({ status: 404 });

  await give(lead, owner, 'A trade customer');
  expect((await only(business, deal)).owner).toEqual({ id: owner.id, name: 'Olive Owner' });
  const { messages, conversation } = await business.chat();
  expect(messages.at(-1)).toMatchObject({ text: 'A trade customer', direction: 'note' });
  expect(messages.at(-1)!.events.at(-1)).toMatchObject({
    kind: 'dealGiven',
    by: 'Mia Lead',
    from: 'Sam Rep',
    to: 'Olive Owner',
    deal: 'City bike',
  });
  expect(conversation.assignee).toBe(sam.id);
  expect((await readWorkspace(owner.id, business.id)).notices!.map(({ kind }) => kind)).toContain('mention');
  const [entry] = await business.query<{ detail: Record<string, unknown> }>(
    "select detail from tenant_audit where action='opportunity.owner'",
  );
  expect(entry.detail).toMatchObject({ before: { owner: sam.id }, after: { owner: owner.id } });
  expect(JSON.stringify(entry.detail)).not.toContain('trade');
  const { rows } = await readActivity(owner.id, business.id, {});
  expect(rows.map(({ did }) => did)).toContain('dealOwner');

  // The credit follows the deal once it is paid, on the Sales page and in the reports alike.
  const quote = await business.offer(
    deal,
    { product: (await readWorkspace(owner.id, business.id)).products![0].id },
    sam,
  );
  await business.event({
    event: 'payment',
    ref: quote.ref,
    orderId: 'a-1',
    amount: quote.offer.amount,
    currency: 'GBP',
  });
  expect((await sales(owner, business.id, { owner: owner.id })).rows).toMatchObject([
    { owner: 'Olive Owner' },
  ]);
  const report = await overview(
    owner.id,
    business.id,
    reportFilters(new URLSearchParams({ staff: owner.id })),
  );
  expect(report.conversion).toMatchObject({ opportunities: 1, converted: 1 });
  expect(report.receipts).toMatchObject([{ currency: 'GBP' }]);
  await expect(give(lead, sam, 'He did the work')).rejects.toMatchObject({ status: 409 });
});

test('PH-D2 · the Sales page finds deals by where they came from and those with nothing planned', async () => {
  const business = await bikes();
  const { owner, sam } = business;
  const plain = await business.deal('Helmet', sam);
  await visit(business, 0, { source: 'instagram', medium: 'ad', campaign: 'Spring', evidence: 'platform' });
  const planned = await business.deal('City bike', sam);
  const paid = await business.deal('Tandem', sam);
  await asOwner("update opportunities set stage='Paid' where id=$1", [paid]);
  await act(sam, business.id, {
    action: 'followup',
    opportunity: planned,
    due: '2040-01-01T10:00:00Z',
    note: 'Measure the frame',
  });
  const names = async (query: Record<string, string>) =>
    (await sales(owner, business.id, query)).rows.map(({ name }) => name).sort();
  expect(await names({ source: 'instagram' })).toEqual(['City bike', 'Tandem']);
  expect(await names({ source: 'unknown' })).toEqual(['Helmet']);
  // A paid deal needs nothing more, so it is not on the list of work without a plan.
  expect(await names({ followup: 'none' })).toEqual(['Helmet']);
  expect(await names({ followup: 'none', view: 'board' })).toEqual(['Helmet']);
  expect(await names({ source: 'instagram', view: 'board' })).toEqual(['City bike', 'Tandem']);
  const { rows } = await sales(owner, business.id, {});
  expect(rows.find(({ id }) => id === planned)).toMatchObject({
    owner: 'Sam Rep',
    source: { source: 'instagram', campaign: 'Spring' },
    followup: { note: 'Measure the frame', owner: 'Sam Rep' },
  });
  expect(rows.find(({ id }) => id === plain)).toMatchObject({ source: null, followup: null });
  // Finance sees that something is planned and when, and not what was written about the customer.
  const books = await person('Bea Books');
  await business.join(books, 'finance');
  const seen = (await sales(books, business.id, {})).rows.find(({ id }) => id === planned)!;
  expect(seen.followup).toMatchObject({ note: null, owner: 'Sam Rep' });
  expect(JSON.stringify(seen)).not.toContain('Measure');
});

test('PH-D2 · news of a deal goes to somebody who can still open its chat', async () => {
  const business = await bikes();
  const { owner, sam, kit, conversation } = business;
  const { products } = await readWorkspace(owner.id, business.id);
  const deal = await business.deal('City bike', sam);
  const quote = await business.offer(deal, { product: products![0].id }, sam);
  await act(owner, business.id, {
    action: 'assign',
    conversation,
    member: kit.id,
    note: 'Better placed to help',
  });
  await business.event({
    event: 'payment',
    ref: quote.ref,
    orderId: 'a-1',
    amount: quote.offer.amount,
    currency: 'GBP',
  });
  // The first rep keeps the credit and would only find a closed door.
  expect((await only(business, deal)).owner).toMatchObject({ id: sam.id });
  expect(await business.query("select user_id from notifications where kind='paid'")).toEqual([
    { user_id: kit.id },
  ]);
});

test('PH-D2 · a deal without an offer goes back to its chat when its owner is removed, and one with an offer keeps the credit', async () => {
  const business = await bikes();
  const { owner, sam } = business;
  const open = await business.deal('Helmet', sam);
  const offered = await business.deal('City bike', sam);
  const { products } = await readWorkspace(owner.id, business.id);
  await business.offer(offered, { product: products![0].id }, sam);
  await act(owner, business.id, { action: 'revoke', member: sam.id, note: 'Better placed to help' });
  expect((await only(business, open)).owner).toMatchObject({
    id: (await business.chat()).conversation.assignee,
  });
  expect((await only(business, offered)).owner).toMatchObject({ id: sam.id });
});

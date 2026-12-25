import { expect, test } from '@playwright/test';
import { act, sales, shop, type Shop } from './commerce';
import { asOwner, person } from './people';
import { reportFilters } from '../src/reports/filters';
import { lossReport } from '../src/reports/losses';
import { recordFilters, reportRecords } from '../src/reports/records';
import { stalledReport } from '../src/reports/stalled';
import { salesStages, stageAction } from '../src/stages';

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const filters = (query: Record<string, string> = {}) => reportFilters(new URLSearchParams(query));

/** Backdates the stage only, as if the deal had stood there since then. */
const stoodFor = (id: string, days: number) =>
  asOwner('update opportunities set stage_changed_at=$2 where id=$1', [id, ago(days)]);
const since = async (business: Shop, id: string) =>
  (
    await business.query<{ since: string }>(
      'select stage_changed_at::text since from opportunities where id=$1',
      [id],
    )
  )[0].since;

test('PH-B05c · a deal keeps the time it came to its stage until it really moves', async () => {
  const owner = await person('Olive Owner');
  const business = await shop(owner, 'Bicycle shop');
  const deal = await business.deal('City bike');
  const [{ fresh }] = await business.query<{ fresh: boolean }>(
    'select stage_changed_at=created_at fresh from opportunities where id=$1',
    [deal],
  );
  expect(fresh).toBe(true);
  await stoodFor(deal, 20);
  const before = await since(business, deal);
  // An offer that nobody sent, a follow-up and another owner are not progress.
  const [{ id: product }] = await business.query<{ id: string }>('select id from products limit 1');
  await act(owner, business.id, { action: 'quote', opportunity: deal, product });
  await act(owner, business.id, {
    action: 'followup',
    opportunity: deal,
    due: '2040-01-01T10:00:00Z',
    note: 'Call',
  });
  await business.query('update opportunities set stage=stage where id=$1', [deal]);
  expect(await since(business, deal)).toBe(before);

  const move = (stage: string, extra: object = {}) =>
    act(owner, business.id, { action: 'stage', opportunity: deal, stage, ...extra });
  await move('Interested');
  expect(Date.now() - new Date(await since(business, deal)).getTime()).toBeLessThan(60_000);
  // Taking a move back returns the time as well, or a slip would hide a stalled deal.
  await act(owner, business.id, { action: 'undo-stage', opportunity: deal });
  expect(await since(business, deal)).toBe(before);
  await move('Lost', { reason: 'price' });
  await act(owner, business.id, { action: 'undo-stage', opportunity: deal });
  expect(await since(business, deal)).toBe(before);

  // The business puts a stage away. The deal goes to another one without having made progress.
  const change = async (action: object) =>
    (await salesStages(owner.id, business.id, stageAction.parse(action))).stages;
  const wording = { en: 'Called back', ar: 'Called back', nextEn: null, nextAr: null };
  const later = (await change({ action: 'add', kind: 'New', ...wording })).find(
    ({ en }) => en === wording.en,
  )!;
  const [{ id: first }] = await business.query<{ id: string }>(
    'select stage_id id from opportunities where id=$1',
    [deal],
  );
  await change({ action: 'hide', id: first, to: later.id });
  expect(
    await business.query('select 1 from opportunities where id=$1 and stage_id=$2', [deal, later.id]),
  ).toHaveLength(1);
  expect(await since(business, deal)).toBe(before);
});

test('PH-B05c · open deals stand by stage and by age, and every number opens its own deals', async () => {
  const [owner, sam] = await Promise.all(['Olive Owner', 'Sam Rep'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(sam, 'agent');
  const deal = async (days: number, stage?: string, who = owner) => {
    const id = await business.deal(`Bike ${days} ${stage ?? ''} ${crypto.randomUUID().slice(0, 4)}`);
    if (stage)
      await act(owner, business.id, {
        action: 'stage',
        opportunity: id,
        stage,
        ...(stage === 'Lost' && { reason: 'price' }),
      });
    await asOwner('update opportunities set sales_owner=$2 where id=$1', [id, who.id]);
    await stoodFor(id, days);
    return id;
  };
  const young = await deal(1);
  const old = await deal(31);
  const older = await deal(90, undefined, sam);
  const week = await deal(8, 'Interested');
  await deal(50, 'Lost');
  const left = await deal(50);
  await act(owner, business.id, { action: 'exclude', opportunity: left, as: 'duplicate', reason: 'Twice' });
  await act(owner, business.id, {
    action: 'followup',
    opportunity: old,
    due: '2040-01-01T10:00:00Z',
    note: 'Call',
  });

  const { rows } = await stalledReport(owner.id, business.id, filters());
  expect(rows.map(({ stage, age, deals, idle }) => [stage, age, deals, idle])).toEqual(
    expect.arrayContaining([
      ['New', '0', 1, 1],
      ['New', '30', 2, 1],
      ['Interested', '7', 1, 1],
    ]),
  );
  expect(rows).toHaveLength(3);
  const open = async (measure: 'standing' | 'idle', query: object) =>
    (await reportRecords(owner.id, business.id, recordFilters.parse({ measure, ...query }))).rows
      .map(({ deal_id }) => deal_id)
      .sort();
  for (const { stageId, age, deals, idle } of rows) {
    expect(await open('standing', { stage: stageId, age })).toHaveLength(deals);
    expect(await open('idle', { stage: stageId, age })).toHaveLength(idle);
  }
  const start = rows.find(({ stage }) => stage === 'New')!.stageId;
  expect(await open('standing', { stage: start, age: '30' })).toEqual([old, older].sort());
  expect(await open('idle', { stage: start, age: '30' })).toEqual([older]);
  expect(await open('standing', { age: '7' })).toEqual([week]);
  expect(await open('standing', {})).toEqual([young, old, older, week].sort());
  // The dates of a report say nothing here: these deals stand now, whenever they began.
  const yesterday = ago(1).slice(0, 10);
  expect(
    (await stalledReport(owner.id, business.id, filters({ from: yesterday, through: yesterday }))).rows,
  ).toHaveLength(3);
  expect((await stalledReport(owner.id, business.id, filters({ staff: sam.id }))).rows).toMatchObject([
    { stage: 'New', age: '30', deals: 1 },
  ]);
  await expect(stalledReport(sam.id, business.id, filters())).rejects.toMatchObject({ status: 403 });
});

test('PH-B05c · losses compare by stage, item, campaign and person, and every cell opens exactly its deals', async () => {
  const [owner, sam] = await Promise.all(['Olive Owner', 'Sam Rep'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(sam, 'agent');
  for (const sku of ['CITY', 'TOUR'])
    await act(owner, business.id, { action: 'product', sku, name: `${sku} bike`, amount: 3000 });
  const items = await business.query<{ id: string; sku: string }>('select id,sku from products');
  const item = (sku: string) => items.find((row) => row.sku === sku)!.id;
  const visit = (campaign: string, reference: string | null, days: number) =>
    asOwner(
      `insert into touches (workspace_id,conversation_id,source,medium,campaign,campaign_ref,evidence,occurred_at)
       values ($1,$2,'facebook','ad',$3,$4,'platform',$5)`,
      [business.id, business.conversation, campaign, reference, ago(days)],
    );
  await visit('Spring', null, 5);
  const lose = async (
    extra: object = {},
    { stage, who = owner }: { stage?: string; who?: typeof owner } = {},
  ) => {
    const id = await business.deal(`Deal ${crypto.randomUUID().slice(0, 4)}`);
    if (stage) await act(owner, business.id, { action: 'stage', opportunity: id, stage });
    if (who !== owner) await asOwner('update opportunities set sales_owner=$2 where id=$1', [id, who.id]);
    await act(owner, business.id, {
      action: 'stage',
      opportunity: id,
      stage: 'Lost',
      reason: 'price',
      ...extra,
    });
    return id;
  };
  const city = await lose({ product: item('CITY') });
  const tour = await lose({ product: item('TOUR'), reason: 'timing' }, { stage: 'Interested', who: sam });
  const nothing = await lose({ reason: 'timing' });
  // The offer says what the deal was about, so a guess beside it is not needed.
  const offered = await business.deal('With an offer');
  await business.offer(offered, { product: item('CITY') });
  await act(owner, business.id, { action: 'stage', opportunity: offered, stage: 'Lost', reason: 'price' });

  const deal = await business.deal('Still open');
  await expect(
    act(owner, business.id, {
      action: 'stage',
      opportunity: deal,
      stage: 'Lost',
      reason: 'price',
      product: crypto.randomUUID(),
    }),
  ).rejects.toMatchObject({ status: 404 });

  const { rows } = await lossReport(owner.id, business.id, filters());
  expect(rows.reduce((sum, row) => sum + row.lost, 0)).toBe(4);
  const open = async (query: Record<string, string>) =>
    (await reportRecords(owner.id, business.id, recordFilters.parse({ measure: 'lost', ...query }))).rows
      .map(({ deal_id }) => deal_id)
      .sort();
  // Every way to split the losses, and each part with its reason: the list holds as many deals as the number says.
  const splits = {
    item: (row: (typeof rows)[number]) => row.item ?? 'none',
    came: (row: (typeof rows)[number]) => row.campaignKey ?? 'none',
    stage: (row: (typeof rows)[number]) => row.stageId ?? 'none',
    staff: (row: (typeof rows)[number]) => row.staffId ?? 'none',
    source: (row: (typeof rows)[number]) => row.journey ?? 'unknown',
  };
  for (const [name, value] of Object.entries(splits))
    for (const wanted of new Set(rows.map(value))) {
      const theirs = rows.filter((row) => value(row) === wanted);
      const count = (of: typeof rows) => of.reduce((sum, row) => sum + row.lost, 0);
      expect(await open({ [name]: wanted }), `${name} ${wanted}`).toHaveLength(count(theirs));
      for (const reason of new Set(theirs.map((row) => row.reason)))
        expect(await open({ [name]: wanted, reason }), `${name} ${wanted} ${reason}`).toHaveLength(
          count(theirs.filter((row) => row.reason === reason)),
        );
    }
  expect(await open({ item: item('CITY') })).toEqual([city, offered].sort());
  expect(await open({ item: 'none' })).toEqual([nothing]);
  expect(await open({ staff: sam.id })).toEqual([tour]);
  const from = (kind: string) => rows.find((row) => row.stage === kind)!.stageId!;
  expect(await open({ stage: from('Interested') })).toEqual([tour]);
  expect(await open({ stage: from('New') })).toEqual([city, nothing].sort());
  expect(rows.find((row) => row.stage === 'Interested')).toMatchObject({
    product: 'TOUR bike',
    campaign: 'Spring',
    staff: 'Sam Rep',
  });
  expect(rows.map(({ campaign }) => campaign)).toEqual(rows.map(() => 'Spring'));

  // Asked about one item, the report and the Sales page know the deals that were lost before anybody made an offer.
  const about = await lossReport(owner.id, business.id, filters({ product: item('TOUR') }));
  expect(about.rows).toMatchObject([{ item: item('TOUR'), staff: 'Sam Rep', lost: 1 }]);
  expect(await open({ product: item('TOUR') })).toEqual([tour]);
  expect((await sales(owner, business.id, { product: item('TOUR') })).rows.map(({ id }) => id)).toEqual([
    tour,
  ]);
});

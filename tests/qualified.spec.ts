import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { asOwner, person, type User } from './people';
import { readContact } from '../src/records';
import { campaignReport } from '../src/reports/campaigns';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { type Measure, recordFilters, reportRecords } from '../src/reports/records';

const filters = (fields: Record<string, string> = {}) => reportFilters(new URLSearchParams(fields));
const behind = (user: User, workspace: string, measure: Measure, fields = {}) =>
  reportRecords(user.id, workspace, recordFilters.parse({ measure, ...fields }));
const dealOf = async (business: Shop, id: string) =>
  (await business.chat()).opportunities.find((row) => row.id === id)!;
const product = async (business: Shop) =>
  (await business.query<{ id: string }>('select id from products order by sku limit 1'))[0].id;
const move = (business: Shop, opportunity: string, stage: string) =>
  act(business.owner, business.id, {
    action: 'stage',
    opportunity,
    stage,
    ...(stage === 'Lost' && { reason: 'Price' }),
  });
const buy = async (business: Shop, deal: string, by = business.owner) => {
  const { ref, offer } = await business.offer(deal, { product: await product(business) }, by);
  const paid = { ref, orderId: `Q-${ref}`, amount: offer.amount, currency: 'GBP' };
  expect(await business.event({ event: 'payment', ...paid })).toBe('applied');
};

test('PH-R7 · a deal counts as qualified once, when it first leaves New for anything but Lost', async () => {
  const owner = await person('Qualifying owner');
  const business = await shop(owner, 'Qualifying bicycles');
  const [asked, refused, offered] = [
    await business.deal('Asked'),
    await business.deal('Refused'),
    await business.deal('Offered'),
  ];
  for (const id of [asked, refused, offered]) expect((await dealOf(business, id)).qualified_at).toBeNull();
  await move(business, refused, 'Lost');
  await move(business, refused, 'New');
  expect((await dealOf(business, refused)).qualified_at).toBeNull();

  await move(business, asked, 'Interested');
  const { qualified_at } = await dealOf(business, asked);
  expect(qualified_at).not.toBeNull();
  await move(business, asked, 'New');
  await move(business, asked, 'Lost');
  expect((await dealOf(business, asked)).qualified_at).toEqual(qualified_at);

  await business.offer(offered, { product: await product(business) });
  expect((await dealOf(business, offered)).qualified_at).not.toBeNull();
});

test('PH-R7 · a move that is taken back at once does not leave a deal qualified', async () => {
  const owner = await person('Slipping owner');
  const business = await shop(owner, 'Slipping bicycles');
  const undo = (opportunity: string) => act(owner, business.id, { action: 'undo-stage', opportunity });
  const slip = await business.deal('Slip');
  await move(business, slip, 'Interested');
  await undo(slip);
  expect(await dealOf(business, slip)).toMatchObject({ stage: 'New', qualified_at: null });

  const earlier = await business.deal('Earlier');
  await move(business, earlier, 'Interested');
  const { qualified_at } = await dealOf(business, earlier);
  await move(business, earlier, 'New');
  await move(business, earlier, 'Interested');
  await undo(earlier);
  expect(await dealOf(business, earlier)).toMatchObject({ stage: 'New', qualified_at });
});

test('PH-R7 · a deal is marked as a duplicate or a support matter with a reason, and unmarked, and both are logged', async () => {
  const [owner, agent, colleague] = await Promise.all(
    ['Marking owner', 'Marking agent', 'Marking colleague'].map(person),
  );
  const business = await shop(owner, 'Marking bicycles');
  await business.join(agent, 'agent');
  await business.join(colleague, 'agent');
  const deal = await business.deal('Broken chain');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: agent.id,
    note: 'Better placed to help',
  });
  const mark = async (user: User, as: string, reason?: string) =>
    act(user, business.id, { action: 'exclude', opportunity: deal, as, reason });
  await expect(mark(agent, 'support')).rejects.toThrow();
  await expect(mark(agent, 'spam', 'Not a sale')).rejects.toThrow();
  await expect(mark(colleague, 'support', 'Not a sale')).rejects.toMatchObject({ status: 404 });
  // Pressed twice, it is still one mark and one line in the log.
  for (const _ of [1, 2]) await mark(agent, 'support', 'Wanted a repair only');
  expect(await dealOf(business, deal)).toMatchObject({
    stage: 'New',
    excluded_as: 'support',
    excluded_reason: 'Wanted a repair only',
    excluded_by: 'Marking agent',
  });
  await mark(agent, 'duplicate', 'Same as last week');
  await act(agent, business.id, { action: 'include', opportunity: deal });
  await expect(act(agent, business.id, { action: 'include', opportunity: deal })).rejects.toMatchObject({
    status: 409,
  });
  expect(await dealOf(business, deal)).toMatchObject({
    excluded_as: null,
    excluded_reason: null,
    excluded_by: null,
  });
  expect(
    await business.query(
      `select actor,action,detail->'before'->>'counted' was,detail->'after'->>'counted' is_now from tenant_audit
       where subject=$1 and action in ('opportunity.excluded','opportunity.included') order by occurred_at`,
      [deal],
    ),
  ).toEqual([
    { actor: agent.id, action: 'opportunity.excluded', was: 'yes', is_now: 'support' },
    { actor: agent.id, action: 'opportunity.excluded', was: 'support', is_now: 'duplicate' },
    { actor: agent.id, action: 'opportunity.included', was: 'duplicate', is_now: 'yes' },
  ]);
  // The words someone wrote about a customer stay out of the log, and leave when the customer is erased.
  await mark(agent, 'support', 'Private words');
  expect(JSON.stringify(await business.query('select detail from tenant_audit'))).not.toContain('Private');
  await business.query('select forget_customer($1)', [business.contact]);
  const [left] = await business.query('select excluded_as,excluded_reason from opportunities where id=$1', [
    deal,
  ]);
  expect(left).toEqual({ excluded_as: 'support', excluded_reason: null });
});

test('PH-R7 · a second open deal of one customer for the same item is suggested as a duplicate', async () => {
  const [owner, agent] = await Promise.all(['Doubling owner', 'Doubling agent'].map(person));
  const business = await shop(owner, 'Doubling bicycles');
  await business.join(agent, 'agent');
  const [first, second, different] = [
    await business.deal('Blue bicycle'),
    await business.deal(' blue  BICYCLE '),
    await business.deal('Helmet'),
  ];
  const twins = async (user = owner) =>
    Object.fromEntries(
      (await business.chat(user)).opportunities.map(({ id, twin }) => [id, twin?.id ?? null]),
    );
  // The newer one is the one to mark.
  expect(await twins()).toEqual({ [first]: null, [second]: first, [different]: null });
  expect((await readContact(owner.id, business.id, business.contact)).opportunities[1].twin).toMatchObject({
    id: first,
    name: 'Blue bicycle',
    conversation: business.conversation,
  });

  // The same product under another name is the same item.
  const again = await business.deal('Something from the window');
  const item = await product(business);
  for (const opportunity of [different, again])
    await act(owner, business.id, { action: 'quote', opportunity, product: item });
  expect((await twins())[again]).toBe(different);

  // Another chat with the same customer counts, but nobody hears about a chat they cannot open.
  const other = crypto.randomUUID();
  await asOwner(
    "insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,$2,$3,'Second inbox',$4)",
    [business.id, other, business.contact, owner.id],
  );
  const hidden = (await act(owner, business.id, { action: 'opportunity', conversation: other, name: 'Bell' }))
    .id;
  await asOwner("update opportunities set created_at=now()-interval '1 day' where id=$1", [hidden]);
  const bell = await business.deal('Bell');
  expect((await twins())[bell]).toBe(hidden);
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: agent.id,
    note: 'Better placed to help',
  });
  expect((await twins(agent))[bell]).toBeNull();

  await act(owner, business.id, {
    action: 'exclude',
    opportunity: second,
    as: 'duplicate',
    reason: 'Asked twice',
  });
  await move(business, hidden, 'Lost');
  expect(await twins()).toMatchObject({ [second]: null, [bell]: null });
});

test('PH-R7 · conversion divides paid by qualified deals of one group, leaves excluded ones out and counts them', async () => {
  const [owner, seller] = await Promise.all(['Counting owner', 'Counting seller'].map(person));
  const business = await shop(owner, 'Counting bicycles');
  await business.join(seller, 'agent');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: seller.id,
    note: 'Better placed to help',
  });
  const deal = async (name: string, stage?: string) => {
    const id = await business.deal(name, seller);
    if (stage)
      await act(seller, business.id, {
        action: 'stage',
        opportunity: id,
        stage,
        ...(stage === 'Lost' && { reason: 'Price' }),
      });
    return id;
  };
  const bought = await deal('Bought');
  await buy(business, bought, seller);
  const keen = await deal('Keen', 'Interested');
  await deal('Just asked');
  await deal('Never answered', 'Lost');
  const double = await deal('Bought twice by mistake');
  await buy(business, double, seller);
  const repair = await deal('Repair', 'Interested');
  for (const [opportunity, as] of [
    [double, 'duplicate'],
    [repair, 'support'],
  ])
    await act(seller, business.id, { action: 'exclude', opportunity, as, reason: 'Not a sale of its own' });
  // Older deals got an owner only with their first offer.
  await asOwner(
    `update opportunities p set sales_owner=null where p.workspace_id=$1
       and not exists (select 1 from quotes q where q.opportunity_id=p.id)`,
    [business.id],
  );

  const report = await overview(owner.id, business.id, filters());
  expect(report.conversion).toEqual({
    opportunities: 6,
    qualified: 2,
    converted: 1,
    provisional: 4,
    excluded: 2,
  });
  // Nobody is credited with those, so the person who holds the chat stands for them.
  expect(await business.query('select id from opportunities where sales_owner is null')).toHaveLength(4);
  expect(report.staff).toMatchObject([
    { staffId: seller.id, opportunities: 6, qualified: 2, converted: 1, excluded: 2 },
  ]);
  for (const [measure, ids] of [
    ['qualified', [bought, keen]],
    ['converted', [bought]],
    ['excluded', [double, repair]],
  ] as const) {
    const page = await behind(owner, business.id, measure);
    expect(page.rows.map(({ deal_id }) => deal_id).sort(), measure).toEqual([...ids].sort());
    expect(page.rows.every(({ staff }) => staff === 'Counting seller')).toBe(true);
  }
  expect(
    (await behind(owner, business.id, 'excluded')).rows
      .map(({ deal_id, reason }) => [deal_id, reason])
      .sort(),
  ).toEqual(
    [
      [double, 'duplicate'],
      [repair, 'support'],
    ].sort(),
  );
  const own = await overview(owner.id, business.id, filters({ staff: seller.id }));
  expect(own.conversion).toMatchObject({ qualified: 2, converted: 1 });
  const nobody = await overview(owner.id, business.id, filters({ staff: 'none' }));
  expect(nobody.conversion.opportunities).toBe(0);
  const journeys = (await campaignReport(owner.id, business.id, filters())).journeys;
  expect(journeys).toMatchObject([{ opportunities: 6, qualified: 2, converted: 1 }]);
});

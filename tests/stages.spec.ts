import { expect, test } from '@playwright/test';
import { act, sales, shop, type Shop } from './commerce';
import { asOwner, person, type User } from './people';
import { readClient } from '../src/client-api';
import { describeApi, records as shapes } from '../src/client-api-doc';
import { developerAction, developers } from '../src/developers';
import { overview } from '../src/reports/overview';
import { reportFilters } from '../src/reports/filters';
import { inboxFilters, listInbox } from '../src/inbox';
import { type StageSettings, salesStages, stageAction } from '../src/stages';
import { savedViewAction, savedViews } from '../src/saved-views';
import { readWorkspace } from '../src/workspace';

const change = (user: User, workspace: string, data?: object): Promise<StageSettings> =>
  salesStages(user.id, workspace, data && stageAction.parse(data));
const shown = ({ stages }: StageSettings) => stages.filter(({ hidden }) => !hidden).map(({ en }) => en);
const named = ({ stages }: StageSettings, name: string) => stages.find(({ en }) => en === name)!;
const words = (en: string, ar: string) => ({ en, ar, nextEn: null, nextAr: null });
const product = async (business: Shop) =>
  (await business.query<{ id: string }>('select id from products order by sku limit 1'))[0].id;
const dealOf = async (business: Shop, id: string) =>
  (await business.chat()).opportunities.find((row) => row.id === id)!;

test('PH-D3 · a business starts with plain stage names in both languages and a next step for each', async () => {
  const owner = await person('Stage starter');
  const business = await shop(owner, 'Starter bicycles');
  const { stages, mayEdit } = await change(owner, business.id);
  expect(mayEdit).toBe(true);
  expect(stages.map(({ kind, en }) => [kind, en])).toEqual([
    ['New', 'New enquiry'],
    ['Interested', 'Interested'],
    ['Offer sent', 'Offer sent'],
    ['Awaiting payment', 'Payment due'],
    ['Paid', 'Sale confirmed'],
    ['Active', 'Active'],
    ['Fulfilled', 'Fulfilled'],
    ['Lost', 'Lost'],
  ]);
  for (const { ar } of stages) expect(ar).toMatch(/^[؀-ۿ ]+$/);
  for (const name of ['New enquiry', 'Offer sent', 'Payment due']) {
    const { nextEn, nextAr } = named({ stages, mayEdit }, name);
    expect(nextEn, name).toBeTruthy();
    expect(nextAr, name).toBeTruthy();
  }
  const snapshot = await readWorkspace(owner.id, business.id);
  expect(snapshot.stages!.map(({ en }) => en)).toEqual(stages.map(({ en }) => en));

  const deal = await business.deal('Repair visit');
  const { stage, stage_id } = await dealOf(business, deal);
  expect([stage, stage_id]).toEqual(['New', stages[0].id]);
});

test('PH-D3 · renamed, reordered, added and hidden stages leave payments, reports and automation working', async () => {
  const owner = await person('Stage editor');
  const business = await shop(owner, 'Editing bicycles');
  let now = await change(owner, business.id);
  const { nextAr: _, ...due } = named(now, 'Payment due');
  now = await change(owner, business.id, {
    action: 'save',
    id: due.id,
    en: 'Invoice open',
    ar: 'فاتورة مفتوحة',
    nextEn: 'Send the invoice again',
    nextAr: null,
  });
  expect(named(now, 'Invoice open')).toMatchObject({
    kind: 'Awaiting payment',
    nextEn: 'Send the invoice again',
  });
  now = await change(owner, business.id, {
    action: 'save',
    id: named(now, 'Sale confirmed').id,
    ...words('Money in', 'وصل المبلغ'),
  });
  now = await change(owner, business.id, {
    action: 'add',
    kind: 'Interested',
    ...words('Test ride booked', 'حُجزت التجربة'),
  });
  // A new stage stands after the last one of its own kind.
  expect(shown(now).slice(0, 5)).toEqual([
    'New enquiry',
    'Interested',
    'Test ride booked',
    'Offer sent',
    'Invoice open',
  ]);
  const open = now.stages.filter(({ kind }) => !['Paid', 'Active', 'Fulfilled', 'Lost'].includes(kind));
  const reversed = [open[0], open[2], open[1], open[3], open[4]].map(({ id }) => id);
  now = await change(owner, business.id, { action: 'order', stages: reversed });
  expect(shown(now).slice(0, 5)).toEqual([
    'New enquiry',
    'Test ride booked',
    'Interested',
    'Offer sent',
    'Invoice open',
  ]);
  // Half a list, or one with a stage that a payment decides, changes nothing.
  for (const wrong of [
    reversed.slice(1),
    [...reversed.slice(1), named(now, 'Money in').id],
    [...reversed.slice(1), reversed[1]],
  ])
    await expect(change(owner, business.id, { action: 'order', stages: wrong })).rejects.toMatchObject({
      status: 409,
    });

  const deal = await business.deal('Blue bicycle');
  // The kind alone still works, and lands in the first stage of that kind.
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: 'Interested' });
  expect((await dealOf(business, deal)).stage_id).toBe(named(now, 'Test ride booked').id);
  await act(owner, business.id, {
    action: 'stage',
    opportunity: deal,
    stage: named(now, 'Interested').id,
  });
  expect(await dealOf(business, deal)).toMatchObject({
    stage: 'Interested',
    stage_id: named(now, 'Interested').id,
  });
  const { ref, offer } = await business.offer(deal, { product: await product(business) });
  expect(await dealOf(business, deal)).toMatchObject({
    stage: 'Awaiting payment',
    stage_id: named(now, 'Invoice open').id,
  });
  const paid = { ref, orderId: 'S-1', amount: offer.amount, currency: 'GBP' };
  expect(await business.event({ event: 'payment', ...paid })).toBe('applied');
  expect(await dealOf(business, deal)).toMatchObject({ stage: 'Paid', stage_id: named(now, 'Money in').id });
  expect(await business.event({ event: 'fulfilment', ref, orderId: 'S-1' })).toBe('applied');
  expect((await dealOf(business, deal)).stage).toBe('Active');
  const report = await overview(owner.id, business.id, reportFilters(new URLSearchParams()));
  expect(report.conversion).toMatchObject({ converted: 1 });
  expect((await sales(owner, business.id)).stages).toEqual({ Active: 1 });
  expect(
    await business.query("select action from tenant_audit where action like 'stage.%' order by occurred_at"),
  ).toEqual(['renamed', 'renamed', 'added', 'ordered'].map((action) => ({ action: `stage.${action}` })));
});

test('PH-D3 · a stage that holds deals is hidden only once they have somewhere to go', async () => {
  const owner = await person('Stage hider');
  const business = await shop(owner, 'Hiding bicycles');
  const start = await change(owner, business.id);
  const [first, interested, offered] = start.stages;
  const deal = await business.deal('Red bicycle');
  const other = await business.deal('Green bicycle');
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: interested.id });
  await act(owner, business.id, { action: 'stage', opportunity: other, stage: interested.id });
  expect(named(await change(owner, business.id), 'Interested').deals).toBe(2);

  const hide = (id: string, to?: string) => change(owner, business.id, { action: 'hide', id, to });
  await expect(hide(interested.id)).rejects.toMatchObject({ status: 409, code: 'stageHoldsDeals' });
  // Only a sent offer puts a deal in Offer sent, so a move by hand may not do it either.
  for (const to of [offered.id, named(start, 'Sale confirmed').id, interested.id])
    await expect(hide(interested.id, to)).rejects.toMatchObject({ status: 409, code: 'stageTarget' });
  await expect(hide(interested.id, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
  expect((await dealOf(business, deal)).stage_id).toBe(interested.id);

  const after = await hide(interested.id, first.id);
  expect(shown(after)).not.toContain('Interested');
  for (const id of [deal, other])
    expect(await dealOf(business, id)).toMatchObject({ stage: 'New', stage_id: first.id });
  expect(
    await business.query(
      `select subject,detail->'before'->>'stage' was,detail->'after'->>'stage' is_now from tenant_audit
       where action='opportunity.moved' order by subject`,
    ),
  ).toEqual([deal, other].sort().map((subject) => ({ subject, was: 'Interested', is_now: 'New' })));
  // Nobody can put a deal there any more, by its id or by its kind.
  for (const stage of [interested.id, 'Interested'])
    await expect(
      act(owner, business.id, { action: 'stage', opportunity: deal, stage }),
    ).rejects.toMatchObject({ status: 409, code: 'stageHidden' });
  await expect(act(owner, business.id, { action: 'undo-stage', opportunity: deal })).rejects.toMatchObject({
    code: 'cannotUndo',
  });

  const back = await change(owner, business.id, { action: 'show', id: interested.id });
  expect(shown(back)).toContain('Interested');
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: 'Interested' });
  expect((await dealOf(business, deal)).stage_id).toBe(interested.id);
});

test('PH-D3 · the stages this app fills by itself stay, and a payment alone reaches the settled ones', async () => {
  const owner = await person('Stage keeper');
  const business = await shop(owner, 'Keeping bicycles');
  const { stages } = await change(owner, business.id);
  const deal = await business.deal('Tandem');
  for (const { id, kind } of stages.filter(({ kind }) => kind !== 'Interested'))
    await expect(change(owner, business.id, { action: 'hide', id }), kind).rejects.toMatchObject({
      status: 409,
      code: ['Paid', 'Active', 'Fulfilled', 'Lost'].includes(kind) ? 'stageFixed' : 'stageNeeded',
    });
  for (const { id, kind } of stages.filter(({ kind }) => !['New', 'Interested', 'Lost'].includes(kind)))
    await expect(
      act(owner, business.id, { action: 'stage', opportunity: deal, stage: id }),
      kind,
    ).rejects.toMatchObject({ status: 409 });
  for (const kind of ['Paid', 'Active', 'Fulfilled', 'Lost'])
    expect(() => stageAction.parse({ action: 'add', kind, ...words('Another', 'أخرى') })).toThrow();
  // A second stage of the same kind frees the first one, and a sent offer lands in what is left.
  const more = await change(owner, business.id, {
    action: 'add',
    kind: 'Awaiting payment',
    ...words('Second invoice', 'فاتورة ثانية'),
  });
  await change(owner, business.id, { action: 'hide', id: named(more, 'Payment due').id });
  await business.offer(deal, { product: await product(business) });
  expect((await dealOf(business, deal)).stage_id).toBe(named(more, 'Second invoice').id);
  await asOwner("update opportunities set stage='Interested' where id=$1", [deal]);
  // Between stages of the deal's own kind a person decides.
  const offered = await change(owner, business.id, {
    action: 'add',
    kind: 'New',
    ...words('Waiting for a call', 'بانتظار مكالمة'),
  });
  await act(owner, business.id, {
    action: 'stage',
    opportunity: deal,
    stage: named(offered, 'Waiting for a call').id,
  });
  expect((await dealOf(business, deal)).stage).toBe('New');
});

test('PH-D3 · names are checked: none empty, none twice, and never more stages than a screen can hold', async () => {
  const owner = await person('Stage namer');
  const business = await shop(owner, 'Naming bicycles');
  const { stages } = await change(owner, business.id);
  for (const wrong of [words(' ', 'اسم'), words('Name', ' '), words('x'.repeat(61), 'اسم')])
    expect(() => stageAction.parse({ action: 'save', id: stages[0].id, ...wrong })).toThrow();
  for (const same of [words(' interested', 'اسم آخر'), words('Another name', stages[1].ar)])
    await expect(
      change(owner, business.id, { action: 'save', id: stages[0].id, ...same }),
    ).rejects.toMatchObject({ status: 409, code: 'stageNameTaken' });
  for (let index = stages.length; index < 24; index++)
    await change(owner, business.id, {
      action: 'add',
      kind: 'New',
      ...words(`Step ${index}`, `خطوة ${index}`),
    });
  await expect(
    change(owner, business.id, { action: 'add', kind: 'New', ...words('One more', 'واحدة أخرى') }),
  ).rejects.toMatchObject({ status: 409, code: 'stageLimit' });
});

test('PH-W2 · an owner or a manager of the whole business edits stages, and nobody reaches another business', async () => {
  const [owner, manager, lead, agent, stranger] = await Promise.all(
    ['Stage owner', 'Stage manager', 'Stage lead', 'Stage agent', 'Stage stranger'].map(person),
  );
  const [business, elsewhere] = [await shop(owner, 'Guarded'), await shop(stranger, 'Elsewhere')];
  await business.join(manager, 'manager');
  await business.join(lead, 'manager');
  await business.join(agent, 'agent');
  await act(owner, business.id, { action: 'member-scope', member: lead.id, scope: 'teams' });
  const { stages } = await change(owner, business.id);
  const rename = { action: 'save', id: stages[1].id, ...words('Keen', 'متحمس') };
  expect(named(await change(manager, business.id, rename), 'Keen').id).toBe(stages[1].id);
  expect((await change(lead, business.id)).mayEdit).toBe(false);
  await expect(change(lead, business.id, rename)).rejects.toMatchObject({ status: 403 });
  await expect(change(agent, business.id)).rejects.toMatchObject({ status: 403 });
  await expect(change(stranger, business.id)).rejects.toMatchObject({ status: 403 });
  // Everyone who sees a deal can still read the names.
  expect((await readWorkspace(agent.id, business.id)).stages!.map(({ en }) => en)).toContain('Keen');
  await expect(change(stranger, elsewhere.id, rename)).rejects.toMatchObject({ status: 404 });
  await expect(
    act(stranger, elsewhere.id, {
      action: 'stage',
      opportunity: await elsewhere.deal('Theirs'),
      stage: stages[1].id,
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await change(stranger, elsewhere.id)).stages.map(({ en }) => en)).not.toContain('Keen');
});

test('PH-D3 · lists filter by one stage of the business, and links kept from before still work', async () => {
  const owner = await person('Stage filterer');
  const business = await shop(owner, 'Filtering bicycles');
  const now = await change(owner, business.id, {
    action: 'add',
    kind: 'Interested',
    ...words('Measured', 'أُخذ المقاس'),
  });
  const [plain, measured] = [named(now, 'Interested').id, named(now, 'Measured').id];
  const [one, two] = [await business.deal('Road'), await business.deal('Mountain')];
  await act(owner, business.id, { action: 'stage', opportunity: one, stage: plain });
  await act(owner, business.id, { action: 'stage', opportunity: two, stage: measured });

  const names = async (query: Record<string, string>) =>
    (await sales(owner, business.id, query)).rows.map(({ name }) => name).sort();
  expect(await names({ stage: measured })).toEqual(['Mountain']);
  expect(await names({ stage: 'Interested' })).toEqual(['Mountain', 'Road']);
  expect(await names({ stage: crypto.randomUUID() })).toEqual([]);
  const board = await sales(owner, business.id, { view: 'board' });
  expect(board.stages).toEqual({ Interested: 2 });
  expect(board.placed).toEqual({ [plain]: 1, [measured]: 1 });
  expect(Object.fromEntries(board.rows.map(({ name, stageId }) => [name, stageId]))).toEqual({
    Road: plain,
    Mountain: measured,
  });

  const chats = async (stage: string) =>
    (await listInbox(owner.id, business.id, inboxFilters(new URLSearchParams({ stage })))).rows.map(
      ({ conversation }) => conversation,
    );
  expect(await chats(measured)).toEqual([business.conversation]);
  expect(await chats('Interested')).toEqual([business.conversation]);
  expect(await chats(named(now, 'Offer sent').id)).toEqual([]);
  const saved = await savedViews(
    owner.id,
    business.id,
    savedViewAction.parse({
      action: 'save',
      name: 'Measured people',
      filters: { stage: measured },
      shared: false,
    }),
  );
  expect(saved[0].filters).toEqual({ stage: measured });
});

test('PH-D3 · programs keep reading the kind and get the business’s own name beside it', async () => {
  const owner = await person('Stage integrator');
  const business = await shop(owner, 'Connected bicycles');
  const { stages } = await change(owner, business.id);
  await change(owner, business.id, { action: 'save', id: stages[0].id, ...words('Just asked', 'سأل الآن') });
  const deal = await business.deal('Cargo bicycle');
  const { secret } = await developers(
    owner.id,
    business.id,
    developerAction.parse({ action: 'new-key', name: 'Till', scopes: ['opportunities:read'], days: 30 }),
  );
  const read = (await readClient(
    new Request(`http://127.0.0.1/api/v1/opportunities/${deal}`, {
      headers: { host: '127.0.0.1', authorization: `Bearer ${secret}` },
    }),
    'opportunities',
    deal,
  )) as Record<string, unknown>;
  expect(read).toMatchObject({ stage: 'New', stageName: { en: 'Just asked', ar: 'سأل الآن' } });
  shapes.opportunity.parse(JSON.parse(JSON.stringify(read)));
  expect(JSON.stringify(describeApi('http://127.0.0.1'))).toContain('stageName');
});

test('PH-D3 · an undone move returns to the exact stage the deal was in', async () => {
  const owner = await person('Stage undoer');
  const business = await shop(owner, 'Undoing bicycles');
  const now = await change(owner, business.id, {
    action: 'add',
    kind: 'New',
    ...words('Called back', 'أُعيد الاتصال'),
  });
  const called = named(now, 'Called back').id;
  const deal = await business.deal('Folding bicycle');
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: called });
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: 'Lost', reason: 'Price' });
  // Anything else said about the deal in between is not the move.
  await act(owner, business.id, { action: 'intent', opportunity: deal, intent: 'question' });
  await act(owner, business.id, { action: 'undo-stage', opportunity: deal });
  expect(await dealOf(business, deal)).toMatchObject({ stage: 'New', stage_id: called, lost_reason: null });
});

test('PH-D3 · a move is not taken back into a stage that was hidden since', async () => {
  const owner = await person('Stage late undoer');
  const business = await shop(owner, 'Late undo bicycles');
  const keen = named(await change(owner, business.id), 'Interested').id;
  const deal = await business.deal('Touring bicycle');
  const undo = () => act(owner, business.id, { action: 'undo-stage', opportunity: deal });
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: keen });
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: 'Lost', reason: 'Price' });
  await change(owner, business.id, { action: 'hide', id: keen });
  await expect(undo()).rejects.toMatchObject({ status: 409, code: 'stageHidden' });
  expect(await dealOf(business, deal)).toMatchObject({ stage: 'Lost', lost_reason: 'Price' });

  // Another stage of the kind that is in use takes it.
  const next = await change(owner, business.id, {
    action: 'add',
    kind: 'Interested',
    ...words('Test ride', 'تجربة قيادة'),
  });
  await undo();
  expect(await dealOf(business, deal)).toMatchObject({
    stage: 'Interested',
    stage_id: named(next, 'Test ride').id,
    lost_reason: null,
  });
});

test('PH-D3 · asking for the same stage twice is one move, and undo still goes back past it', async () => {
  const owner = await person('Stage double presser');
  const business = await shop(owner, 'Twice pressed bicycles');
  const deal = await business.deal('Child bicycle');
  for (const _ of [1, 2])
    await act(owner, business.id, { action: 'stage', opportunity: deal, stage: 'Interested' });
  expect(
    await business.query("select action from tenant_audit where subject=$1 and detail->'after' ? 'stage'", [
      deal,
    ]),
  ).toEqual([{ action: 'opportunity.Interested' }]);
  await act(owner, business.id, { action: 'undo-stage', opportunity: deal });
  expect((await dealOf(business, deal)).stage).toBe('New');
});

test('PH-D3 · what the customer wants is asked on a new deal and kept with it', async () => {
  const [owner, agent, colleague] = await Promise.all(
    ['Intent owner', 'Intent agent', 'Intent other'].map(person),
  );
  const business = await shop(owner, 'Asking bicycles');
  await business.join(agent, 'agent');
  await business.join(colleague, 'agent');
  const deal = await business.deal('Something');
  expect((await dealOf(business, deal)).intent).toBeNull();
  const say = async (user: User, intent: string | null) =>
    act(user, business.id, { action: 'intent', opportunity: deal, intent });
  await say(owner, 'access');
  expect((await dealOf(business, deal)).intent).toBe('access');
  await say(owner, null);
  expect((await dealOf(business, deal)).intent).toBeNull();
  await expect(say(owner, 'refund')).rejects.toThrow();
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: agent.id,
    note: 'Better placed to help',
  });
  await say(agent, 'buy');
  await expect(say(colleague, 'other')).rejects.toMatchObject({ status: 404 });
  const { id } = await act(owner, business.id, {
    action: 'opportunity',
    conversation: business.conversation,
    name: 'Lesson',
    intent: 'question',
  });
  expect((await dealOf(business, id)).intent).toBe('question');
  expect(
    await business.query(
      "select detail->'after'->>'intent' said from tenant_audit where action='opportunity.intent' order by occurred_at",
    ),
  ).toEqual([{ said: 'access' }, { said: null }, { said: 'buy' }]);
});

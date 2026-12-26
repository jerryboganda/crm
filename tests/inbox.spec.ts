import { expect, test } from '@playwright/test';

import { person, type User } from './people';
import { scoped } from '../src/db';
import { inboxFilters, listInbox } from '../src/inbox';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { actions, actWorkspace, readWorkspace } from '../src/workspace';
import { savedViews } from '../src/saved-views';
import { readConversation } from '../src/records';
import { received, wholeInProcess } from './whole';

const act = (user: User, workspace: string, data: object) =>
  actWorkspace(user, workspace, actions.parse(data)) as Promise<{ id: string; ref: string; url: string }>;

async function business(owner: User, name: string, template = 'blank') {
  const data = { action: 'create', name, locale: 'en', currency: 'GBP', template, timeZone: 'UTC' };
  return (await act(owner, '', data)).id;
}

async function join(owner: User, workspace: string, user: User, role: string) {
  const { url } = await act(owner, workspace, { action: 'invite', email: user.email, role });
  await act(user, workspace, { action: 'join', token: url.split('.').at(-1) });
}

async function enquiry(
  workspace: string,
  assignee: string,
  contact: { name: string; phone?: string; email?: string; verified?: boolean; channel?: string },
  age = '1 minute',
) {
  const id = crypto.randomUUID();
  const person = crypto.randomUUID();
  await scoped(assignee, workspace, async (tx) => {
    await tx.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
      workspace,
      person,
      contact.name,
    ]);
    for (const [kind, value, verified] of [
      ['phone', contact.phone, true],
      ['email', contact.email, contact.verified ?? false],
    ] as const)
      if (value)
        await tx.query(
          `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
           values ($1,$2,$3,$4,$5,case when $6::boolean then now() end)`,
          [workspace, crypto.randomUUID(), person, kind, value, verified],
        );
    await tx.query(
      `insert into conversations (workspace_id,id,contact_id,channel,assignee,created_at)
       values ($1,$2,$3,$4,$5,now()-$6::interval)`,
      [workspace, id, person, contact.channel ?? 'Demo inbox', assignee, age],
    );
    await tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
       values ($1,$2,$3,'incoming',$4,now()-$5::interval)`,
      [workspace, crypto.randomUUID(), id, `Question from ${contact.name}`, age],
    );
  });
  return id;
}

const list = (user: User, workspace: string, query: Record<string, string> = {}) =>
  listInbox(user.id, workspace, inboxFilters(new URLSearchParams(query)));

async function every(user: User, workspace: string, query: Record<string, string> = {}) {
  const rows = [];
  let cursor = '';
  do {
    const page = await list(user, workspace, cursor ? { ...query, cursor } : query);
    rows.push(...page.rows);
    cursor = page.next ?? '';
  } while (cursor);
  return rows;
}

test('3.02 · counts equal the full list they open beyond one page, with the longest wait first', async () => {
  const owner = await person('Paging owner');
  const workspace = await business(owner, 'Busy shop');
  for (let index = 1; index <= 125; index++)
    await enquiry(workspace, owner.id, { name: `Buyer ${index}` }, `${index} minutes`);
  const answered = await enquiry(workspace, owner.id, { name: 'Already answered' }, '3 hours');
  await act(owner, workspace, {
    action: 'reply',
    conversation: answered,
    text: 'Answered',
    lastMessage: (await readConversation(owner.id, workspace, answered)).messages.at(-1)!.id,
    request: crypto.randomUUID(),
  });

  const { counts } = await readWorkspace(owner.id, workspace);
  expect(counts).toMatchObject({ new: 125, unanswered: 125, overdue: 0, due: 0, awaiting: 0 });

  const waiting = await every(owner, workspace, { queue: 'unanswered' });
  expect(waiting).toHaveLength(125);
  expect(new Set(waiting.map(({ key }) => key)).size).toBe(125);
  expect(waiting[0].name).toBe('Buyer 125');
  expect(waiting.at(-1)!.name).toBe('Buyer 1');
  expect(await every(owner, workspace)).toHaveLength(126);
  expect(() => inboxFilters(new URLSearchParams({ cursor: 'not-a-cursor' }))).toThrow('invalid');
});

test('3.02 · new, overdue, due today and awaiting payment stay distinct', async () => {
  const owner = await person('Queue owner');
  const workspace = await business(owner, 'Queues');
  const conversation = await enquiry(workspace, owner.id, { name: 'Task buyer' });
  const { id: opportunity } = await act(owner, workspace, {
    action: 'opportunity',
    conversation,
    name: 'Order',
  });
  await scoped(owner.id, workspace, (tx) =>
    tx.query(
      `insert into tasks (workspace_id,id,opportunity_id,owner_id,due_at,note) values
       ($1,gen_random_uuid(),$2,$3,now()-interval '2 days','Second oldest'),
       ($1,gen_random_uuid(),$2,$3,now()-interval '3 days','Oldest'),
       ($1,gen_random_uuid(),$2,$3,(date_trunc('day',now() at time zone 'UTC')+interval '1 day'-interval '1 microsecond') at time zone 'UTC','Today'),
       ($1,gen_random_uuid(),$2,$3,now()+interval '9 days','Later')`,
      [workspace, opportunity, owner.id],
    ),
  );
  const { counts } = await readWorkspace(owner.id, workspace);
  expect(counts).toEqual({
    ...{ mine: 1, unassigned: 0, late: 0 },
    ...{ new: 1, unanswered: 1, overdue: 2, due: 1, scheduled: 2, awaiting: 0, leads: 1 },
  });
  const notes = async (queue: string) => (await every(owner, workspace, { queue })).map((row) => row.detail);
  expect(await notes('overdue')).toEqual(['Oldest', 'Second oldest']);
  expect(await notes('due')).toEqual(['Today']);
  expect(await notes('scheduled')).toEqual(['Today', 'Later']);

  const set = (change: string) =>
    scoped(owner.id, workspace, (tx) => tx.query(`update tasks set ${change} where due_at<=now()`));
  expect((await readWorkspace(owner.id, workspace)).reminderAlerts).toEqual([]);
  await set('notified_at=now()');
  const alerts = (await readWorkspace(owner.id, workspace)).reminderAlerts!;
  expect(alerts.map(({ note }) => note)).toEqual(['Oldest', 'Second oldest']);
  // The reminder worker in another spec claims every scheduled task in this database.
  await set("status='done'");
});

test('1.07 and S1.05 · search and saved views find permitted people only, with shared identifiers kept apart', async () => {
  const owner = await person('Search owner');
  const agent = await person('Search agent');
  const rival = await person('Rival owner');
  const workspace = await business(owner, 'Search shop', 'retail');
  const other = await business(rival, 'Rival shop', 'retail');
  await join(owner, workspace, agent, 'agent');
  const shared = { phone: '+201001234567', email: 'mona@example.test', verified: true };
  const mona = await enquiry(workspace, agent.id, { name: 'Mona 100%', ...shared, channel: 'Email' });
  const omar = await enquiry(workspace, owner.id, { name: 'Omar', phone: '+447700900123' });
  await enquiry(workspace, owner.id, { name: 'Unverified', email: 'claimed@example.test' });
  await enquiry(other, rival.id, { name: 'Mona elsewhere', ...shared });

  const names = async (user: User, scope: string, query: Record<string, string>) =>
    (await every(user, scope, query)).map(({ name }) => name).sort();
  for (const q of ['mona', '0100 123 4567', '٠١٠٠١٢٣٤٥٦٧', 'mona@example.test', '100%'])
    expect(await names(owner, workspace, { q }), q).toEqual(['Mona 100%']);
  expect(await names(rival, other, { q: 'mona@example.test' })).toEqual(['Mona elsewhere']);
  expect(await names(owner, workspace, { q: 'claimed@example.test' })).toEqual([]);
  expect(await names(owner, workspace, { q: '%' })).toEqual(['Mona 100%']);
  expect(await names(agent, workspace, { q: 'Omar' })).toEqual([]);
  expect(await names(agent, workspace, { owner: owner.id })).toEqual([]);
  await expect(list(rival, workspace, { q: 'mona' })).rejects.toMatchObject({ status: 403 });

  const { products } = await readWorkspace(owner.id, workspace);
  const { id: opportunity } = await act(owner, workspace, {
    action: 'opportunity',
    conversation: omar,
    name: 'Tote',
  });
  await act(owner, workspace, { action: 'quote', opportunity, product: products![0].id });
  expect(await names(owner, workspace, { product: products![0].id })).toEqual(['Omar']);
  expect(await names(owner, workspace, { stage: 'New', owner: owner.id })).toEqual(['Omar']);
  expect(await names(owner, workspace, { channel: 'Email', pending: '1' })).toEqual(['Mona 100%']);

  const view = { name: 'Email waiting', filters: { channel: 'Email', pending: '1' as const } };
  const mine = await savedViews(agent.id, workspace, { action: 'save', ...view, shared: false });
  await expect(
    savedViews(agent.id, workspace, { action: 'save', ...view, name: 'Team view', shared: true }),
  ).rejects.toMatchObject({ status: 403 });
  await savedViews(owner.id, workspace, {
    action: 'save',
    name: 'Omar’s work',
    filters: { owner: owner.id },
    shared: true,
  });
  expect((await savedViews(owner.id, workspace)).map(({ name }) => name)).toEqual(['Omar’s work']);
  const visible = await savedViews(agent.id, workspace);
  expect(visible.map(({ name }) => name)).toEqual(['Email waiting', 'Omar’s work']);
  expect(await names(agent, workspace, visible[1].filters)).toEqual([]);
  await expect(savedViews(owner.id, workspace, { action: 'remove', id: mine[0].id })).rejects.toMatchObject({
    status: 404,
  });
  expect(await savedViews(agent.id, workspace, { action: 'remove', id: mine[0].id })).toHaveLength(1);
  expect(mona).toBeTruthy();
});

test('1.09 · a team manager reads and reports on their teams only', async () => {
  const owner = await person('Team owner');
  const manager = await person('Team manager');
  const workspace = await business(owner, 'Two teams');
  await join(owner, workspace, manager, 'manager');
  const north = await enquiry(workspace, owner.id, { name: 'North buyer' });
  const south = await enquiry(workspace, owner.id, { name: 'South buyer' });
  const team = await act(owner, workspace, { action: 'team', name: 'North', members: [manager.id] });
  const second = await act(owner, workspace, { action: 'team', name: 'South', members: [] });
  await act(owner, workspace, {
    action: 'assign',
    conversation: north,
    member: owner.id,
    team: team.id,
    note: 'Better placed to help',
  });
  await act(owner, workspace, {
    action: 'assign',
    conversation: south,
    member: owner.id,
    team: second.id,
    note: 'Better placed to help',
  });
  expect(await every(manager, workspace)).toHaveLength(2);
  await expect(
    act(manager, workspace, { action: 'member-scope', member: manager.id, scope: 'teams' }),
  ).rejects.toMatchObject({ status: 403 });
  await act(owner, workspace, { action: 'member-scope', member: manager.id, scope: 'teams' });

  expect((await every(manager, workspace)).map(({ name }) => name)).toEqual(['North buyer']);
  const view = await wholeInProcess(manager.id, workspace);
  expect(view.conversations.map(({ name }) => name)).toEqual(['North buyer']);
  expect(view.counts).toMatchObject({ unanswered: 1 });
  await expect(
    act(manager, workspace, { action: 'opportunity', conversation: south, name: 'Hidden' }),
  ).rejects.toMatchObject({ status: 404 });
  const report = async (user: User) =>
    (await overview(user.id, workspace, reportFilters(new URLSearchParams()))).pending.unanswered;
  expect(await report(owner)).toBe(2);
  expect(await report(manager)).toBe(1);
});

test('2.03 · one buyer’s opportunities move independently to the ending their business uses', async () => {
  const owner = await person('Pipeline owner');
  for (const [template, ending] of [
    ['education', 'Active'],
    ['retail', 'Fulfilled'],
  ]) {
    const workspace = await business(owner, `Pipeline ${template}`, template);
    const read = () => wholeInProcess(owner.id, workspace);
    const start = await read();
    expect(start.active!.completion_stage).toBe(ending);
    const conversation = start.conversations[0].id;
    const deal = async (name: string) => {
      const { id } = await act(owner, workspace, { action: 'opportunity', conversation, name });
      return {
        id,
        quote: await act(owner, workspace, {
          action: 'quote',
          opportunity: id,
          product: start.products![0].id,
        }),
      };
    };
    const first = await deal('First');
    const second = await deal('Second');
    const reply = async (text: string, offers: string[] = []) =>
      act(owner, workspace, {
        action: 'reply',
        conversation,
        text,
        offers,
        lastMessage: (await read()).messages.at(-1)!.id,
        request: crypto.randomUUID(),
      });
    const stages = async () =>
      Object.fromEntries((await read()).opportunities.map(({ name, stage }) => [name, stage]));

    await reply('Hello');
    expect(await stages()).toEqual({ First: 'New', Second: 'New' });
    await expect(reply('No offer named here', [first.quote.id])).rejects.toMatchObject({
      code: 'offerMissing',
    });
    await reply(`${start.products![0].name} is available`, [first.quote.id]);
    expect(await stages()).toEqual({ First: 'Offer sent', Second: 'New' });
    await reply(first.quote.url);
    expect(await stages()).toEqual({ First: 'Awaiting payment', Second: 'New' });
    await reply(`${start.products![0].name} again`, [first.quote.id]);
    expect((await stages()).First).toBe('Awaiting payment');
    await act(owner, workspace, { action: 'sandbox-payment', ref: first.quote.ref });
    expect(await stages()).toEqual({ First: 'Paid', Second: 'New' });
    await act(owner, workspace, { action: 'stage', opportunity: second.id, stage: 'Lost', reason: 'price' });
    expect(await stages()).toEqual({ First: 'Paid', Second: 'Lost' });
    expect((await read()).received).toEqual({
      sales: 1,
      net: [{ currency: 'GBP', amount: start.products![0].amount }],
    });
  }
});

test('2.10 · receipts in different currencies are never added together', async () => {
  const owner = await person('Currency owner');
  const workspace = await business(owner, 'Two currencies');
  const conversation = await enquiry(workspace, owner.id, { name: 'Traveller' });
  const { id: opportunity } = await act(owner, workspace, {
    action: 'opportunity',
    conversation,
    name: 'Mixed',
  });
  await scoped(owner.id, workspace, async (tx) => {
    for (const [currency, amount] of [
      ['GBP', 1000],
      ['EGP', 50000],
    ] as const) {
      const product = crypto.randomUUID();
      const quote = crypto.randomUUID();
      await tx.query(
        'insert into products (workspace_id,id,sku,name,amount,currency) values ($1,$2,$3,$4,$5,$6)',
        [workspace, product, currency, currency, amount, currency],
      );
      await tx.query(
        'insert into quotes (workspace_id,id,opportunity_id,name,amount,currency) values ($1,$2,$3,$4,$5,$6)',
        [workspace, quote, opportunity, currency, amount, currency],
      );
      await tx.query(
        'insert into quote_lines (workspace_id,quote_id,position,product_id,name,unit_amount,quantity) values ($1,$2,1,$3,$4,$5,1)',
        [workspace, quote, product, currency, amount],
      );
      await tx.query(
        "insert into orders (workspace_id,ref,quote_id,status,settled_at) values ($1,$2,$3,'paid',now())",
        [workspace, quote.replaceAll('-', ''), quote],
      );
    }
  });
  expect(await received(owner.id, workspace)).toEqual({
    sales: 2,
    net: [
      { currency: 'EGP', amount: 50000 },
      { currency: 'GBP', amount: 1000 },
    ],
  });
});

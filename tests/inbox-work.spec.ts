import { expect, test } from '@playwright/test';
import { act, sell, shop } from './commerce';
import { asOwner, person, type User } from './people';
import { scoped } from '../src/db';
import { inboxFilters, listInbox, readCounts } from '../src/inbox';
import { listContacts, readConversation } from '../src/records';
import { savedViewAction, savedViews } from '../src/saved-views';
import { readWorkspace } from '../src/workspace';

/** A bicycle shop where nothing is shared out by itself, with a second person who sees only their own chats. */
async function bicycles() {
  const [owner, sam] = await Promise.all(['Olive Owner', 'Sam Rep'].map(person));
  const at = await shop(owner, 'Bicycle shop', 'retail');
  await at.join(sam, 'agent');
  await asOwner('update workspaces set auto_assign=false where id=$1', [at.id]);
  /** A customer who wrote `age` ago. With `answered` somebody replied right after. */
  const customer = async (
    name: string,
    { age = '1 minute', holder = null as User | null, answered = false, text = 'Hello', contact = '' } = {},
  ) => {
    const chat = crypto.randomUUID();
    const who = contact || crypto.randomUUID();
    await scoped('', at.id, async (tx) => {
      if (!contact)
        await tx.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [at.id, who, name]);
      await tx.query(
        `insert into conversations (workspace_id,id,contact_id,channel,assignee,created_at)
         values ($1,$2,$3,'Demo inbox',$4,now()-$5::interval)`,
        [at.id, chat, who, holder?.id ?? null, age],
      );
      const write = (direction: string, words: string, minutes: number) =>
        tx.query(
          `insert into messages (workspace_id,id,conversation_id,direction,actor,text,created_at)
           values ($1,gen_random_uuid(),$2,$3,$4,$5,now()-$6::interval+make_interval(secs=>$7))`,
          [at.id, chat, direction, direction === 'outgoing' ? owner.id : null, words, age, minutes],
        );
      await write('incoming', text, 0);
      if (answered) await write('outgoing', 'Here you are', 10);
    });
    return { chat, contact: who };
  };
  const list = async (query: Record<string, string> = {}, who = owner) =>
    (await listInbox(who.id, at.id, inboxFilters(new URLSearchParams(query)))).rows;
  const names = async (query: Record<string, string> = {}, who = owner) =>
    (await list(query, who)).map(({ name }) => name);
  return { ...at, sam, customer, list, names };
}

test('PH-C7 · an order number, its payment link and a payment reference find the customer', async () => {
  const at = await bicycles();
  const { owner, sam } = at;
  await at.customer('Somebody else', { holder: sam });
  const mine = (await at.chat()).contact.name;
  const [item] = (await readWorkspace(owner.id, at.id)).products!;
  const order = await at.offer(await at.deal('City bike'), { product: item.id });
  const inInbox = (q: string, who = owner) => at.names({ q }, who);
  const inCustomers = async (q: string, who = owner) =>
    (await listContacts(who.id, at.id, { q })).rows.map(({ name }) => name);
  const everywhere = async (q: string, found: string[], who = owner) => {
    expect(await inInbox(q, who), `inbox: ${q}`).toEqual(found);
    expect(await inCustomers(q, who), `customers: ${q}`).toEqual(found);
  };

  for (const q of [order.ref.slice(0, 8).toUpperCase(), order.ref, order.url, ` ${order.url}?lang=ar `])
    await everywhere(q, [mine]);
  // Too short to mean one order.
  await everywhere(order.ref.slice(0, 3), []);

  await everywhere('BANK-0077', []);
  const paid = { method: 'bank', reference: 'Bank-0077', paidAt: new Date().toISOString() };
  await sell(owner, at.id, { action: 'record-payment', ref: order.ref, ...paid });
  await everywhere('bank-0077', [mine]);
  await everywhere('BANK-٠٠٧٧', [mine]);
  await everywhere('bank-00', []);
  // How the app stores a payment by hand is nothing to search by.
  await everywhere('manual:', []);

  // Somebody who may not open the chat does not learn that the order is here.
  await everywhere(order.ref, [], sam);
  const rival = await shop(await person('Rival owner'), 'Rival shop', 'retail');
  const elsewhere = await listInbox(
    rival.owner.id,
    rival.id,
    inboxFilters(new URLSearchParams({ q: order.ref })),
  );
  expect(elsewhere.rows).toEqual([]);
});

test('PH-C8 · mine, unassigned and overdue are lists of their own, with their numbers', async () => {
  const at = await bicycles();
  const { owner, sam } = at;
  const own = (await at.chat()).contact.name;
  await at.customer('Held by Sam', { holder: sam, age: '30 minutes' });
  const free = await at.customer('Nobody has it', { age: '20 minutes' });
  const done = await at.customer('Closed and free', { age: '3 days', answered: true });
  await scoped('', at.id, (tx) =>
    tx.query('update conversations set resolved_at=now() where id=$1', [done.chat]),
  );
  // The worker marks a wait whose target has passed.
  await scoped('', at.id, (tx) =>
    tx.query(
      `update inbox_escalations set warned_at=now(),escalated_at=now(),due_at=null where conversation_id=$1`,
      [free.chat],
    ),
  );

  expect(await at.names({ queue: 'mine' })).toEqual([own]);
  expect(await at.names({ queue: 'mine' }, sam)).toEqual(['Held by Sam']);
  expect(await at.names({ queue: 'unassigned' })).toEqual(['Nobody has it']);
  expect(await at.names({ queue: 'late' })).toEqual(['Nobody has it']);
  expect(await readCounts(owner.id, at.id)).toMatchObject({ mine: 1, unassigned: 1, late: 1 });
  expect(await readCounts(sam.id, at.id)).toMatchObject({ mine: 1 });
  // Every number is the length of the list it opens, also for somebody who sees less.
  for (const who of [owner, sam]) {
    const counts: Record<string, number> = await readCounts(who.id, at.id);
    for (const [queue, count] of Object.entries(counts))
      expect(await at.list({ queue }, who), `${who.name}: ${queue}`).toHaveLength(count);
  }
});

test('PH-C8 · answered and waiting narrow every list, and a saved view brings its list back', async () => {
  const at = await bicycles();
  const { owner, sam } = at;
  const own = (await at.chat()).contact.name;
  await at.customer('Answered', { answered: true, age: '2 hours', holder: owner });
  await at.customer('Waiting', { age: '1 hour', holder: owner });
  expect((await at.names({ pending: '1' })).sort()).toEqual([own, 'Waiting'].sort());
  expect(await at.names({ replied: '1' })).toEqual(['Answered']);
  expect(await at.names({ replied: '1', queue: 'mine', owner: owner.id })).toEqual(['Answered']);
  expect(await at.names({ replied: '1' }, sam)).toEqual([]);

  const [view] = await savedViews(
    owner.id,
    at.id,
    savedViewAction.parse({
      action: 'save',
      name: 'Answered by me',
      filters: { queue: 'mine', replied: '1' },
      shared: false,
    }),
  );
  expect(view.filters).toEqual({ queue: 'mine', replied: '1' });
});

test('PH-M14 · the longest wait comes first and every row says why it is there', async () => {
  const at = await bicycles();
  const { owner } = at;
  await at.say('Hello');
  const known = (await at.chat()).contact;
  await at.customer('Answered long ago', { age: '5 days', answered: true });
  await at.customer('Answered lately', { age: '3 hours', answered: true });
  await at.customer('New customer', { age: '10 minutes' });
  await at.customer('Asks for a person', { age: '20 minutes', text: 'Can I speak to someone before I pay?' });
  await at.customer('يسأل عن موظف', { age: '15 minutes', text: 'عايز أكلم حد من فضلك' });
  const again = await at.customer(known.name, { age: '40 minutes', contact: known.id });

  const rows = await at.list();
  expect(rows.map(({ name }) => name)).toEqual([
    known.name,
    'Asks for a person',
    'يسأل عن موظف',
    'New customer',
    known.name,
    'Answered lately',
    'Answered long ago',
  ]);
  const why = async () => Object.fromEntries((await at.list()).map((row) => [row.conversation, row.why]));
  const reasons = (name: string) => rows.find((row) => row.name === name)!.why;
  expect(reasons('New customer')).toEqual(['new']);
  expect(reasons('Asks for a person')).toEqual(['person', 'new']);
  expect(reasons('يسأل عن موظف')).toEqual(['person', 'new']);
  expect(reasons('Answered lately')).toEqual([]);
  // Somebody the shop knows is not new, whichever chat they write in.
  expect((await why())[again.chat]).toEqual([]);

  const [item] = (await readWorkspace(owner.id, at.id)).products!;
  const { ref } = await at.offer(await at.deal('City bike'), { product: item.id });
  await sell(owner, at.id, { action: 'claim-payment', ref });
  expect((await why())[at.conversation]).toEqual(['claim']);
  const [category] = await at.query<{ id: string }>('select id from case_categories limit 1');
  await asOwner(
    `insert into customer_cases (workspace_id,category_id,conversation_id,due_at,opened_by) values ($1,$2,$3,now(),$4)`,
    [at.id, category.id, at.conversation, owner.id],
  );
  // What is wrong for a customer shows in whichever chat they write.
  expect(await why()).toMatchObject({ [at.conversation]: ['claim', 'case'], [again.chat]: ['case'] });
});

test('PH-M14 · urgency holds across pages', async () => {
  const at = await bicycles();
  await asOwner(
    `with people as (insert into contacts (workspace_id,id,name) select $1,gen_random_uuid(),'Buyer '||n from generate_series(1,120) n
       returning workspace_id,id,name),
     chats as (insert into conversations (workspace_id,id,contact_id,channel,created_at) select workspace_id,gen_random_uuid(),id,'Demo inbox',now()
       from people returning workspace_id,id)
     insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
       select workspace_id,gen_random_uuid(),id,'incoming','Hi',now()-make_interval(mins=>(row_number() over ())::int%60) from chats`,
    [at.id],
  );
  const seen: { key: string; waitingSince: string | null }[] = [];
  let cursor = '';
  do {
    const page = await listInbox(
      at.owner.id,
      at.id,
      inboxFilters(new URLSearchParams(cursor ? { cursor } : {})),
    );
    seen.push(...page.rows);
    cursor = page.next ?? '';
  } while (cursor);
  expect(new Set(seen.map(({ key }) => key)).size).toBe(121);
  const waits = seen.map(({ waitingSince }) => Date.parse(waitingSince!));
  expect(waits).toEqual([...waits].sort((a, b) => a - b));
});

test('PH-M14 · the summary of a chat has its newest note, however long ago that was', async () => {
  const at = await bicycles();
  expect((await at.chat()).lastNote).toBeNull();
  const lastMessage = (await at.chat()).latest;
  const note = { private: true, lastMessage, request: crypto.randomUUID() };
  await act(at.owner, at.id, {
    action: 'reply',
    conversation: at.conversation,
    text: 'Wants it blue',
    ...note,
  });
  await asOwner(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
     select $1,gen_random_uuid(),$2,'incoming','Hi',now()+make_interval(secs=>n) from generate_series(1,110) n`,
    [at.id, at.conversation],
  );
  const { lastNote, messages } = await readConversation(at.owner.id, at.id, at.conversation);
  expect(messages.some(({ direction }) => direction === 'note')).toBe(false);
  expect(lastNote).toMatchObject({ text: 'Wants it blue', author: 'Olive Owner' });
});

test('PH-C8 · a late chat leaves the list while its answer is on the way, and nothing there is without a time', async () => {
  const at = await bicycles();
  const { chat } = await at.customer('Waits long', { age: '2 days' });
  await scoped('', at.id, (tx) =>
    tx.query(
      'update inbox_escalations set warned_at=now(),escalated_at=now(),due_at=null where conversation_id=$1',
      [chat],
    ),
  );
  expect(await at.names({ queue: 'late' })).toEqual(['Waits long']);
  const answer = crypto.randomUUID();
  await scoped('', at.id, (tx) =>
    tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,actor,text,state) values ($1,$2,$3,'outgoing',$4,'Here you are','queued')`,
      [at.id, answer, chat, at.owner.id],
    ),
  );
  expect(await at.list({ queue: 'late' })).toEqual([]);
  expect(await readCounts(at.owner.id, at.id)).toMatchObject({ late: 0 });
  // An answer that did not get out leaves the customer as late as before.
  await scoped('', at.id, (tx) => tx.query("update messages set state='failed' where id=$1", [answer]));
  expect(await at.names({ queue: 'late' })).toEqual(['Waits long']);
});

test('PH-M14 · a customer who wants a person is known by the words people use, and others are not', async () => {
  const at = await bicycles();
  const asks = [
    'Human please',
    'I want a real person',
    'I need an agent',
    'Can someone call me?',
    'Connect me to a manager',
    'ممكن حد يكلمني',
    'عايز موظف',
    'أريد التحدث مع موظف',
    'اريد التحدث إلى شخص',
    'حولني لموظف',
  ];
  const others = [
    'Is the blue one for one person?',
    'I need a personal lock',
    'Is it good for a tall person?',
    'My travel agent sent me',
    'هل حد جرب المقاس ده؟',
    'كم شخص يحمل المقعد؟',
  ];
  for (const text of [...asks, ...others]) await at.customer(text, { text });
  const found = (await at.list()).filter(({ why }) => why.includes('person')).map(({ name }) => name);
  expect(found.sort()).toEqual([...asks].sort());
});

test('PH-M14 · a follow-up in the list says who has it', async () => {
  const at = await bicycles();
  const due = 'tomorrow';
  const { chat } = await at.customer('Held by Sam', { holder: at.sam });
  const plan = (note: string, more: object) =>
    act(at.owner, at.id, { action: 'followup', conversation: chat, due, note, ...more });
  await plan('For Sam', { assignedTo: at.sam.id });
  await plan('For me', {});
  const rows = await at.list({ queue: 'scheduled' });
  expect(Object.fromEntries(rows.map(({ detail, worker }) => [detail, worker]))).toEqual({
    'For Sam': { id: at.sam.id, name: 'Sam Rep' },
    'For me': { id: at.owner.id, name: 'Olive Owner' },
  });
});

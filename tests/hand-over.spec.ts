import { expect, test } from '@playwright/test';
import { act, sell, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { actReview, reviewAction } from '../src/ai/reviews';
import { type Broadcasts, broadcastAction, broadcasts, startBroadcast } from '../src/broadcasts';
import { scoped } from '../src/db';
import { checkOrder } from '../src/orders';
import { sendOutreach } from '../src/outreach';
import { readConversation } from '../src/records';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

/** Two sellers and a customer whom the first of them serves. */
async function twoSellers() {
  const [owner, one, two] = await Promise.all(['Olive Owner', 'Rana One', 'Sami Two'].map(person));
  const business = await shop(owner, 'Bicycle shop', 'retail');
  for (const seller of [one, two]) await business.join(seller, 'agent');
  await asOwner('update workspaces set auto_assign=false where id=$1', [business.id]);
  const { id, conversation } = business;
  const give = (to: User | null, by = owner) =>
    act(by, id, { action: 'assign', conversation, member: to?.id ?? null, note: 'Passing it on' });
  await give(one);
  return { ...business, one, two, give };
}
const kinds = async (user: User, { id }: Pick<Shop, 'id'>) =>
  (await readWorkspace(user.id, id)).notices!.map(({ kind }) => kind);
const tasksOf = (at: Shop) =>
  at.query<{ owner_id: string; notified_at: Date | null }>(
    "select owner_id,notified_at from tasks where status='scheduled' order by due_at,id",
  );
const admin = (at: Shop, member: User) =>
  act(at.owner, at.id, { action: 'member', member: member.id, role: 'admin' });

test('PH-C13 · once a chat changed hands, its holder hears of the payment and of late access', async () => {
  const at = await twoSellers();
  const [item] = (await readWorkspace(at.owner.id, at.id)).products!;
  const quote = await at.offer(await at.deal('City bike', at.one), { product: item.id }, at.one);
  await at.give(at.two);
  await asOwner("update orders set sent_at=now()-interval '1 minute' where ref=$1", [quote.ref]);
  const { id: payment } = (await sell(at.two, at.id, {
    action: 'record-payment',
    ref: quote.ref,
    method: 'cash',
    reference: 'CASH-1',
    paidAt: new Date().toISOString(),
  })) as { id: string };
  await sell(at.owner, at.id, { action: 'review-payment', payment, approve: true });
  await checkOrder({ workspace_id: at.id, subject: quote.ref } as never);
  expect(await kinds(at.two, at)).toEqual(expect.arrayContaining(['paid', 'access']));
  expect(
    await at.query("select kind from notifications where user_id=$1 and kind<>'assigned'", [at.one.id]),
  ).toEqual([]);
});

test('PH-C13 · a corrected reply is told to whoever has the chat now', async () => {
  const at = await twoSellers();
  const { id: message } = await at.say('It costs seventy.', at.one);
  await asOwner(
    `insert into message_checks (workspace_id,message_id,conversation_id,staff_id,medium,sent_at,state,silent)
     values ($1,$2,$3,$4,'text',now(),'done',false)`,
    [at.id, message, at.conversation, at.one.id],
  );
  await at.give(at.two);
  await actReview(
    at.owner.id,
    at.id,
    reviewAction.parse({
      action: 'report',
      message,
      category: 'price',
      excerpt: 'seventy',
      reason: 'The price list says eighty.',
      correction: 'It costs eighty.',
    }),
  );
  expect(await kinds(at.two, at)).toContain('correction');
});

test('PH-C13 · a follow-up that becomes a task goes to whoever has the chat', async () => {
  const at = await twoSellers();
  const [item] = (await readWorkspace(at.owner.id, at.id)).products!;
  const deal = await at.deal('City bike', at.one);
  const quote = await at.offer(deal, { product: item.id }, at.one);
  await at.give(at.two);
  await asOwner(
    `insert into outreach_workflows (workspace_id,kind,enabled_at,delay_minutes,acts,text_en,text_ar,updated_by)
     values ($1,'awaiting-payment',now(),60,'task','Hello','أهلًا',$2)`,
    [at.id, at.owner.id],
  );
  const plan = crypto.randomUUID();
  await asOwner(
    `insert into outreach (workspace_id,id,workflow,conversation_id,opportunity_id,ref,anchor,send_key,due_at,first_due_at)
     select $1::uuid,$2::uuid,'awaiting-payment',$3::uuid,$4::uuid,$5,max(arrival),'test',now(),now() from messages where conversation_id=$3::uuid`,
    [at.id, plan, at.conversation, deal, quote.ref],
  );
  await sendOutreach({ workspace_id: at.id, subject: plan } as never);
  expect(await at.query('select state from outreach')).toEqual([{ state: 'task' }]);
  expect(await tasksOf(at)).toMatchObject([{ owner_id: at.two.id }]);
});

test('PH-H4 · open tasks go along when a chat changes hands, unless their owner can still open it', async () => {
  const at = await twoSellers();
  const plans = (by: User, opportunity: string, note: string) =>
    act(by, at.id, { action: 'followup', opportunity, due: '2040-01-01T10:00:00Z', note });
  const deal = await at.deal('City bike', at.one);
  await plans(at.one, deal, 'Call about the bag');
  await plans(at.owner, deal, 'Check the stock');
  await asOwner(
    "update tasks set due_at=due_at+interval '1 day' where note='Check the stock' and workspace_id=$1",
    [at.id],
  );
  const owners = async () => (await tasksOf(at)).map(({ owner_id }) => owner_id);
  expect(await owners()).toEqual([at.one.id, at.owner.id]);
  await at.give(at.two);
  expect(await owners()).toEqual([at.two.id, at.owner.id]);
  expect((await readConversation(at.two.id, at.id, at.conversation)).tasks).toMatchObject([
    { note: 'Call about the bag' },
  ]);
  // In the shared queue its owner can still open it, and whoever takes it next gets the task too.
  await at.give(null);
  expect(await owners()).toEqual([at.two.id, at.owner.id]);
  await act(at.one, at.id, { action: 'take', conversation: at.conversation });
  expect(await owners()).toEqual([at.one.id, at.owner.id]);
});

/** A broadcast to the practice chats, agreed to by `by` and due tomorrow. */
async function approved(at: Shop, by: User) {
  const does = (data: object) => broadcasts(by.id, at.id, broadcastAction.parse(data)) as Promise<Broadcasts>;
  const id = crypto.randomUUID();
  const audience = { language: 'en', labels: [], interests: [], fields: [], countries: [], stages: [] };
  const { rows } = await does({
    action: 'save',
    id,
    revision: null,
    name: 'Spring bikes',
    channel: null,
    audience: { ...audience, bought: 'any', product: null, wroteWithin: null, silentFor: null },
    en: 'Our spring bikes are here.',
    ar: null,
    templates: {},
    due: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
    perMinute: 60,
  });
  await does({ action: 'approve', id, revision: rows[0].revision });
  return id;
}

for (const [how, change] of [
  ['is removed', { action: 'revoke' }],
  ['is no longer an admin', { action: 'member', role: 'agent' }],
] as const)
  test(`PH-W2 · an offer that an admin approved waits for the owner again when that admin ${how}`, async () => {
    const at = await twoSellers();
    await admin(at, at.one);
    const id = await approved(at, at.one);
    const state = async () => {
      const { rows } = (await broadcasts(at.owner.id, at.id)) as Broadcasts;
      return rows.map(({ state, askedBy }) => ({ state, askedBy }));
    };
    expect(await state()).toEqual([{ state: 'scheduled', askedBy: null }]);
    await act(at.owner, at.id, { ...change, member: at.one.id });
    expect(await state()).toEqual([{ state: 'asked', askedBy: 'Rana One' }]);
    expect((await readWorkspace(at.owner.id, at.id)).broadcasts).toBe(1);
    await startBroadcast({ workspace_id: at.id, subject: id } as never);
    expect(await at.query('select 1 from outreach')).toEqual([]);
    // Once it is on its way, everyone hears the same.
    await approvedByOwner(at, id);
    await startBroadcast({ workspace_id: at.id, subject: id } as never);
    expect((await state())[0].state).toMatch(/sending|done/);
  });
async function approvedByOwner(at: Shop, id: string) {
  const { rows } = (await broadcasts(at.owner.id, at.id)) as Broadcasts;
  const { revision } = rows.find((row) => row.id === id)!;
  await broadcasts(at.owner.id, at.id, broadcastAction.parse({ action: 'approve', id, revision }));
}

test('PH-W2 · an invitation outlives the admin who sent it, because the owner now stands behind it', async () => {
  const at = await twoSellers();
  await admin(at, at.one);
  await admin(at, at.two);
  const [first, second] = [await person('Hana New'), await person('Adam New')];
  const ask = async (by: User, user: User) => {
    const { url } = await act(by, at.id, { action: 'invite', email: user.email, role: 'agent' });
    return url.split('.').at(-1) as string;
  };
  const [one, two] = [await ask(at.one, first), await ask(at.two, second)];
  await act(at.owner, at.id, { action: 'revoke', member: at.one.id });
  await act(at.owner, at.id, { action: 'member', member: at.two.id, role: 'manager' });
  expect((await readWorkspace(at.owner.id, at.id)).invitations).toHaveLength(2);
  await act(first, at.id, { action: 'join', token: one });
  await act(second, at.id, { action: 'join', token: two });
  const staff = await scoped('', at.id, (tx) =>
    tx.query<{ name: string }>(
      "select name from memberships where role='agent' and revoked_at is null order by name",
    ),
  );
  expect(staff.rows.map(({ name }) => name)).toEqual(['Adam New', 'Hana New']);
});

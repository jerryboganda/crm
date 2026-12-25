import { expect, test } from '@playwright/test';
import { act, sell, shop } from './commerce';
import { asOwner, operator, person, takesTurns, type User } from './people';
import { broadcastAction, broadcasts } from '../src/broadcasts';
import {
  actCase,
  caseAction,
  caseCategories,
  caseFilters,
  type CaseKind,
  categoryAction,
  readCases,
} from '../src/cases';
import { forgetCustomer } from '../src/care';
import { runJobs } from '../src/jobs';
import { checkOrder } from '../src/orders';
import { sendOutreach } from '../src/outreach';
import { previewManual, previewMessage } from '../src/outreach-manual';
import { readContact } from '../src/records';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const denied = { status: 403 };
const missing = { status: 404 };
const far = '2040-01-01T10:00:00Z';
const later = '2040-02-01T10:00:00Z';

/** A language school. Sam has the only chat, Tess solves technical trouble, and Finn sees the money only. */
async function school() {
  const [owner, sam, tess, finn] = await Promise.all(
    ['Olive Owner', 'Sam Rep', 'Tess Tech', 'Finn Finance'].map(person),
  );
  const business = await shop(owner, 'Language school');
  for (const rep of [sam, tess]) await business.join(rep, 'agent');
  await business.join(finn, 'finance');
  // Nobody is quiet here, so these pass at any hour.
  await asOwner(
    `update workspaces set auto_assign=false,outreach_policy=outreach_policy||'{"quietFrom":"00:00","quietTo":"00:00","consent":"wroteFirst"}' where id=$1`,
    [business.id],
  );
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: sam.id,
    note: 'Knows this customer',
  });
  const category = async (kind: CaseKind) =>
    (await readWorkspace(owner.id, business.id)).caseCategories!.find((one) => one.kind === kind)!.id;
  const change = (who: User, data: object) => actCase(who.id, business.id, caseAction.parse(data));
  const open = async (who: User, extra: object = {}) =>
    (
      await change(who, {
        action: 'open',
        conversation: business.conversation,
        category: await category('sign-in'),
        note: 'The link in the welcome email does nothing',
        due: far,
        ...extra,
      })
    ).id;
  const update = (who: User, id: string, data: object) =>
    change(who, { action: 'update', case: id, ...data });
  const list = async (who: User, view = 'open') =>
    (await readCases(who.id, business.id, caseFilters.parse({ view }))).rows;
  const one = async (id: string, who = owner) =>
    [...(await list(who)), ...(await list(who, 'closed'))].find((row) => row.id === id);
  const remind = async (extra: object = {}) =>
    (
      await act(sam, business.id, {
        action: 'plan-message',
        conversation: business.conversation,
        due: 'later-today',
        text: 'Shall I keep a place for you?',
        request: crypto.randomUUID(),
        ...extra,
      })
    ).id as string;
  const reminder = async (id: string) =>
    (
      await business.query<{ state: string; reason: string | null }>(
        'select state,reason from outreach where id=$1',
        [id],
      )
    )[0];
  const send = async (id: string) => {
    await asOwner('update outreach set due_at=now(),first_due_at=now() where id=$1', [id]);
    await sendOutreach({ workspace_id: business.id, subject: id } as never);
    return reminder(id);
  };
  const told = async (who: User) =>
    (await readWorkspace(who.id, business.id)).notices!.filter(({ kind }) => kind === 'case');
  return {
    ...business,
    sam,
    tess,
    finn,
    category,
    change,
    open,
    update,
    list,
    one,
    remind,
    reminder,
    send,
    told,
  };
}

test('PH-AI11 · a case has a category, a person, a due time, notes and a history of what changed', async () => {
  const at = await school();
  const id = await at.open(at.sam);
  expect(await at.one(id, at.sam)).toMatchObject({
    status: 'open',
    category: await at.category('sign-in'),
    owner: 'Sam Rep',
    opened_by: 'Sam Rep',
    late: false,
    order: null,
    contact: at.contact,
    open: true,
    entries: [{ by: 'Sam Rep', note: 'The link in the welcome email does nothing', changes: {} }],
  });
  await at.update(at.sam, id, { status: 'waiting', note: 'Asked for a screenshot' });
  await at.update(at.sam, id, { due: later, category: await at.category('activation') });
  // Nothing new was said, so nothing is written down.
  await at.update(at.sam, id, { due: later, status: 'waiting' });
  await expect(at.update(at.sam, id, { due: '2020-01-01T10:00:00Z' })).rejects.toMatchObject({
    code: 'past',
  });
  const { entries, ...now } = (await at.one(id, at.sam))!;
  expect(now).toMatchObject({ status: 'waiting', category: await at.category('activation') });
  expect(entries).toMatchObject([
    {
      note: null,
      changes: {
        due: [new Date(far).toISOString(), new Date(later).toISOString()],
        category: [await at.category('sign-in'), await at.category('activation')],
      },
    },
    { note: 'Asked for a screenshot', changes: { status: ['open', 'waiting'] } },
    { note: 'The link in the welcome email does nothing' },
  ]);

  expect(() => at.update(at.sam, id, { status: 'closed' })).toThrow();
  await at.update(at.sam, id, { status: 'closed', note: 'New link works' });
  expect(await at.list(at.sam)).toEqual([]);
  await expect(at.update(at.sam, id, { note: 'One more thing' })).rejects.toMatchObject({
    code: 'caseClosed',
  });
  await at.update(at.sam, id, { status: 'open', note: 'It stopped again' });
  expect(await at.one(id, at.sam)).toMatchObject({ status: 'open', closed_at: null });
  const log = await at.query<{ action: string; detail: object }>(
    "select action,detail from tenant_audit where subject=$1 and action like 'case.%' order by occurred_at",
    [id],
  );
  expect(log.map(({ action }) => action)).toEqual([
    'case.opened',
    'case.changed',
    'case.changed',
    'case.closed',
    'case.reopened',
  ]);
  expect(JSON.stringify(log)).not.toMatch(/screenshot|link/);
});

test('PH-D11, PH-AI11 · whoever is given a case works on it without being a manager or opening the chat', async () => {
  const at = await school();
  const id = await at.open(at.sam);
  expect(await at.list(at.tess)).toEqual([]);
  await expect(at.update(at.tess, id, { note: 'Let me look' })).rejects.toMatchObject(missing);
  await at.update(at.sam, id, { owner: at.tess.id, note: 'Can you reset it?' });
  expect(await at.told(at.tess)).toMatchObject([{ kind: 'case', name: expect.any(String) }]);
  expect((await readWorkspace(at.tess.id, at.id)).cases).toEqual({ count: 1, overdue: 0 });
  expect(await at.list(at.tess, 'mine')).toMatchObject([{ id, open: false, owner: 'Tess Tech' }]);
  await expect(at.chat(at.tess)).rejects.toMatchObject(missing);
  await at.update(at.tess, id, { status: 'closed', note: 'Reset it' });
  expect(await at.told(at.tess)).toEqual([]);
  expect((await at.one(id, at.sam))!.entries[0]).toMatchObject({ by: 'Tess Tech', note: 'Reset it' });
  expect((await at.one(id, at.sam))!.entries[1].changes).toEqual({ owner: ['Sam Rep', 'Tess Tech'] });

  // Finance reads no customers, so it is given none.
  const second = await at.open(at.sam);
  await expect(at.update(at.sam, second, { owner: at.finn.id })).rejects.toMatchObject(missing);
  await expect(at.list(at.finn)).rejects.toMatchObject(denied);
  await expect(at.open(at.finn)).rejects.toMatchObject(denied);
  await expect(at.open(at.tess)).rejects.toMatchObject({ code: 'alreadyTaken' });
  const visitor = await operator('Vera Visitor');
  await expect(at.list(visitor)).rejects.toMatchObject(denied);

  // Somebody who leaves takes no case along.
  await at.update(at.sam, second, { owner: at.tess.id });
  await act(at.owner, at.id, { action: 'revoke', member: at.tess.id });
  expect(await at.one(second, at.sam)).toMatchObject({ owner: null, status: 'open' });
  expect((await readWorkspace(at.sam.id, at.id)).cases).toEqual({ count: 1, overdue: 0 });
});

test('PH-AI11 · an open case holds every follow-up to that customer, and the last to close lets them go', async () => {
  const at = await school();
  const before = await at.remind();
  const first = await at.open(at.sam);
  expect(await at.reminder(before)).toEqual({ state: 'scheduled', reason: 'caseOpen' });
  expect(await at.send(before)).toEqual({ state: 'scheduled', reason: 'caseOpen' });
  const preview = previewMessage.parse({
    action: 'preview-message',
    conversation: at.conversation,
    due: 'later-today',
    text: 'A new course starts',
  });
  expect(await previewManual(at.sam.id, at.id, preview)).toMatchObject({ do: 'wait', reason: 'caseOpen' });

  // The same person in another chat is the same customer.
  const elsewhere = crypto.randomUUID();
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,assignee) select workspace_id,$2,contact_id,'Other',$3
     from conversations where id=$1`,
    [at.conversation, elsewhere, at.sam.id],
  );
  const second = await at.open(at.sam, { conversation: elsewhere, category: await at.category('complaint') });
  await at.update(at.sam, first, { status: 'closed', note: 'Solved' });
  expect(await at.send(before)).toEqual({ state: 'scheduled', reason: 'caseOpen' });
  expect((await at.chat(at.sam)).inCase).toBe(true);
  await at.update(at.sam, second, { status: 'closed', note: 'Said sorry' });
  expect(await at.reminder(before)).toEqual({ state: 'scheduled', reason: null });
  expect(await at.send(before)).toMatchObject({ state: 'sent' });
  expect((await at.chat(at.sam)).inCase).toBe(false);

  const after = await at.remind();
  await at.update(at.sam, first, { status: 'open', note: 'It is back' });
  expect(await at.reminder(after)).toEqual({ state: 'scheduled', reason: 'caseOpen' });
});

test('PH-AI11 · a follow-up that a long case held goes on when the case closes', async () => {
  const at = await school();
  const reminder = await at.remind();
  const id = await at.open(at.sam);
  await asOwner(
    "update outreach set due_at=now()-interval '5 days',first_due_at=now()-interval '5 days' where id=$1",
    [reminder],
  );
  await sendOutreach({ workspace_id: at.id, subject: reminder } as never);
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: 'caseOpen' });
  await at.update(at.sam, id, { status: 'closed', note: 'Solved' });
  await sendOutreach({ workspace_id: at.id, subject: reminder } as never);
  expect(await at.reminder(reminder)).toMatchObject({ state: 'sent' });
});

test('PH-AI11 · closing one of two cases of a chat leaves the news of the other', async () => {
  const at = await school();
  const [first] = [
    await at.open(at.sam, { owner: at.tess.id }),
    await at.open(at.sam, { owner: at.tess.id }),
  ];
  await at.update(at.sam, first, { status: 'closed', note: 'Solved' });
  expect(await at.told(at.tess)).not.toEqual([]);
});

test('PH-AI11 · a broadcast waits for a customer with an open case', async () => {
  const at = await school();
  await asOwner(
    `insert into conversation_consent_events (workspace_id,id,conversation_id,purpose,status,source,verified_at,recorded_by)
     values ($1,gen_random_uuid(),$2,'marketing','opt-in','Asked in the shop',now(),$3)`,
    [at.id, at.conversation, at.owner.id],
  );
  const preview = async () =>
    JSON.stringify(
      await broadcasts(
        at.owner.id,
        at.id,
        broadcastAction.parse({
          action: 'preview',
          name: 'News',
          channel: null,
          audience: {
            language: 'any',
            labels: [],
            interests: [],
            fields: [],
            countries: [],
            stages: [],
            bought: 'any',
            product: null,
            wroteWithin: null,
            silentFor: null,
          },
          en: 'A new course starts',
          ar: 'دورة جديدة',
          templates: {},
          due: null,
          perMinute: 5,
        }),
      ),
    );
  expect(await preview()).not.toContain('caseOpen');
  await at.open(at.sam);
  expect(await preview()).toContain('caseOpen');
});

test('PH-D11 · a paid order nobody gave opens one case, and giving it or paying it back closes the case', async () => {
  const at = await school();
  const [item] = (await readWorkspace(at.owner.id, at.id)).products!;
  const paid = async (name: string, orderId: string) => {
    const deal = await at.deal(name, at.sam);
    const { ref } = await at.offer(deal, { product: item.id }, at.sam);
    await at.event({ event: 'payment', ref, orderId, amount: item.amount, currency: item.currency });
    return ref;
  };
  const late = async () => {
    await at.query("update jobs set run_at=now() where kind='order.check'");
    await runJobs({ 'order.check': checkOrder });
  };
  const [given, refunded] = [await paid('Evening class', 'o-1'), await paid('Morning class', 'o-2')];
  const reminder = await at.remind();
  await late();
  await late();
  const cases = await at.list(at.sam, 'mine');
  expect(cases).toHaveLength(2);
  for (const one of cases)
    expect(one).toMatchObject({
      late: true,
      opened_by: null,
      owner: 'Sam Rep',
      category: await at.category('activation'),
      entries: [{ by: null, note: null }],
    });
  expect((await at.order(given)).late).toBe(true);
  expect(await at.reminder(reminder)).toMatchObject({ reason: 'caseOpen' });
  await sell(at.sam, at.id, { action: 'complete-order', ref: given });
  expect((await at.order(given)).late).toBe(false);
  await at.event({
    event: 'refund',
    ref: refunded,
    orderId: 'o-2',
    refundId: 'r-1',
    amount: item.amount,
    currency: item.currency,
  });
  expect(await at.list(at.sam)).toEqual([]);
  expect(await at.list(at.sam, 'closed')).toMatchObject([
    { entries: [{ by: null, changes: { status: ['open', 'closed'] } }, {}] },
    { entries: [{ by: null, changes: { status: ['open', 'closed'] } }, {}] },
  ]);
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: null });

  // The same trouble by hand, from the order itself and from the customer.
  const byHand = await at.open(at.sam, { conversation: undefined, ref: given });
  const known = await at.open(at.sam, { conversation: undefined, contact: at.contact, owner: null });
  const { cases: theirs } = await readContact(at.sam.id, at.id, at.contact);
  expect(theirs.find(({ id }) => id === byHand)).toMatchObject({
    order: { ref: given },
    conversation: at.conversation,
  });
  expect(theirs.find(({ id }) => id === known)).toMatchObject({ order: null, owner: null });
});

test('PH-D11 · a paid order of a customer who was erased opens no case that nobody could close', async () => {
  const at = await school();
  const [item] = (await readWorkspace(at.owner.id, at.id)).products!;
  const { ref } = await at.offer(await at.deal('Evening class', at.sam), { product: item.id }, at.sam);
  await at.event({ event: 'payment', ref, orderId: 'o-1', amount: item.amount, currency: item.currency });
  await forgetCustomer({ workspace_id: at.id, subject: at.contact } as never);
  await at.query("update jobs set run_at=now() where kind='order.check'");
  await runJobs({ 'order.check': checkOrder });
  expect(await at.query('select 1 from customer_cases')).toEqual([]);
});

test('PH-AI11 · the business names its own categories, and one always stays', async () => {
  const at = await school();
  const change = (who: User, data: object) => caseCategories(who.id, at.id, categoryAction.parse(data));
  const { categories, mayEdit } = await caseCategories(at.owner.id, at.id);
  expect(mayEdit).toBe(true);
  expect(categories.map(({ kind }) => kind)).toEqual([
    'payment',
    'sign-in',
    'activation',
    'refund',
    'complaint',
    'other',
  ]);
  const added = (await change(at.owner, { action: 'add', en: 'Lost book', ar: 'كتاب مفقود' })).categories.at(
    -1,
  )!;
  expect(added).toMatchObject({ kind: null, en: 'Lost book', hidden: false });
  await expect(change(at.owner, { action: 'add', en: 'lost BOOK', ar: 'آخر' })).rejects.toMatchObject({
    code: 'categoryNameTaken',
  });
  const [payment] = categories;
  await change(at.owner, { action: 'save', id: payment.id, en: 'Money', ar: 'أموال' });
  const id = await at.open(at.sam, { category: payment.id });
  for (const { id: one } of categories) await change(at.owner, { action: 'hide', id: one });
  await expect(change(at.owner, { action: 'hide', id: added.id })).rejects.toMatchObject({
    code: 'categoryNeeded',
  });
  // What is hidden is not chosen again, and a case that has it keeps it.
  await expect(at.open(at.sam, { category: payment.id })).rejects.toMatchObject({ code: 'categoryHidden' });
  await at.update(at.sam, id, { note: 'Still looking' });
  await at.open(at.sam, { category: added.id });
  for (const who of [at.sam, at.finn])
    await expect(change(who, { action: 'show', id: payment.id })).rejects.toMatchObject(denied);
});

test('PH-AI11 · a list goes on where it stopped, and erasing a customer empties what was written', async () => {
  const at = await school();
  await asOwner(
    `insert into customer_cases (workspace_id,category_id,conversation_id,owner_id,opened_by,due_at)
     select $1,$2,$3,$4,$4,'2039-01-01'::timestamptz+n*interval '1 day' from generate_series(1,60) n`,
    [at.id, await at.category('other'), at.conversation, at.sam.id],
  );
  const first = await readCases(at.sam.id, at.id, caseFilters.parse({}));
  const rest = await readCases(at.sam.id, at.id, caseFilters.parse({ cursor: first.next }));
  expect([first.rows.length, rest.rows.length, rest.next]).toEqual([50, 10, null]);
  expect(new Set([...first.rows, ...rest.rows].map(({ id }) => id)).size).toBe(60);

  const id = await at.open(at.sam);
  await forgetCustomer({ workspace_id: at.id, subject: at.contact } as never);
  expect(await at.query('select note from case_entries')).toEqual([{ note: null }]);
  expect(await at.query("select 1 from customer_cases where status<>'closed'")).toEqual([]);
  await expect(at.update(at.sam, id, { status: 'open', note: 'Again' })).rejects.toMatchObject(missing);
  await expect(at.open(at.sam)).rejects.toMatchObject(missing);
});

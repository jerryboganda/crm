import { expect, test } from '@playwright/test';
import { act, sales, sell, shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { listAttachments, viewAttachment } from '../src/attachments';
import { forgetCustomer } from '../src/care';
import { digestFor } from '../src/digest';
import { tableIn } from '../src/csv';
import { actExports, buildExport, exportAction, openExport } from '../src/exports';
import { runJobs } from '../src/jobs';
import { objectStore } from '../src/object-store';
import { sendOutreach } from '../src/outreach';
import { readContact } from '../src/records';
import { readRepairs } from '../src/repair';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const denied = { status: 403 };
const missing = { status: 404 };
const picture = Buffer.from('89504e470d0a1a0a', 'hex');

/** A bicycle shop where Sam sells, Kit sells too, and Finn checks the money without reading chats. */
async function bicycles() {
  const [owner, sam, kit, finn] = await Promise.all(
    ['Olive Owner', 'Sam Rep', 'Kit Rep', 'Finn Finance'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop', 'retail');
  for (const rep of [sam, kit]) await business.join(rep, 'agent');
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
  const [item] = (await readWorkspace(owner.id, business.id)).products!;
  const offered = async (name = 'City bike') => {
    const deal = await business.deal(name, sam);
    const { ref } = await business.offer(deal, { product: item.id }, sam);
    return { deal, ref };
  };
  const claim = (ref: string, who = sam, extra: object = {}) =>
    sell(who, business.id, { action: 'claim-payment', ref, ...extra }) as Promise<{ id: string }>;
  const found = (claim: string, who: User = finn, reference = 'BANK-1', extra: object = {}) =>
    sell(who, business.id, {
      action: 'settle-claim',
      claim,
      found: { method: 'bank', reference, paidAt: new Date().toISOString(), ...extra },
    });
  const notFound = (claim: string, who: User = finn) =>
    sell(who, business.id, { action: 'settle-claim', claim, reason: 'Nothing arrived today' });
  const remind = async (opportunity: string, ref: string) =>
    (
      await act(sam, business.id, {
        action: 'plan-message',
        conversation: business.conversation,
        opportunity,
        ref,
        due: 'later-today',
        text: 'Your bike is still waiting for you',
        request: crypto.randomUUID(),
      })
    ).id as string;
  const reminder = async (id: string) =>
    (
      await business.query<{ state: string; reason: string | null }>(
        'select state,reason from outreach where id=$1',
        [id],
      )
    )[0];
  const due = async (id: string, age = '1 minute') => {
    await asOwner(
      'update outreach set due_at=now()-$2::interval,first_due_at=now()-$2::interval where id=$1',
      [id, age],
    );
    await sendOutreach({ workspace_id: business.id, subject: id } as never);
  };
  const file = async (type = 'image/png', conversation = business.conversation) => {
    const id = crypto.randomUUID();
    await objectStore().put(`${business.id}/${id}`, picture, type);
    await asOwner(
      `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,ready_at)
       values ($1,$2,$3,$4,'transfer.png',$5,$6,now())`,
      [business.id, id, conversation, sam.id, type, picture.byteLength],
    );
    return id;
  };
  const told = async (who: User) =>
    (await readWorkspace(who.id, business.id)).notices!.filter(({ kind }) => kind === 'claim');
  return {
    ...business,
    sam,
    kit,
    finn,
    item,
    offered,
    claim,
    found,
    notFound,
    remind,
    reminder,
    due,
    file,
    told,
  };
}

test('PH-D9 · one tap pauses reminders, tells whoever checks payments and counts as no sale', async () => {
  const at = await bicycles();
  const { ref, deal } = await at.offered();
  const reminder = await at.remind(deal, ref);
  const { id } = await at.claim(ref);
  expect((await at.claim(ref)).id).toBe(id);
  expect(await at.order(ref)).toMatchObject({ status: 'awaiting', claim: { state: 'open', by: 'Sam Rep' } });
  expect(await at.stage(deal)).toBe('Awaiting payment');
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
  await at.due(reminder);
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });

  // Finance hears of it without the name of a customer they may not open.
  expect(await at.told(at.finn)).toMatchObject([{ kind: 'claim', name: null }]);
  expect(await at.told(at.owner)).toMatchObject([{ kind: 'claim', name: expect.any(String) }]);
  for (const nobody of [at.sam, at.kit]) expect(await at.told(nobody)).toEqual([]);
  const { claims, payments } = await readRepairs(at.finn.id, at.id);
  expect(payments).toEqual([]);
  expect(claims).toMatchObject([
    { id, ref, claimed_by: 'Sam Rep', file: null, open: false, customer: null, name: expect.any(String) },
  ]);
  expect((await digestFor(at.finn.id, at.id)).lines).toMatchObject([{ name: 'payments', count: 1 }]);
});

test('PH-D9 · a payment that is found makes the sale, with its reference, checker and result', async () => {
  const at = await bicycles();
  const { ref, deal } = await at.offered();
  const reminder = await at.remind(deal, ref);
  const { id } = await at.claim(ref);
  for (const rep of [at.sam, at.kit]) await expect(at.found(id, rep)).rejects.toMatchObject(denied);
  await at.found(id);
  await expect(at.found(id)).rejects.toMatchObject({ code: 'changed' });
  expect(await at.order(ref)).toMatchObject({
    status: 'paid',
    reference: 'BANK-1',
    owner: 'Sam Rep',
    claim: { state: 'verified', reference: 'BANK-1', closed_by: 'Finn Finance' },
  });
  expect(await at.stage(deal)).toBe('Paid');
  expect(await at.reminder(reminder)).toEqual({ state: 'stopped', reason: 'paid' });
  expect((await readRepairs(at.finn.id, at.id)).claims).toEqual([]);
  for (const checker of [at.finn, at.owner]) expect(await at.told(checker)).toEqual([]);

  const other = await at.offered('Folding bike');
  const again = await at.claim(other.ref);
  await expect(at.found(again.id, at.finn, 'bank-1')).rejects.toMatchObject({ code: 'referenceUsed' });
  await expect(
    at.found(again.id, at.finn, 'BANK-2', { paidAt: '2040-01-01T00:00:00Z' }),
  ).rejects.toMatchObject({
    code: 'inFuture',
  });
  await expect(at.claim(ref)).rejects.toMatchObject({ code: 'alreadyPaid' });
});

test('PH-D9 · a payment that is not found closes with a reason and lets reminders go on', async () => {
  const at = await bicycles();
  const { ref, deal } = await at.offered();
  const reminder = await at.remind(deal, ref);
  const { id } = await at.claim(ref);
  expect(() => sell(at.finn, at.id, { action: 'settle-claim', claim: id })).toThrow();
  // The check took days, and the reminder was not late through any fault of its own.
  await at.due(reminder, '5 days');
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
  await at.notFound(id);
  expect(await at.order(ref)).toMatchObject({
    status: 'awaiting',
    claim: { state: 'not_found', reason: 'Nothing arrived today', closed_by: 'Finn Finance' },
  });
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: null });
  await sendOutreach({ workspace_id: at.id, subject: reminder } as never);
  expect(await at.reminder(reminder)).toMatchObject({ state: 'sent' });
  // The customer may say it again, with something better to go on.
  expect((await at.claim(ref)).id).not.toBe(id);
});

test('PH-D9 · every purchase reminder to a customer waits while their payment is looked for, with or without a deal', async () => {
  const at = await bicycles();
  const { ref } = await at.offered();
  const other = await at.offered('Folding bike');
  const plan = async (extra: object) =>
    (
      await act(at.sam, at.id, {
        ...{ action: 'plan-message', conversation: at.conversation, due: 'later-today' },
        ...{ text: 'Shall I keep a bike for you?', request: crypto.randomUUID() },
        ...extra,
      })
    ).id as string;
  const [bare, elsewhere] = [await plan({}), await at.remind(other.deal, other.ref)];
  const [message] = await at.query<{ id: string }>(
    "select id from messages where direction='incoming' limit 1",
  );
  const { time_zone: timeZone } = (
    await at.query<{ time_zone: string }>('select time_zone from workspaces')
  )[0];
  const agreed = await plan({
    ...{ action: 'agree-followup', due: '2040-01-02T10:00', timeZone, purpose: 'The city bike' },
    ...{ message: message.id, replaces: null },
  });
  const all = [bare, elsewhere, agreed];

  const claims = [await at.claim(ref), await at.claim(other.ref)];
  for (const id of all) {
    expect(await at.reminder(id)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
    await at.due(id, '5 days');
    expect(await at.reminder(id)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
  }
  // One of two answers is not enough.
  await at.notFound(claims[0].id);
  expect(await at.reminder(bare)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
  await at.notFound(claims[1].id);
  for (const id of all) expect(await at.reminder(id)).toEqual({ state: 'scheduled', reason: null });
  await at.due(bare);
  expect(await at.reminder(bare)).toMatchObject({ state: 'sent' });
});

test('PH-D9 · a payment that is found lets the reminder about another offer go on', async () => {
  const at = await bicycles();
  const [{ ref }, other] = [await at.offered(), await at.offered('Folding bike')];
  const reminder = await at.remind(other.deal, other.ref);
  const { id } = await at.claim(ref);
  await at.due(reminder, '5 days');
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
  await at.found(id);
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: null });
  await sendOutreach({ workspace_id: at.id, subject: reminder } as never);
  expect(await at.reminder(reminder)).toMatchObject({ state: 'sent' });
});

test('PH-D9 · reminders go on at once when the last question about a payment is settled, however that happens', async () => {
  const at = await bicycles();
  const [{ ref }, other] = [await at.offered(), await at.offered('Folding bike')];
  const reminder = await at.remind(other.deal, other.ref);
  const { amount } = await at.order(ref);
  const pays = (sum: number, orderId: string) =>
    at.event({ event: 'payment', ref, orderId, amount: sum, currency: 'GBP' });
  const waits = { state: 'scheduled', reason: 'paymentInReview' };

  // Nothing was found by hand, but the website reported another amount, and somebody still has to look at that.
  const { id: claim } = await at.claim(ref);
  expect(await pays(amount - 100, 'web-1')).toBe('needs_review');
  await at.notFound(claim);
  expect(await at.reminder(reminder)).toEqual(waits);
  const [issue] = (await readRepairs(at.finn.id, at.id)).issues;
  await sell(at.finn, at.id, { action: 'resolve', issue: issue.id, as: 'close', reason: 'Given back' });
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: null });

  // A later event can answer the question as well.
  await at.claim(ref);
  expect(await pays(amount - 100, 'web-2')).toBe('needs_review');
  expect(await at.reminder(reminder)).toEqual(waits);
  expect(await pays(amount, 'web-2')).toBe('applied');
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: null });
});

test('PH-D9 · a payment that staff wrote down holds reminders at once too, until it is refused', async () => {
  const at = await bicycles();
  const { ref } = await at.offered();
  const reminder = (
    await act(at.sam, at.id, {
      ...{ action: 'plan-message', conversation: at.conversation, due: 'later-today' },
      ...{ text: 'Shall I keep a bike for you?', request: crypto.randomUUID() },
    })
  ).id as string;
  const { id: payment } = (await sell(at.sam, at.id, {
    ...{ action: 'record-payment', ref, method: 'cash', reference: 'CASH-9' },
    paidAt: new Date().toISOString(),
  })) as { id: string };
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
  await sell(at.finn, at.id, { action: 'review-payment', payment, approve: false, reason: 'No cash' });
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: null });
});

test('PH-D9 · a screenshot is evidence for the person who checks, and proves nothing by itself', async () => {
  const at = await bicycles();
  const { ref } = await at.offered();
  const [shot, private_, sound] = [await at.file(), await at.file(), await at.file('audio/ogg')];
  const { id } = await at.claim(ref, at.sam, { attachment: shot });
  expect(await at.order(ref)).toMatchObject({ status: 'awaiting', claim: { file: { id: shot } } });
  expect((await readRepairs(at.finn.id, at.id)).claims).toMatchObject([
    { id, file: { id: shot, media_type: 'image/png' } },
  ]);
  expect((await viewAttachment(at.finn.id, at.id, shot, null)).status).toBe(200);
  // Finance sees the picture of the payment and nothing else that was sent in the chat.
  await expect(viewAttachment(at.finn.id, at.id, private_, null)).rejects.toMatchObject(denied);
  await expect(listAttachments(at.finn.id, at.id, at.conversation)).rejects.toMatchObject(denied);

  await expect(at.claim(ref, at.sam, { attachment: sound })).rejects.toMatchObject({
    code: 'unsupportedFile',
  });
  const elsewhere = crypto.randomUUID();
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel) select workspace_id,$2,contact_id,'Other'
     from conversations where id=$1`,
    [at.conversation, elsewhere],
  );
  const foreign = await at.file('image/png', elsewhere);
  await expect(at.claim(ref, at.sam, { attachment: foreign })).rejects.toMatchObject(missing);
  // A better picture takes the place of the first, in the same claim.
  expect((await at.claim(ref, at.sam, { attachment: private_ })).id).toBe(id);
  expect((await at.order(ref)).claim).toMatchObject({ file: { id: private_ } });
});

test('PH-D9 · only somebody with the chat can pass it on, and nobody confirms their own word', async () => {
  const at = await bicycles();
  const { ref } = await at.offered();
  await expect(at.claim(ref, at.kit)).rejects.toMatchObject(missing);
  await expect(at.claim(ref, at.finn)).rejects.toMatchObject(denied);
  await act(at.owner, at.id, { action: 'member', member: at.sam.id, permissions: ['verify_payments'] });
  const { id } = await at.claim(ref);
  await expect(at.found(id, at.sam)).rejects.toMatchObject({ code: 'needsOtherReviewer' });
  await at.notFound(id, at.sam);
  const log = await at.query<{ action: string }>(
    "select action from tenant_audit where action like 'payment.%' and subject=$1 order by occurred_at",
    [ref],
  );
  expect(log.map(({ action }) => action)).toEqual(['payment.claimed', 'payment.not_found']);
});

test('PH-D9 · the website, a recorded payment and a rejected one close what the customer said', async () => {
  const at = await bicycles();
  const online = await at.offered();
  await at.claim(online.ref);
  await at.event({
    event: 'payment',
    ref: online.ref,
    orderId: 'web-1',
    amount: at.item.amount,
    currency: at.item.currency,
  });
  expect(await at.order(online.ref)).toMatchObject({
    reference: 'web-1',
    claim: { state: 'verified', reference: 'web-1', closed_by: null },
  });

  const byHand = await at.offered('Folding bike');
  const shot = await at.file();
  await at.claim(byHand.ref, at.sam, { attachment: shot });
  const record = async (reference: string) =>
    (
      (await sell(at.sam, at.id, {
        action: 'record-payment',
        ref: byHand.ref,
        method: 'cash',
        reference,
        paidAt: new Date().toISOString(),
      })) as { id: string }
    ).id;
  const wrong = await record('CASH-1');
  // One order is one line in the queue, however much is known about it.
  const { claims, payments } = await readRepairs(at.finn.id, at.id);
  expect(claims).toEqual([]);
  expect(payments).toMatchObject([{ id: wrong, file: { id: shot } }]);
  const { deal } = byHand;
  const reminder = await at.remind(deal, byHand.ref);
  await at.due(reminder);
  await sell(at.finn, at.id, { action: 'review-payment', payment: wrong, approve: false, reason: 'No cash' });
  expect(await at.order(byHand.ref)).toMatchObject({ claim: { state: 'not_found', reason: 'No cash' } });
  expect(await at.reminder(reminder)).toEqual({ state: 'scheduled', reason: null });

  await expect(record('CASH-2')).resolves.toBeTruthy();
  await expect(at.claim(byHand.ref)).rejects.toMatchObject({ code: 'paymentRecorded' });
});

test('PH-D9 · erasing the customer removes the screenshot and the words, and keeps the result', async () => {
  const at = await bicycles();
  const [shut, open] = [await at.offered(), await at.offered('Folding bike')];
  await at.notFound((await at.claim(shut.ref)).id);
  await at.claim(open.ref, at.sam, { attachment: await at.file() });
  const paid = await at.offered('Tandem');
  await at.found((await at.claim(paid.ref)).id, at.finn, 'JANE DOE 12');
  await forgetCustomer({ workspace_id: at.id, subject: at.contact } as never);
  expect(
    await at.query('select state,reference,reason,attachment_id from payment_claims order by claimed_at'),
  ).toEqual([
    { state: 'not_found', reference: null, reason: '[erased]', attachment_id: null },
    { state: 'not_found', reference: null, reason: null, attachment_id: null },
    // What was typed for a bank transfer often names the customer.
    { state: 'verified', reference: '[erased]', reason: null, attachment_id: null },
  ]);
  // A new claim could bring back a picture and words that nothing would remove again.
  await expect(at.claim(open.ref, at.owner)).rejects.toMatchObject(missing);
});

/** Another customer of the same business, with a chat of their own. */
async function another(at: Awaited<ReturnType<typeof bicycles>>, name: string) {
  const [contact, chat] = [crypto.randomUUID(), crypto.randomUUID()];
  await asOwner('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [at.id, contact, name]);
  await asOwner(
    "insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,$2,$3,'Demo inbox',$4)",
    [at.id, chat, contact, at.sam.id],
  );
  const offered = async (title: string) => {
    const { id } = await act(at.sam, at.id, { action: 'opportunity', conversation: chat, name: title });
    return (await act(at.sam, at.id, { action: 'quote', opportunity: id, product: at.item.id }))
      .ref as string;
  };
  return { contact, offered };
}

test('PH-D11 · customers who paid by hand are erased, one after the other, and the sums stay', async () => {
  const at = await bicycles();
  const mona = await another(at, 'Mona Example');
  const pay = async (ref: string, reference: string) =>
    at.found((await at.claim(ref)).id, at.finn, reference);
  const [first, second, refused] = [
    await at.offered(),
    await at.offered('Tandem'),
    await at.offered('Trailer'),
  ];
  await pay(first.ref, 'JANE DOE 1');
  await pay(second.ref, 'JANE DOE 2');
  const back = (reference: string, amount: number) =>
    sell(at.finn, at.id, { action: 'record-refund', ref: first.ref, amount, reference, reason: 'A dent' });
  await back('BACK TO JANE 1', 100);
  await back('BACK TO JANE 2', 100);
  const { id } = (await sell(at.sam, at.id, {
    action: 'record-payment',
    ref: refused.ref,
    method: 'cash',
    reference: 'JANE DOE 3',
    paidAt: new Date().toISOString(),
    note: 'Jane came by',
  })) as { id: string };
  await sell(at.finn, at.id, {
    action: 'review-payment',
    payment: id,
    approve: false,
    reason: 'Jane paid nothing',
  });
  const theirs = await mona.offered('Child seat');
  await pay(theirs, 'MONA 1');

  // Nothing was found for one, and a difference with the website was closed in somebody's own words.
  await sell(at.finn, at.id, {
    action: 'settle-claim',
    claim: (await at.claim((await at.offered('Basket')).ref)).id,
    reason: 'Jane sent nothing',
  });
  const [issue] = await at.query<{ id: string }>(
    `insert into sales_issues (workspace_id,kind,subject,code,ref) values ($1,'refund','site-7','refundTooLarge',$2)
     returning id`,
    [at.id, first.ref],
  );
  await sell(at.finn, at.id, { action: 'resolve', issue: issue.id, as: 'close', reason: 'Jane has it' });
  const log = async () =>
    JSON.stringify(await at.query('select action,subject,detail from tenant_audit order by occurred_at'));
  expect((await log()).match(/A dent|Jane [a-z]+/g)).toEqual([
    ...['A dent', 'A dent', 'Jane paid', 'Jane sent', 'Jane has'],
  ]);

  const refunds = 'select ref,amount,refunded_at from refunds order by refunded_at';
  const before = await at.query(refunds);
  for (const subject of [at.contact, mona.contact])
    await forgetCustomer({ workspace_id: at.id, subject } as never);
  expect(await at.query('select name from contacts')).toEqual([
    { name: 'Removed customer' },
    { name: 'Removed customer' },
  ]);
  expect(
    await at.query('select state,reference,note,reason from manual_payments order by recorded_at'),
  ).toEqual([
    { state: 'approved', reference: '[erased]', note: null, reason: null },
    { state: 'approved', reference: '[erased]', note: null, reason: null },
    { state: 'rejected', reference: '[erased]', note: null, reason: null },
    { state: 'approved', reference: '[erased]', note: null, reason: null },
  ]);
  // What went back still counts, and nothing in it names anybody.
  expect(await at.query(refunds)).toEqual(before);
  expect(before).toHaveLength(2);
  const { rows } = await asOwner('select row_to_json(r)::text row from refunds r where workspace_id=$1', [
    at.id,
  ]);
  expect(JSON.stringify(rows)).not.toMatch(/jane/i);
  expect(await at.query('select refunded from orders where ref=$1', [first.ref])).toEqual([
    { refunded: 200 },
  ]);
  // The log still says who did what, and how much went back.
  expect(await log()).not.toMatch(/jane|a dent/i);
  expect(await log()).toContain('"after":{"refunded":200}');
  expect(await at.query('select resolution from sales_issues')).toEqual([{ resolution: '[erased]' }]);
  // A second look at the same person changes nothing, which a repeated job and a restore do.
  await at.query('select forget_customer($1)', [at.contact]);
  expect(await at.query(refunds)).toEqual(before);
});

test('PH-D10 · an order keeps its owner from the payment on, in the card, the list, the report and the file', async () => {
  const at = await bicycles();
  const { ref, deal } = await at.offered();
  // Nobody was named for the deal, so the sale belongs to whoever has the chat when the money is confirmed. Passing on
  // what the customer said earns nobody a sale.
  await asOwner('update opportunities set sales_owner=null where id=$1', [deal]);
  await at.found((await at.claim(ref, at.owner)).id);
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.kit.id,
    note: 'Knows this customer',
  });
  await asOwner('update opportunities set sales_owner=$2 where id=$1', [deal, at.kit.id]);

  const owned = { reference: 'BANK-1', owner: 'Sam Rep' };
  expect(await at.order(ref)).toMatchObject({ ref, ...owned });
  expect((await readContact(at.owner.id, at.id, at.contact)).orders).toMatchObject([{ ref, ...owned }]);
  expect((await sales(at.owner, at.id)).rows).toMatchObject([{ order: { ref, ...owned } }]);
  const report = async (staff: User) =>
    (await overview(at.owner.id, at.id, reportFilters(new URLSearchParams({ staff: staff.id })))).receipts;
  expect(JSON.stringify(await report(at.sam))).not.toBe(JSON.stringify(await report(at.kit)));

  const { id: file } = await actExports(
    at.owner.id,
    at.id,
    exportAction.parse({ action: 'request', kind: 'sales' }),
  );
  await runJobs({ 'export.build': buildExport });
  const lines = tableIn(Buffer.from((await openExport(at.owner.id, at.id, file)).bytes).toString('utf8'))
    .text.trim()
    .split('\r\n')
    .map((line) => line.split(','));
  const cell = (name: string) => lines[1][lines[0].indexOf(name)];
  expect([cell('order'), cell('reference'), cell('credited_to')]).toEqual([ref, 'BANK-1', 'Sam Rep']);
});

test('PH-D10 · a sale that nobody owned at the payment is not credited to whoever gets the chat later', async () => {
  const at = await bicycles();
  const { ref, deal } = await at.offered();
  await asOwner('update opportunities set sales_owner=null where id=$1', [deal]);
  await asOwner('update conversations set assignee=null where id=$1', [at.conversation]);
  await at.found((await at.claim(ref, at.owner)).id);
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.kit.id,
    note: 'Knows this customer',
  });
  expect(await at.order(ref)).toMatchObject({ status: 'paid', owner: null });
  const kit = await overview(at.owner.id, at.id, reportFilters(new URLSearchParams({ staff: at.kit.id })));
  expect(kit.receipts).toEqual([]);
});

test('PH-D10 · a sale is found by its order number or its payment reference', async () => {
  const at = await bicycles();
  const [one] = [await at.offered(), await at.offered('Folding bike')];
  await at.found((await at.claim(one.ref)).id);
  for (const q of ['bank-1', one.ref.slice(0, 12)])
    expect((await sales(at.finn, at.id, { q })).rows.map(({ id }) => id)).toEqual([one.deal]);
});

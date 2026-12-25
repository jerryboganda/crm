import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { act, sales, sell, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { can, membership } from '../src/access';
import { scoped } from '../src/db';
import { digestFor } from '../src/digest';
import { actExports, buildExport, exportAction, openExport, readExports } from '../src/exports';
import { runJobs } from '../src/jobs';
import { readRepairs } from '../src/repair';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const denied = { status: 403 };
const allow = (by: User, workspace: string, member: User, ...permissions: string[]) =>
  act(by, workspace, { action: 'member', member: member.id, permissions });
const memberOf = (user: User, workspace: string) =>
  scoped(user.id, workspace, (tx) => membership(tx, workspace, user.id));

/** One paid-by-hand order that waits for somebody to confirm the money. */
async function recorded(business: Shop, by: User, reference: string) {
  const [item] = (await readWorkspace(business.owner.id, business.id)).products!;
  const quote = await business.offer(await business.deal(reference), { product: item.id });
  const { id } = (await sell(by, business.id, {
    action: 'record-payment',
    ref: quote.ref,
    method: 'bank',
    reference,
    paidAt: new Date().toISOString(),
  })) as { id: string };
  return { ref: quote.ref, review: { action: 'review-payment', payment: id, approve: true } };
}

test('PH-W4 · the upgrade leaves managers and finance with what they could do, and agents with no more', async () => {
  const db = await PGlite.create();
  try {
    const files = readdirSync('migrations')
      .filter((name) => /^\d{3}-.+\.sql$/.test(name))
      .sort();
    const from = files.findIndex((name) => name.startsWith('045-'));
    expect(from).toBeGreaterThan(0);
    for (const name of files.slice(0, from)) await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    const workspace = crypto.randomUUID();
    await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Bicycle shop','en','GBP')", [
      workspace,
    ]);
    for (const [user, role, gone] of [
      ['one', 'owner', null],
      ['two', 'manager', null],
      ['three', 'finance', null],
      ['four', 'agent', null],
      ['five', 'manager', '2026-01-01'],
    ]) {
      await db.query(
        `insert into "user" (id,name,email,"createdAt","updatedAt") values ($1,$1,$1||'@example.test',now(),now())`,
        [user],
      );
      await db.query(
        'insert into memberships (workspace_id,user_id,role,name,revoked_at) values ($1,$2,$3,$2,$4)',
        [workspace, user, role, gone],
      );
    }
    for (const name of files.slice(from)) await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    const { rows } = await db.query('select user_id,role,deputy,permissions from memberships');
    const usual = ['verify_payments', 'export_data'];
    expect(rows).toHaveLength(5);
    expect(rows).toEqual(
      expect.arrayContaining([
        { user_id: 'one', role: 'owner', deputy: false, permissions: [] },
        { user_id: 'two', role: 'manager', deputy: false, permissions: usual },
        { user_id: 'three', role: 'finance', deputy: false, permissions: usual },
        { user_id: 'four', role: 'agent', deputy: false, permissions: [] },
        { user_id: 'five', role: 'manager', deputy: false, permissions: usual },
      ]),
    );
    await expect(
      db.query("update memberships set permissions='{sell_the_shop}' where user_id='two'"),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(db.query("update memberships set deputy=true where user_id='two'")).rejects.toMatchObject({
      code: '23514',
    });
  } finally {
    await db.close();
  }
});

test('PH-W4 · a payment is verified by who may do that, whatever their role', async () => {
  const [owner, lead, books, seller] = await Promise.all(
    ['Verify owner', 'Verify lead', 'Verify books', 'Verify seller'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop');
  await business.join(lead, 'manager');
  await business.join(books, 'finance');
  await business.join(seller, 'agent');

  // The usual rights for each role on the day they join.
  expect((await memberOf(lead, business.id)).permissions).toEqual(['verify_payments', 'export_data']);
  expect((await memberOf(books, business.id)).permissions).toEqual(['verify_payments', 'export_data']);
  expect((await memberOf(seller, business.id)).permissions).toEqual([]);

  const first = await recorded(business, owner, 'BANK-1');
  await expect(readRepairs(seller.id, business.id)).rejects.toMatchObject(denied);
  await expect(sell(seller, business.id, first.review)).rejects.toMatchObject(denied);

  // Taken from the manager and given to the agent. Both go on answering customers as before.
  await allow(owner, business.id, lead, 'export_data');
  await allow(owner, business.id, seller, 'verify_payments');
  const refund = {
    action: 'record-refund',
    ref: first.ref,
    amount: 100,
    reference: 'BACK-1',
    reason: 'Scratched frame',
  };
  await expect(readRepairs(lead.id, business.id)).rejects.toMatchObject(denied);
  await expect(sell(lead, business.id, first.review)).rejects.toMatchObject(denied);
  await expect(sell(lead, business.id, refund)).rejects.toMatchObject(denied);
  await expect(sell(lead, business.id, { action: 'reconcile' })).rejects.toMatchObject(denied);
  await expect(
    sell(lead, business.id, { action: 'resolve', issue: crypto.randomUUID(), as: 'close', reason: 'Seen' }),
  ).rejects.toMatchObject(denied);
  const second = await recorded(business, lead, 'BANK-2');

  // The chat belongs to the owner, so the agent sees the money and the order and not whose they are.
  const { payments } = await readRepairs(seller.id, business.id);
  expect(payments.map(({ reference }) => reference)).toEqual(['BANK-1', 'BANK-2']);
  expect(payments.every(({ open }) => open === false)).toBe(true);
  await expect(business.chat(seller)).rejects.toMatchObject({ status: 404 });
  await sell(seller, business.id, first.review);
  expect(await business.order(first.ref)).toMatchObject({ status: 'paid' });
  await sell(seller, business.id, refund);
  await sell(seller, business.id, second.review);

  // Finance never writes to customers. Without the permission it keeps the figures and nothing else.
  await allow(owner, business.id, books);
  const third = await recorded(business, owner, 'BANK-3');
  await expect(sell(books, business.id, third.review)).rejects.toMatchObject(denied);
  await expect(readRepairs(books.id, business.id)).rejects.toMatchObject(denied);
  await expect(recorded(business, books, 'BANK-4')).rejects.toMatchObject(denied);
  expect((await sales(books, business.id)).money).toMatchObject([{ orders: 2 }]);
});

test('PH-W4 · money recorded by one person waits for another who may verify it, and only them', async () => {
  const [owner, lead] = await Promise.all(['Alone owner', 'Alone lead'].map(person));
  const business = await shop(owner, 'Language school');
  await business.join(lead, 'manager');
  const first = await recorded(business, owner, 'CASH-1');
  await expect(sell(owner, business.id, first.review)).rejects.toMatchObject({ code: 'needsOtherReviewer' });
  await allow(owner, business.id, lead);
  await sell(owner, business.id, first.review);
  expect(await business.order(first.ref)).toMatchObject({ status: 'paid' });

  const second = await recorded(business, owner, 'CASH-2');
  const lines = async (user: User) =>
    (await digestFor(user.id, business.id)).lines.filter(({ name }) => name === 'payments');
  expect(await lines(owner)).toEqual([{ name: 'payments', count: 1 }]);
  expect(await lines(lead)).toEqual([]);
  await allow(owner, business.id, lead, 'verify_payments');
  expect(await lines(lead)).toEqual([{ name: 'payments', count: 1 }]);
  await sell(lead, business.id, second.review);
});

test('PH-W4 · taking data out follows the permission, and what is in the file follows what the person may open', async () => {
  const [owner, lead, books, seller] = await Promise.all(
    ['File owner', 'File lead', 'File books', 'File seller'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop');
  await business.join(lead, 'manager');
  await business.join(books, 'finance');
  await business.join(seller, 'agent');
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await asOwner("insert into contacts (workspace_id,id,name) values ($1,$2,'Rider Example')", [
    business.id,
    contact,
  ]);
  await asOwner(
    "insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,$2,$3,'Demo inbox',$4)",
    [business.id, conversation, contact, seller.id],
  );
  await act(owner, business.id, { action: 'assign', conversation: business.conversation, member: owner.id });
  const ask = async (user: User, kind: string) =>
    (await actExports(user.id, business.id, exportAction.parse({ action: 'request', kind }))).id;
  const build = () => runJobs({ 'export.build': buildExport });
  const text = async (user: User, id: string) =>
    Buffer.from((await openExport(user.id, business.id, id)).bytes).toString('utf8');

  await expect(readExports(seller.id, business.id)).rejects.toMatchObject(denied);
  await allow(owner, business.id, seller, 'export_data');
  expect((await readExports(seller.id, business.id)).kinds).toEqual(['sales', 'customers']);
  expect((await readExports(books.id, business.id)).kinds).toEqual(['sales']);
  expect((await readExports(lead.id, business.id)).kinds).toEqual(['sales', 'customers', 'staff']);
  await expect(ask(seller, 'staff')).rejects.toMatchObject(denied);
  await expect(ask(books, 'customers')).rejects.toMatchObject(denied);
  await expect(
    actExports(seller.id, business.id, exportAction.parse({ action: 'business' })),
  ).rejects.toMatchObject(denied);

  const [mine, theirs] = [await ask(seller, 'customers'), await ask(lead, 'customers')];
  await build();
  expect(await text(seller, mine)).toContain('Rider Example');
  expect(await text(seller, mine)).not.toContain('Sam Example');
  expect(await text(lead, theirs)).toContain('Sam Example');

  // Taken back: the file that is ready stays shut, and the one still being made is never finished.
  const late = await ask(lead, 'customers');
  await allow(owner, business.id, lead, 'verify_payments');
  await build();
  await expect(openExport(lead.id, business.id, theirs)).rejects.toMatchObject(denied);
  await expect(readExports(lead.id, business.id)).rejects.toMatchObject(denied);
  expect((await readExports(owner.id, business.id)).rows.find(({ id }) => id === late)?.state).toBe('failed');
});

test('PH-W4 · a file made while somebody saw the whole business closes when they see less', async () => {
  const [owner, lead, books, boss] = await Promise.all(
    ['Reach owner', 'Reach lead', 'Reach books', 'Reach boss'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop');
  for (const one of [lead, books, boss]) await business.join(one, 'manager');
  const change = (member: User, data: object) =>
    act(owner, business.id, { action: 'member', member: member.id, ...data });
  const ready = async (user: User) => {
    const { id } = await actExports(
      user.id,
      business.id,
      exportAction.parse({ action: 'request', kind: 'sales' }),
    );
    await runJobs({ 'export.build': buildExport });
    await openExport(user.id, business.id, id);
    return id;
  };
  const [teams, money, kept] = [await ready(lead), await ready(books), await ready(boss)];
  await change(lead, { scope: 'teams' });
  // Finance reads sales without the names that this file holds.
  await change(books, { role: 'finance' });
  await change(boss, { role: 'admin' });
  await change(boss, { role: 'manager' });
  for (const [user, id] of [
    [lead, teams],
    [books, money],
  ] as const) {
    await expect(openExport(user.id, business.id, id)).rejects.toMatchObject({ status: 404 });
    expect((await readExports(user.id, business.id)).rows).toMatchObject([{ id, state: 'gone' }]);
    // What they ask for now is theirs to open.
    await ready(user);
  }
  await openExport(boss.id, business.id, kept);

  // A team is part of what somebody sees, so leaving one closes the files that held it.
  const north = (await act(owner, business.id, { action: 'team', name: 'North', members: [lead.id] })).id;
  for (const step of [
    { action: 'team', team: north, name: 'North', members: [] },
    { action: 'member', member: lead.id, teams: [north] },
    { action: 'archive-team', team: north },
  ]) {
    const id = await ready(lead);
    await act(owner, business.id, step);
    const opened = openExport(lead.id, business.id, id);
    if (step.action === 'member') await opened;
    else await expect(opened, step.action).rejects.toMatchObject({ status: 404 });
  }
  await openExport(boss.id, business.id, kept);

  // Somebody who left and came back as an agent does not find what they could see as a manager.
  await act(owner, business.id, { action: 'revoke', member: boss.id });
  await business.join(boss, 'agent');
  await change(boss, { permissions: ['export_data'] });
  await expect(openExport(boss.id, business.id, kept)).rejects.toMatchObject({ status: 404 });
});

test('PH-W4 · one rule answers for every permission, and the owner may always', async () => {
  const [owner, second, lead, seller] = await Promise.all(
    ['Rule owner', 'Rule second', 'Rule lead', 'Rule seller'].map(person),
  );
  const { id, join, query } = await shop(owner, 'Language school');
  await join(second, 'manager');
  await join(lead, 'manager');
  await join(seller, 'agent');
  await act(owner, id, { action: 'member', member: second.id, role: 'admin' });
  const may = async (user: User) => {
    const member = await memberOf(user, id);
    return (['verify_payments', 'change_targets', 'export_data'] as const).filter((one) => can(member, one));
  };
  const every = ['verify_payments', 'change_targets', 'export_data'];
  expect([await may(owner), await may(second)]).toEqual([every, every]);
  expect(await may(lead)).toEqual(['verify_payments', 'export_data']);
  expect(await may(seller)).toEqual([]);
  await allow(second, id, seller, 'change_targets');
  expect(await may(seller)).toEqual(['change_targets']);

  // Nobody widens their own rights, and nobody without the owner's rights changes anybody's.
  for (const who of [lead, seller])
    for (const member of [lead, seller])
      await expect(allow(who, id, member, ...every)).rejects.toMatchObject(denied);
  for (const who of [owner, second])
    await expect(allow(who, id, who, 'export_data')).rejects.toMatchObject(denied);
  expect(
    await query("select actor,subject,detail from tenant_audit where action='staff.permissions'"),
  ).toEqual([
    {
      actor: second.id,
      subject: seller.id,
      detail: { before: { permissions: '' }, after: { permissions: 'change_targets' } },
    },
  ]);
});

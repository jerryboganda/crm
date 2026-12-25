import { expect, test } from '@playwright/test';
import { act, sell, shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { readActivity } from '../src/activity';
import { forgetCustomer } from '../src/care';
import { readOwnerRequests } from '../src/order-owner';
import { readRepairs } from '../src/repair';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { actTargets, readTargets, targetAction } from '../src/targets';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const denied = { status: 403 };
const missing = { status: 404 };
const today = new Date().toISOString().slice(0, 10);

/** A bicycle shop with a paid sale of Sam's. Kit sells too, Mia and Lee manage. */
async function paidBike() {
  const [owner, sam, kit, mia, lee, finn] = await Promise.all(
    ['Olive Owner', 'Sam Rep', 'Kit Rep', 'Mia Manager', 'Lee Manager', 'Finn Finance'].map(person),
  );
  const at = await shop(owner, 'Bicycle shop', 'retail');
  for (const rep of [sam, kit]) await at.join(rep, 'agent');
  for (const lead of [mia, lee]) await at.join(lead, 'manager');
  await at.join(finn, 'finance');
  await asOwner('update workspaces set auto_assign=false where id=$1', [at.id]);
  await act(owner, at.id, { action: 'assign', conversation: at.conversation, member: sam.id, note: 'Yours' });
  const [item] = (await readWorkspace(owner.id, at.id)).products!;
  const offered = async () => {
    const deal = await at.deal('City bike', sam);
    const quote = await at.offer(deal, { product: item.id }, sam);
    return { deal, ref: quote.ref, amount: quote.offer.amount };
  };
  const { deal, ref, amount } = await offered();
  expect(await at.event({ event: 'payment', ref, orderId: `order-${ref}`, amount, currency: 'GBP' })).toBe(
    'applied',
  );
  const ask = (who: User, to: User, order = ref) =>
    sell(who, at.id, {
      action: 'ask-owner',
      ref: order,
      to: to.id,
      reason: 'Kit closed this one',
    }) as Promise<{ id: string }>;
  const decide = (who: User, request: string, approve = true) =>
    sell(who, at.id, {
      action: 'decide-owner',
      request,
      approve,
      ...(!approve && { reason: 'Sam wrote the offer' }),
    });
  const told = async (who: User, kind: string) =>
    (await readWorkspace(who.id, at.id)).notices!.filter((notice) => notice.kind === kind).length;
  const waits = (who: User) => readOwnerRequests(who.id, at.id);
  return { ...at, sam, kit, mia, lee, finn, deal, ref, amount, offered, ask, decide, told, waits };
}

test('PH-R8 · a paid sale keeps its owner until a manager who did not ask approves another', async () => {
  const at = await paidBike();
  const before = await at.order(at.ref);
  expect(before).toMatchObject({ owner: 'Sam Rep', owners: [] });
  // Neither the chat nor the app's own login moves it.
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.kit.id,
    note: 'Yours now',
  });
  expect((await at.order(at.ref)).owner).toBe('Sam Rep');
  await expect(at.query('update orders set owner_id=$2 where ref=$1', [at.ref, at.kit.id])).rejects.toThrow(
    /approval/,
  );

  const { id } = await at.ask(at.mia, at.kit);
  expect((await at.order(at.ref)).owner).toBe('Sam Rep');
  expect(await at.waits(at.mia)).toMatchObject([
    { id, may: false, from: 'Sam Rep', to: 'Kit Rep', asked_by: 'Mia Manager' },
  ]);
  expect(await at.waits(at.lee)).toMatchObject([{ id, may: true, reason: 'Kit closed this one' }]);
  expect([
    await at.told(at.lee, 'owner-asked'),
    await at.told(at.owner, 'owner-asked'),
    await at.told(at.mia, 'owner-asked'),
  ]).toEqual([1, 1, 0]);
  await expect(at.decide(at.mia, id)).rejects.toMatchObject({ code: 'ownerOther' });
  for (const who of [at.sam, at.kit, at.finn])
    await expect(at.decide(who, id), who.name).rejects.toMatchObject(denied);

  await at.decide(at.lee, id);
  await expect(at.decide(at.owner, id)).rejects.toMatchObject({ code: 'alreadyDecided' });
  const after = await at.order(at.ref);
  expect(after.owner).toBe('Kit Rep');
  expect(after.owners).toMatchObject([
    {
      state: 'approved',
      from: 'Sam Rep',
      to: 'Kit Rep',
      by: 'Mia Manager',
      decided_by: 'Lee Manager',
      reason: 'Kit closed this one',
    },
  ]);
  expect([
    await at.told(at.lee, 'owner-asked'),
    await at.told(at.mia, 'owner-decided'),
    await at.told(at.kit, 'owner-decided'),
  ]).toEqual([0, 1, 1]);
  expect(await at.waits(at.lee)).toEqual([]);

  // The log says who asked, who decided and what moved. A person's words about a customer stay out of it.
  const { rows } = await readActivity(at.owner.id, at.id, { topic: 'sales' });
  const moved = rows.find(({ did }) => did === 'ownerChanged')!;
  expect(moved).toMatchObject({
    person: 'Lee Manager',
    change: { from: 'Sam Rep', to: 'Kit Rep', sale: true },
  });
  expect(rows.some(({ did }) => did === 'ownerAsked')).toBe(true);
  expect(
    JSON.stringify(await at.query("select detail from tenant_audit where action like 'order.owner%'")),
  ).not.toContain('closed this one');
});

test('PH-R8 · the figures of both owners follow the approval', async () => {
  const at = await paidBike();
  await actTargets(
    at.owner.id,
    at.id,
    targetAction.parse({ action: 'set-commission', from: today, rate: 1000 }),
  );
  const figures = async () => {
    const { rows, commission } = await readTargets(at.owner.id, at.id, { period: 'month' });
    const report = await overview(
      at.owner.id,
      at.id,
      reportFilters(new URLSearchParams({ from: today, through: today })),
    );
    return Object.fromEntries(
      ['Sam Rep', 'Kit Rep'].map((name) => {
        const credited = report.staff.find(({ staffName }) => staffName === name);
        return [
          name,
          [
            rows.find((row) => row.name === name)!.money.net,
            commission!.lines.find((line) => line.name === name)?.amount ?? 0,
            credited?.orders ?? 0,
            credited?.converted ?? 0,
          ],
        ];
      }),
    );
  };
  const whole = [at.amount, Math.round(at.amount / 10), 1, 1];
  expect(await figures()).toEqual({ 'Sam Rep': whole, 'Kit Rep': [0, 0, 0, 0] });
  const { id } = await at.ask(at.sam, at.kit);
  expect(await figures()).toEqual({ 'Sam Rep': whole, 'Kit Rep': [0, 0, 0, 0] });
  await at.decide(at.mia, id);
  expect(await figures()).toEqual({ 'Sam Rep': [0, 0, 0, 0], 'Kit Rep': whole });
});

test('PH-R8 · a refusal needs a reason, changes nothing and leaves room for another request', async () => {
  const at = await paidBike();
  const { id } = await at.ask(at.sam, at.kit);
  await expect(at.ask(at.mia, at.kit)).rejects.toMatchObject({ code: 'ownerAsked' });
  await expect(
    (async () => sell(at.mia, at.id, { action: 'decide-owner', request: id, approve: false }))(),
  ).rejects.toThrow();
  await at.decide(at.mia, id, false);
  expect(await at.order(at.ref)).toMatchObject({
    owner: 'Sam Rep',
    owners: [{ state: 'refused', decided_by: 'Mia Manager', decision_reason: 'Sam wrote the offer' }],
  });
  expect([await at.told(at.sam, 'owner-decided'), await at.told(at.kit, 'owner-decided')]).toEqual([1, 0]);
  const again = await at.ask(at.sam, at.kit);
  // Whoever gets the sale has left meanwhile.
  await act(at.owner, at.id, { action: 'revoke', member: at.kit.id });
  await expect(at.decide(at.mia, again.id)).rejects.toMatchObject({ code: 'ownerGone' });
  await at.decide(at.mia, again.id, false);
});

test('PH-R8 · of two requests or two decisions at the same moment only one counts', async () => {
  const at = await paidBike();
  const codes = async (both: Promise<unknown>[]) =>
    (await Promise.allSettled(both))
      .map((one) => (one.status === 'fulfilled' ? 'done' : one.reason.code))
      .sort();
  expect(await codes([at.ask(at.sam, at.kit), at.ask(at.mia, at.kit)])).toEqual(['done', 'ownerAsked']);
  const [{ id }] = await at.waits(at.owner);
  expect(await codes([at.decide(at.lee, id), at.decide(at.owner, id, false)])).toEqual([
    'alreadyDecided',
    'done',
  ]);
  const { owner, owners } = await at.order(at.ref);
  expect(owners).toHaveLength(1);
  expect(owner).toBe(owners[0].state === 'approved' ? 'Kit Rep' : 'Sam Rep');
});

test('PH-R8 · only a paid sale, a chat within reach and a colleague who sells can be asked about', async () => {
  const at = await paidBike();
  const { ref: unpaid } = await at.offered();
  await expect(at.ask(at.sam, at.kit, unpaid)).rejects.toMatchObject({ code: 'ownerNotPaid' });
  await expect(at.ask(at.sam, at.sam)).rejects.toMatchObject({ code: 'ownerSame' });
  await expect(at.ask(at.sam, at.finn)).rejects.toMatchObject(missing);
  await expect(at.ask(at.kit, at.kit)).rejects.toMatchObject({ code: 'alreadyTaken' });
  await expect(at.ask(at.finn, at.kit)).rejects.toMatchObject(denied);
  await expect(at.ask(at.sam, at.kit, 'nothing')).rejects.toMatchObject(missing);
  const other = await shop(await person('Other Owner'), 'Language school');
  await expect(
    sell(other.owner, other.id, { action: 'ask-owner', ref: at.ref, to: other.owner.id, reason: 'Mine' }),
  ).rejects.toMatchObject(missing);
  const { id } = await at.ask(at.sam, at.kit);
  await expect(
    sell(other.owner, other.id, { action: 'decide-owner', request: id, approve: true }),
  ).rejects.toMatchObject(missing);
});

test('PH-R8 · a manager who would get the sale leaves it to another, and one alone in charge decides', async () => {
  const at = await paidBike();
  const { id } = await at.ask(at.sam, at.mia);
  expect(await at.waits(at.mia)).toMatchObject([{ may: false }]);
  await expect(at.decide(at.mia, id)).rejects.toMatchObject({ code: 'ownerOther' });
  // Without anyone else who neither asked nor gains, the one who gains decides before the one who asked.
  for (const lead of [at.lee, at.mia]) await act(at.owner, at.id, { action: 'revoke', member: lead.id });
  expect(await at.waits(at.owner)).toMatchObject([{ may: true }]);
  await at.decide(at.owner, id, false);
  const own = await at.ask(at.owner, at.kit);
  expect(await at.waits(at.owner)).toMatchObject([{ may: true }]);
  await at.decide(at.owner, own.id);
  expect((await at.order(at.ref)).owner).toBe('Kit Rep');
  const [entry] = await at.query<{ detail: { after: object } }>(
    "select detail from tenant_audit where action='order.owner_changed'",
  );
  expect(entry.detail.after).toMatchObject({ ownDecision: true });
});

test('PH-R8 · a manager without the right to verify payments decides about owners and sees no payments', async () => {
  const at = await paidBike();
  const { ref } = await at.offered();
  await sell(at.sam, at.id, { action: 'claim-payment', ref });
  await at.ask(at.sam, at.kit);
  await asOwner("update memberships set permissions='{}' where workspace_id=$1 and user_id=$2", [
    at.id,
    at.mia.id,
  ]);
  expect(await at.waits(at.mia)).toMatchObject([{ may: true }]);
  await expect(readRepairs(at.mia.id, at.id)).rejects.toMatchObject(denied);
  // Finance checks money and has no say in who sold it.
  expect(await readRepairs(at.finn.id, at.id)).toMatchObject({ claims: [{ ref }] });
  for (const who of [at.finn, at.sam]) await expect(at.waits(who), who.name).rejects.toMatchObject(denied);
});

test('PH-R8 · removing the customer takes the reasons along and ends a request that waits', async () => {
  const at = await paidBike();
  await at.decide(at.mia, (await at.ask(at.sam, at.kit)).id, false);
  await at.ask(at.sam, at.kit);
  await forgetCustomer({ workspace_id: at.id, subject: at.contact } as never);
  expect(
    await at.query('select reason,state,decision_reason,decided_by from owner_changes order by requested_at'),
  ).toEqual([
    { reason: '[erased]', state: 'refused', decision_reason: '[erased]', decided_by: at.mia.id },
    { reason: '[erased]', state: 'refused', decision_reason: null, decided_by: null },
  ]);
  expect(await at.waits(at.owner)).toEqual([]);
});

import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { can, membership } from '../src/access';
import { basisPoints, minorUnits } from '../src/money';
import { scoped } from '../src/db';
import { actRates, rateAction } from '../src/reports/spend';
import { mostTarget, periodOf } from '../src/target-periods';
import { actTargets, readTargets, readTargetSettings, targetAction, targetFilters } from '../src/targets';

takesTurns(test);

const denied = { status: 403 };
const missing = { status: 404 };
// A month that is over at any hour in which this runs, and one day in the middle of it.
const today = new Date().toISOString().slice(0, 10);
const past = periodOf('month', today, -1);
const middle = `${past.from.slice(0, 8)}15`;

const set = (who: User, workspace: string, data: object) =>
  actTargets(who.id, workspace, targetAction.parse(data));
const read = (who: User, workspace: string, query: Record<string, string> = {}) =>
  readTargets(who.id, workspace, targetFilters.parse(query));

/** A shop with a rep in each of two teams, a manager of the first, a manager of everything and somebody for the books. */
async function crew() {
  const [owner, sam, kit, lead, chief, finn] = await Promise.all(
    ['Olive Owner', 'Sam Rep', 'Kit Rep', 'Lee Lead', 'Cam Chief', 'Finn Finance'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop', 'retail');
  for (const rep of [sam, kit]) await business.join(rep, 'agent');
  for (const one of [lead, chief]) await business.join(one, 'manager');
  await business.join(finn, 'finance');
  const [north, south] = [crypto.randomUUID(), crypto.randomUUID()];
  for (const [id, name, people] of [
    [north, 'North', [sam, lead]],
    [south, 'South', [kit]],
  ] as const) {
    await asOwner('insert into teams (workspace_id,id,name) values ($1,$2,$3)', [business.id, id, name]);
    for (const one of people)
      await asOwner('insert into team_members (workspace_id,team_id,user_id) values ($1,$2,$3)', [
        business.id,
        id,
        one.id,
      ]);
  }
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    business.id,
    lead.id,
  ]);
  return { ...business, sam, kit, lead, chief, finn, north, south };
}
type Crew = Awaited<ReturnType<typeof crew>>;

/** A paid order of one person, in one team's chat, on the day and in the currency the test needs. */
async function sold(
  at: Shop,
  {
    by,
    team = null,
    amount,
    refund = 0,
    currency = 'GBP',
    day = middle,
  }: {
    by: User | null;
    team?: string | null;
    amount: number;
    refund?: number;
    currency?: string;
    day?: string;
  },
) {
  const [contact, chat, deal, quote] = Array.from({ length: 4 }, () => crypto.randomUUID());
  const ref = crypto.randomUUID().replaceAll('-', '');
  const add = (table: string, values: Record<string, unknown>) =>
    asOwner(
      `insert into ${table} (workspace_id,${Object.keys(values)}) values ($1,${Object.keys(values).map((_, i) => `$${i + 2}`)})`,
      [at.id, ...Object.values(values)],
    );
  await add('contacts', { id: contact, name: 'Customer' });
  await add('conversations', { id: chat, contact_id: contact, channel: 'Demo inbox', team_id: team });
  await add('opportunities', {
    id: deal,
    conversation_id: chat,
    name: 'Bike',
    stage: 'Paid',
    sales_owner: by?.id ?? null,
  });
  await add('quotes', {
    id: quote,
    opportunity_id: deal,
    name: 'Bike',
    amount,
    currency,
    expires_at: `${day}T23:00:00Z`,
  });
  await add('orders', {
    ref,
    quote_id: quote,
    status: 'paid',
    settled_at: `${day}T12:00:00Z`,
    owner_id: by?.id ?? null,
    refunded: refund,
  });
  return { ref, deal, chat };
}
const rowOf = (results: Awaited<ReturnType<typeof read>>, name: string | null, kind = 'person') =>
  results.rows.find((row) => row.kind === kind && row.name === name)!;
/** Nobody can set a target for a finished period, so a test moves one there. */
const backdate = (at: Crew) =>
  asOwner(
    `update sales_targets set starts_on=case period when 'month' then $2::date when 'week' then date_trunc('week',$2::date)::date
       else $3::date end where workspace_id=$1`,
    [at.id, past.from, middle],
  );

test('PH-R6 · periods are whole days, weeks from Monday and calendar months', () => {
  expect(periodOf('day', '2026-03-01', -1)).toEqual({ from: '2026-02-28', through: '2026-02-28' });
  expect(periodOf('week', '2026-03-01')).toEqual({ from: '2026-02-23', through: '2026-03-01' });
  expect(periodOf('week', '2026-03-02', 1)).toEqual({ from: '2026-03-09', through: '2026-03-15' });
  expect(periodOf('month', '2026-01-31', 1)).toEqual({ from: '2026-02-01', through: '2026-02-28' });
  expect(periodOf('month', '2026-01-31', -1)).toEqual({ from: '2025-12-01', through: '2025-12-31' });
});

test('PH-R6 · a period without a target says so, and never reads as zero', async () => {
  const at = await crew();
  await sold(at, { by: at.sam, amount: 5000 });
  const sam = rowOf(await read(at.owner, at.id, { day: middle }), 'Sam Rep');
  expect(sam).toMatchObject({
    target: null,
    deals: 1,
    money: { currency: 'GBP', gross: 5000, refunds: 0, net: 5000 },
    remaining: { deals: null, value: null },
    reached: { deals: null, value: null },
  });
  const quiet = await read(at.owner, at.id, { day: '2020-02-10' });
  expect(quiet.rows.every(({ target, reached }) => !target && reached.value === null)).toBe(true);
});

test('PH-R6 · receipts, refunds, what is left and the share reached are right to one decimal', async () => {
  const at = await crew();
  for (let count = 0; count < 5; count += 1) await sold(at, { by: at.sam, team: at.north, amount: 1000 });
  // Paid back in part it is still a deal. Paid back in full it is none.
  await sold(at, { by: at.kit, team: at.south, amount: 4000, refund: 1000 });
  await sold(at, { by: at.kit, team: at.south, amount: 2000, refund: 2000 });
  await set(at.owner, at.id, {
    action: 'set-target',
    person: at.sam.id,
    period: 'month',
    day: today,
    deals: 6,
    value: null,
  });
  await set(at.owner, at.id, {
    action: 'set-target',
    person: at.kit.id,
    period: 'month',
    day: today,
    deals: null,
    value: 3001,
  });
  await set(at.owner, at.id, {
    action: 'set-target',
    team: at.south,
    period: 'month',
    day: today,
    deals: 1,
    value: 2000,
  });
  await set(at.owner, at.id, { action: 'set-target', period: 'month', day: today, deals: 7, value: 10_000 });
  await backdate(at);
  const results = await read(at.owner, at.id, { day: middle });
  expect(results).toMatchObject({
    from: past.from,
    through: past.through,
    home: 'GBP',
    wide: true,
    mayChange: true,
  });
  // 5 of 6 is 83.3%, and 3000 of 3001 is not yet all of it.
  expect(rowOf(results, 'Sam Rep')).toMatchObject({
    remaining: { deals: 1, value: null },
    reached: { deals: 833, value: null },
  });
  expect(rowOf(results, 'Kit Rep')).toMatchObject({
    deals: 1,
    money: { gross: 6000, refunds: 3000, net: 3000 },
    remaining: { deals: null, value: 1 },
    reached: { deals: null, value: 999 },
  });
  // What is over the target leaves nothing, not less than nothing.
  expect(rowOf(results, 'South', 'team')).toMatchObject({
    remaining: { deals: 0, value: 0 },
    reached: { deals: 1000, value: 1500 },
  });
  expect(rowOf(results, null, 'everyone')).toMatchObject({
    deals: 6,
    money: { gross: 11_000, refunds: 3000, net: 8000 },
    remaining: { deals: 1, value: 2000 },
    reached: { deals: 857, value: 800 },
  });
});

test('PH-R6 · day and week targets count only their own days, in the time zone of the business', async () => {
  const at = await crew();
  await asOwner("update workspaces set time_zone='Asia/Dubai' where id=$1", [at.id]);
  await sold(at, { by: at.sam, amount: 1000 });
  const late = await sold(at, { by: at.sam, amount: 700 });
  // Nine in the evening in UTC is already the next day there.
  await asOwner('update orders set settled_at=$2 where ref=$1', [late.ref, `${middle}T21:00:00Z`]);
  const next = periodOf('day', middle, 1).from;
  for (const [period, day, net] of [
    ['day', middle, 1000],
    ['day', next, 700],
    ['month', middle, 1700],
  ] as const)
    expect(rowOf(await read(at.owner, at.id, { period, day }), 'Sam Rep').money.net, `${period} ${day}`).toBe(
      net,
    );
  const week = periodOf('week', middle);
  expect(rowOf(await read(at.owner, at.id, { period: 'week', day: middle }), 'Sam Rep').money.net).toBe(
    next <= week.through ? 1700 : 1000,
  );
});

test('PH-R6 · another currency stands apart until a rate is on record for the day of payment', async () => {
  const at = await crew();
  await sold(at, { by: at.sam, amount: 1000 });
  await sold(at, { by: at.sam, amount: 2000, refund: 500, currency: 'EUR' });
  await set(at.owner, at.id, {
    action: 'set-target',
    person: at.sam.id,
    period: 'month',
    day: today,
    deals: 4,
    value: 4000,
  });
  await backdate(at);
  expect(rowOf(await read(at.owner, at.id, { day: middle }), 'Sam Rep')).toMatchObject({
    deals: 2,
    money: { currency: 'GBP', net: 1000 },
    apart: [{ currency: 'EUR', gross: 2000, refunds: 500 }],
    reached: { deals: 500, value: 250 },
  });
  await actRates(
    at.owner.id,
    at.id,
    rateAction.parse({ action: 'set', currency: 'EUR', day: past.from, rate: '0.8' }),
  );
  expect(rowOf(await read(at.owner, at.id, { day: middle }), 'Sam Rep')).toMatchObject({
    money: { currency: 'GBP', gross: 2600, refunds: 400, net: 2200 },
    apart: [],
    reached: { value: 550 },
  });
  // The business changes its currency. The target keeps the one it was set in, and is measured in it.
  await asOwner("update workspaces set currency='USD' where id=$1", [at.id]);
  expect(rowOf(await read(at.owner, at.id, { day: middle }), 'Sam Rep')).toMatchObject({
    target: { value: 4000, currency: 'GBP' },
    money: { currency: 'GBP', net: 2200 },
  });
});

test('PH-R6 · a target stands until another one, and finished periods keep theirs', async () => {
  const at = await crew();
  const target = { action: 'set-target', person: at.sam.id, period: 'month', day: today, value: null };
  await set(at.owner, at.id, { ...target, deals: 5 });
  await backdate(at);
  await set(at.owner, at.id, { ...target, deals: 9 });
  await set(at.owner, at.id, { ...target, deals: 8 });
  const next = periodOf('month', today, 1).from;
  await set(at.owner, at.id, { ...target, deals: null, day: next });
  const goal = async (day: string) =>
    rowOf(await read(at.owner, at.id, { day }), 'Sam Rep').target?.deals ?? null;
  expect([await goal(middle), await goal(today), await goal(next)]).toEqual([5, 8, null]);
  await expect(set(at.owner, at.id, { ...target, deals: 1, day: middle })).rejects.toMatchObject({
    code: 'targetPast',
  });
  const settings = await readTargetSettings(at.owner.id, at.id);
  expect(settings.targets.map(({ deals, starts_on, by }) => ({ deals, starts_on, by }))).toEqual([
    { deals: 8, starts_on: periodOf('month', today).from, by: 'Olive Owner' },
    { deals: null, starts_on: next, by: 'Olive Owner' },
  ]);
  const log = await at.query<{ action: string; detail: object }>(
    "select action,detail from tenant_audit where action like 'target.%' order by occurred_at",
  );
  expect(log.map(({ action }) => action)).toEqual([
    'target.set',
    'target.set',
    'target.set',
    'target.removed',
  ]);
  expect(log[1].detail).toMatchObject({ before: { deals: 5 }, after: { period: 'month', deals: 9 } });
});

test('PH-R6 · a target can be worth more than one order, in a currency with small units too', async () => {
  const at = await crew();
  await asOwner("update workspaces set currency='IDR' where id=$1", [at.id]);
  // 2.5 billion rupiah is an ordinary month for a shop, and one order holds 10 million at most.
  const value = minorUnits('2500000000', 2, mostTarget)!;
  expect(value).toBe(250_000_000_000);
  await sold(at, { by: at.sam, amount: 1_000_000_000, currency: 'IDR' });
  await set(at.owner, at.id, { action: 'set-target', period: 'month', day: today, deals: null, value });
  await backdate(at);
  expect(rowOf(await read(at.owner, at.id, { day: middle }), null, 'everyone')).toMatchObject({
    target: { value, currency: 'IDR' },
    remaining: { value: 249_000_000_000 },
    reached: { value: 4 },
  });
  // The price of one thing keeps its own limit.
  expect(minorUnits('2500000000', 2)).toBeUndefined();
});

test('PH-R6 and PH-W4 · only somebody with that right sets targets, and only where they look after people', async () => {
  const at = await crew();
  const target = { action: 'set-target', period: 'day', day: today, deals: 2, value: null };
  for (const who of [at.sam, at.lead, at.chief, at.finn])
    await expect(set(who, at.id, { ...target, person: at.sam.id }), who.name).rejects.toMatchObject(denied);
  await expect(readTargetSettings(at.sam.id, at.id)).rejects.toMatchObject(denied);
  const allow = (user: User) =>
    asOwner(
      "update memberships set permissions=array_append(permissions,'change_targets') where workspace_id=$1 and user_id=$2",
      [at.id, user.id],
    );
  await allow(at.lead);
  await set(at.lead, at.id, { ...target, person: at.sam.id });
  await set(at.lead, at.id, { ...target, team: at.north });
  await expect(set(at.lead, at.id, { ...target, person: at.kit.id })).rejects.toMatchObject(missing);
  await expect(set(at.lead, at.id, { ...target, team: at.south })).rejects.toMatchObject(missing);
  await expect(set(at.lead, at.id, target)).rejects.toMatchObject(denied);
  await expect(set(at.owner, at.id, { ...target, person: at.finn.id })).rejects.toMatchObject(missing);
  expect(await readTargetSettings(at.lead.id, at.id)).toMatchObject({
    wholeBusiness: false,
    commission: null,
  });
  // The right is separate from answering customers, and it opens the results that a target is measured by.
  expect((await read(at.sam, at.id)).rows.map(({ name }) => name)).toEqual(['Sam Rep']);
  await allow(at.sam);
  expect((await read(at.sam, at.id)).wide).toBe(true);
  const member = await scoped(at.sam.id, at.id, (tx) => membership(tx, at.id, at.sam.id));
  expect([can(member, 'change_targets'), can(member, 'verify_payments')]).toEqual([true, false]);
  await set(at.sam, at.id, { ...target, person: at.kit.id });
});

test('PH-R6 · a rep sees their own figures, a team’s manager their team, and the rest everything', async () => {
  const at = await crew();
  await sold(at, { by: at.sam, team: at.south, amount: 1000 });
  await sold(at, { by: at.kit, team: at.south, amount: 1000 });
  await sold(at, { by: null, amount: 300 });
  const seen = async (who: User) =>
    (await read(who, at.id, { day: middle })).rows.map(({ kind, name }) => name ?? kind);
  // Also a sale in a chat that a colleague has now.
  const own = await read(at.sam, at.id, { day: middle });
  expect(own).toMatchObject({ wide: false, mayChange: false, rows: [{ name: 'Sam Rep', deals: 1 }] });
  expect(own.rows).toHaveLength(1);
  expect(await seen(at.lead)).toEqual(['Lee Lead', 'Sam Rep', 'North']);
  const all = [
    'Cam Chief',
    'Kit Rep',
    'Lee Lead',
    'Olive Owner',
    'Sam Rep',
    'North',
    'South',
    'nobody',
    'everyone',
  ];
  for (const who of [at.owner, at.chief, at.finn]) expect(await seen(who), who.name).toEqual(all);
  const stranger = await person('Someone Else');
  await expect(read(stranger, at.id)).rejects.toMatchObject(denied);
  // Somebody who leaves keeps the sales they made.
  await act(at.owner, at.id, { action: 'revoke', member: at.kit.id });
  expect(rowOf(await read(at.owner, at.id, { day: middle }), 'Kit Rep')).toMatchObject({
    left: true,
    deals: 1,
  });
  expect((await seen(at.owner)).includes('Kit Rep')).toBe(true);
  expect((await read(at.owner, at.id)).rows.some(({ name }) => name === 'Kit Rep')).toBe(false);
});

const lines = async (at: Crew, who = at.owner, day = middle) =>
  (await read(who, at.id, { day })).commission?.lines.map(({ name, currency, net, amount, now }) => ({
    name,
    currency,
    net,
    amount,
    ...(now !== null && { now }),
  }));

test('PH-R9 · commission is off until the owner adds a rule, and only the owner may', async () => {
  const at = await crew();
  await sold(at, { by: at.sam, amount: 1000 });
  expect((await read(at.owner, at.id, { day: middle })).commission).toBeNull();
  const rule = { action: 'set-commission', from: past.from, rate: 500 };
  for (const who of [at.sam, at.lead, at.chief, at.finn])
    await expect(set(who, at.id, rule), who.name).rejects.toMatchObject(denied);
  await expect(set(at.owner, at.id, { action: 'close-commission', month: middle })).rejects.toMatchObject(
    missing,
  );
  await set(at.owner, at.id, rule);
  expect(await lines(at)).toEqual([{ name: 'Sam Rep', currency: 'GBP', net: 1000, amount: 50 }]);
  // It belongs to a month, and no month before the rule has any.
  expect((await read(at.owner, at.id, { day: middle, period: 'week' })).commission).toBeNull();
  expect((await read(at.owner, at.id, { day: periodOf('month', today, -2).from })).commission).toBeNull();
});

test('PH-R9 · each sale earns by the nearest rule, after refunds, in whole units and its own currency', async () => {
  const at = await crew();
  const rule = { action: 'set-commission', from: past.from };
  await set(at.owner, at.id, { ...rule, rate: 250 });
  await set(at.owner, at.id, { ...rule, team: at.south, rate: 1000 });
  await set(at.owner, at.id, { ...rule, person: at.kit.id, rate: 2000, from: middle });
  // 2.5% of 10.19 is 0.25475 and of 10.20 is 0.255: each sale is rounded on its own, and half a penny up.
  await sold(at, { by: at.sam, amount: 1019 });
  await sold(at, { by: at.sam, amount: 1520, refund: 500 });
  await sold(at, { by: at.sam, amount: 1001, currency: 'EUR' });
  await sold(at, { by: at.kit, team: at.south, amount: 1000, day: past.from });
  await sold(at, { by: at.kit, team: at.south, amount: 1000 });
  await sold(at, { by: null, team: at.south, amount: 9000 });
  expect(await lines(at)).toEqual([
    { name: 'Kit Rep', currency: 'GBP', net: 2000, amount: 100 + 200 },
    { name: 'Sam Rep', currency: 'EUR', net: 1001, amount: 25 },
    { name: 'Sam Rep', currency: 'GBP', net: 2039, amount: 25 + 26 },
  ]);
  // A person's rule that ends leaves the team's.
  await set(at.owner, at.id, { ...rule, person: at.kit.id, rate: null, from: middle });
  expect((await lines(at))![0]).toMatchObject({ amount: 200 });
  // Nought is a rule of its own.
  await set(at.owner, at.id, { ...rule, person: at.kit.id, rate: 0 });
  await set(at.owner, at.id, { ...rule, person: at.kit.id, rate: 0, from: middle });
  expect((await lines(at))![0]).toMatchObject({ amount: 0 });
});

test('PH-R9 · pay is seen by the person and by those who run the work or the books', async () => {
  const at = await crew();
  await set(at.owner, at.id, { action: 'set-commission', from: past.from, rate: 1000 });
  for (const by of [at.sam, at.kit]) await sold(at, { by, amount: 1000 });
  await asOwner(
    "update memberships set permissions='{change_targets}' where workspace_id=$1 and user_id=$2",
    [at.id, at.sam.id],
  );
  const names = async (who: User) => (await lines(at, who))!.map(({ name }) => name);
  for (const who of [at.owner, at.chief, at.finn])
    expect(await names(who), who.name).toEqual(['Kit Rep', 'Sam Rep']);
  expect(await names(at.lead)).toEqual(['Sam Rep']);
  // The right to set targets shows results and nobody else's pay.
  expect(await names(at.sam)).toEqual(['Sam Rep']);
  expect(await names(at.kit)).toEqual(['Kit Rep']);
});

test('PH-R9 · it is an estimate until the owner closes a finished month, and then it stands', async () => {
  const at = await crew();
  await set(at.owner, at.id, { action: 'set-commission', from: past.from, rate: 1000 });
  const { ref } = await sold(at, { by: at.sam, amount: 1000 });
  const close = { action: 'close-commission', month: middle };
  expect((await read(at.owner, at.id, { day: middle })).commission).toMatchObject({
    closed: null,
    mayClose: true,
  });
  expect((await read(at.finn, at.id, { day: middle })).commission).toMatchObject({ mayClose: false });
  await expect(set(at.chief, at.id, close)).rejects.toMatchObject(denied);
  await expect(set(at.owner, at.id, { ...close, month: today })).rejects.toMatchObject({
    code: 'commissionOpen',
  });
  await set(at.owner, at.id, close);
  await expect(set(at.owner, at.id, close)).rejects.toMatchObject({ code: 'commissionClosed' });
  const line = { name: 'Sam Rep', currency: 'GBP', net: 1000, amount: 100 };
  expect(await lines(at)).toEqual([{ ...line, now: 100 }]);
  expect((await read(at.sam, at.id, { day: middle })).commission).toMatchObject({
    closed: { by: 'Olive Owner' },
    mayClose: false,
  });
  // A refund afterwards shows up beside the closed figure, and a rule cannot reach back into that month.
  await asOwner('update orders set refunded=400 where ref=$1', [ref]);
  expect(await lines(at)).toEqual([{ ...line, now: 60 }]);
  await sold(at, { by: at.kit, amount: 500 });
  expect(await lines(at)).toEqual([
    { name: 'Kit Rep', currency: 'GBP', net: 0, amount: 0, now: 50 },
    { ...line, now: 60 },
  ]);
  await expect(
    set(at.owner, at.id, { action: 'set-commission', from: past.through, rate: 1 }),
  ).rejects.toMatchObject({ code: 'commissionClosed' });
  await set(at.owner, at.id, { action: 'set-commission', from: periodOf('month', today).from, rate: 700 });
  expect((await readTargetSettings(at.owner.id, at.id)).commission).toMatchObject({
    closedThrough: past.through,
    rules: [{ kind: 'everyone', rate_bps: 700 }],
  });
  // Nobody can rewrite what was closed, not even through the app's own login.
  await expect(at.query('update commission_lines set amount=0')).rejects.toThrow(/permission denied/);
});

test('PH-R9 · a percentage is read as people write it', () => {
  expect(['7.5', '٧٫٥', '0', '100', '12.25%', ' 3 '].map(basisPoints)).toEqual([
    750, 750, 0, 10_000, 1225, 300,
  ]);
  expect(['', '100.01', '1.234', '-1', 'ten'].map(basisPoints)).toEqual(Array(5).fill(undefined));
});

test('PH-R9 · the settings show an earlier rule with its last day for as long as a month it counts in is open', async () => {
  const at = await crew();
  const rules = async () =>
    (await readTargetSettings(at.owner.id, at.id)).commission!.rules.map(
      ({ starts_on, rate_bps, through }) => ({
        from: starts_on,
        rate: rate_bps,
        through,
      }),
    );
  const rule = (from: string, rate: number | null) =>
    set(at.owner, at.id, { action: 'set-commission', from, rate });
  const month = periodOf('month', today).from;
  const before = periodOf('month', today, -3).from;
  const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
  await rule(before, 200);
  await rule(past.from, 500);
  await rule(middle, 900);
  // The oldest ended before the last two months. The next one still counts for the first half of last month.
  const still = { from: past.from, rate: 500, through: dayBefore(middle) };
  expect(await rules()).toEqual([still, { from: middle, rate: 900, through: null }]);
  await rule(month, null);
  expect(await rules()).toEqual([still, { from: middle, rate: 900, through: past.through }]);
  // Nothing in a closed month can change, so it has no place in the settings.
  await set(at.owner, at.id, { action: 'close-commission', month: past.from });
  expect(await rules()).toEqual([]);
});

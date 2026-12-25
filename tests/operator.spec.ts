import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { act } from './commerce';
import { liveShops } from './live-shop';
import { asOwner, operator, person, takesTurns, type User } from './people';
import { actBilling, billingAction, type BillingView, readBilling } from '../src/billing';
import { channelAction, channelSettings } from '../src/channel-settings';
import { readClient } from '../src/client-api';
import { scoped } from '../src/db';
import { developerAction, developers } from '../src/developers';
import { runJobs } from '../src/jobs';
import { readLink } from '../src/links';
import { watchHealth } from '../src/care';
import { actConsole } from '../src/operators';
import { actBusinesses, businessAction, readBusinesses } from '../src/platform/businesses';
import { actPlans, planAction, readPlans } from '../src/platform/plans';
import { measureUse } from '../src/platform/watch';
import { readContact } from '../src/records';
import { broadcastAction, broadcasts, type Broadcasts } from '../src/broadcasts';
import { supportAccess } from '../src/support';
import { handlers } from '../src/worker';
import { actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);

let boss: User;
test.beforeAll(async () => {
  boss = await operator('Service operator');
  process.env.CRM_LOCAL_AUTH_MAIL_DIR ||= await mkdtemp(join(tmpdir(), 'crm-operator-'));
});

const run = (data: object, by = boss) => actBusinesses(by.id, businessAction.parse(data));
const plans = (data: object, by = boss) => actPlans(by, planAction.parse(data)) as Promise<{ id: string }>;
const seen = async (id: string) => (await readBusinesses(boss.id)).businesses.find((one) => one.id === id)!;
const account = async (id: string) =>
  (await readPlans(boss.id)).clients.find((one) => one.workspace_id === id)!;
const bill = (owner: User, id: string, data: object) =>
  actBilling(owner, id, billingAction.parse(data)) as Promise<BillingView>;
const query = live.query;
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const work = async (id: string) => {
  for (let turn = 0; turn < 10; turn++) {
    await query(id, 'update jobs set run_at=now() where failed_at is null');
    if (!(await runJobs(handlers, 64))) break;
  }
};
const mailTo = async (email: string) => {
  const folder = process.env.CRM_LOCAL_AUTH_MAIL_DIR!;
  const all = await Promise.all(
    (await readdir(folder)).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))),
  );
  return all.filter((mail) => mail.to === email).map((mail) => mail.purpose as string);
};
const audited = async (id: string, like: string) =>
  (
    await query<{ action: string }>(
      id,
      'select action from tenant_audit where action like $1 order by occurred_at',
      [like],
    )
  ).map(({ action }) => action);
const prepared = (extra: object = {}) => ({
  action: 'create',
  request: crypto.randomUUID(),
  name: 'North Bicycles',
  admin: 'someone@example.test',
  locale: 'en',
  currency: 'GBP',
  timeZone: 'UTC',
  seats: null,
  channels: null,
  numbers: null,
  agreement: null,
  ...extra,
});
const handPlan = (fields: object = {}) =>
  plans({
    action: 'save-hand-plan',
    plan: null,
    name: 'Team by agreement',
    currency: 'GBP',
    seat: 1500,
    every: 'month',
    channels: 2,
    messages: 1000,
    aiCalls: null,
    storageMb: null,
    ...fields,
  });
const enter = async (admin: User, link: { id: string; url?: string }) => {
  const token = link.url!.split('.').at(-1)!;
  await act(admin, link.id, { action: 'join', token });
  return link.id;
};
/** Moves an agreed period, as if days had gone by. */
const shift = async (id: string, days: number) => {
  await asOwner(
    `update subscriptions set period_start=period_start-make_interval(days=>$2),period_end=period_end-make_interval(days=>$2)
     where workspace_id=$1`,
    [id, days],
  );
};
const measure = (id: string) =>
  measureUse({ workspace_id: id, id: '', kind: 'billing.measure', subject: id, attempts: 1 });

test('PH-W1 · the operator prepares a business with limits and its admin comes in by one link', async () => {
  const admin = await person('First admin');
  const wanted = prepared({ admin: admin.email.toUpperCase(), seats: 2, channels: 1, numbers: 0 });
  const made = await run(wanted);
  // A lost answer is asked for again and gives the same business, with a link that works.
  const again = await run(wanted);
  expect(again.id).toBe(made.id);
  expect(await seen(made.id)).toMatchObject({
    name: 'North Bicycles',
    seats_used: 0,
    seats: 2,
    channels: 1,
    numbers: 0,
    admin_email: admin.email,
  });
  const token = again.url!.split('.').at(-1)!;
  expect(await readLink(token)).toMatchObject({
    email: admin.email,
    business: 'North Bicycles',
    role: 'owner',
  });
  await expect(readLink(made.url!.split('.').at(-1)!)).rejects.toMatchObject({ code: 'linkClosed' });

  // The link is for that address only, and the operator stays outside.
  const stranger = await person('Someone else');
  await expect(act(stranger, made.id, { action: 'join', token })).rejects.toMatchObject({
    code: 'invitationClosed',
  });
  await expect(readWorkspace(boss.id, made.id)).rejects.toMatchObject({ status: 403 });
  await enter(admin, again);
  expect((await readWorkspace(admin.id, made.id)).active).toMatchObject({
    role: 'owner',
    name: 'North Bicycles',
  });
  await expect(act(admin, made.id, { action: 'join', token })).rejects.toMatchObject({
    code: 'invitationClosed',
  });
  // Once somebody works there, the operator can make nobody an owner.
  await expect(run({ action: 'admin-link', workspace: made.id, admin: boss.email })).rejects.toMatchObject({
    code: 'adminInside',
  });
  expect(await audited(made.id, 'operator.%')).toEqual([
    'operator.business_created',
    'operator.limits',
    'operator.admin_invited',
    'operator.admin_invited',
  ]);
  await expect(run(prepared(), admin)).rejects.toMatchObject({ status: 403 });
  await expect(readBusinesses(admin.id)).rejects.toMatchObject({ status: 403 });
});

test('PH-W1 · the database lets no owner write a limit, a stop or a plan by hand', async () => {
  const { owner, workspace } = await live.shop('Guarded shop');
  const plan = await handPlan();
  const tries: [string, unknown[]][] = [
    ['insert into workspace_limits (workspace_id,seats,set_by) values ($1,99,$2)', [workspace, owner.id]],
    [
      "insert into workspace_suspensions (workspace_id,reason,suspended_by) values ($1,'Any reason',$2)",
      [workspace, owner.id],
    ],
    [
      `insert into subscriptions (workspace_id,customer_id,live,source,status,price_id,seats,period_start,period_end)
       values ($1,'manual:x',true,'manual','active',$2,9,now(),now()+interval '1 year')`,
      [workspace, plan.id],
    ],
    [
      `insert into invitations (workspace_id,digest,email,role,operator_id) values ($1,'x','a@example.test','owner',$2)`,
      [workspace, owner.id],
    ],
  ];
  for (const [sql, args] of tries)
    await expect(
      scoped(owner.id, workspace, (tx) => tx.query(sql, args)),
      sql,
    ).rejects.toThrow();
  // Even the operator cannot invite an owner into a business where somebody works.
  await expect(
    scoped(boss.id, workspace, (tx) => tx.query(tries[3][0], [workspace, boss.id])),
  ).rejects.toThrow();
});

test('PH-W1 · seats, channels and numbers are refused on the server, and an owner cannot go beyond them', async () => {
  const { owner, workspace } = await live.shop('Limited shop');
  await expect(
    run({ action: 'limits', workspace, seats: 1, channels: 2, numbers: 1 }),
  ).resolves.toMatchObject({ id: workspace });
  const { url } = await act(owner, workspace, {
    action: 'invite',
    email: 'second@example.test',
    role: 'agent',
  });
  const second = await person('Second');
  await asOwner('update invitations set email=$2 where workspace_id=$1', [workspace, second.email]);
  const join = () => act(second, workspace, { action: 'join', token: url.split('.').at(-1) });
  await expect(join()).rejects.toMatchObject({ code: 'seatLimit' });
  // Neither a trial nor its seats lift the operator's figure.
  await expect(bill(owner, workspace, { action: 'start', seatLimit: 50 })).rejects.toMatchObject({
    code: 'seatCap',
  });

  const connect = (action: object) => channelSettings(owner.id, workspace, channelAction.parse(action));
  const number = {
    action: 'connect-whatsapp',
    name: 'Second number',
    phone: '+201234567890',
    phoneNumberId: '1234567890',
    businessAccountId: '1234567891',
    number: { use: 'unused' },
    token: 'x'.repeat(60),
    appSecret: 'a1b2c3d4'.repeat(4),
  };
  await expect(connect(number)).rejects.toMatchObject({ code: 'planNumbers' });
  await connect({ action: 'connect-web', name: 'Site', site: 'https://shop.example.com', greeting: 'Hello' });
  await expect(
    connect({ action: 'connect-web', name: 'Other', site: 'https://other.example.com', greeting: 'Hello' }),
  ).rejects.toMatchObject({ code: 'planChannels' });
  const view = await readBilling(owner.id, workspace);
  expect(view).toMatchObject({
    seatLimit: 1,
    channels: { used: 2, allowance: 2 },
    numbers: { used: 1, allowance: 1 },
    caps: { seats: 1, channels: 2, numbers: 1 },
  });

  await run({ action: 'limits', workspace, seats: 2, channels: null, numbers: null });
  await join();
  await expect(
    run({ action: 'limits', workspace, seats: 1, channels: null, numbers: null }),
  ).rejects.toMatchObject({
    code: 'seatsInUse',
  });
  expect(await seen(workspace)).toMatchObject({ seats_used: 2, seats: 2, channels_used: 2, channels: null });
});

test('PH-W1 · a suspended business keeps what arrives, sends nothing and shuts its staff out', async () => {
  const at = await live.shop('Stopped shop');
  const { owner, workspace } = at;
  await at.deliver((await at.says('Is the blue bicycle in stock?')).event);
  await live.work();
  const { secret: key } = (await developers(
    owner.id,
    workspace,
    developerAction.parse({ action: 'new-key', name: 'Till', scopes: ['contacts:read'], days: null }),
  )) as { secret: string };
  const waiting = await live.reply(at, 'Yes, two of them');
  const reason = 'The invoice for October is still open';
  await run({ action: 'suspend', workspace, reason });
  await expect(run({ action: 'suspend', workspace, reason })).rejects.toMatchObject({
    code: 'alreadySuspended',
  });

  // Staff read the reason instead of the app, wherever they come in.
  expect(await readWorkspace(owner.id, workspace)).toMatchObject({
    active: null,
    suspended: { id: workspace, name: 'Stopped shop', reason, contact: null },
  });
  expect((await readWorkspace(owner.id, '')).suspended?.id).toBe(workspace);
  await expect(readBilling(owner.id, workspace)).rejects.toMatchObject({ status: 403, code: 'suspended' });
  await expect(
    readClient(
      new Request('http://127.0.0.1/v1/contacts', {
        headers: { host: '127.0.0.1', authorization: `Bearer ${key}` },
      }),
      'contacts',
    ),
  ).rejects.toMatchObject({ code: 'suspended' });

  // The queue holds the reply back, and the customer's next message is stored.
  await live.now(workspace);
  await live.work(5);
  expect(live.sentTimes('Yes, two of them')).toBe(0);
  expect(await live.state(at, waiting.id)).toMatchObject({ state: 'queued' });
  await at.deliver((await at.says('Hello? Anybody there?')).event);
  await live.work(5);
  expect(
    await query(workspace, "select text from messages where direction='incoming' and text like 'Hello?%'"),
  ).toHaveLength(1);
  // The database itself refuses anything that would leave, however it is asked.
  await expect(
    scoped('', workspace, (tx) =>
      tx.query(
        `insert into messages (workspace_id,id,conversation_id,direction,text)
         select workspace_id,gen_random_uuid(),id,'outgoing','Late' from conversations limit 1`,
      ),
    ),
  ).rejects.toMatchObject({ code: 'CRM02' });
  // Work that waits on purpose is no trouble.
  await asOwner("update jobs set run_at=now()-interval '1 hour' where workspace_id=$1", [workspace]);
  await watchHealth(Date.now() + 86_400_000);
  expect(await query(workspace, 'select code from health_alerts where cleared_at is null')).toEqual([]);

  await run({ action: 'restore', workspace });
  await expect(run({ action: 'restore', workspace })).rejects.toMatchObject({ code: 'notSuspended' });
  const back = await readWorkspace(owner.id, workspace);
  expect(back).toMatchObject({ active: { id: workspace }, suspended: null });
  await live.now(workspace);
  await live.work(5);
  // What waited says so on the reply and does not go out late.
  expect(live.sentTimes('Yes, two of them')).toBe(0);
  expect(await live.state(at, waiting.id)).toEqual({ state: 'failed', failure: 'suspended' });
  await live.reply(at, 'Sorry for the wait');
  await live.work(5);
  expect(live.sentTimes('Sorry for the wait')).toBe(1);
  // Whoever wrote it may still send it.
  await actWorkspace(owner, workspace, { action: 'delivery', message: waiting.id, step: 'resend' });
  await live.work(5);
  expect(live.sentTimes('Yes, two of them')).toBe(1);
  expect(await audited(workspace, 'operator.%')).toEqual(['operator.suspended', 'operator.restored']);
  expect(await mailTo(owner.email)).toEqual(
    expect.arrayContaining(['business-suspended', 'business-restored']),
  );
});

test('PH-W1 · a person of two businesses goes on in the open one, and agreed support may still look', async () => {
  const { owner, workspace } = await live.shop('First shop');
  const other = (await act(owner, '', {
    action: 'create',
    name: 'Second shop',
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'blank',
  })) as { id: string };
  await actConsole(boss, {
    action: 'request-support',
    workspace,
    reason: 'The owner asked why a channel is silent',
    hours: 1,
  });
  const [grant] = (await supportAccess(owner.id, workspace)).grants;
  await supportAccess(owner.id, workspace, { action: 'approve', grant: grant.id });
  await run({ action: 'suspend', workspace, reason: 'Asked for by the owner' });
  expect((await readWorkspace(owner.id, '')).active?.id).toBe(other.id);
  expect((await readWorkspace(owner.id, workspace)).suspended?.id).toBe(workspace);
  expect((await readWorkspace(boss.id, workspace)).active).toMatchObject({ role: 'support' });
  const contact = (await query<{ id: string }>(workspace, 'select id from contacts limit 1'))[0].id;
  await readContact(boss.id, workspace, contact);
  await run({ action: 'restore', workspace });
});

test('PH-B06 · seats that are taken and people at work at once are counted apart', async () => {
  const at = await live.shop('Busy shop');
  const people = [await live.colleague(at, 'Desk one'), await live.colleague(at, 'Desk two')];
  await live.colleague(at, 'On leave');
  for (const one of people) await readWorkspace(one.id, at.workspace);
  expect(await seen(at.workspace)).toMatchObject({
    seats_used: 4,
    at_work: 2,
    most_at_once: 2,
    most_on: today(),
  });
  await asOwner("update memberships set seen_at=now()-interval '1 hour' where workspace_id=$1", [
    at.workspace,
  ]);
  await measure(at.workspace);
  expect(await seen(at.workspace)).toMatchObject({
    at_work: 0,
    most_at_once: 2,
    stored_bytes: 0,
    messages: 0,
  });
  const text = JSON.stringify(await readBusinesses(boss.id));
  for (const { email } of [...people, at.owner]) expect(text).not.toContain(email);
});

test('PH-W9 · a plan by hand is agreed, paid, renewed and ended without the card service', async () => {
  const admin = await person('Agreed admin');
  const plan = await handPlan();
  const start = daysAgo(3);
  const agreed = { plan: plan.id, seats: 3, start, months: 3, amount: 12_000, paid: null };
  await expect(run(prepared({ agreement: { ...agreed, start: '2020-01-01' } }))).rejects.toMatchObject({
    code: 'periodOver',
  });
  // The operator's day can be ahead of the day of the business, but a plan never waits for its start.
  const farther = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Kiritimati', dateStyle: 'short' });
  const early = { ...agreed, start: farther.format() };
  const { id: west } = await run(prepared({ timeZone: 'Pacific/Midway', agreement: early }));
  expect((await account(west)).standing).toBe('active');
  await expect(
    run(prepared({ agreement: { ...agreed, start: farther.format(Date.now() + 86_400_000) } })),
  ).rejects.toMatchObject({ code: 'startLater' });
  const id = await enter(admin, await run(prepared({ admin: admin.email, agreement: agreed })));
  let view = await readBilling(admin.id, id);
  expect(view).toMatchObject({
    standing: 'active',
    seatLimit: 3,
    channels: { used: 0, allowance: 2 },
    subscription: { byHand: true, status: 'active', seats: 3, plan: plan.id },
    terms: [{ plan_name: 'Team by agreement', amount: 12_000, currency: 'GBP', months: 3, paid_on: null }],
  });
  expect(view.use.find(({ measure }) => measure === 'messages')).toMatchObject({ allowance: 1000 });
  // Nothing on the owner's side can change it.
  for (const action of [{ action: 'cancel' }, { action: 'portal' }, { action: 'seat-limit', seatLimit: 9 }])
    await expect(bill(admin, id, action)).rejects.toMatchObject({ code: 'planByHand' });
  await expect(
    plans(
      {
        action: 'renew-plan',
        workspace: id,
        seats: 3,
        months: 1,
        amount: 1,
        paid: null,
        from: new Date().toISOString(),
      },
      admin,
    ),
  ).rejects.toMatchObject({ status: 403 });

  const before = (await readPlans(boss.id)).money.find(({ currency }) => currency === 'GBP')!;
  await plans({
    action: 'record-payment',
    workspace: id,
    term: view.terms[0].id,
    on: today(),
    method: 'bank',
    reference: 'TR-1009',
  });
  const books = await readPlans(boss.id);
  expect(books.payments).toBe('off');
  expect(books.money.find(({ currency }) => currency === 'GBP')!.income - (before?.income ?? 0)).toBe(12_000);
  expect(books.terms.find(({ workspace_id }) => workspace_id === id)).toMatchObject({
    paid_on: today(),
    method: 'bank',
    reference: 'TR-1009',
  });
  expect(await account(id)).toMatchObject({
    source: 'manual',
    standing: 'active',
    amount: 12_000,
    months: 3,
  });

  const from = view.subscription!.periodEnd!;
  const renewal = {
    action: 'renew-plan',
    workspace: id,
    seats: 3,
    months: 12,
    amount: 40_000,
    from: new Date(from).toISOString(),
    paid: { on: today(), method: 'cash', reference: '' },
  };
  await plans(renewal);
  await expect(plans(renewal)).rejects.toMatchObject({ code: 'changed' });
  view = await readBilling(admin.id, id);
  expect(view.terms).toHaveLength(2);
  expect(new Date(view.terms[0].starts_at)).toEqual(new Date(from));
  expect(view.subscription!.periodEnd!.getFullYear()).toBe(new Date(from).getFullYear() + 1);

  await plans({ action: 'end-plan', workspace: id, when: 'period' });
  expect((await readBilling(admin.id, id)).subscription!.cancelAt).toEqual(view.subscription!.periodEnd);
  await plans({ action: 'end-plan', workspace: id, when: 'now' });
  expect((await readBilling(admin.id, id)).standing).toBe('restricted');
  await expect(plans({ action: 'end-plan', workspace: id, when: 'now' })).rejects.toMatchObject({
    code: 'noHandPlan',
  });
  expect(await audited(id, 'billing.%')).toEqual([
    'billing.agreed',
    'billing.payment_recorded',
    'billing.renewed',
    'billing.hand_cancelled',
    'billing.hand_ended',
  ]);
});

test('PH-W9 · owners and the operator hear of the end in time, and grace runs out after seven days', async () => {
  const admin = await person('Reminded admin');
  const plan = await handPlan();
  const agreement = { plan: plan.id, seats: 2, start: today(), months: 1, amount: 3000, paid: null };
  const id = await enter(admin, await run(prepared({ admin: admin.email, agreement })));
  const plan_ = async () => (await readWorkspace(admin.id, id)).plan;
  const told = async () =>
    (await mailTo(admin.email)).filter((purpose) => purpose.startsWith('plan-')).sort();
  await measure(id);
  await work(id);
  expect([await told(), await plan_()]).toEqual([[], null]);
  const length = async () =>
    Math.round((new Date((await account(id)).period_end!).getTime() - Date.now()) / 86_400_000);
  await shift(id, (await length()) - 6);
  for (let time = 0; time < 2; time++) await measure(id);
  await work(id);
  expect(await told()).toEqual(['plan-ending']);
  expect(await plan_()).toMatchObject({ standing: 'ending', byHand: true });
  await shift(id, 4);
  await measure(id);
  await work(id);
  expect(await told()).toEqual(['plan-ending', 'plan-ending']);
  await shift(id, 3);
  await measure(id);
  await work(id);
  expect(await told()).toEqual(['plan-ending', 'plan-ending', 'plan-over'].sort());
  expect(await mailTo(boss.email)).toContain('client-plan');
  expect(await plan_()).toMatchObject({ standing: 'grace' });
  await shift(id, 7);
  expect(await plan_()).toMatchObject({ standing: 'restricted' });
  // A late renewal joins on to the old end and opens everything again.
  const { period_end } = await account(id);
  await plans({
    action: 'renew-plan',
    workspace: id,
    seats: 2,
    months: 2,
    amount: 6000,
    paid: null,
    from: new Date(period_end!).toISOString(),
  });
  expect(await plan_()).toBeNull();
});

const until = async (id: string) => new Date((await account(id)).period_end!).toISOString();
const renew = async (id: string, fields: object = {}) =>
  plans({
    ...{ action: 'renew-plan', workspace: id, seats: 2, months: 1, amount: 3000, paid: null },
    from: await until(id),
    ...fields,
  });

test('PH-W9 · agreeing twice after a lost answer makes one period and one payment', async () => {
  const plan = await handPlan();
  const { id } = await run(prepared());
  const wanted = {
    ...{ action: 'agree-plan', request: crypto.randomUUID(), workspace: id, plan: plan.id, seats: 2 },
    ...{ start: today(), months: 1, amount: 3000 },
    paid: { on: today(), method: 'bank', reference: 'TR-1' },
  };
  const [first, second] = await Promise.all([plans(wanted), plans(wanted)]);
  expect(second.id).toBe(first.id);
  const { terms, income } = await readPlans(boss.id);
  expect(terms.filter(({ workspace_id }) => workspace_id === id)).toHaveLength(1);
  expect(income.find(({ workspace_id }) => workspace_id === id)).toMatchObject({ paid: 3000 });
});

test('PH-W9 · a plan renewed each month is spoken of in its last week, not all month', async () => {
  const admin = await person('Monthly admin');
  const plan = await handPlan();
  const agreement = { plan: plan.id, seats: 2, start: today(), months: 1, amount: 3000, paid: null };
  const id = await enter(admin, await run(prepared({ admin: admin.email, agreement })));
  for (let month = 0; month < 4; month++) await renew(id);
  const days = Math.round((Date.parse(await until(id)) - Date.now()) / 86_400_000);
  await shift(id, days - 20);
  expect((await readWorkspace(admin.id, id)).plan).toBeNull();
  await measure(id);
  await work(id);
  expect(await mailTo(admin.email)).not.toContain('plan-ending');
  await shift(id, 14);
  expect((await readWorkspace(admin.id, id)).plan).toMatchObject({ standing: 'ending' });
});

test('PH-W9 · a renewal can change the seats, and a payment can be given back', async () => {
  const admin = await person('Growing admin');
  const plan = await handPlan();
  const agreement = { plan: plan.id, seats: 1, start: today(), months: 1, amount: 3000, paid: null };
  const id = await enter(admin, await run(prepared({ admin: admin.email, agreement })));
  await run({ action: 'limits', workspace: id, seats: 4, channels: null, numbers: null });
  await expect(renew(id, { seats: 5 })).rejects.toMatchObject({ code: 'seatCap' });
  await renew(id, { seats: 4 });
  expect(await readBilling(admin.id, id)).toMatchObject({
    seatLimit: 4,
    terms: [{ seats: 4 }, { seats: 1 }],
  });
  await asOwner(`insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'agent','Second')`, [
    id,
    (await person('Second seat')).id,
  ]);
  await expect(renew(id, { seats: 1 })).rejects.toMatchObject({ code: 'seatLimit' });

  const term = (await readBilling(admin.id, id)).terms[1].id;
  const back = (amount: number, by = boss) =>
    plans({ action: 'record-refund', workspace: id, term, amount }, by);
  await expect(back(100)).rejects.toMatchObject({ code: 'refundUnpaid' });
  await plans({
    ...{ action: 'record-payment', workspace: id, term, on: today(), method: 'cash', reference: '' },
  });
  await expect(back(3001)).rejects.toMatchObject({ code: 'refundTooLarge' });
  await expect(back(500, admin)).rejects.toMatchObject({ status: 403 });
  for (let time = 0; time < 2; time++) await back(500);
  const { income } = await readPlans(boss.id);
  expect(income.find(({ workspace_id }) => workspace_id === id)).toMatchObject({ paid: 3000, refunded: 500 });
  expect((await readBilling(admin.id, id)).terms[1]).toMatchObject({ refunded: 500 });
  await back(0);
  expect((await readBilling(admin.id, id)).terms[1]).toMatchObject({ refunded: 0 });
});

test('PH-W9 · the console keeps the plan of a client who renews rarely', async () => {
  const plan = await handPlan();
  const agreement = { plan: plan.id, seats: 2, start: daysAgo(20), months: 24, amount: 3000, paid: null };
  const { id } = await run(prepared({ timeZone: 'Asia/Tokyo', agreement }));
  const { id: busy } = await run(prepared({ agreement: { ...agreement, start: daysAgo(2) } }));
  await asOwner(
    `insert into subscription_terms (workspace_id,plan_id,plan_name,seats,months,amount,currency,starts_at,ends_at,recorded_by)
     select workspace_id,plan_id,plan_name,seats,months,amount,currency,starts_at,ends_at,recorded_by
     from subscription_terms,generate_series(1,2000) where workspace_id=$1`,
    [busy],
  );
  const { terms } = await readPlans(boss.id);
  expect(terms.find(({ workspace_id }) => workspace_id === id)).toMatchObject({ time_zone: 'Asia/Tokyo' });
  await asOwner('delete from subscription_terms where workspace_id=$1', [busy]);
});

test('PH-W1 · a campaign that came due while the business was suspended waits for the owner again', async () => {
  const { owner, workspace } = await live.shop('Campaign shop');
  const campaign = async (name: string, due: string | null) =>
    (
      await query<{ id: string }>(
        workspace,
        `insert into broadcasts (workspace_id,name,audience,text_en,per_minute,created_by,approved_by,approved_at,due_at)
         values ($1,$2,'{}','Spring is here',10,$3,$3,now()-interval '3 days',$4::timestamptz) returning id`,
        [workspace, name, owner.id, due],
      )
    )[0].id;
  const passed = await campaign('Passed', new Date(Date.now() - 3_600_000).toISOString());
  const coming = await campaign('Coming', new Date(Date.now() + 86_400_000).toISOString());
  await run({ action: 'suspend', workspace, reason: 'The owner asked for a pause' });
  await run({ action: 'restore', workspace });
  const { rows } = (await broadcasts(owner.id, workspace)) as Broadcasts;
  const state = (id: string) => rows.find((one) => one.id === id)?.state;
  expect([state(passed), state(coming)]).toEqual(['draft', 'scheduled']);
  await broadcasts(owner.id, workspace, broadcastAction.parse({ action: 'discard', id: passed }));
});

test('PH-W1 · two numbers connected at the same moment cannot both take the last place', async () => {
  const { owner, workspace } = await live.shop('Racing shop');
  await run({ action: 'limits', workspace, seats: null, channels: null, numbers: 2 });
  const connect = (last: number) =>
    channelSettings(
      owner.id,
      workspace,
      channelAction.parse({
        action: 'connect-whatsapp',
        name: `Number ${last}`,
        phone: `+20111${Math.floor(1e6 + Math.random() * 8e6)}${last}`,
        phoneNumberId: `12345678${last}`,
        businessAccountId: '1234567891',
        number: { use: 'unused' },
        token: 'x'.repeat(60),
        appSecret: 'a1b2c3d4'.repeat(4),
      }),
    );
  const results = await Promise.allSettled([connect(1), connect(2)]);
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
    reason: { code: 'planNumbers' },
  });
  // The one too many is let go, and a later read of the message server does not bring it back.
  await live.now(workspace);
  await live.work();
  expect(await seen(workspace)).toMatchObject({ numbers_used: 2 });
});

test('PH-B06 · finance staff are at work too, and a business is found by its name', async () => {
  const at = await live.shop('Ledger shop');
  const books = await live.colleague(at, 'Books', 'finance');
  await readWorkspace(books.id, at.workspace);
  expect(await seen(at.workspace)).toMatchObject({ at_work: 1, most_at_once: 1 });
  const { businesses } = await readBusinesses(boss.id, ' ledger ');
  expect(businesses.map(({ name }) => name)).toEqual(['Ledger shop']);
});

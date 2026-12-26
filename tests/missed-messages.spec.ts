import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { act } from './commerce';
import { liveShops, planNow, type LiveShop } from './live-shop';
import { asOwner, takesTurns } from './people';
import { becomeKeeper } from './table-keeper';
import { conversationConsent } from '../src/consent';
import { sendOutreach } from '../src/outreach';
import { usual, type WorkflowKind } from '../src/outreach-text';

takesTurns(test);
const live = liveShops(test);
const { shop, work, now, query, only, reply, colleague } = live;

const policy = (at: LiveShop, change: object) =>
  asOwner('update workspaces set outreach_policy=outreach_policy||$2::jsonb where id=$1', [
    at.workspace,
    JSON.stringify(change),
  ]);
/** A customer who asked and was answered an hour ago, in a chat without a deal. Nobody is quiet, so any hour will do. */
async function answered(name: string) {
  const at = await shop(name);
  await policy(at, { quietFrom: '00:00', quietTo: '00:00', perDay: 5, perWeek: 14, consent: 'wroteFirst' });
  await at.deliver((await at.says('How much is the city bicycle?')).event);
  await reply(at, 'It is 45 pounds.');
  await work();
  await asOwner("update messages set created_at=created_at-interval '1 hour' where workspace_id=$1", [
    at.workspace,
  ]);
  return { ...at, conversation: (await only(at)).conversation.id };
}
type Chat = Awaited<ReturnType<typeof answered>>;
const words = 'Hi {name}, shall I hold the bicycle for you?';
const schedule = async (at: Chat, by = at.owner, extra: object = {}) =>
  (
    await act(by, at.workspace, {
      ...{ action: 'plan-message', conversation: at.conversation, text: words, request: crypto.randomUUID() },
      due: new Date(Date.now() + 3_600_000).toISOString(),
      ...extra,
    })
  ).id as string;
/** Lets one come due now, as if it had been planned for `ago` earlier. */
async function come(at: LiveShop, id: string, ago = '0 minutes') {
  await asOwner('update outreach set due_at=now()-$2::interval,first_due_at=now()-$2::interval where id=$1', [
    id,
    ago,
  ]);
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never);
}
const outcome = async (at: LiveShop, id: string) =>
  (
    await query<{ state: string; reason: string | null; task: string | null }>(
      at.workspace,
      'select state,reason,task_id task from outreach where id=$1',
      [id],
    )
  )[0];
type Task = { id: string; note: string; owner_id: string | null; conversation_id: string | null };
const tasks = (at: LiveShop) =>
  query<Task>(
    at.workspace,
    "select id,note,owner_id,conversation_id from tasks where status='scheduled' order by due_at,id",
  );
/** The one task there is, which belongs to this planned message and to the chat. */
async function leftFor(at: Chat, id: string, reason: string) {
  const row = await outcome(at, id);
  expect(row, reason).toMatchObject({ state: 'task', reason });
  const left = await tasks(at);
  expect(left, reason).toMatchObject([{ id: row.task, conversation_id: at.conversation }]);
  return left[0];
}
const refuse = async (at: LiveShop, id: string) => {
  await query(at.workspace, "update messages set state='failed',failure='refused' where outreach_id=$1", [
    id,
  ]);
  await now(at.workspace);
  await work();
};
async function follow(at: LiveShop, kind: WorkflowKind) {
  await asOwner(
    `insert into outreach_workflows (workspace_id,kind,enabled_at,delay_minutes,text_en,text_ar,updated_by)
     values ($1,$2,now()-interval '7 days',30,$3,$4,$5)`,
    [at.workspace, kind, usual[kind].en, usual[kind].ar, at.owner.id],
  );
  await planNow();
  const [{ id }] = await query<{ id: string }>(at.workspace, 'select id from outreach where workflow=$1', [
    kind,
  ]);
  return id;
}

test('PH-B03 · a message planned by hand that may not go leaves a task in a chat without a deal', async () => {
  for (const [name, ago, prepare, reason, why] of [
    ['Late shop', '4 days', async () => {}, 'tooLate', 'its time passed'],
    [
      'Unasked shop',
      '0 minutes',
      (at: Chat) => policy(at, { consent: 'recorded' }),
      'noConsent',
      'nobody recorded',
    ],
    [
      'Silent shop',
      '0 minutes',
      async (at: Chat) => {
        await conversationConsent(at.owner.id, at.workspace, at.conversation, {
          ...{ purpose: 'sales-followup', status: 'opt-in', source: 'Phone' },
        });
        await asOwner("update messages set created_at=created_at-interval '30 hours' where workspace_id=$1", [
          at.workspace,
        ]);
      },
      'noTemplate',
      'approved template',
    ],
  ] as const) {
    const at = await answered(name);
    const id = await schedule(at);
    await prepare(at);
    await come(at, id, ago);
    const task = await leftFor(at, id, reason);
    expect(task.note).toContain(why);
    expect(task.note).toContain('Hi Mona, shall I hold the bicycle for you?');
    expect(task.owner_id).toBe(at.owner.id);
    // The screen reads the same two rows.
    const record = await only(at);
    expect(record.outreach).toMatchObject([{ state: 'task', reason }]);
    expect(record.tasks).toMatchObject([{ id: task.id, status: 'scheduled' }]);
  }
});

test('PH-B03 · a message about an offer that has ended leaves a task', async () => {
  const at = await answered('Offer shop');
  const { id: opportunity } = await act(at.owner, at.workspace, {
    ...{ action: 'opportunity', conversation: at.conversation, name: 'City bicycle' },
  });
  const id = await schedule(at, at.owner, { opportunity });
  const [quote, ref] = [crypto.randomUUID(), 'ab'.repeat(16)];
  await asOwner(
    `insert into quotes (workspace_id,id,opportunity_id,name,amount,currency,expires_at)
     values ($1,$2,$3,'City bicycle',4500,'GBP',now()-interval '1 hour')`,
    [at.workspace, quote, opportunity],
  );
  await asOwner('insert into orders (workspace_id,ref,quote_id,sent_at) values ($1,$2,$3,now())', [
    ...[at.workspace, ref, quote],
  ]);
  await asOwner('update outreach set ref=$2 where id=$1', [id, ref]);
  await come(at, id);
  const { task } = await outcome(at, id);
  expect(await outcome(at, id)).toMatchObject({ state: 'task', reason: 'offerExpired' });
  expect(await query(at.workspace, 'select id,opportunity_id from tasks')).toEqual([
    { id: task, opportunity_id: opportunity },
  ]);
});

test('PH-B03 · a planned message that the channel refuses leaves one task, whoever or whatever planned it', async () => {
  const at = await answered('Refusing shop');
  const byHand = await schedule(at);
  await come(at, byHand);
  await work();
  expect(await outcome(at, byHand)).toMatchObject({ state: 'sent' });
  await refuse(at, byHand);
  expect((await leftFor(at, byHand, 'notDelivered')).note).toContain('was not delivered');
  await query(at.workspace, "update messages set state='sending' where outreach_id=$1", [byHand]);
  await refuse(at, byHand);
  expect(await tasks(at)).toHaveLength(1);

  const other = await answered('Automatic shop');
  const byItself = await follow(other, 'unanswered');
  await come(other, byItself);
  await work();
  expect(await outcome(other, byItself)).toMatchObject({ state: 'sent' });
  await refuse(other, byItself);
  await leftFor(other, byItself, 'notDelivered');
});

test('PH-B03 · an automatic follow-up that may not go leaves a task in a chat without a deal', async () => {
  const at = await answered('Unanswered shop');
  await policy(at, { consent: 'recorded' });
  const id = await follow(at, 'unanswered');
  await come(at, id);
  expect((await leftFor(at, id, 'noConsent')).note).toContain('nobody recorded');
});

test('PH-B03 · what a person stopped or the customer answered leaves no task', async () => {
  const at = await answered('Stopping shop');
  const cancelled = await schedule(at);
  await act(at.owner, at.workspace, { action: 'cancel-message', id: cancelled });
  expect(await outcome(at, cancelled)).toMatchObject({ state: 'stopped', reason: 'cancelled' });
  const replied = await schedule(at);
  await at.deliver((await at.says('I will take it')).event);
  expect(await outcome(at, replied)).toMatchObject({ state: 'stopped', reason: 'replied' });
  expect(await tasks(at)).toEqual([]);

  // Somebody who holds a chat for days means the automatic ones to stop.
  const held = await answered('Holding shop');
  const waiting = await follow(held, 'unanswered');
  await act(held.owner, held.workspace, { action: 'hold', conversation: held.conversation, on: true });
  await come(held, waiting, '4 days');
  expect(await outcome(held, waiting)).toMatchObject({ state: 'stopped', reason: 'tooLate' });
  expect(await tasks(held)).toEqual([]);
});

test('PH-B03 · what a colleague planned before leaving is left to the others at its time', async () => {
  const at = await answered('Leaving shop');
  const rep = await colleague(at, 'Lina Rep');
  await act(at.owner, at.workspace, {
    ...{ action: 'assign', conversation: at.conversation, member: rep.id, note: 'Yours' },
  });
  const id = await schedule(at, rep);
  await act(at.owner, at.workspace, { action: 'revoke', member: rep.id });
  const task = await leftFor(at, id, 'staffLeft');
  expect(task.owner_id).toBe(at.owner.id);
  expect(task.note).toContain('no longer writes to customers');
  expect(task.note).toContain('Hi Mona, shall I hold the bicycle for you?');
  expect(
    await query(
      at.workspace,
      'select t.due_at=o.first_due_at "same" from tasks t join outreach o on o.task_id=t.id',
    ),
  ).toEqual([{ same: true }]);
});

test('PH-B03 · an upgrade stops calling something a task that never became one', async () => {
  const db = await PGlite.create();
  try {
    for (const name of readdirSync('migrations')
      .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '179')
      .sort())
      await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    const [home, contact, chat, task] = Array.from({ length: 4 }, () => crypto.randomUUID());
    await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Older','en','GBP')", [home]);
    await db.query("insert into contacts (workspace_id,id,name) values ($1,$2,'Customer')", [home, contact]);
    await db.query(
      "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Inbox')",
      [home, chat, contact],
    );
    await db.query(
      "insert into tasks (workspace_id,id,conversation_id,due_at,note) values ($1,$2,$3,now(),'Write')",
      [home, task, chat],
    );
    for (const [key, about] of [
      ['real', task],
      ['told', null],
    ])
      await db.query(
        `insert into outreach (workspace_id,workflow,conversation_id,send_key,anchor,due_at,first_due_at,state,reason,settled_at,task_id)
         values ($1,'unanswered',$2,$3,0,now(),now(),'task','noTemplate',now(),$4)`,
        [home, chat, key, about],
      );
    await becomeKeeper(db);
    await db.exec(readFileSync('migrations/179-a-task-for-every-miss.sql', 'utf8'));
    await db.exec('reset role');
    const { rows } = await db.query('select send_key,state,reason from outreach order by send_key');
    expect(rows).toEqual([
      { send_key: 'real', state: 'task', reason: 'noTemplate' },
      { send_key: 'told', state: 'stopped', reason: 'noTemplate' },
    ]);
    await expect(db.query("update outreach set state='task' where send_key='told'")).rejects.toThrow(
      'outreach_task_check',
    );
  } finally {
    await db.close();
  }
});

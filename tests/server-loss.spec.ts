import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { act, sell, shop } from './commerce';
import { fakeSite } from './fake-site';
import { liveShops, type LiveShop } from './live-shop';
import { asOwner, person } from './people';
import { forgetCustomer } from '../src/care';
import { catchUp } from '../src/catch-up';
import { actComments } from '../src/comments';
import { businessData, dataAction } from '../src/closure';
import { database, scoped } from '../src/db';
import { commerceKey, integrationAction, integrations } from '../src/integrations';
import { actMatch, compareContacts } from '../src/merges';
import { objectStore } from '../src/object-store';
import { outreachSettings, outreachSettingsAction } from '../src/outreach-settings';
import { erasuresNoted, settleRestored } from '../src/recover';
import { readRepairs } from '../src/repair';

// The whole database goes back in time here, which other specs on a shared server would not survive.
test.skip(!!process.env.CRM_TEST_DATABASE_URL, 'uses the embedded database');
const live = liveShops(test);

const running = globalThis as unknown as { crmDatabase?: Promise<unknown> };
const embedded = async () => {
  const connection = await database();
  if (connection.mode === 'postgres') throw new Error('unreachable');
  return connection;
};
const settleAll = async (...places: LiveShop[]) => {
  for (let turn = 0; turn < 4; turn++) {
    for (const { workspace } of places) await live.now(workspace);
    await live.work(1);
  }
};

test('PH-D6 · after a lost server only those are erased again who asked, not everybody they were merged with then', async () => {
  const at = await shop(await person('Lost merge owner'), 'Lost merge shop', 'retail');
  const born: Record<string, string> = { First: at.contact };
  for (const [name, email] of [
    ['Second', 'one@example.test'],
    ['Third', 'two@example.test'],
  ]) {
    born[name] = crypto.randomUUID();
    await at.query(
      "insert into contacts (workspace_id,id,name,created_at) values ($1,$2,$3,now()+interval '1 minute')",
      [at.id, born[name], name],
    );
    await at.query(
      "insert into conversations (workspace_id,id,contact_id,channel) values ($1,gen_random_uuid(),$2,'Demo inbox')",
      [at.id, born[name]],
    );
    for (const contact of [at.contact, born[name]])
      await at.query(
        `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
         values ($1,gen_random_uuid(),$2,'email',$3,now())`,
        [at.id, contact, email],
      );
    const { kept, merged } = await compareContacts(at.owner.id, at.id, at.contact, born[name]);
    await actMatch(at.owner.id, at.id, kept.id, {
      action: 'merge',
      other: merged.id,
      revisions: { [kept.id]: kept.updated_at, [merged.id]: merged.updated_at },
      choices: { name: kept.id },
    });
  }
  const { db } = await embedded();
  const erased = { workspace: at.id, subject: born.Second };
  await db.transaction((tx) => settleRestored(tx, [erased]));
  await forgetCustomer({ workspace_id: at.id, subject: erased.subject } as never);
  // The dump knows all three as one. The second was alone again when they were erased, and the third left later still.
  expect(
    await at.query(
      `select p.id,p.merged_into,(select count(*)::int from conversations c where c.contact_id=p.id) chats
       from contacts p where p.erased_at is null order by p.created_at`,
    ),
  ).toEqual([
    { id: born.First, merged_into: null, chats: 1 },
    { id: born.Third, merged_into: null, chats: 1 },
  ]);
});

test('5.09, S2.09 · the server is lost and put back from a dump, with no message lost and nothing sent or counted twice', async () => {
  const [at, closed] = [await live.shop('Lost server'), await live.shop('Asked to be erased')];
  const site = await fakeSite();
  site.key = await scoped('', at.workspace, (tx) => commerceKey(tx, at.workspace));
  site.offers = [{ id: 'BAG', name: 'Leather bag', amount: 4500, currency: 'GBP' }];
  await integrations(
    at.owner.id,
    at.workspace,
    integrationAction.parse({ action: 'commerce-site', endpoint: site.address, paymentLink: null }),
  );
  await outreachSettings(
    at.owner.id,
    at.workspace,
    outreachSettingsAction.parse({
      action: 'save-policy',
      policy: {
        quietFrom: '00:00',
        quietTo: '00:00',
        perDay: 5,
        perWeek: 14,
        perDeal: 1,
        consent: 'wroteFirst',
      },
    }),
  );
  await at.deliver((await at.says('How much is the bag?')).event);
  await live.work();
  const { conversation, contact } = await live.only(at);
  const deal = await act(at.owner, at.workspace, {
    action: 'opportunity',
    conversation: conversation.id,
    name: 'Bag',
  });
  const [product] = await live.query<{ id: string }>(at.workspace, "select id from products where sku='BAG'");
  const quote = await act(at.owner, at.workspace, {
    action: 'quote',
    opportunity: deal.id,
    product: product.id,
  });
  await act(at.owner, at.workspace, {
    action: 'plan-message',
    conversation: conversation.id,
    due: new Date(Date.now() + 3_600_000).toISOString(),
    text: 'Shall I hold the bag?',
    request: crypto.randomUUID(),
  });
  await live.reply(at, quote.url);
  await live.work();
  await live.reply(at, 'Written before, sent after');
  await live.reply(at, 'Written before, never sent');
  await catchUp({ workspace_id: at.workspace } as never);

  await asOwner(
    `insert into push_devices (user_id,session_id,endpoint_digest,sealed,label,locale)
     values ($1,'ended since',repeat('a',64),'sealed','Browser','en')`,
    [at.owner.id],
  );

  // PH-B04 · two people commented, and an answer to each was on its way when the dump was made.
  const [said, other] = [crypto.randomUUID(), crypto.randomUUID()];
  await asOwner(
    `with place as (select workspace_id,id from channels where workspace_id=$1 and kind='whatsapp'),
       post as (insert into comment_posts (workspace_id,channel_id,platform,external_id)
         select workspace_id,id,'facebook','1_2' from place returning workspace_id,id,channel_id),
       thread as (insert into comment_threads (workspace_id,post_id,root,last_at) select workspace_id,id,'2_3',now() from post returning id),
       written as (insert into comments (workspace_id,id,thread_id,channel_id,external_id,author_ref,author_name,text,written_at,changed_at)
         select post.workspace_id,one.id::uuid,thread.id,post.channel_id,one.id,'at-'||one.id,'Hany Samir','Is it open?',now(),now()
         from post,thread,unnest($2::text[]) one(id) returning workspace_id,id)
     insert into comment_actions (workspace_id,id,comment_id,kind,text,actor,state)
     select workspace_id,gen_random_uuid(),id,'reply','Yes',$3,'queued' from written`,
    [at.workspace, [said, other], at.owner.id],
  );

  const before = await embedded();
  const dump = await before.db.dumpDataDir();

  // The afternoon that the dump knows nothing about.
  await live.work(1);
  const unsent = live.server.messages.findIndex(({ content }) => content === 'Written before, never sent');
  if (unsent >= 0) live.server.messages.splice(unsent, 1);
  await asOwner('update outreach set due_at=now(),first_due_at=now() where workspace_id=$1', [at.workspace]);
  // A website that answers late on a busy computer moves the message on, as it should, so its time comes again here.
  await expect
    .poll(async () => {
      await asOwner("update outreach set due_at=now() where workspace_id=$1 and state='scheduled'", [
        at.workspace,
      ]);
      await settleAll(at);
      return live.sentTimes('Shall I hold the bag?');
    })
    .toBe(1);
  expect(live.sentTimes('Written before, sent after')).toBe(1);
  await at.deliver((await at.says('I paid just now')).event);
  site.events = [
    {
      id: 'paid-in-the-gap',
      event: 'payment',
      ref: quote.ref,
      orderId: 'gap-1',
      amount: 4500,
      currency: 'GBP',
      occurredAt: new Date().toISOString(),
    },
  ];
  await actComments(at.owner.id, at.workspace, { action: 'forget', comment: said });
  await businessData(
    closed.owner.id,
    closed.workspace,
    dataAction.parse({ action: 'close', name: 'Asked to be erased' }),
  );
  await asOwner(
    "update workspace_closures set requested_at=now()-interval '31 days',erase_at=now()-interval '1 day' where workspace_id=$1",
    [closed.workspace],
  );
  await settleAll(closed);
  expect((await asOwner('select 1 from workspaces where id=$1', [closed.workspace])).rows).toHaveLength(0);
  expect(await erasuresNoted()).toContainEqual({ workspace: closed.workspace, subject: closed.workspace });

  const db = await PGlite.create({ loadDataDir: dump });
  running.crmDatabase = Promise.resolve({ ...before, db });
  try {
    expect((await asOwner('select 1 from workspaces where id=$1', [closed.workspace])).rows).toHaveLength(1);
    await asOwner("insert into worker_beats (name,beat_at) values ('main',now())");
    // Other tests share the file store, and their notes are not counted here.
    const noted = (await erasuresNoted()).filter(({ workspace }) =>
      [at.workspace, closed.workspace].includes(workspace!),
    );
    await expect(db.transaction((tx) => settleRestored(tx, noted))).rejects.toThrow('Stop every worker');
    await asOwner('delete from worker_beats');
    await asOwner("update outreach set due_at=now()-interval '1 minute' where workspace_id=$1", [
      at.workspace,
    ]);
    // Shops of other tests share this database and may have left replies unsent too.
    const elsewhere = await asOwner(
      "select 1 from messages where state in ('queued','sending') and workspace_id<>$1",
      [at.workspace],
    );
    const done = await db.transaction((tx) => settleRestored(tx, noted));
    expect(done).toMatchObject({ erased: 2, replies: 2 + elsewhere.rows.length, stopped: 1 });
    // The erased person gets no answer. The other answer may have reached Meta already, so a person decides.
    expect(
      await live.query(
        at.workspace,
        `select c.id,c.text,c.author_name name,a.state from comments c join comment_actions a on a.comment_id=c.id
         order by a.state`,
      ),
    ).toEqual([
      { id: said, text: '', name: null, state: 'failed' },
      { id: other, text: 'Is it open?', name: 'Hany Samir', state: 'unsure' },
    ]);
    expect((await asOwner('select 1 from "session"')).rows).toHaveLength(0);
    // PH-M6 · a phone whose place ended after the dump must not be told by the old copy.
    expect((await asOwner('select 1 from push_devices')).rows).toHaveLength(0);

    await sell(at.owner, at.workspace, { action: 'reconcile' });
    await catchUp({ workspace_id: at.workspace } as never);
    await settleAll(at, closed);
    await catchUp({ workspace_id: at.workspace } as never);

    expect(live.sentTimes('Written before, sent after'), 'found, not sent again').toBe(1);
    expect(live.sentTimes('Written before, never sent'), 'sent now').toBe(1);
    expect(live.sentTimes('Shall I hold the bag?')).toBe(1);
    const record = await live.only(at);
    const texts = record.messages.map(({ text }) => text);
    for (const text of [
      'How much is the bag?',
      'I paid just now',
      'Shall I hold the bag?',
      'Written before, sent after',
    ])
      expect(
        texts.filter((one) => one === text),
        text,
      ).toHaveLength(1);
    expect(record.orders).toMatchObject([{ ref: quote.ref, status: 'paid', amount: 4500 }]);
    expect((await readRepairs(at.owner.id, at.workspace)).issues).toEqual([]);
    expect(record.contact.name).toBe(contact.name);
    expect((await asOwner('select 1 from workspaces where id=$1', [closed.workspace])).rows).toHaveLength(0);
    expect(await live.query(at.workspace, 'select target from service_pauses')).toEqual([
      { target: 'followups' },
    ]);
  } finally {
    await db.close();
    running.crmDatabase = Promise.resolve(before);
    await site.stop();
    await objectStore().remove(`erasures/${closed.workspace}/${closed.workspace}`);
    await objectStore().remove(`erasures/${at.workspace}/${said}`);
  }
});

test('5.09 · a monitor outside the app learns that the worker, the queue or the backup stopped, and nothing else', async () => {
  const { GET } = await import('../app/api/health/work/route');
  const ask = async () => {
    const answer = await GET();
    return [answer.status, await answer.json()];
  };
  const beat = (name: string, age: string) =>
    asOwner(
      `insert into worker_beats (name,beat_at) values ($1,now()-$2::interval)
       on conflict (name) do update set beat_at=excluded.beat_at`,
      [name, age],
    );
  const { workspace } = await live.shop('Watched from outside');
  await asOwner('delete from jobs');
  await beat('main', '5 seconds');
  await beat('backup', '30 hours');
  // Backups belong to the deployed service, so a development copy does not ask for one.
  expect(await ask()).toEqual([200, { status: 'ready', problems: [] }]);
  const mode = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: 'production' });
  try {
    expect(await ask()).toEqual([503, { status: 'attention', problems: ['backup'] }]);
    await beat('backup', '1 hour');
    expect(await ask()).toEqual([200, { status: 'ready', problems: [] }]);
    // A fresh backup must not hide a worker that stopped.
    await beat('main', '10 minutes');
    expect(await ask()).toEqual([503, { status: 'attention', problems: ['worker'] }]);
    await beat('main', '5 seconds');
    await asOwner(
      "insert into jobs (workspace_id,kind,subject,run_at) values ($1,'digest.send','late',now()-interval '20 minutes')",
      [workspace],
    );
    expect(await ask()).toEqual([503, { status: 'attention', problems: ['queue'] }]);
    await asOwner("update jobs set kind='outreach.send'");
    await asOwner(
      "insert into service_pauses (workspace_id,target,reason,paused_by) select workspace_id,'followups','Held','x' from jobs on conflict do nothing",
    );
    expect(await ask(), 'work that support holds is not late').toEqual([
      200,
      { status: 'ready', problems: [] },
    ]);
  } finally {
    Object.assign(process.env, { NODE_ENV: mode });
    await asOwner('delete from jobs');
  }
});

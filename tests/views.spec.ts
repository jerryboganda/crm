import { expect, test } from '@playwright/test';
import { act, sell, shop } from './commerce';
import { asOwner, operator, person, takesTurns, type User } from './people';
import { readActivity, activityFilters } from '../src/activity';
import { downloadAttachment, grantDownload, viewAttachment } from '../src/attachments';
import { applyRetention, forgetCustomer, scheduleRetention } from '../src/care';
import { readClient } from '../src/client-api';
import { dataAction, businessData } from '../src/closure';
import { conversionFilters, readConversions } from '../src/conversions';
import { developerAction, developers } from '../src/developers';
import { actExports, buildExport, openExport } from '../src/exports';
import { runJobs } from '../src/jobs';
import { objectStore } from '../src/object-store';
import { readOwnerRequests } from '../src/order-owner';
import { listContacts, readContact, readConversation } from '../src/records';
import { reminderAction, reminderSettings } from '../src/reminder-settings';
import { readRepairs } from '../src/repair';
import { orderEvidence } from '../src/reports/evidence';
import { overview } from '../src/reports/overview';
import { recordFilters, reportRecords } from '../src/reports/records';
import { listFilters, resultRecords } from '../src/reports/results';
import { readSaved, savedFilters, savedListFilters, savedRecords } from '../src/reports/saved';
import { targetOrderFilters, targetOrders } from '../src/reports/target-orders';
import { readMatches } from '../src/merges';
import { readWorkspace } from '../src/workspace';
import { actViews, readViews, viewAction, viewFilters } from '../src/view-history';

takesTurns(test);

const look = (user: User, workspace: string, filters: object = {}) =>
  readViews(user.id, workspace, viewFilters.parse(filters));
const linesOf = async (user: User, workspace: string, filters: object = {}) =>
  (await look(user, workspace, filters)).rows.map(
    ({ person, program, kind, list, about, file, export: made }) =>
      [person ?? program, kind, list ?? file ?? about ?? made].join(' · '),
  );
/** Everything that waits, other tests' work included. */
const work = async (handlers: Parameters<typeof runJobs>[0]) => {
  while (await runJobs(handlers));
};
const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(60, 1)]);
/** A bicycle shop whose rep has looked at nothing yet. */
async function staffed(name = 'Bicycle shop') {
  const [owner, rep] = [await person('Olive Owner'), await person('Rana Rep')];
  const home = await shop(owner, name);
  await home.join(rep, 'agent');
  await act(owner, home.id, {
    action: 'assign',
    conversation: home.conversation,
    member: rep.id,
    note: 'Yours',
  });
  await asOwner('update contacts set name=$2 where workspace_id=$1', [home.id, 'Bicycle buyer']);
  await asOwner('delete from record_views where workspace_id=$1', [home.id]);
  return { ...home, rep };
}
const fileIn = async (home: Awaited<ReturnType<typeof staffed>>) => {
  const id = crypto.randomUUID();
  await objectStore().put(`${home.id}/${id}`, png, 'image/png');
  await asOwner(
    `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,ready_at)
     values ($1,$2,$3,$4,'invoice.png','image/png',$5,now())`,
    [home.id, id, home.conversation, home.owner.id, png.length],
  );
  return id;
};

test('PH-W7 · who looked at a customer, a chat, a file, a download and a list is noted with the name and the time', async () => {
  const home = await staffed();
  const { id, owner, rep, contact } = home;
  await listContacts(rep.id, id, {});
  await readContact(rep.id, id, contact);
  await home.chat(rep);
  const file = await fileIn(home);
  await viewAttachment(rep.id, id, file, null);
  await reportRecords(owner.id, id, recordFilters.parse({ measure: 'enquiries' }));
  const { id: made } = await actExports(owner.id, id, {
    ...{ action: 'request', kind: 'customers', filters: { grain: 'day' }, fullContacts: false },
  });
  await work({ 'export.build': buildExport });
  await openExport(owner.id, id, made);

  expect(await linesOf(owner, id)).toEqual([
    'Olive Owner · export · customers',
    'Olive Owner · list · records',
    'Rana Rep · file · invoice.png',
    'Rana Rep · conversation · Bicycle buyer',
    'Rana Rep · customer · Bicycle buyer',
    'Rana Rep · list · customers',
  ]);
  const [{ at, customer, chat }] = (await look(owner, id, { kind: 'file' })).rows;
  expect(Math.abs(Date.now() - Date.parse(at))).toBeLessThan(60_000);
  expect([customer, chat]).toEqual([contact, home.conversation]);
});

test('PH-W7 · the lists of sales, results and reminders note who opened them, and leave no line while they name nobody', async () => {
  const home = await staffed();
  const { id, owner, rep, contact } = home;
  const today = new Date().toISOString().slice(0, 10);
  const snapshot = crypto.randomUUID();
  await asOwner(
    `insert into report_snapshots (workspace_id,id,kind,local_day,time_zone,starts_at,ends_at,totals,config,rows)
     values ($1,$2,'day',$3::date,'UTC',$3::date::timestamp at time zone 'UTC',($3::date+1)::timestamp at time zone 'UTC','{}',$4,$5)`,
    [
      ...[id, snapshot, today, JSON.stringify({ attendance: { shifts: false }, replies: {} })],
      JSON.stringify([{ kind: 'work', waits: [], deals: [], hours: [] }]),
    ],
  );
  const birthday = crypto.randomUUID();
  await asOwner(
    `insert into custom_fields (workspace_id,id,key,label_en,label_ar,type,position)
     values ($1,$2,'birthday','Birthday','Birthday','date',90)`,
    [id, birthday],
  );
  const step = { days: 0, at: '09:00', acts: 'task', en: 'Hello', ar: 'مرحبا', templates: {} };
  const reminder = (trigger: object) =>
    reminderAction.parse({
      ...{ action: 'preview', name: 'A reminder', untilPaid: false, channels: [], steps: [step], ...trigger },
    });
  // Who has no such date yet is named as left out, so only a reminder about unpaid orders finds nobody at first.
  let asked = reminder({ trigger: 'unpaid', field: null });
  const beside = [
    () => readConversions(owner.id, id, conversionFilters.parse({})),
    () => readSaved(owner.id, id, savedFilters.parse({ day: today })),
    () => readRepairs(owner.id, id),
    () => readOwnerRequests(owner.id, id),
    () => reminderSettings(owner.id, id, asked),
  ];
  for (const read of beside) await read();
  expect(await linesOf(owner, id)).toEqual([]);

  const [product] = await home.query<{ id: string }>('select id from products order by sku limit 1');
  const { ref, offer } = await home.offer(await home.deal('Bicycle', rep), { product: product.id }, rep);
  const paid = { ref, orderId: 'shop-1', amount: offer.amount, currency: 'GBP' };
  expect(await home.event({ ...paid, event: 'payment' })).toBe('applied');
  await sell(rep, id, { action: 'ask-owner', ref, to: owner.id, reason: 'The owner sold it' });
  await asOwner(
    "insert into sales_issues (workspace_id,id,kind,subject,code,ref) values ($1,gen_random_uuid(),'payment',$2,'amount',$2)",
    [id, ref],
  );
  await asOwner(
    `insert into conversion_events (workspace_id,id,ref,name,event_id,place,state,reason,occurred_at,amount,currency)
     values ($1,gen_random_uuid(),$2,'Purchase',$2,'chat','failed','refused',now(),$3,'GBP')`,
    [id, ref, offer.amount],
  );
  await asOwner(
    `insert into contact_field_values (workspace_id,contact_id,field_id,date_value)
     values ($1,$2,$3,(now()+interval '3 days')::date)`,
    [id, contact, birthday],
  );
  asked = reminder({ trigger: 'date', field: birthday });
  const opened = async (read: () => Promise<unknown>) => {
    await asOwner('delete from record_views where workspace_id=$1', [id]);
    await read();
    return linesOf(owner, id);
  };
  const lists = ['conversions', 'saved', 'payments', 'owners', 'reminders'];
  for (const [at, read] of beside.entries())
    expect(await opened(read)).toEqual([`Olive Owner · list · ${lists[at]}`]);
  expect(await opened(() => orderEvidence(owner.id, id, ref))).toEqual([
    'Olive Owner · customer · Bicycle buyer',
  ]);
  expect(await opened(() => resultRecords(owner.id, id, listFilters.parse({ figure: 'deals' })))).toEqual([
    'Olive Owner · list · results',
  ]);
  const about = { snapshot, side: 'present', figure: 'deals' };
  expect(await opened(() => savedRecords(owner.id, id, savedListFilters.parse(about)))).toEqual([
    'Olive Owner · list · saved',
  ]);
  const month = { figure: 'orders', period: 'month', day: today };
  expect(await opened(() => targetOrders(owner.id, id, targetOrderFilters.parse(month)))).toEqual([
    'Olive Owner · list · targets',
  ]);
  // Somebody who is turned away has seen nothing.
  await expect(readRepairs(rep.id, id)).rejects.toMatchObject({ status: 403 });
  expect(await opened(() => readOwnerRequests(rep.id, id).catch(() => null))).toEqual([]);
});

test('PH-W7 · the same person at the same record counts once in a quarter of an hour, and again in the next', async () => {
  const home = await staffed();
  const { id, owner, rep, contact } = home;
  const count = async () => (await look(owner, id, { kind: 'customer' })).rows.length;
  await Promise.all(Array.from({ length: 4 }, () => readContact(rep.id, id, contact)));
  const first = await count();
  const { rows } = await asOwner(
    'select count(distinct quarter)::int n from record_views where workspace_id=$1',
    [id],
  );
  expect(rows).toEqual([{ n: first }]);
  await asOwner(
    "update record_views set quarter=quarter-interval '15 minutes',viewed_at=viewed_at-interval '15 minutes' where workspace_id=$1",
    [id],
  );
  await readContact(rep.id, id, contact);
  expect(await count()).toBe(first + 1);
  await readContact(owner.id, id, contact);
  expect(await count()).toBe(first + 2);
});

test('PH-W7 · an owner finds the lines of one person, one kind, one customer and some days, a page at a time', async () => {
  const home = await staffed();
  const { id, owner, rep, contact } = home;
  const other = crypto.randomUUID();
  await asOwner("insert into contacts (workspace_id,id,name) values ($1,$2,'Bell buyer')", [id, other]);
  await readContact(rep.id, id, contact);
  await home.chat(rep);
  await viewAttachment(owner.id, id, await fileIn(home), null);
  await listContacts(owner.id, id, {});
  await asOwner(
    `insert into record_views (workspace_id,viewer,kind,subject,viewed_at,quarter)
     select $1,$2,'customer',$3,timestamptz '2026-03-10 12:00Z'+make_interval(hours=>n),timestamptz '2026-03-10 12:00Z'+make_interval(hours=>n)
     from generate_series(0,59) n`,
    [id, rep.id, other],
  );
  expect(await linesOf(owner, id, { customer: contact })).toEqual([
    'Olive Owner · file · invoice.png',
    'Rana Rep · conversation · Bicycle buyer',
    'Rana Rep · customer · Bicycle buyer',
  ]);
  expect((await look(owner, id, { customer: contact })).customer).toBe('Bicycle buyer');
  expect(await linesOf(owner, id, { person: owner.id })).toEqual([
    'Olive Owner · list · customers',
    'Olive Owner · file · invoice.png',
  ]);
  expect(await linesOf(owner, id, { kind: 'conversation' })).toEqual([
    'Rana Rep · conversation · Bicycle buyer',
  ]);
  // The shop is in UTC, so the tenth holds twelve of the sixty hours.
  expect((await look(owner, id, { from: '2026-03-10', through: '2026-03-10' })).rows).toHaveLength(12);
  const first = await look(owner, id, { from: '2026-03-10', through: '2026-03-20' });
  expect(first.rows).toHaveLength(50);
  const rest = await look(owner, id, { from: '2026-03-10', through: '2026-03-20', cursor: first.next });
  expect([rest.rows.length, rest.next]).toEqual([10, null]);
  expect(new Set([...first.rows, ...rest.rows].map((row) => row.id)).size).toBe(60);
});

test('PH-W7 · only an owner reads the list, and that is noted too', async () => {
  const { id, owner, rep, join } = await staffed();
  const lead = await person('Lina Lead');
  await join(lead, 'manager');
  for (const one of [rep, lead]) {
    await expect(look(one, id)).rejects.toMatchObject({ status: 403 });
    await expect(actViews(one.id, id, { action: 'keep', months: 1 })).rejects.toMatchObject({ status: 403 });
  }
  await look(owner, id);
  const { rows } = await readActivity(owner.id, id, activityFilters.parse({ topic: 'access' }));
  expect(rows.map(({ did }) => did)).toContain('viewsOpened');
});

test('PH-W7 · a program of the client is named by its key', async () => {
  const { id, owner, contact } = await staffed();
  const { secret } = await developers(
    owner.id,
    id,
    developerAction.parse({ action: 'new-key', name: 'Stock sheet', scopes: ['contacts:read'], days: null }),
  );
  const ask = (one?: string) =>
    readClient(
      new Request('http://127.0.0.1/api/v1/contacts', { headers: { authorization: `Bearer ${secret}` } }),
      'contacts',
      one,
    );
  await ask();
  await ask(contact);
  expect(await linesOf(owner, id, { person: 'programs' })).toEqual([
    'Stock sheet · customer · Bicycle buyer',
    'Stock sheet · list · customers',
  ]);
});

test('PH-W7 · the lines end after six months or when the business says, and a shorter time ends them at once', async () => {
  const { id, owner, contact } = await staffed();
  const age = async (months: number) =>
    asOwner(
      `insert into record_views (workspace_id,viewer,kind,subject,viewed_at,quarter)
       values ($1,$2,'customer',$3,now()-make_interval(months=>$4,days=>1),now()-make_interval(months=>$4,days=>1))`,
      [id, owner.id, contact, months],
    );
  const held = async () => (await look(owner, id, { kind: 'customer' })).rows.length;
  for (const months of [1, 4, 7, 13]) await age(months);
  expect((await look(owner, id)).months).toBe(6);
  // The daily round reaches a business that has set no rule at all.
  await scheduleRetention(Date.now() + 40 * 24 * 3600_000);
  await work({ 'retention.run': applyRetention });
  expect(await held()).toBe(2);

  expect(viewAction.safeParse({ action: 'keep', months: 0 }).success).toBe(false);
  expect(viewAction.safeParse({ action: 'keep', months: 25 }).success).toBe(false);
  await actViews(owner.id, id, viewAction.parse({ action: 'keep', months: 3 }));
  expect(await held()).toBe(1);
  expect((await look(owner, id)).months).toBe(3);
  // The rules for files and people stand beside it, and neither one changes the other.
  await businessData(owner.id, id, dataAction.parse({ action: 'keep', files: 12, people: null }));
  expect((await look(owner, id)).months).toBe(3);
  const kept = await businessData(owner.id, id);
  expect(kept).toMatchObject({ keep: { files: 12, people: null } });
  const { rows } = await readActivity(owner.id, id, activityFilters.parse({ topic: 'settings' }));
  expect(rows.map(({ did }) => did)).toContain('viewsKept');
});

test('PH-W7 · erasing a customer leaves a line without a name, and the lines never held one', async () => {
  const { id, owner, rep, contact } = await staffed();
  await readContact(rep.id, id, contact);
  const { rows: stored } = (await asOwner('select t::text held from record_views t where workspace_id=$1', [
    id,
  ])) as {
    rows: { held: string }[];
  };
  expect(stored.map(({ held }) => held).join()).not.toContain('Bicycle buyer');
  await businessData(owner.id, id, dataAction.parse({ action: 'forget', contact }));
  await work({ 'customer.forget': forgetCustomer });
  const [line] = (await look(owner, id, { kind: 'customer' })).rows;
  expect(line).toMatchObject({ person: 'Rana Rep', customer: null, about: null });
});

test('PH-W7 · an id written in capitals names the same record, so nobody hides what they opened', async () => {
  const home = await staffed();
  const { id, owner, rep, contact, conversation } = home;
  const file = await fileIn(home);
  for (const as of [conversation, conversation.toUpperCase()]) await readConversation(rep.id, id, as);
  await viewAttachment(rep.id, id, file.toUpperCase(), null);
  // Not every file store sees capitals as a difference, so the name itself is looked at too.
  const named = `views-${crypto.randomUUID()}/`;
  await objectStore().put(`${named}A`.toUpperCase(), Buffer.from('x'), 'text/plain');
  expect(await objectStore().list(named)).toEqual([`${named}a`]);
  expect(await linesOf(owner, id, { customer: contact })).toEqual([
    'Rana Rep · file · invoice.png',
    'Rana Rep · conversation · Bicycle buyer',
  ]);
});

test('PH-W7 · the lines of a customer include those about a profile that was joined to theirs', async () => {
  const { id, owner, contact, conversation } = await staffed();
  const twin = crypto.randomUUID();
  await asOwner("insert into contacts (workspace_id,id,name) values ($1,$2,'Bicycle buyer twice')", [
    id,
    twin,
  ]);
  // Somebody without a chat of their own is not open to anyone yet.
  await asOwner('update conversations set contact_id=$2 where id=$1', [conversation, twin]);
  await readContact(owner.id, id, twin);
  await asOwner('update conversations set contact_id=$2 where id=$1', [conversation, contact]);
  await asOwner('update contacts set merged_into=$2 where id=$1', [twin, contact]);
  for (const one of [contact, twin])
    expect(await linesOf(owner, id, { customer: one })).toEqual([
      'Olive Owner · customer · Bicycle buyer twice',
    ]);
});

test('PH-W7 · an owner finds what support opened while it was let in', async () => {
  const { id, owner, rep, contact } = await staffed();
  await readContact(rep.id, id, contact);
  const helper = await operator('Sami Support');
  await asOwner(
    `insert into support_grants (workspace_id,operator_id,operator_name,reason,hours,approved_at,decided_by,expires_at)
     values ($1,$2,'Sami Support','A question about a chat',1,now(),$3,now()+interval '1 hour')`,
    [id, helper.id, owner.id],
  );
  await readContact(helper.id, id, contact);
  const { rows } = await look(owner, id, { person: 'support' });
  expect(rows.map(({ by, kind }) => [by, kind])).toEqual([['support', 'customer']]);
  // Support itself may not read who looked at what.
  await expect(look(helper, id)).rejects.toMatchObject({ status: 403 });
});

test('PH-W7 · the list of one customer stays quick in a business with many chats', async () => {
  const { id, owner, rep, contact } = await staffed();
  await asOwner(
    `with made as (insert into contacts (workspace_id,id,name) select $1,gen_random_uuid(),'Buyer '||n
       from generate_series(1,3000) n returning id)
     insert into conversations (workspace_id,id,contact_id,channel) select $1,gen_random_uuid(),id,'Demo inbox' from made`,
    [id],
  );
  await asOwner(
    `insert into record_views (workspace_id,viewer,kind,subject,quarter)
     select $1,$2,'conversation',id::text,now()-make_interval(mins=>15*n) from conversations,generate_series(1,5) n
     where workspace_id=$1`,
    [id, rep.id],
  );
  const began = Date.now();
  expect((await look(owner, id, { customer: contact })).rows).toHaveLength(5);
  expect((await look(owner, id)).rows).toHaveLength(50);
  expect(Date.now() - began).toBeLessThan(3000);
});

test('PH-W7 · a downloaded file is noted like an opened one, and figures without a name leave no line', async () => {
  const home = await staffed();
  const { id, owner } = home;
  await overview(owner.id, id, { grain: 'day' });
  expect(await linesOf(owner, id)).toEqual([]);
  const file = await fileIn(home);
  const { token } = await grantDownload(owner.id, id, file);
  await downloadAttachment(owner.id, id, file, token);
  expect(await linesOf(owner, id)).toEqual(['Olive Owner · file · invoice.png']);
});

test('PH-W7 · the alerts of every page and the profiles beside a customer note who was shown their names', async () => {
  const { id, owner, rep, contact, conversation } = await staffed();
  // A new member was given this chat, which is an alert already.
  await asOwner('delete from notifications where workspace_id=$1', [id]);
  await readWorkspace(rep.id, id);
  await readMatches(rep.id, id, contact);
  expect(await linesOf(owner, id)).toEqual([]);
  await asOwner(
    "insert into notifications (workspace_id,id,user_id,kind,conversation_id) values ($1,gen_random_uuid(),$2,'claim',$3)",
    [id, rep.id, conversation],
  );
  const twin = crypto.randomUUID();
  await asOwner("insert into contacts (workspace_id,id,name) values ($1,$2,'Bell buyer')", [id, twin]);
  await asOwner(
    "insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,gen_random_uuid(),$2,'Demo inbox',$3)",
    [id, twin, rep.id],
  );
  for (const one of [contact, twin])
    await asOwner(
      `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
       values ($1,gen_random_uuid(),$2,'phone','+447700900321',now())`,
      [id, one],
    );
  expect((await readWorkspace(rep.id, id)).active?.id).toBe(id);
  await readMatches(rep.id, id, contact);
  expect((await linesOf(owner, id)).sort()).toEqual([
    'Rana Rep · list · alerts',
    'Rana Rep · list · matches',
  ]);
});

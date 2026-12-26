import { cp } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { act, sell } from './commerce';
import { fakeChatwoot } from './fake-chatwoot';
import {
  channelKinds,
  lastRelease,
  oldBusiness,
  type OldBusiness,
  oldPerson,
  oldSchema,
  smallBusiness,
  typed,
  type Kind,
  type Person,
  type Staff,
  type Wire,
} from './old-release';
import { asOwner, operator } from './people';
import { unzip } from './unzip';
import { activityFilters, readActivity } from '../src/activity';
import { approvedAnswers } from '../src/ai/answers';
import { calibrations } from '../src/ai/calibration';
import { readReviews, reviewFilters } from '../src/ai/reviews';
import { aiSettings } from '../src/ai/settings';
import { listAttachments } from '../src/attachments';
import { branding } from '../src/branding';
import { broadcastAction, broadcasts, type BroadcastPreview, type Broadcasts } from '../src/broadcasts';
import { catchUp } from '../src/catch-up';
import { channelSettings } from '../src/channel-settings';
import { readCosts } from '../src/charges/costs';
import { readInvoices } from '../src/charges/invoices';
import { businessData } from '../src/closure';
import { conversationConsent } from '../src/consent';
import { customFields } from '../src/custom-fields';
import { database, scoped, type Transaction } from '../src/db';
import { developers } from '../src/developers';
import { digestFor } from '../src/digest';
import { actExports, exportAction, openExport, readExports } from '../src/exports';
import { inboxFilters, listInbox, readCounts } from '../src/inbox';
import { uuid } from '../src/http';
import { credentialsFor, integrations } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { labelAction, labels } from '../src/labels';
import { countWaiting } from '../src/live';
import { migrate } from '../src/migrations';
import { objectStore } from '../src/object-store';
import { readConsole } from '../src/operators';
import { listOffers } from '../src/offers';
import { historyFilters, outreachHistory, outreachSettings } from '../src/outreach-settings';
import { usualPermissions } from '../src/permissions';
import { readBilling } from '../src/billing';
import { tenantTables } from '../src/postgres';
import { changeContact, contactChange, listContacts, readContact, readConversation } from '../src/records';
import { readRepairs } from '../src/repair';
import { campaignNames, campaignReport } from '../src/reports/campaigns';
import { reportFilters } from '../src/reports/filters';
import { lossReport } from '../src/reports/losses';
import { overview } from '../src/reports/overview';
import { measureNames, recordFilters, reportRecords } from '../src/reports/records';
import { readRates } from '../src/reports/spend';
import { restoreWorkspace } from '../src/restore';
import { readSales, readSalesFilters } from '../src/sales';
import { savedReplies } from '../src/saved-replies';
import { savedViews } from '../src/saved-views';
import { salesStages } from '../src/stages';
import { supportAccess } from '../src/support';
import { handlers } from '../src/worker';
import { readWorkspace } from '../src/workspace';

/**
 * One database that the last release filled, opened by the code of today. The app itself brings it up to date when it
 * starts, and its own services then work on what they find. The tests go from looking to changing, in this order.
 */
test.setTimeout(180_000);

// The process keeps the database it opened, and an earlier spec file may have opened one here.
const held = globalThis as { crmDatabase?: ReturnType<typeof database> };
let others: typeof held.crmDatabase;

type Rows = Record<string, { rows: number; mark: string }>;
type Asks = { query: PGlite['query'] };
let server: Awaited<ReturnType<typeof fakeChatwoot>>;
let cycles: OldBusiness, school: OldBusiness;
let small: Awaited<ReturnType<typeof smallBusiness>>[];
let copy: string;
let columns: Record<string, string[]>;
let before: Rows;
let stuck: string;

/** What the upgrade rewrites on purpose. Everything else that the last release stored must come out as it went in. */
const rewritten: Record<string, string[]> = {
  broadcasts: ['audience'],
  contacts: ['profession', 'labels'],
  messages: ['actor'],
};
async function printed(db: Asks): Promise<Rows> {
  const found: Rows = {};
  for (const [table, names] of Object.entries(columns)) {
    const kept = names.filter((name) => !rewritten[table]?.includes(name)).map((name) => `r."${name}"`);
    const { rows } = await db.query<Rows[string]>(
      `select count(*)::int as rows,md5(coalesce(string_agg(one,'|' order by one),'')) mark
       from (select row(${kept.join()})::text one from "${table}" r) x`,
    );
    found[table] = rows[0];
  }
  return found;
}

/** An account on the stand-in message server, as the last release left it: it asked for messages and nothing else. */
function onServer(): Wire {
  const account = 500_000 + server.accounts.length;
  const token = `old-token-${account}`;
  server.accounts.push({ id: account, name: 'Old account' });
  server.users.push({
    id: account,
    email: `${account}@example.test`,
    access_token: token,
    accounts: new Set([account]),
  });
  const inboxes = new Map<Kind, number>();
  return {
    account,
    token,
    inbox(kind) {
      const types: Partial<Record<Kind, string>> = {
        whatsapp: 'Channel::Whatsapp',
        instagram: 'Channel::Instagram',
        messenger: 'Channel::FacebookPage',
        web: 'Channel::WebWidget',
        email: 'Channel::Email',
        telegram: 'Channel::Telegram',
        sms: 'Channel::Sms',
      };
      const { id } = server.addInbox(account, {
        name: `Old ${kind}`,
        channel_type: types[kind] ?? 'Channel::Api',
      });
      inboxes.set(kind, id);
      return id;
    },
    chat: (kind, contact) => server.chat(account, inboxes.get(kind)!, contact as never).id,
    message(chat, { text, incoming, at, status }) {
      const { id } = server.addMessage(
        server.conversations.find((one) => one.id === chat)!,
        {
          content: text,
          message_type: incoming ? 'incoming' : 'outgoing',
          created_at: new Date(at),
          status: status === 'unsure' ? 'sent' : (status ?? 'sent'),
        },
      );
      return id;
    },
  };
}

test.beforeAll(async ({}, testInfo) => {
  test.setTimeout(240_000);
  server = await fakeChatwoot('messaging-platform-token');
  process.env.CRM_CHATWOOT_URL = server.url;
  process.env.CRM_CHATWOOT_PLATFORM_TOKEN = 'messaging-platform-token';

  const folder = testInfo.outputPath('last-release');
  const db = await PGlite.create(folder);
  await oldSchema(db);
  const people = {} as Record<string, Person>;
  for (const name of [
    ...[
      'Olive Owner',
      'Mark Manager',
      'Lena Lead',
      'Adam Agent',
      'Cara Colleague',
      'Finn Finance',
      'Gus Gone',
    ],
    ...['Omar Owner', 'Mona Manager', 'Sami Colleague', 'Gada Gone', 'Many Shops'],
  ])
    people[name.split(' ').join('')] = await oldPerson(db, name);
  const staff: Staff = {
    owner: people.OliveOwner,
    manager: people.MarkManager,
    lead: people.LenaLead,
    agent: people.AdamAgent,
    colleague: people.CaraColleague,
    finance: people.FinnFinance,
    gone: people.GusGone,
  };
  cycles = await oldBusiness(db, {
    name: 'Hill Cycles',
    locale: 'en',
    currency: 'GBP',
    zone: 'UTC',
    staff,
    wire: onServer(),
    words: { professions: ['Cook', 'Bus driver'], customer: 'Sam Hill', item: 'City bicycle' },
  });
  // People of the first business work here too, each with other rights. Somebody who left there is still here.
  school = await oldBusiness(db, {
    name: 'مدرسة النهر للغات',
    locale: 'ar',
    currency: 'EGP',
    zone: 'Africa/Cairo',
    staff: {
      owner: people.OmarOwner,
      manager: people.MonaManager,
      lead: people.AdamAgent,
      agent: people.GusGone,
      colleague: people.SamiColleague,
      finance: people.OliveOwner,
      gone: people.GadaGone,
    },
    wire: onServer(),
    words: { professions: ['طباخ', 'سائق'], customer: 'سامي النيل', item: 'دورة لغة' },
  });
  // The team that a manager added there never reached the message server, and the attempt was given up.
  stuck = school.id;
  await db.query(
    `insert into jobs (workspace_id,kind,subject,run_at,attempts,failed_at,last_error)
     values ($1,'chatwoot.provision',$2,now()-interval '9 days',5,now()-interval '9 days','The server did not answer')`,
    [stuck, stuck],
  );
  small = [];
  for (let at = 0; at < 60; at++)
    small.push(await smallBusiness(db, people.ManyShops, at % 6 ? `Trade ${at % 7}` : null));
  // A removed customer is removed from the message server too.
  for (const { external } of [cycles.chats.erased, school.chats.erased])
    server.conversations.splice(
      server.conversations.findIndex(({ id }) => id === external),
      1,
    );

  const { rows } = await db.query<{ name: string; list: string[] }>(
    `select c.table_name::text name,array_agg(c.column_name::text order by c.ordinal_position) list
     from information_schema.columns c join information_schema.tables t using (table_schema,table_name)
     where c.table_schema='public' and t.table_type='BASE TABLE' and c.table_name not in ('jobs','schema_migrations')
     group by c.table_name`,
  );
  columns = Object.fromEntries(rows.map(({ name, list }) => [name, list]));
  before = await printed(db);
  await db.close();
  copy = testInfo.outputPath('copy');
  await cp(folder, copy, { recursive: true });

  others = held.crmDatabase;
  held.crmDatabase = undefined;
  process.env.STARTUP_DB = folder;
  await database();
  for (const { id, files } of [cycles, school])
    for (const file of [files.picture, files.voice])
      await objectStore().put(`${id}/${file}`, Buffer.from('12345678'), 'image/png');
});
test.afterAll(async () => {
  const { db } = (await held.crmDatabase) as { db: PGlite };
  await db.close();
  held.crmDatabase = others;
  process.env.STARTUP_DB = 'memory://';
  delete process.env.CRM_CHATWOOT_URL;
  delete process.env.CRM_CHATWOOT_PLATFORM_TOKEN;
  await server.close();
});

const open = async () => {
  const connection = await database();
  if (connection.mode === 'postgres') throw new Error('unreachable');
  return connection.db;
};
const query = async <T>(workspace: string, sql: string, args: unknown[] = []) =>
  (await scoped('', workspace, (tx) => tx.query<T>(sql, args))).rows;
const work = async (workspace: string, kinds = '%') => {
  for (let turn = 0; turn < 10; turn++) {
    await query(workspace, 'update jobs set run_at=now() where failed_at is null and kind like $1', [kinds]);
    if (!(await runJobs(handlers, 64))) break;
  }
};
const parts = ['owner', 'manager', 'lead', 'agent', 'colleague', 'finance', 'gone'] as const;
const nothing = new URLSearchParams();
// The days of the business that is furthest ahead, where it is tomorrow before it is in UTC.
const day = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const period = reportFilters(new URLSearchParams({ from: day(81), through: day(0) }));

const untouched = async () => {
  const db = await open();
  const now = await printed(db);
  for (const table of Object.keys(before)) expect(now[table], table).toEqual(before[table]);
};

test('PH-H8 · an upgrade loses no row and rewrites only what it says, and a second run changes nothing', async () => {
  expect(before.messages.rows).toBeGreaterThan(50);
  expect(before.session.rows).toBe(12);
  await untouched();
  const db = await open();
  const { rows } = await db.query<{ id: string }>('select id from schema_migrations where id>$1', [
    lastRelease,
  ]);
  expect(rows.length).toBeGreaterThan(10);
  const everything = async () =>
    (
      await db.query<{ all: string }>(`select md5(string_agg(x,'' order by x)) as all from (
    select 'f'||id||key x from custom_fields union all select 'v'||v::text from contact_field_values v
    union all select 'l'||l::text from labels l union all select 'h'||h::text from contact_labels h
    union all select 's'||s::text from sales_stages s union all select 'c'||c::text from message_charges c
    union all select 'j'||j::text from jobs j union all select 'd'||o::text from opportunities o
    union all select 'm'||m::text from messages m union all select 'b'||b::text from broadcasts b) y`)
    ).rows[0].all;
  const once = await everything();
  await db.transaction(migrate);
  expect(await everything()).toBe(once);
  await untouched();
  // Whoever planned a message is now named on it. The last release left that out.
  const { rows: planned } = await db.query('select actor from messages where outreach_id=$1', [
    cycles.plans.sent,
  ]);
  expect(planned).toEqual([{ actor: cycles.staff.agent.id }]);
});

test('PH-H8 · every id that the upgrade made is one the app accepts', async () => {
  const db = await open();
  const { rows: tables } = await db.query<{ name: string }>(
    "select relname as name from pg_class where relnamespace='public'::regnamespace and relkind='r' order by 1",
  );
  const refused = new Set<string>();
  let seen = 0;
  for (const { name } of tables) {
    // Also those that a list in JSON or a job names.
    const { rows } = await db.query<{ id: string }>(
      `select distinct x.found[1] id from "${name}" r cross join lateral
         regexp_matches(r::text,'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}','g') x(found)`,
    );
    seen += rows.length;
    for (const { id } of rows) if (!uuid.safeParse(id).success) refused.add(`${name}: ${id}`);
  }
  expect(seen).toBeGreaterThan(1000);
  expect([...refused]).toEqual([]);
});

test('PH-H8 · each kind of delivered message is counted once, and nothing else is', async () => {
  const { rows } = await (
    await open()
  ).query<{ text: string; exempt: string | null; country: string }>(
    `select m.text,c.exempt,c.country from message_charges c join messages m on (m.workspace_id,m.id)=(c.workspace_id,c.message_id)
     where c.workspace_id=$1 and m.text not in ('Yes, we do.','[removed]','') order by m.text`,
    [cycles.id],
  );
  expect(rows).toEqual([
    { text: 'A planned word', exempt: null, country: 'EG' },
    { text: 'From another tab', exempt: null, country: 'EG' },
    { text: 'From the shop phone', exempt: 'phone', country: 'EG' },
    { text: 'Reply that is delivered', exempt: null, country: 'EG' },
    { text: 'Reply that is read', exempt: null, country: 'EG' },
  ]);
});

test('PH-H8 · an account that failed to connect once still asks for the reports the new release needs', async () => {
  const db = await open();
  const { rows } = await db.query(
    "select workspace_id,failed_at,last_error,attempts,run_at>now() later from jobs where kind='chatwoot.provision' order by workspace_id",
  );
  expect(rows).toEqual(
    [cycles.id, stuck]
      .sort()
      .map((id) => ({ workspace_id: id, failed_at: null, last_error: null, attempts: 0, later: true })),
  );
});

test('PH-H8 · everyone still sees what they saw, on every page, and nobody sees more', async () => {
  const { id, staff, chats, files } = cycles;
  const named = new Map(
    Object.entries(chats).flatMap(([name, chat]) => [chat].flat().map((one) => [one.conversation, name])),
  );
  // Written down by running the last release on this same business. A supervisor now also sees a chat without a team
  // that one of their people holds.
  const shared = ['closed', 'erased', 'imported', 'reader', 'refuser', 'stranger', 'waiting'];
  const all = [...shared, 'left', 'others', 'others', 'others', 'others', 'sale', 'south', 'walkIn'];
  const expected = {
    owner: all,
    manager: all,
    lead: [...shared, 'sale', 'walkIn'],
    agent: [...shared, 'sale', 'walkIn'],
    colleague: [...shared, 'south'],
    finance: null,
    gone: null,
  };
  const denied = { status: 403 };
  for (const part of parts) {
    const { id: who } = staff[part];
    const inbox = listInbox(who, id, inboxFilters(nothing));
    if (expected[part])
      expect((await inbox).rows.map((row) => named.get(row.conversation)).sort(), part).toEqual(
        [...expected[part]].sort(),
      );
    else await expect(inbox, part).rejects.toMatchObject(denied);
  }

  // For the pages it had, the last release let in the same people.
  const leads = ['owner', 'manager', 'lead'];
  const desk = [...leads, 'agent', 'colleague'];
  const everyone = [...desk, 'finance'];
  type Reader = [name: string, may: string[], read: (who: string) => Promise<unknown>];
  const readers: Reader[] = [
    ['workspace', everyone, (who) => readWorkspace(who, id)],
    ['counts', desk, (who) => readCounts(who, id)],
    ['waiting', everyone, (who) => countWaiting(who, id)],
    ['chat', desk, (who) => readConversation(who, id, chats.imported.conversation)],
    ['erased chat', desk, (who) => readConversation(who, id, chats.erased.conversation)],
    ['closed chat', desk, (who) => readConversation(who, id, chats.closed.conversation)],
    ['files', [...leads, 'agent'], (who) => listAttachments(who, id, chats.sale.conversation)],
    ['consent', [...leads, 'agent'], (who) => conversationConsent(who, id, chats.sale.conversation)],
    ['offers', [...leads, 'agent'], (who) => listOffers(who, id, { conversation: chats.sale.conversation })],
    ['customers', desk, (who) => listContacts(who, id, {})],
    ['customer', desk, (who) => readContact(who, id, chats.erased.contact)],
    ['fields', desk, (who) => customFields(who, id)],
    ['labels', desk, (who) => labels(who, id)],
    ['stages', leads, (who) => salesStages(who, id)],
    ['sales', everyone, (who) => readSales(who, id, readSalesFilters(nothing))],
    ['report', leads, (who) => overview(who, id, period)],
    ['losses', leads, (who) => lossReport(who, id, period)],
    ['campaigns', leads, (who) => campaignReport(who, id, period)],
    ['campaign names', leads, (who) => campaignNames(who, id)],
    ['rates', leads, (who) => readRates(who, id)],
    ['costs', leads, (who) => readCosts(who, id)],
    ['invoices', leads, (who) => readInvoices(who, id)],
    ['broadcasts', leads, (who) => broadcasts(who, id)],
    ['follow-ups', leads, (who) => outreachSettings(who, id)],
    ['follow-up list', leads, (who) => outreachHistory(who, id, historyFilters.parse({ view: 'history' }))],
    ['views', desk, (who) => savedViews(who, id)],
    ['replies', desk, (who) => savedReplies(who, id)],
    ['reviews', leads, (who) => readReviews(who, id, reviewFilters.parse({}))],
    ['answers', desk, (who) => approvedAnswers(who, id)],
    ['calibration', leads, (who) => calibrations(who, id)],
    ['exports', [...leads, 'finance'], (who) => readExports(who, id)],
    ['repairs', [...leads, 'finance'], (who) => readRepairs(who, id)],
    ['activity', ['owner'], (who) => readActivity(who, id, activityFilters.parse({}))],
    ['channels', ['owner'], (who) => channelSettings(who, id)],
    ['connections', ['owner'], (who) => integrations(who, id)],
    ['developers', ['owner'], (who) => developers(who, id)],
    ['branding', ['owner'], (who) => branding(who, id)],
    ['data', ['owner'], (who) => businessData(who, id)],
    ['billing', ['owner'], (who) => readBilling(who, id)],
    ['assistant', leads, (who) => aiSettings(who, id)],
    ['support', ['owner'], (who) => supportAccess(who, id)],
    ['daily mail', everyone, (who) => digestFor(who, id)],
    ...measureNames.map((measure): Reader => [
      `records of ${measure}`,
      leads,
      (who) => reportRecords(who, id, recordFilters.parse({ measure, from: day(81), through: day(0) })),
    ]),
  ];
  const opened: Record<string, string> = {};
  for (const [name, , read] of readers) {
    const may: string[] = [];
    for (const part of parts)
      await read(staff[part].id).then(
        () => may.push(part),
        (error) => {
          if (![403, 404].includes(error.status)) may.push(`${part} broke: ${error.message}`);
        },
      );
    opened[name] = may.join(' ');
  }
  expect(opened).toEqual(Object.fromEntries(readers.map(([name, may]) => [name, may.join(' ')])));
  expect(
    (await listAttachments(staff.agent.id, id, chats.sale.conversation)).map((file) => file.id).sort(),
  ).toEqual([files.picture, files.voice].sort());
  const visitor = await operator('Olga Operator');
  await readConsole(visitor.id);
  await expect(readWorkspace(visitor.id, id)).rejects.toMatchObject(denied);

  // The other business reads as well, and what a person may do in one says nothing about the other.
  for (const part of ['owner', 'manager', 'lead', 'agent', 'colleague'] as const) {
    const { rows } = await listInbox(school.staff[part].id, school.id, inboxFilters(nothing));
    for (const { conversation } of rows)
      await readConversation(school.staff[part].id, school.id, conversation);
    expect(rows.length).toBeGreaterThan(7);
  }
  await expect(listInbox(staff.owner.id, school.id, inboxFilters(nothing))).rejects.toMatchObject(denied);
  await expect(readWorkspace(staff.manager.id, school.id)).rejects.toMatchObject(denied);
});

test('PH-H8 · the rights of people who were there are as wide as before, and no wider', async () => {
  for (const { id, staff } of [cycles, school]) {
    const { rows } = await (
      await open()
    ).query<{ user_id: string; permissions: string[]; deputy: boolean }>(
      'select user_id,permissions,deputy from memberships where workspace_id=$1',
      [id],
    );
    const roles = {
      owner: 'owner',
      manager: 'manager',
      lead: 'manager',
      agent: 'agent',
      colleague: 'agent',
      finance: 'finance',
      gone: 'agent',
    };
    for (const part of parts)
      expect(
        rows.find(({ user_id }) => user_id === staff[part].id),
        part,
      ).toMatchObject({
        permissions: usualPermissions(roles[part]),
        deputy: false,
      });
  }
  const { id, staff } = cycles;
  const ask = (who: Person, kind: string) =>
    actExports(who.id, id, exportAction.parse({ action: 'request', kind }));
  await ask(staff.manager, 'customers');
  await ask(staff.finance, 'sales');
  await expect(ask(staff.finance, 'customers')).rejects.toMatchObject({ status: 403 });
  await expect(ask(staff.agent, 'sales')).rejects.toMatchObject({ status: 403 });
  await expect(ask(staff.gone, 'sales')).rejects.toMatchObject({ status: 403 });
  await expect(
    act(staff.manager, id, { action: 'member', member: staff.agent.id, role: 'manager' }),
  ).rejects.toMatchObject({ status: 403 });
  // An invitation from before the upgrade still lets its reader in.
  const guest = await operator('Gina Guest');
  await asOwner('update "user" set email=$2 where id=$1', [guest.id, `invited-${id}@example.test`]);
  await act({ ...guest, email: `invited-${id}@example.test` }, id, {
    action: 'join',
    token: cycles.invitation,
  });
  expect((await readWorkspace(guest.id, id)).active).toMatchObject({ role: 'manager' });
});

test('PH-H8 · the old profession reads, changes and saves through the customer page in every business', async () => {
  const change = async (who: Person, id: string, contact: string, value: string | null) => {
    const { contact: was } = await readContact(who.id, id, contact);
    const field = (await customFields(who.id, id)).rows.find(({ key }) => key === 'profession')!;
    await changeContact(
      who.id,
      id,
      contact,
      contactChange.parse({
        action: 'profile',
        revision: was.updated_at,
        name: was.name,
        country: was.country ?? '',
        language: was.language ?? '',
        interests: was.interests,
        fields: { [field.id]: value },
      }),
    );
    return was;
  };
  const held = async (who: Person, id: string, contact: string) =>
    (await readContact(who.id, id, contact)).contact.fields.map(({ value }) => value);

  for (const { id, contact, profession } of small) {
    const owner = { id: await ownerOf(id) } as Person;
    if (!profession) {
      expect((await customFields(owner.id, id)).rows).toEqual([]);
      continue;
    }
    expect(await held(owner, id, contact)).toEqual([profession]);
    await change(owner, id, contact, 'Something else');
    expect(await held(owner, id, contact)).toEqual(['Something else']);
  }
  for (const { id, staff, chats, words } of [cycles, school]) {
    const [cook, driver] = words.professions;
    expect(await held(staff.owner, id, chats.sale.contact)).toEqual([cook]);
    expect(await held(staff.owner, id, chats.south.contact)).toEqual([driver]);
    expect((await held(staff.owner, id, chats.waiting.contact)).filter(Boolean)).toEqual([]);
    expect((await held(staff.owner, id, chats.erased.contact)).filter(Boolean)).toEqual([]);
    const was = await change(staff.agent, id, chats.closed.contact, driver);
    expect(await held(staff.agent, id, chats.closed.contact)).toEqual([driver]);
    await change(staff.agent, id, chats.closed.contact, null);
    expect((await held(staff.agent, id, chats.closed.contact)).filter(Boolean)).toEqual([]);
    await change(staff.agent, id, chats.closed.contact, was.fields[0].value as string);
  }
});
const ownerOf = async (id: string) =>
  (await query<{ user_id: string }>(id, 'select user_id from memberships'))[0].user_id;

test('PH-H8 · every label that people typed can be used like one made today', async () => {
  for (const { id, staff, chats } of [cycles, school]) {
    const { id: owner } = staff.owner;
    const has = async (contact: string) =>
      (await readContact(owner, id, contact)).contact.labels.map((label) => label.id).sort();
    const define = (data: object) => labels(owner, id, labelAction.parse(data));
    const tap = (action: string, label: string) =>
      changeContact(staff.agent.id, id, chats.stranger.contact, contactChange.parse({ action, label }));
    const { rows } = await labels(owner, id);
    const plain = (text: string) => text.replace(/\s+/g, ' ').toLowerCase();
    const wanted = [...typed.first, typed.long].map(plain);
    expect(rows.map(({ name }) => plain(name)).sort()).toEqual([...wanted].sort());
    const at = (names: string[]) =>
      names.map((name) => rows.find((row) => plain(row.name) === plain(name))!.id).sort();
    expect(await has(chats.sale.contact)).toEqual(at(typed.first));
    expect(await has(chats.reader.contact)).toEqual(at(typed.second));
    expect(await has(chats.south.contact)).toEqual(at(typed.third));
    expect(await has(chats.erased.contact)).toEqual([]);

    for (const { id: label, name } of rows) {
      const now = async () => (await labels(owner, id)).rows.find((row) => row.id === label)!;
      const holders = (await listContacts(owner, id, { label })).rows.map((row) => row.id).sort();
      const people = [chats.sale, chats.reader, chats.south].map(({ contact }) => contact);
      const expected = [];
      for (const contact of people) if ((await has(contact)).includes(label)) expected.push(contact);
      expect(holders, name).toEqual(expected.sort());
      await tap('add-label', label);
      expect(await has(chats.stranger.contact), name).toEqual([label]);
      const chosen = await listInbox(owner, id, inboxFilters(new URLSearchParams({ label })));
      expect(
        chosen.rows.map(({ conversation }) => conversation),
        name,
      ).toContain(chats.stranger.conversation);
      await tap('remove-label', label);
      expect(await has(chats.stranger.contact), name).toEqual([]);
      // Another colour leaves the name alone, whatever the rules for new names say now.
      await define({
        action: 'change',
        id: label,
        revision: (await now()).revision,
        name,
        colour: '#123456',
      });
      expect(await now(), name).toMatchObject({ name, colour: '#123456' });
      await define({ action: 'archive', id: label });
      await define({ action: 'restore', id: label });
      const { revision, colour } = await now();
      await define({ action: 'change', id: label, revision, name: `New ${label}`, colour });
      expect(await now()).toMatchObject({ name: `New ${label}`, archived: false });
      await define({
        action: 'change',
        id: label,
        revision: (await now()).revision,
        name: name.slice(0, 40).replace(/ \/|,/g, ''),
        colour,
      });
      expect(holders, name).toEqual(
        (await listContacts(owner, id, { label })).rows.map((row) => row.id).sort(),
      );
    }
    // A new name keeps to the rules, also on a label that had a longer one.
    const [{ id: label, revision, colour }] = (await labels(owner, id)).rows;
    await expect(
      define({ action: 'change', id: label, revision, name: `${typed.long} more`, colour }),
    ).rejects.toMatchObject({ status: 400 });
    // An agent puts labels on customers, and changes none.
    await expect(
      labels(staff.agent.id, id, labelAction.parse({ action: 'archive', id: rows[0].id })),
    ).rejects.toMatchObject({ status: 403 });
  }
});

test('PH-H8 · deals stand in the stage they stood in, and the figures are those of the last release', async () => {
  for (const { id, staff, deals } of [cycles, school]) {
    const { rows } = await (
      await open()
    ).query<{ id: string; stage: string; kind: string; qualified: boolean }>(
      `select o.id,o.stage,s.kind,o.qualified_at is not null qualified from opportunities o
       join sales_stages s on (s.workspace_id,s.id)=(o.workspace_id,o.stage_id) where o.workspace_id=$1`,
      [id],
    );
    expect(rows).toHaveLength(Object.keys(deals).length);
    for (const { stage, kind } of rows) expect(kind).toBe(stage);
    // Judged by what happened: an interest that was written down, or an offer. A deal lost while new never was one.
    const plain = ['new', 'lost', 'walked in'];
    expect(
      Object.entries(deals)
        .filter(([, deal]) => !rows.find((row) => row.id === deal)!.qualified)
        .map(([name]) => name)
        .sort(),
    ).toEqual([...plain].sort());

    const report = await overview(staff.owner.id, id, period);
    // Written down by running the last release on this same business. That one left out the deal that was paid after 40
    // days, which counts since a report asks only whether a deal was paid by its last day.
    expect(report.conversion).toMatchObject({ opportunities: 14, converted: 6, provisional: 11 });
    expect(report.receipts).toMatchObject([{ orders: 7, netMinor: '265000' }]);
    expect(report.kinds).toEqual({ initial: 6, renewal: 1, top_up: 0, repeat: 6 });
    expect(report.enquiries).toBe(13);
    expect(report.firstReply.replies).toBe(5);
    for (const part of ['owner', 'finance', 'agent'] as const) {
      const sales = await readSales(staff[part].id, id, readSalesFilters(nothing));
      expect(sales.money).toMatchObject([
        {
          pipeline: 90000,
          pipelineDeals: 2,
          pending: 45000,
          pendingDeals: 1,
          gross: 315000,
          refunds: 50000,
          orders: 7,
        },
      ]);
      expect(sales.stages).toEqual({
        New: 2,
        Interested: 3,
        'Offer sent': 1,
        'Awaiting payment': 1,
        Paid: 2,
        Active: 1,
        Fulfilled: 3,
        Lost: 2,
      });
    }
  }
  // A saved view that names an old stage still opens, and a deal still moves.
  const { id, staff, deals } = cycles;
  const view = (await savedViews(staff.agent.id, id)).find(({ name }) => name === 'Offers out')!;
  const offered = await listInbox(
    staff.agent.id,
    id,
    inboxFilters(new URLSearchParams(view.filters as unknown as Record<string, string>)),
  );
  expect(offered.rows.map(({ conversation }) => conversation)).toEqual([cycles.chats.sale.conversation]);
  await act(staff.agent, id, { action: 'stage', opportunity: deals.new, stage: 'Interested' });
  await act(staff.agent, id, { action: 'undo-stage', opportunity: deals.new });
});

test('PH-H8 · a saved broadcast still chooses the same people', async () => {
  for (const { id, staff, broadcasts: saved, channels, chats } of [cycles, school]) {
    const { rows } = (await broadcasts(staff.owner.id, id)) as Broadcasts;
    const preview = async (key: keyof typeof saved) => {
      const row = rows.find((one) => one.id === saved[key])!;
      return (await broadcasts(
        staff.owner.id,
        id,
        broadcastAction.parse({
          action: 'preview',
          name: row.name,
          channel: channels.whatsapp,
          audience: row.audience,
          due: row.due,
          perMinute: row.perMinute,
          en: null,
          ar: null,
          templates: {
            en: { name: 'spring_offer', values: { 1: 'name' } },
            ar: { name: 'spring_offer', values: { 1: 'name' } },
          },
        }),
      )) as BroadcastPreview;
    };
    expect(rows).toHaveLength(6);
    // Of the five who are named by profession, two have a WhatsApp chat and agreed, one of them withdrew.
    const chosen = await preview('chosen');
    expect(chosen.reach).toBe(2);
    expect(chosen.optedOut).toBe(1);
    expect((await preview('sent')).reach).toBe(1);
    expect((await preview('nobody')).matched).toBe(0);
    expect((await preview('everyone')).reach).toBe(3);
    // It named each spelling, so joining them adds nobody. Two of the three write on this channel.
    expect((await preview('labelled')).matched).toBe(2);
    expect((await preview('strange')).matched).toBe(0);
    expect(chats.reader.contact).toBeTruthy();
  }
});

test('PH-H8 · a planned message goes or stops as it would have, and an old chat can be answered', async () => {
  for (const { id, staff, chats, plans } of [cycles, school]) {
    await work(id, 'outreach.send');
    await work(id, 'message.send');
    const plan = async (key: keyof typeof plans) =>
      (
        await query<{ state: string; reason: string | null }>(
          id,
          'select state,reason from outreach where id=$1',
          [plans[key]],
        )
      )[0];
    // The old release had a payment of this customer to check, so a word about buying waits until that is done.
    expect(await plan('goes')).toEqual({ state: 'scheduled', reason: 'paymentInReview' });
    const [{ id: payment }] = await query<{ id: string }>(
      id,
      "select id from manual_payments where state='waiting'",
    );
    await sell(staff.owner, id, {
      action: 'review-payment',
      payment,
      approve: false,
      reason: 'No such money',
    });
    await work(id, 'outreach.send');
    await work(id, 'message.send');
    expect(await plan('goes')).toEqual({ state: 'sent', reason: null });
    expect(await plan('stops')).toEqual({ state: 'stopped', reason: 'replied' });
    const heard = () =>
      server.messages.filter(({ conversation_id }) => conversation_id === chats.sale.external);
    expect(heard().filter(({ content }) => content === 'As you asked, a word from us.')).toHaveLength(1);

    const { latest } = await readConversation(staff.agent.id, id, chats.sale.conversation);
    const { id: reply } = await act(staff.agent, id, {
      action: 'reply',
      conversation: chats.sale.conversation,
      text: 'Yes, in blue as well.',
      lastMessage: latest,
      request: crypto.randomUUID(),
    });
    await work(id, 'message.send');
    expect(await query(id, 'select state,failure from messages where id=$1', [reply])).toEqual([
      { state: 'sent', failure: null },
    ]);
    expect(heard().filter(({ content }) => content === 'Yes, in blue as well.')).toHaveLength(1);
  }
});

test('PH-H8 · old connections open with the secrets they had, and reading every chat again adds nothing twice', async () => {
  for (const { id } of [cycles, school]) {
    const count = async () => (await query<{ n: number }>(id, 'select count(*)::int n from messages'))[0].n;
    const was = await count();
    const { secrets } = (await scoped('', id, (tx) => credentialsFor(tx, id, 'chatwoot', 'api')))!;
    expect(secrets).toEqual([expect.stringMatching(/^old-token-/)]);
    await catchUp({ workspace_id: id } as never);
    await work(id);
    expect(await count()).toBe(was);
    const { rows } = await (
      await open()
    ).query('select failed_at from jobs where workspace_id=$1 and kind=$2', [id, 'chatwoot.provision']);
    expect(rows).toEqual([]);
  }
  const asked = server.items.webhooks.map(({ subscriptions }) => subscriptions);
  expect(asked).toHaveLength(2);
  for (const events of asked) expect(events).toContain('conversation_typing_on');
});

test('PH-H8 · the business can take its data away after the upgrade', async () => {
  const { id, staff, words } = school;
  await actExports(staff.owner.id, id, { action: 'business' });
  await work(id, 'export.build');
  const { rows } = await readExports(staff.owner.id, id);
  const made = rows.filter(({ kind }) => kind === 'business').sort((a, b) => a.part - b.part);
  expect(made.map(({ state }) => state)).toEqual(['ready', 'ready']);
  const file = unzip((await openExport(staff.owner.id, id, made[0].id)).bytes);
  const lines = (name: string) =>
    file[`${name}.jsonl`]
      .toString()
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  const values = lines('contact_field_values').map(({ text_value }) => text_value);
  for (const word of words.professions) expect(values).toContain(word);
  expect(lines('sales_stages')).toHaveLength(8);
  for (const table of ['contacts', 'conversations', 'opportunities', 'orders'])
    expect(lines(table), table).toHaveLength(
      (await query<{ n: number }>(id, `select count(*)::int n from ${table}`))[0].n,
    );
});

/**
 * Hands everything to an owner whom row security binds, as `docs/POSTGRES.md` allows. A step that forgets to lift it would
 * change no row and say nothing. PostgreSQL lets such an owner give functions away only to roles prepared for that.
 */
async function ordinaryOwner(db: PGlite) {
  const roles =
    'crm_runtime,crm_identity,crm_schedule_reader,crm_directory_reader,crm_operator_reader,crm_eraser,crm_session_closer';
  await db.exec(`create role plain_owner nosuperuser createrole;
    create role crm_session_closer nologin noinherit nobypassrls;
    alter schema public owner to plain_owner;
    grant ${roles} to plain_owner;
    grant create on schema public to ${roles};`);
  await db.exec(`do $$ declare item record; begin
    for item in select format('alter table %I owner to plain_owner',c.relname) sql from pg_class c
        where c.relnamespace='public'::regnamespace and c.relkind in ('r','p')
      union all select format('alter function %s owner to plain_owner',p.oid::regprocedure) from pg_proc p
        where p.pronamespace='public'::regnamespace and p.proowner=(select oid from pg_roles where rolname=current_user)
    loop execute item.sql; end loop; end $$`);
}

test('PH-H8 · an owner whom the security rules bind upgrades just as well, and that copy can restore a business', async () => {
  const db = await PGlite.create(copy);
  await ordinaryOwner(db);
  await db.transaction(async (tx) => {
    await tx.exec('set local role plain_owner');
    await migrate(tx as unknown as Transaction);
  });
  const now = await printed(db);
  for (const table of Object.keys(before)) expect(now[table], table).toEqual(before[table]);
  const live = await open();
  for (const table of ['custom_fields', 'labels', 'contact_labels', 'sales_stages', 'message_charges']) {
    const n = `select count(*)::int n from ${table} where workspace_id=any($1)`;
    const ids = [[cycles.id, school.id, ...small.map(({ id }) => id)]];
    const { rows } = await db.query<{ n: number }>(n, ids);
    expect(rows[0].n, table).toBeGreaterThan(0);
  }
  const { rows: left } = await db.query(
    `select 1 from opportunities where stage_id is null union all
     select 1 from broadcasts where audience ? 'professions' union all
     select 1 from memberships where role in ('manager','finance') and permissions='{}'`,
  );
  expect(left).toEqual([]);

  const [{ id }, contact] = [school, school.chats.closed.contact];
  await live.transaction(async (tx) => {
    await tx.exec('set local session_replication_role=replica');
    await tx.query('delete from contact_field_values where workspace_id=$1', [id]);
    await tx.query('delete from tasks where workspace_id=$1', [id]);
    await tx.query('delete from contact_labels where workspace_id=$1', [id]);
  });
  await live.transaction((tx) => db.transaction((old) => restoreWorkspace(old, tx, { workspace: id })));
  expect((await readContact(school.staff.owner.id, id, contact)).contact.fields).toMatchObject([
    { value: school.words.professions[0] },
  ]);
  expect((await query<{ n: number }>(id, 'select count(*)::int n from tasks'))[0].n).toBe(2);
  expect(
    (await readContact(school.staff.owner.id, id, school.chats.reader.contact)).contact.labels,
  ).toHaveLength(3);
  await db.close();
});

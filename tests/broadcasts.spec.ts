import { expect, test } from '@playwright/test';
import { type LiveShop, liveShops, planNow } from './live-shop';
import { asOwner, person, takesTurns } from './people';
import { shop as demoShop } from './commerce';
import { type BroadcastPreview, type Broadcasts, broadcastAction, broadcasts } from '../src/broadcasts';
import { catchUp } from '../src/catch-up';
import { conversationConsent } from '../src/consent';
import { scoped } from '../src/db';
import {
  historyFilters,
  outreachHistory,
  outreachSettings,
  outreachSettingsAction,
} from '../src/outreach-settings';
import { stopLine } from '../src/outreach-text';
import { customFieldAction, customFields } from '../src/custom-fields';
import { labelAction, labels } from '../src/labels';
import { actMatch, compareContacts } from '../src/merges';
import { changeContact, contactChange, readContact } from '../src/records';
import { asksToStop } from '../src/stop-words';
import { readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
const { shop, work, now, query, colleague } = live;

const everyone = {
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
};
const template = (language: string, text: string) => ({
  name: 'spring_offer',
  language,
  category: 'MARKETING',
  status: 'APPROVED',
  components: [{ type: 'BODY', text }],
});
type Fields = Record<string, unknown>;
const channelOf = async (at: LiveShop) =>
  (await query<{ id: string }>(at.workspace, "select id from channels where kind='whatsapp'"))[0].id;
const does = (at: LiveShop, data: object, by = at.owner) =>
  broadcasts(by.id, at.workspace, broadcastAction.parse(data));
const list = async (at: LiveShop, by = at.owner) => (await broadcasts(by.id, at.workspace)) as Broadcasts;
const only = async (at: LiveShop) => (await list(at)).rows[0];
const spring = async (at: LiveShop, fields: Fields = {}) => ({
  name: 'Spring bags',
  channel: await channelOf(at),
  audience: everyone,
  en: null,
  ar: null,
  templates: {
    en: { name: 'spring_offer', values: { 1: 'name' } },
    ar: { name: 'spring_offer', values: { 1: 'name' } },
  },
  due: null,
  perMinute: 60,
  ...fields,
});
const save = async (at: LiveShop, fields: Fields = {}, by = at.owner) => {
  const { id = crypto.randomUUID(), revision = null, ...rest } = fields;
  await does(at, { action: 'save', id, revision, ...(await spring(at, rest)) }, by);
  return (await list(at)).rows.find((row) => row.id === id)!;
};
const approve = async (at: LiveShop, fields: Fields = {}) => {
  const { id, revision } = await save(at, fields);
  await does(at, { action: 'approve', id, revision });
  return id;
};
const run = async (at: LiveShop, rounds = 4) => {
  for (let round = 0; round < rounds; round++) {
    await asOwner(
      "update outreach set due_at=now() where workspace_id=$1 and state='scheduled' and due_at>now()",
      [at.workspace],
    );
    await now(at.workspace);
    await work(1);
  }
};
const arrived = (at: LiveShop) =>
  live.server.messages
    .filter(({ account_id, template_params }) => account_id === at.account && template_params)
    .map(({ content }) => content)
    .sort();

type Someone = { name: string; phone: string; text?: string; agrees?: 'opt-in' | 'opt-out' | null };
/** Writes to the business once, then has an answer about offers recorded for that chat. */
async function meets(at: LiveShop, { name, phone, text = 'Hello there', agrees = 'opt-in' }: Someone) {
  const contact = { id: Math.floor(Math.random() * 1e9), name, phone_number: phone };
  await at.deliver((await at.says(text, {}, contact)).event);
  const [row] = await query<{ id: string; contact_id: string }>(
    at.workspace,
    `select c.id,c.contact_id from conversations c join contacts p on p.id=c.contact_id where p.name=$1
     order by c.created_at desc limit 1`,
    [name],
  );
  if (agrees)
    await conversationConsent(at.owner.id, at.workspace, row.id, {
      purpose: 'marketing',
      status: agrees,
      source: 'Ticked the box in the shop',
    });
  return { chat: row.id, contact: row.contact_id, writes: contact };
}
/** A business with approved templates, no quiet hours, and people who last wrote two days ago. */
async function market(name: string, people: Someone[]) {
  const at = await shop(name);
  at.inbox.message_templates = [
    template('en_GB', 'Hello {{1}}, our spring bags are here.'),
    template('ar', 'أهلًا {{1}}، شنط الربيع وصلت.'),
  ];
  await catchUp({ workspace_id: at.workspace } as never);
  await outreachSettings(
    at.owner.id,
    at.workspace,
    outreachSettingsAction.parse({
      action: 'save-policy',
      policy: {
        quietFrom: '00:00',
        quietTo: '00:00',
        perDay: 1,
        perWeek: 14,
        perDeal: 1,
        consent: 'recorded',
      },
    }),
  );
  const met = [];
  for (const one of people) met.push(await meets(at, one));
  await work();
  await asOwner(
    "update messages set created_at=created_at-interval '2 days' where workspace_id=$1 and conversation_id in (select id from conversations where channel_id is not null)",
    [at.workspace],
  );
  return { at, met };
}
const mona = { name: 'Mona Adel', phone: '+201000000011' };
const omar = { name: 'Omar Said', phone: '+201000000012', text: 'السلام عليكم، عندكم شنط؟' };

test('B.064 · the way out under every broadcast is one that is understood', () => {
  for (const line of [stopLine.en, stopLine.ar]) expect(line).toMatch(/STOP|وقف/);
  expect(asksToStop('STOP')).toBe(true);
  expect(asksToStop('وقف')).toBe(true);
});

test('B.064 · only people who clearly agreed are counted, once each, and a check sends nothing', async () => {
  const { at } = await market('Counting shop', [
    mona,
    omar,
    { name: 'Silent Sara', phone: '+201000000013', agrees: null },
    { name: 'Stopped Samir', phone: '+201000000014', agrees: 'opt-out' },
    { name: 'Second Mona', phone: '+201000000011' },
    { name: 'Shared stop', phone: '+201000000014' },
  ]);
  const before = live.server.messages.length;
  const seen = (await does(at, { action: 'preview', ...(await spring(at)) })) as BroadcastPreview;
  expect(seen).toMatchObject({ matched: 6, reach: 2, noConsent: 1, optedOut: 2, duplicates: 1 });
  expect(seen.samples.map(({ text }) => text).sort()).toEqual([
    expect.stringMatching(/^Hello (Mona|Second), our spring bags are here\.$/),
    'أهلًا Omar، شنط الربيع وصلت.',
  ]);
  expect(live.server.messages).toHaveLength(before);
  expect(await query(at.workspace, "select 1 from outreach where workflow='broadcast'")).toEqual([]);
  await expect(
    does(at, { action: 'preview', ...(await spring(at, { templates: {} })) }),
  ).rejects.toMatchObject({ code: 'broadcastTemplate' });
  await expect(
    does(at, {
      action: 'preview',
      ...(await spring(at, {
        templates: { en: { name: 'spring_offer', values: {} }, ar: { name: 'spring_offer', values: {} } },
      })),
    }),
  ).rejects.toMatchObject({ code: 'fieldMissing' });
  expect(() =>
    broadcastAction.parse({
      action: 'preview',
      ...{ name: 'x', channel: null, audience: everyone, en: 'Pay {link}', ar: null },
      ...{ templates: {}, due: null, perMinute: 5 },
    }),
  ).toThrow();
});

test('B.064 · a segment follows language, labels, interests, sales and how long ago people wrote', async () => {
  const { at, met } = await market('Segment shop', [mona, omar]);
  const reach = async (audience: object) =>
    (
      (await does(at, {
        action: 'preview',
        ...(await spring(at, { audience: { ...everyone, ...audience } })),
      })) as BroadcastPreview
    ).samples.map(({ name }) => name);
  const field = async (data: object) => {
    const action = customFieldAction.parse({ action: 'create', required: false, options: [], ...data });
    return (await customFields(at.owner.id, at.workspace, action)).rows.at(-1)!;
  };
  const size = await field({ en: 'Shoe size', ar: 'مقاس الحذاء', type: 'number' });
  const options = [{ en: 'City bike', ar: 'دراجة مدينة' }];
  const bike = await field({ en: 'Bike type', ar: 'نوع الدراجة', type: 'choice', options });
  const { contact } = await readContact(at.owner.id, at.workspace, met[0].contact);
  await changeContact(at.owner.id, at.workspace, contact.id, {
    action: 'profile',
    revision: contact.updated_at,
    name: contact.name,
    country: 'EG',
    language: null,
    interests: ['Leather'],
    fields: { [size.id]: '42', [bike.id]: 'City bike' },
  });
  const label = async (name: string) => {
    const action = labelAction.parse({ action: 'create', name, colour: '#1f6f8b' });
    return (await labels(at.owner.id, at.workspace, action)).rows.find((row) => row.name === name)!.id;
  };
  const [vip, fresh, nobody] = [await label('VIP'), await label('New'), await label('Nobody')];
  await changeContact(at.owner.id, at.workspace, contact.id, { action: 'add-label', label: vip });
  expect(await reach({ language: 'ar' })).toEqual(['Omar Said']);
  for (const one of [
    { labels: [vip, fresh] },
    { interests: ['Leather'] },
    { fields: [{ field: bike.id, values: ['City bike', 'Road bike'], from: null, to: null }] },
    { fields: [{ field: size.id, values: [], from: '40', to: '٤٢' }] },
    { countries: ['EG', 'GB'] },
  ])
    expect(await reach(one), JSON.stringify(one)).toEqual(['Mona Adel']);
  expect(await reach({ labels: [nobody] })).toEqual([]);
  // An audience never grows by itself: a field that was archived since still counts.
  const tall = { fields: [{ field: size.id, values: [], from: '43', to: null }] };
  await customFields(at.owner.id, at.workspace, { action: 'archive', id: size.id });
  expect(await reach(tall)).toEqual([]);
  await expect(reach({ fields: [{ ...tall.fields[0], field: crypto.randomUUID() }] })).rejects.toMatchObject({
    status: 404,
  });
  expect(await reach({ wroteWithin: 1 })).toEqual([]);
  expect(await reach({ wroteWithin: 7 })).toHaveLength(2);
  expect(await reach({ silentFor: 1 })).toHaveLength(2);
  expect(await reach({ silentFor: 7 })).toEqual([]);

  const deal = crypto.randomUUID();
  await query(
    at.workspace,
    "insert into opportunities (workspace_id,id,conversation_id,name,stage) values ($1,$2,$3,'Bag','Interested')",
    [at.workspace, deal, met[1].chat],
  );
  expect(await reach({ stages: ['Interested'] })).toEqual(['Omar Said']);
  const [product] = await query<{ id: string }>(at.workspace, 'select id from products order by sku');
  const other = { id: crypto.randomUUID() };
  await query(
    at.workspace,
    `with q as (insert into quotes (workspace_id,id,opportunity_id,name,amount,currency,expires_at)
       values ($1,gen_random_uuid(),$2,'Bag',4500,'GBP',now()+interval '1 day') returning id),
     l as (insert into quote_lines (workspace_id,quote_id,position,product_id,name,unit_amount,quantity)
       select $1,id,1,$3,'Bag',4500,1 from q)
     insert into orders (workspace_id,ref,quote_id,status,settled_at) select $1,$4,id,'paid',now() from q`,
    [at.workspace, deal, product.id, crypto.randomUUID().replaceAll('-', '')],
  );
  expect(await reach({ bought: 'yes' })).toEqual(['Omar Said']);
  expect(await reach({ bought: 'no' })).toEqual(['Mona Adel']);
  expect(await reach({ bought: 'yes', product: product.id })).toEqual(['Omar Said']);
  expect(await reach({ bought: 'yes', product: other.id })).toEqual([]);
  expect(await reach({ bought: 'no', product: other.id })).toHaveLength(2);
});

test('B.064 · a manager prepares, an owner agrees to exactly what was asked, and nobody else can', async () => {
  const { at } = await market('Approving shop', [mona]);
  const lead = await colleague(at, 'Marketing Lead', 'manager');
  const draft = await save(at, {}, lead);
  expect(draft).toMatchObject({ state: 'draft', createdBy: 'Marketing Lead' });
  await expect(
    does(at, { action: 'approve', id: draft.id, revision: draft.revision }, lead),
  ).rejects.toMatchObject({ code: 'denied' });
  await does(at, { action: 'ask', id: draft.id, revision: draft.revision }, lead);
  expect(await only(at)).toMatchObject({ state: 'asked', askedBy: 'Marketing Lead' });
  expect((await readWorkspace(at.owner.id, at.workspace)).broadcasts).toBe(1);
  expect((await readWorkspace(lead.id, at.workspace)).broadcasts).toBe(0);

  const changed = await save(at, { id: draft.id, revision: draft.revision, name: 'Summer bags' }, lead);
  expect(changed).toMatchObject({ state: 'draft', askedBy: null, name: 'Summer bags' });
  await expect(does(at, { action: 'approve', id: draft.id, revision: draft.revision })).rejects.toMatchObject(
    { code: 'broadcastChanged' },
  );
  await does(at, { action: 'approve', id: draft.id, revision: changed.revision });
  await does(at, { action: 'approve', id: draft.id, revision: changed.revision }).catch((error) =>
    expect(error).toMatchObject({ code: 'broadcastSettled' }),
  );
  await expect(save(at, { id: draft.id, revision: changed.revision })).rejects.toMatchObject({
    code: 'broadcastSettled',
  });
  const agent = await colleague(at, 'Marketing Agent');
  await expect(list(at, agent)).rejects.toMatchObject({ code: 'denied' });
  await asOwner("update memberships set scope='teams' where user_id=$1", [lead.id]);
  expect(await list(at, lead)).toMatchObject({ mayEdit: false, mayApprove: false });
  await expect(does(at, { action: 'stop', id: draft.id }, lead)).rejects.toMatchObject({ code: 'denied' });
  const stranger = await person('Another business');
  await expect(list(at, stranger)).rejects.toMatchObject({ code: 'denied' });
});

test('B.064 · it goes once to each person through the approved template, and results follow each message', async () => {
  const { at, met } = await market('Sending shop', [mona, omar]);
  const id = await approve(at);
  await run(at);
  const [english, arabic] = ['Hello Mona, our spring bags are here.', 'أهلًا Omar، شنط الربيع وصلت.'];
  expect(arrived(at)).toEqual([english, arabic]);
  expect(live.server.messages.find(({ content }) => content === english)).toMatchObject({
    template_params: { name: 'spring_offer', language: 'en_GB', processed_params: { body: { 1: 'Mona' } } },
  });
  await scoped('', at.workspace, (tx) =>
    tx.query(
      "insert into jobs (workspace_id,kind,subject) values ($1,'broadcast.start',$2) on conflict do nothing",
      [at.workspace, id],
    ),
  );
  await run(at);
  expect(arrived(at)).toHaveLength(2);
  expect(await only(at)).toMatchObject({ state: 'done', waiting: 0, sent: 2, read: 0, replied: 0, left: 0 });

  await query(
    at.workspace,
    "update messages set state='read' where conversation_id=$1 and outreach_id is not null",
    [met[0].chat],
  );
  await at.deliver((await at.says('Which colours?', {}, met[0].writes)).event);
  await at.deliver((await at.says('وقف', {}, met[1].writes)).event);
  expect(await only(at)).toMatchObject({ delivered: 1, read: 1, replied: 2, left: 1 });
  const { rows } = await outreachHistory(
    at.owner.id,
    at.workspace,
    historyFilters.parse({ view: 'history', workflow: 'broadcast' }),
  );
  expect(rows.map(({ state, text }) => [state, text])).toHaveLength(2);

  await approve(at, { name: 'Another one' });
  await run(at);
  expect(arrived(at)).toHaveLength(2);
  expect(await only(at)).toMatchObject({ state: 'sending', waiting: 1, sent: 0 });
  expect(await query(at.workspace, "select reason from outreach where state='scheduled'")).toEqual([
    { reason: 'enoughToday' },
  ]);
});

test('PH-AI15 · a broadcast goes only through marketing templates, checked again for every person', async () => {
  const { at } = await market('Purpose shop', [mona, omar]);
  const files = async (category: string) => {
    at.inbox.message_templates = (at.inbox.message_templates as object[]).map((one) => ({
      ...one,
      category,
    }));
    await catchUp({ workspace_id: at.workspace } as never);
  };
  const wrong = { status: 409, code: 'why_wrongTemplate' };
  await files('UTILITY');
  await expect(save(at)).rejects.toMatchObject(wrong);
  await expect(does(at, { action: 'preview', ...(await spring(at)) })).rejects.toMatchObject(wrong);

  await files('MARKETING');
  const { id, revision } = await save(at);
  await files('UTILITY');
  await expect(does(at, { action: 'approve', id, revision })).rejects.toMatchObject(wrong);

  await files('MARKETING');
  await does(at, { action: 'approve', id, revision });
  await files('UTILITY');
  await run(at);
  expect(arrived(at)).toEqual([]);
  expect(await only(at)).toMatchObject({
    state: 'done',
    sent: 0,
    missed: [{ reason: 'wrongTemplate', count: 2 }],
  });
});

test('B.064 · an answer or a sale leaves a broadcast standing, and a stop request takes the person out', async () => {
  const { at, met } = await market('Changing shop', [mona, omar]);
  await approve(at, { perMinute: 1 });
  await now(at.workspace);
  await work(1);
  const planned = () =>
    query<{ state: string; reason: string | null }>(
      at.workspace,
      `select o.state,o.reason from outreach o join conversations c on c.id=o.conversation_id
       join contacts p on p.id=c.contact_id order by p.name`,
    );
  await at.deliver((await at.says('Do you open on Friday?', {}, met[0].writes)).event);
  await at.deliver((await at.says('Stop messaging me', {}, met[1].writes)).event);
  const rows = await planned();
  expect(rows[1]).toEqual({ state: 'stopped', reason: 'optedOut' });
  expect(['scheduled', 'sent']).toContain(rows[0].state);
  await run(at);
  expect(arrived(at).filter((text) => text.includes('Omar'))).toEqual([]);
  expect(arrived(at)).toEqual(['Hello Mona, our spring bags are here.']);
  expect(await only(at)).toMatchObject({ missed: [{ reason: 'optedOut', count: 1 }] });
});

test('B.064 · messages are spread out, an emergency pause holds them, and stopping is final', async () => {
  const { at } = await market('Stopping shop', [
    mona,
    omar,
    { name: 'Laila Nour', phone: '+201000000015' },
    { name: 'Hany Adel', phone: '+201000000016' },
  ]);
  const pause = (on: boolean) =>
    outreachSettings(
      at.owner.id,
      at.workspace,
      outreachSettingsAction.parse({ action: 'pause', target: 'workflow:broadcast', on }),
    );
  await pause(true);
  const id = await approve(at, { perMinute: 2 });
  await now(at.workspace);
  await work(1);
  const gaps = await query<{ gap: number }>(
    at.workspace,
    `select extract(epoch from first_due_at-min(first_due_at) over ())::int gap from outreach order by first_due_at`,
  );
  expect(gaps.map(({ gap }) => gap)).toEqual([0, 30, 60, 90]);
  await run(at);
  expect(arrived(at)).toEqual([]);
  expect((await list(at)).paused).toMatchObject({ by: 'Stopping shop owner' });
  expect(await only(at)).toMatchObject({ state: 'sending', waiting: 4 });

  await pause(false);
  await query(
    at.workspace,
    "update outreach set due_at=now()+interval '1 hour' where id<>(select id from outreach order by first_due_at limit 1)",
  );
  await query(
    at.workspace,
    `update jobs set run_at=now()+interval '1 hour' where kind='outreach.send'
       and subject<>(select id::text from outreach order by first_due_at limit 1)`,
  );
  await work(3);
  expect(arrived(at)).toHaveLength(1);
  await does(at, { action: 'stop', id });
  await run(at);
  expect(arrived(at)).toHaveLength(1);
  expect(await only(at)).toMatchObject({
    state: 'stopped',
    sent: 1,
    waiting: 0,
    stoppedBy: 'Stopping shop owner',
    missed: [{ reason: 'broadcastStopped', count: 3 }],
  });
  await expect(does(at, { action: 'stop', id })).rejects.toMatchObject({ code: 'broadcastSettled' });
});

test('B.064 · a test reaches one chosen person at once and is left out of the figures', async () => {
  const { at, met } = await market('Testing shop', [
    mona,
    { name: 'Silent Sara', phone: '+201000000013', agrees: null },
  ]);
  const { id, revision } = await save(at);
  const request = crypto.randomUUID();
  for (let again = 0; again < 2; again++)
    await does(at, { action: 'test', id, contact: met[0].contact, request });
  await run(at);
  expect(arrived(at)).toEqual(['Hello Mona, our spring bags are here.']);
  // The answer to the first try got lost, and this one asks for the same test after it left.
  await does(at, { action: 'test', id, contact: met[0].contact, request });
  await run(at);
  expect(arrived(at)).toHaveLength(1);
  await expect(
    does(at, { action: 'test', id, contact: met[1].contact, request: crypto.randomUUID() }),
  ).rejects.toMatchObject({ code: 'why_noMarketing' });
  expect(await only(at)).toMatchObject({ state: 'draft', sent: 0, waiting: 0 });
  await does(at, { action: 'approve', id, revision });
  await run(at);
  expect(arrived(at)).toHaveLength(2);
  expect(await only(at)).toMatchObject({ state: 'done', sent: 1 });

  const spare = await save(at, { name: 'Never mind' });
  await does(at, { action: 'discard', id: spare.id });
  expect((await list(at)).rows).toHaveLength(1);
});

test('B.064 · one planned for later waits for its time, and a start lost in an outage is picked up', async () => {
  const { at } = await market('Later shop', [mona]);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const id = await approve(at, { due: `${tomorrow}T10:30` });
  expect(await only(at)).toMatchObject({ state: 'scheduled', dueLocal: `${tomorrow}T10:30` });
  await work();
  expect(arrived(at)).toEqual([]);
  await expect(save(at, { name: 'Too late', due: '2020-01-01T10:00' })).rejects.toMatchObject({
    code: 'past',
  });
  await asOwner(
    "update broadcasts set approved_at=now()-interval '1 day',due_at=now()-interval '20 minutes' where id=$1",
    [id],
  );
  await asOwner("delete from jobs where workspace_id=$1 and kind='broadcast.start'", [at.workspace]);
  await planNow();
  await run(at);
  expect(arrived(at)).toEqual(['Hello Mona, our spring bags are here.']);
});

test('B.064 · practice chats get their own words with the way out under them', async () => {
  const demo = await demoShop(await person('Practice owner'), 'Practice broadcasts');
  await outreachSettings(
    demo.owner.id,
    demo.id,
    outreachSettingsAction.parse({
      action: 'save-policy',
      policy: {
        quietFrom: '00:00',
        quietTo: '00:00',
        perDay: 5,
        perWeek: 9,
        perDeal: 1,
        consent: 'recorded',
      },
    }),
  );
  await conversationConsent(demo.owner.id, demo.id, demo.conversation, {
    purpose: 'marketing',
    status: 'opt-in',
    source: 'Asked in the shop',
  });
  const id = crypto.randomUUID();
  const words = { en: 'Hello {name}, we have news.', ar: 'أهلًا {name}، عندنا جديد.' };
  const body = { name: 'News', channel: null, audience: everyone, templates: {}, due: null, perMinute: 60 };
  await expect(
    broadcasts(
      demo.owner.id,
      demo.id,
      broadcastAction.parse({ action: 'save', id, revision: null, ...body, en: words.en, ar: null }),
    ),
  ).rejects.toMatchObject({ code: 'broadcastWording' });
  const saved = (await broadcasts(
    demo.owner.id,
    demo.id,
    broadcastAction.parse({ action: 'save', id, revision: null, ...body, ...words }),
  )) as Broadcasts;
  await broadcasts(
    demo.owner.id,
    demo.id,
    broadcastAction.parse({ action: 'approve', id, revision: saved.rows[0].revision }),
  );
  for (let round = 0; round < 3; round++) {
    await now(demo.id);
    await work(1);
  }
  expect((await demo.chat()).messages.at(-1)!.text).toMatch(
    /^(Hello .+, we have news\.\n\nReply STOP|أهلًا .+، عندنا جديد\.\n\nللتوقف)/,
  );
});

test('PH-D6 · a yes from one number of a merged customer never counts for the other number', async () => {
  const { at, met } = await market('Two numbers shop', [
    mona,
    { name: 'Mona at work', phone: '+201000000019', agrees: null },
  ]);
  const add = contactChange.parse({ action: 'add-phone', value: '01000000019' });
  await changeContact(at.owner.id, at.workspace, met[0].contact, add);
  const count = async () =>
    (await does(at, { action: 'preview', ...(await spring(at)) })) as BroadcastPreview;
  expect(await count()).toMatchObject({ matched: 2, reach: 1, noConsent: 1 });
  const { kept, merged } = await compareContacts(at.owner.id, at.workspace, met[0].contact, met[1].contact);
  await actMatch(at.owner.id, at.workspace, kept.id, {
    action: 'merge',
    other: merged.id,
    revisions: { [kept.id]: kept.updated_at, [merged.id]: merged.updated_at },
    choices: { name: kept.id },
  });
  // The second number wrote last, and nobody asked it. The customer counts once and is not written to there.
  expect(await count()).toMatchObject({ matched: 1, reach: 0, noConsent: 1 });
  await query(at.workspace, 'update conversations set last_message_at=now() where id=$1', [met[0].chat]);
  expect(await count()).toMatchObject({ matched: 1, reach: 1 });
});

test('PH-AI15 · a save, a question or an approval sent again after its answer was lost finds what it did', async () => {
  const { at } = await market('Repeating shop', [mona]);
  const lead = await colleague(at, 'Marketing Lead', 'manager');
  const id = crypto.randomUUID();
  const draft = async (fields: Fields = {}) => ({
    ...{ action: 'save', id, revision: null },
    ...(await spring(at, { due: '2040-03-01T10:00', audience: { ...everyone, language: 'en' }, ...fields })),
  });
  const logged = async (action: string) =>
    (await query(at.workspace, 'select 1 from tenant_audit where action=$1', [action])).length;
  // Pressed twice, and once more later: one broadcast and one line in the log.
  await Promise.all([does(at, await draft(), lead), does(at, await draft(), lead)]);
  await does(at, await draft(), lead);
  expect((await list(at)).rows).toHaveLength(1);
  const first = await only(at);
  expect(first).toMatchObject({ id, name: 'Spring bags', state: 'draft' });
  expect(await logged('broadcast.saved')).toBe(1);
  // Other words under the same name are somebody else's work, and still refused.
  await expect(does(at, await draft({ name: 'Other bags' }), lead)).rejects.toMatchObject({
    code: 'broadcastChanged',
  });

  const edit = { revision: first.revision, name: 'Summer bags' };
  await does(at, await draft(edit), lead);
  const second = await only(at);
  await does(at, await draft(edit), lead);
  expect(await only(at)).toEqual(second);
  expect(await logged('broadcast.saved')).toBe(2);
  await expect(does(at, await draft({ ...edit, perMinute: 30 }), lead)).rejects.toMatchObject({
    code: 'broadcastChanged',
  });

  // A question that was asked meanwhile stands, because nothing in it changed.
  const seen = { id, revision: second.revision };
  for (let press = 0; press < 2; press++) await does(at, { action: 'ask', ...seen }, lead);
  expect(await logged('broadcast.asked')).toBe(1);
  await does(at, await draft(edit), lead);
  expect(await only(at)).toMatchObject({ state: 'asked' });

  for (let press = 0; press < 2; press++) await does(at, { action: 'approve', ...seen });
  expect(await logged('broadcast.approved')).toBe(1);
  expect(
    await query(at.workspace, "select 1 from jobs where kind='broadcast.start' and subject=$1", [id]),
  ).toHaveLength(1);
  await expect(does(at, await draft(edit), lead)).rejects.toMatchObject({ code: 'broadcastChanged' });
  await does(at, { action: 'stop', id });
  await expect(does(at, { action: 'approve', ...seen })).rejects.toMatchObject({ code: 'broadcastSettled' });
});

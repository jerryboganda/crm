import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { act, sales, shop, type Shop } from './commerce';
import { person, takesTurns, type User } from './people';
import { type BroadcastPreview, broadcastAction, type Broadcasts, broadcasts } from '../src/broadcasts';
import { readClient } from '../src/client-api';
import { customerImportAction, type CustomerPreview, importCustomers } from '../src/customer-import';
import { scoped } from '../src/db';
import { developerAction, developers } from '../src/developers';
import { actExports, buildExport, openExport } from '../src/exports';
import { uuid } from '../src/http';
import { inboxFilters, listInbox } from '../src/inbox';
import { runJobs } from '../src/jobs';
import { labelAction, labelLimit, labels, labelsEach, labelsNamed } from '../src/labels';
import { changeContact, contactChange, contactFilters, listContacts, readContact } from '../src/records';
import { overview } from '../src/reports/overview';
import { savedViewAction, savedViews } from '../src/saved-views';

takesTurns(test);

const define = (at: Shop, data: object, by: User = at.owner) => labels(by.id, at.id, labelAction.parse(data));
const add = async (at: Shop, name: string, colour = '#1f6f8b', by: User = at.owner) =>
  (await define(at, { action: 'create', name, colour }, by)).rows.find((row) => row.name === name)!;
const contactOf = async (at: Shop, by: User = at.owner, id = at.contact) =>
  (await readContact(by.id, at.id, id)).contact;
const tap = (at: Shop, action: 'add-label' | 'remove-label', label: string, by = at.owner, id = at.contact) =>
  changeContact(by.id, at.id, id, contactChange.parse({ action, label }));
const names = (contact: { labels: { name: string }[] }) => contact.labels.map(({ name }) => name);
const refusal = (code: string) => expect.objectContaining({ code });
async function customer(at: Shop, name: string, phone: string, assignee: string | null = null) {
  const id = crypto.randomUUID();
  await at.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [at.id, id, name]);
  await at.query(
    "insert into contact_identities (workspace_id,id,contact_id,kind,value) values ($1,gen_random_uuid(),$2,'phone',$3)",
    [at.id, id, phone],
  );
  await at.query(
    "insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,gen_random_uuid(),$2,'Demo inbox',$3)",
    [at.id, id, assignee],
  );
  return id;
}

test('PH-D7 · owners and managers create, rename, recolour, archive and restore labels, and nobody else does', async () => {
  const at = await shop(await person('Label owner'), 'Label shop', 'retail');
  const [lead, agent, clerk] = [
    await person('Label lead'),
    await person('Label agent'),
    await person('Label clerk'),
  ];
  await at.join(lead, 'manager');
  await at.join(agent, 'agent');
  await at.join(clerk, 'finance');
  const other = await shop(await person('Label stranger'), 'Other label shop', 'retail');

  const vip = await add(at, 'VIP', '#C2185B');
  expect(vip).toMatchObject({ name: 'VIP', colour: '#c2185b', archived: false, used: 0 });
  // Extra spaces are taken out, so the name reads the same everywhere.
  const { rows } = await define(
    at,
    { action: 'create', name: '  Repair \u00a0 waiting ', colour: '#1f6f8b' },
    lead,
  );
  expect(rows.map(({ name }) => name)).toEqual(['Repair waiting', 'VIP']);

  // One name means one label, whatever the capitals and spaces.
  for (const name of ['vip', ' Vip ', 'repair  WAITING'])
    await expect(add(at, name), name).rejects.toMatchObject({ code: 'labelExists' });
  const changed = await define(
    at,
    { action: 'change', id: vip.id, revision: vip.revision, name: 'Regular', colour: '#2e7d32' },
    lead,
  );
  expect(changed.rows.find(({ id }) => id === vip.id)).toMatchObject({ name: 'Regular', colour: '#2e7d32' });
  await expect(
    define(at, {
      action: 'change',
      id: vip.id,
      revision: vip.revision,
      name: 'Older form',
      colour: '#000000',
    }),
  ).rejects.toMatchObject({ code: 'labelChanged' });

  // What is archived keeps its name, so an old report and a new label never share one.
  await tap(at, 'add-label', vip.id);
  await define(at, { action: 'archive', id: vip.id });
  expect(names(await contactOf(at))).toEqual([]);
  await expect(add(at, 'regular')).rejects.toMatchObject({ code: 'labelArchived' });
  await expect(tap(at, 'add-label', vip.id)).rejects.toMatchObject({ code: 'labelGone' });
  await define(at, { action: 'restore', id: vip.id });
  expect((await contactOf(at)).labels).toEqual([{ id: vip.id, name: 'Regular', colour: '#2e7d32' }]);

  // Everyone who serves customers reads the list. The counts and the changes are for those who manage it.
  const seen = await labels(agent.id, at.id);
  expect(seen).toMatchObject({ mayEdit: false });
  expect(seen.rows.every(({ used }) => used === null)).toBe(true);
  expect((await labels(lead.id, at.id)).rows.find(({ id }) => id === vip.id)).toMatchObject({ used: 1 });
  await expect(add(at, 'By an agent', '#111111', agent)).rejects.toMatchObject({ status: 403 });
  await expect(labels(clerk.id, at.id)).rejects.toMatchObject({ status: 403 });
  await expect(labels(other.owner.id, at.id)).rejects.toMatchObject({ status: 403 });
  await expect(define(other, { action: 'archive', id: vip.id })).rejects.toMatchObject({ status: 404 });
  // The list is shared by every team, so the manager of one team may only use it.
  await at.query("update memberships set scope='teams' where user_id=$1", [lead.id]);
  await expect(add(at, 'One team only', '#111111', lead)).rejects.toMatchObject({ status: 403 });

  for (const bad of [
    { name: ' ', colour: '#112233' },
    { name: 'x'.repeat(61), colour: '#112233' },
    { name: 'a bell \u0007', colour: '#112233' },
    { name: 'Red', colour: 'red' },
    { name: 'Red', colour: '#fff' },
  ])
    expect(labelAction.safeParse({ action: 'create', ...bad }).success, JSON.stringify(bad)).toBe(false);
  // The customer file separates labels with these, so a name that holds one could not come back from it.
  for (const name of ['Blue, large', 'Blue / large', 'أزرق، كبير'])
    await expect(add(at, name), name).rejects.toMatchObject({ code: 'labelName' });
  expect((await add(at, '24/7')).name).toBe('24/7');

  const log = await at.query<{ action: string; detail: object }>(
    "select action,detail from tenant_audit where action like 'label.%' order by occurred_at,id",
  );
  expect(log[0]).toMatchObject({ detail: { after: { name: 'VIP', colour: '#c2185b' } } });
  expect(log.find(({ action }) => action === 'label.changed')!.detail).toEqual({
    before: { name: 'VIP', colour: '#c2185b' },
    after: { name: 'Regular', colour: '#2e7d32' },
  });
  expect(new Set(log.map(({ action }) => action))).toEqual(
    new Set(['label.created', 'label.changed', 'label.archived', 'label.restored']),
  );
});

test('PH-D7 · a business keeps to one hundred labels in use, and the most used are marked', async () => {
  const at = await shop(await person('Many owner'), 'Many shop', 'retail');
  const first = await add(at, 'Label 000');
  await at.query(
    "insert into labels (workspace_id,name,colour) select $1,'Label '||lpad(n::text,3,'0'),'#1f6f8b' from generate_series(1,$2::int) n",
    [at.id, labelLimit - 1],
  );
  await expect(add(at, 'One too many')).rejects.toMatchObject({ code: 'labelLimit' });
  await define(at, { action: 'archive', id: first.id });
  await add(at, 'In its place');
  await expect(define(at, { action: 'restore', id: first.id })).rejects.toMatchObject({ code: 'labelLimit' });
  const { rows } = await labels(at.owner.id, at.id);
  const last = rows.find(({ name }) => name === 'Label 099')!;
  await tap(at, 'add-label', last.id);
  const after = (await labels(at.owner.id, at.id)).rows;
  expect(after.filter(({ common }) => common).map(({ name }) => name)).toEqual(['Label 099']);
});

test('PH-D7 · everyone who can open a customer applies or removes a label in one step', async () => {
  const at = await shop(await person('Tap owner'), 'Tap shop', 'retail');
  const [agent, stranger, clerk] = [
    await person('Tap agent'),
    await person('Tap other agent'),
    await person('Tap clerk'),
  ];
  await at.join(agent, 'agent');
  await at.join(stranger, 'agent');
  await at.join(clerk, 'finance');
  await at.query('update conversations set assignee=$1', [agent.id]);
  const other = await shop(await person('Tap neighbour'), 'Neighbour shop', 'retail');
  const theirs = await add(other, 'Theirs');
  const [vip, club] = [await add(at, 'VIP', '#c2185b'), await add(at, 'Club')];

  const before = await contactOf(at, agent);
  const one = await tap(at, 'add-label', vip.id, agent);
  expect(one.labels).toEqual([{ id: vip.id, name: 'VIP', colour: '#c2185b' }]);
  expect(names(await tap(at, 'add-label', club.id, agent))).toEqual(['Club', 'VIP']);
  // Two people who press the same label agree, and only the first press is a change.
  expect(names(await tap(at, 'add-label', club.id))).toEqual(['Club', 'VIP']);
  expect(names(await tap(at, 'remove-label', vip.id, agent))).toEqual(['Club']);
  expect(names(await tap(at, 'remove-label', vip.id, agent))).toEqual(['Club']);
  expect(names(await tap(at, 'add-label', vip.id, agent))).toEqual(['Club', 'VIP']);
  const log = await at.query<{ action: string; subject: string; detail: unknown }>(
    "select action,subject,detail from tenant_audit where action like 'contact.%-label' order by occurred_at,id",
  );
  expect(log).toHaveLength(4);
  expect(log[0]).toMatchObject({ action: 'contact.add-label', subject: at.contact });

  // A form that stood open while somebody tapped still saves, and it does not touch the labels.
  const { name, updated_at: revision } = before;
  await changeContact(
    agent.id,
    at.id,
    at.contact,
    contactChange.parse({
      ...{ action: 'profile', revision, name, country: 'EG', language: null, interests: [], labels: ['X'] },
    }),
  );
  expect(names(await contactOf(at))).toEqual(['Club', 'VIP']);

  for (const [by, status] of [
    [stranger, 404],
    [clerk, 403],
    [other.owner, 403],
  ] as const)
    await expect(tap(at, 'add-label', vip.id, by), by.name).rejects.toMatchObject({ status });
  await expect(tap(at, 'add-label', theirs.id)).rejects.toMatchObject({ status: 404 });
  await expect(tap(at, 'add-label', crypto.randomUUID())).rejects.toMatchObject({ status: 404 });

  await at.query(
    "insert into labels (workspace_id,name,colour) select $1,'L'||n,'#1f6f8b' from generate_series(1,20) n",
    [at.id],
  );
  const { rows } = await labels(at.owner.id, at.id);
  const more = rows.filter((row) => row.name.startsWith('L'));
  for (const { id } of more.slice(0, labelsEach - 2)) await tap(at, 'add-label', id);
  await expect(tap(at, 'add-label', more.at(-1)!.id)).rejects.toMatchObject({ code: 'labelsFull' });
  // One that is already there is no change, even on a full customer.
  expect(names(await tap(at, 'add-label', vip.id))).toHaveLength(labelsEach);
});

test('PH-D7 and PH-W2 · a label never changes a payment, a stage or revenue, whatever its name says', async () => {
  const at = await shop(await person('Money owner'), 'Money shop', 'retail');
  const sold = async (title: string, paid: boolean) => {
    const deal = await at.deal(title);
    const [{ id: product }] = await at.query<{ id: string }>('select id from products order by amount');
    const { ref, offer } = await at.offer(deal, { product });
    if (paid) await at.event({ event: 'payment', ref, orderId: ref, amount: offer.amount, currency: 'GBP' });
  };
  await sold('A paid bicycle', true);
  await sold('One still waiting', false);
  const figures = async () => {
    const { generatedAt: _, ...report } = await overview(at.owner.id, at.id, { grain: 'day' });
    return {
      deals: await at.query('select to_jsonb(o) row from opportunities o order by id'),
      orders: await at.query('select to_jsonb(o) row from orders o order by ref'),
      quotes: await at.query('select to_jsonb(q) row from quotes q order by id'),
      refunds: await at.query('select to_jsonb(r) row from refunds r order by refund_id'),
      payments: await at.query('select to_jsonb(p) row from manual_payments p order by id'),
      losses: await at.query('select to_jsonb(l) row from opportunity_losses l order by id'),
      report,
      board: await sales(at.owner, at.id),
    };
  };
  const before = await figures();
  expect(JSON.stringify(before.orders)).toContain('"paid"');
  for (const name of ['Paid', 'Refunded', 'Lost', 'Fulfilled']) {
    const label = await add(at, name);
    await tap(at, 'add-label', label.id);
    const { revision } = (await labels(at.owner.id, at.id)).rows.find(({ id }) => id === label.id)!;
    await define(at, {
      action: 'change',
      id: label.id,
      revision,
      name: `${name} in full`,
      colour: '#123456',
    });
    await tap(at, 'remove-label', label.id);
    await tap(at, 'add-label', label.id);
    await define(at, { action: 'archive', id: label.id });
    await define(at, { action: 'restore', id: label.id });
  }
  expect(names(await contactOf(at))).toHaveLength(4);
  expect(await figures()).toEqual(before);
});

test('PH-D7 · the inbox and the customer list are narrowed by a label', async () => {
  const at = await shop(await person('Narrow owner'), 'Narrow shop', 'retail');
  const agent = await person('Narrow agent');
  await at.join(agent, 'agent');
  const second = await customer(at, 'Second Rider', '+201005550111', at.owner.id);
  await customer(at, 'Third Rider', '+201005550112', agent.id);
  const [vip, club] = [await add(at, 'VIP'), await add(at, 'Club')];
  await tap(at, 'add-label', vip.id);
  await tap(at, 'add-label', vip.id, at.owner, second);
  await tap(at, 'add-label', club.id, at.owner, second);

  const inbox = async (query: Record<string, string>, by = at.owner) =>
    (await listInbox(by.id, at.id, inboxFilters(new URLSearchParams(query)))).rows
      .map(({ name }) => name)
      .sort();
  const first = (await contactOf(at)).name;
  expect(await inbox({ label: vip.id })).toEqual([first, 'Second Rider'].sort());
  expect(await inbox({ label: club.id })).toEqual(['Second Rider']);
  expect(await inbox({ label: club.id, q: 'third' })).toEqual([]);
  expect(await inbox({ label: crypto.randomUUID() })).toEqual([]);
  expect(() => inboxFilters(new URLSearchParams({ label: 'VIP' }))).toThrow();

  const list = async (query: Record<string, string>, by = at.owner) =>
    (await listContacts(by.id, at.id, contactFilters.parse(query))).rows;
  expect((await list({ label: vip.id })).map(({ id }) => id).sort()).toEqual([at.contact, second].sort());
  expect(await list({ label: club.id })).toMatchObject([
    { id: second, labels: [{ name: 'Club' }, { name: 'VIP' }] },
  ]);
  // A label finds nobody that this person could not open anyway.
  expect(await list({ label: club.id }, agent)).toEqual([]);
  expect(await inbox({ label: club.id }, agent)).toEqual([]);
  await tap(at, 'remove-label', club.id, at.owner, second);
  expect(await list({ label: club.id })).toEqual([]);

  const views = await savedViews(
    at.owner.id,
    at.id,
    savedViewAction.parse({
      ...{ action: 'save', name: 'Our regulars', shared: true, filters: { queue: 'all', label: vip.id } },
    }),
  );
  expect(views[0].filters).toEqual({ queue: 'all', label: vip.id });
});

const everyone = {
  ...{ language: 'any', labels: [], interests: [], fields: [], countries: [], stages: [] },
  ...{ bought: 'any', product: null, wroteWithin: null, silentFor: null },
};
test('PH-D7 · an audience holds its labels by id, through a new name and an archive', async () => {
  const at = await shop(await person('Audience owner'), 'Audience shop', 'retail');
  const [vip, club, spare] = [await add(at, 'VIP'), await add(at, 'Club'), await add(at, 'Spare')];
  await tap(at, 'add-label', vip.id);
  const draft = (chosen: string[]) => ({
    ...{ name: 'News', channel: null, en: 'Hello', ar: 'أهلا', templates: {}, due: null, perMinute: 5 },
    audience: { ...everyone, labels: chosen },
  });
  const reach = async (...chosen: string[]) =>
    (
      (await broadcasts(
        at.owner.id,
        at.id,
        broadcastAction.parse({ action: 'preview', ...draft(chosen) }),
      )) as BroadcastPreview
    ).matched;
  expect(await reach()).toBe(1);
  expect(await reach(vip.id, club.id)).toBe(1);
  expect(await reach(club.id)).toBe(0);
  expect(() => broadcastAction.parse({ action: 'preview', ...draft(['VIP']) })).toThrow();
  await expect(reach(crypto.randomUUID())).rejects.toMatchObject({ status: 404 });

  const id = crypto.randomUUID();
  const saved = (await broadcasts(
    at.owner.id,
    at.id,
    broadcastAction.parse({ action: 'save', id, revision: null, ...draft([vip.id]) }),
  )) as Broadcasts;
  expect(saved.rows[0].audience.labels).toEqual([vip.id]);
  await define(at, {
    action: 'change',
    id: vip.id,
    revision: vip.revision,
    name: 'Regular',
    colour: vip.colour,
  });
  await define(at, { action: 'archive', id: vip.id });
  await define(at, { action: 'archive', id: spare.id });
  // The audience does not grow or shrink because the label left the lists.
  expect(await reach(vip.id)).toBe(1);
  await tap(at, 'remove-label', vip.id);
  expect(await reach(vip.id)).toBe(0);
  const { options } = (await broadcasts(at.owner.id, at.id)) as Broadcasts;
  expect(options.labels).toEqual([
    { id: club.id, name: 'Club', archived: false },
    { id: vip.id, name: 'Regular', archived: true },
    { id: spare.id, name: 'Spare', archived: true },
  ]);
});

test('PH-D7 · labels leave in the customer file and come back, and a new one is made only by someone who may', async () => {
  const at = await shop(await person('Sheet label owner'), 'Sheet label shop', 'retail');
  const [club, always, old] = [await add(at, 'Club'), await add(at, '24/7'), await add(at, 'Old label')];
  for (const { id } of [club, always, old]) await tap(at, 'add-label', id);
  await define(at, { action: 'archive', id: old.id });
  const read = (labels: string) =>
    importCustomers(
      at.owner.id,
      at.id,
      customerImportAction.parse({ action: 'preview', csv: `customer_id,labels\n${at.contact},"${labels}"` }),
    ) as Promise<CustomerPreview>;
  const save = async (labels: string) => {
    const { revision } = (await read(labels)) as { revision: string };
    const csv = `customer_id,labels\n${at.contact},"${labels}"`;
    return importCustomers(
      at.owner.id,
      at.id,
      customerImportAction.parse({ action: 'commit', csv, revision }),
    );
  };

  const { id } = await actExports(at.owner.id, at.id, {
    ...{ action: 'request' as const, kind: 'customers' as const, filters: { grain: 'day' as const } },
    fullContacts: false,
  });
  await runJobs({ 'export.build': buildExport });
  const file = Buffer.from((await openExport(at.owner.id, at.id, id)).bytes).toString();
  expect(file).toContain(',24/7 / Club,');
  const same = customerImportAction.parse({ action: 'preview', csv: file });
  expect(await importCustomers(at.owner.id, at.id, same)).toMatchObject({ status: 'ready', rows: [] });

  // Another order, other capitals and more spaces are the same labels.
  expect(await read(' CLUB  ,24/7')).toMatchObject({ status: 'ready', rows: [], labels: [] });
  const added = await read('club, Repair  waiting, repair waiting');
  expect(added).toMatchObject({
    status: 'ready',
    labels: ['Repair waiting'],
    rows: [{ changes: [{ column: 'labels', to: 'Club · Repair waiting' }] }],
  });
  // Looking at a file makes nothing.
  expect((await labels(at.owner.id, at.id)).rows.filter(({ archived }) => !archived)).toHaveLength(2);
  expect(await save('club, Repair  waiting, repair waiting')).toEqual({ status: 'committed', changed: 1 });
  expect(names(await contactOf(at))).toEqual(['Club', 'Repair waiting']);
  const made = (await labels(at.owner.id, at.id)).rows.find(({ name }) => name === 'Repair waiting')!;
  expect(made).toMatchObject({ archived: false, used: 1, colour: expect.stringMatching(/^#[0-9a-f]{6}$/) });
  expect(
    await at.query("select 1 from tenant_audit where action='label.created' and subject=$1", [made.id]),
  ).toHaveLength(1);

  // One that a manager archived is not brought back by a file, and the label itself stays with the customer.
  expect(await read('Club / Old label')).toMatchObject({
    status: 'invalid',
    issues: [{ record: 2, column: 'labels', code: 'label' }],
  });
  await define(at, { action: 'restore', id: old.id });
  expect(names(await contactOf(at))).toEqual(['Club', 'Old label', 'Repair waiting']);

  // Whoever may not create labels is told which cell to correct instead.
  const known = await scoped(at.owner.id, at.id, (tx) =>
    labelsNamed(tx, at.id, ['CLUB', 'Brand new'], false),
  );
  expect(known).toMatchObject({ found: [{ name: 'Club' }, null], fresh: [] });
  const allowed = await scoped(at.owner.id, at.id, (tx) =>
    labelsNamed(tx, at.id, ['CLUB', 'Brand new'], true),
  );
  expect(allowed.fresh.map(({ name }) => name)).toEqual(['Brand new']);
});

test('PH-D7 · a file adds no label that its preview did not name', async () => {
  const at = await shop(await person('Preview owner'), 'Preview shop', 'retail');
  const club = await add(at, 'Club');
  const csv = `customer_id,labels\n${at.contact},Club`;
  const run = (data: object) =>
    importCustomers(at.owner.id, at.id, customerImportAction.parse({ csv, ...data }));
  const seen = (await run({ action: 'preview' })) as Extract<CustomerPreview, { status: 'ready' }>;
  expect(seen.labels).toEqual([]);
  const { id, revision, colour } = club;
  await define(at, { action: 'change', id, revision, name: 'Members', colour });
  await expect(run({ action: 'commit', revision: seen.revision })).rejects.toMatchObject({
    code: 'importChanged',
  });
  expect((await labels(at.owner.id, at.id)).rows.map(({ name }) => name)).toEqual(['Members']);
  // Looked at again, the file says what it adds, and then it may.
  const again = (await run({ action: 'preview' })) as typeof seen;
  expect(again.labels).toEqual(['Club']);
  expect(await run({ action: 'commit', revision: again.revision })).toEqual({
    status: 'committed',
    changed: 1,
  });
  expect(names(await contactOf(at))).toEqual(['Club']);
});

test('PH-D7 · an archived label comes back under the name it had before there were rules for names', async () => {
  const at = await shop(await person('Twin owner'), 'Twin shop', 'retail');
  const archived = async (name: string) => {
    const id = crypto.randomUUID();
    await at.query(
      "insert into labels (workspace_id,id,name,colour,archived_at) values ($1,$2,$3,'#1f6f8b',now())",
      [at.id, id, name],
    );
    return id;
  };
  // An old backup can leave two of one name.
  const [first, second] = [await archived('Club'), await archived('club')];
  await define(at, { action: 'restore', id: first });
  await expect(define(at, { action: 'restore', id: second })).rejects.toMatchObject({ code: 'labelExists' });
  // Typed by hand before a slash was refused.
  const { rows } = await define(at, { action: 'restore', id: await archived('Road / race') });
  expect(rows.find(({ name }) => name === 'Road / race')).toMatchObject({ archived: false });
});

test('PH-D7 · a program and the business file read the labels, and a removed customer keeps none', async () => {
  const at = await shop(await person('Reader owner'), 'Reader shop', 'retail');
  const [vip, club] = [await add(at, 'VIP'), await add(at, 'Club')];
  const change = (data: object) => developers(at.owner.id, at.id, developerAction.parse(data));
  const { secret } = await change({
    action: 'new-key',
    name: 'Website',
    scopes: ['contacts:read'],
    days: 30,
  });
  await change({ action: 'new-webhook', url: 'https://example.test/hook', events: ['contact.changed'] });
  const told = () => at.query("select 1 from webhook_deliveries where event='contact.changed'");
  await tap(at, 'add-label', vip.id);
  expect(await told()).toHaveLength(1);
  await tap(at, 'add-label', club.id);
  const ask = async () => {
    const headers = { host: '127.0.0.1', authorization: `Bearer ${secret}` };
    const request = new Request('http://127.0.0.1/api/v1/contacts', { headers });
    return ((await readClient(request, 'contacts')) as { data: Record<string, unknown>[] }).data[0];
  };
  expect(await ask()).toMatchObject({ labels: ['Club', 'VIP'] });
  await define(at, { action: 'archive', id: club.id });
  expect(await ask()).toMatchObject({ labels: ['VIP'] });

  await at.query('select forget_customer($1)', [at.contact]);
  expect(await at.query('select 1 from contact_labels')).toEqual([]);
  expect(await ask()).toMatchObject({ erased: true, labels: [] });
  // The label itself is a word of the business, not of the customer.
  expect((await labels(at.owner.id, at.id)).rows).toHaveLength(2);
  await expect(tap(at, 'add-label', vip.id)).rejects.toMatchObject({ status: 404 });
});

test('PH-D7 · labels typed by hand become rows, joined where only capitals or spaces differ, and none is lost', async () => {
  const db = await PGlite.create();
  try {
    const files = readdirSync('migrations').filter((name) => /^\d{3}-.+\.sql$/.test(name));
    const run = (chosen: string[]) =>
      db.transaction(async (tx) => {
        for (const name of chosen.sort()) await tx.exec(readFileSync(`migrations/${name}`, 'utf8'));
      });
    await run(files.filter((name) => name < '051'));
    await db.query(
      `insert into "user" (id,name,email,"createdAt","updatedAt") values ('o','Owner','o@example.test',now(),now())`,
    );
    const [used, quiet] = [crypto.randomUUID(), crypto.randomUUID()];
    const people: Record<string, string[]> = {
      a: ['VIP', 'Repair waiting', 'عميل قديم'],
      b: ['vip ', 'repair\u00a0  Waiting', 'VIP'],
      c: ['VIP'],
      d: [],
    };
    const ids = Object.fromEntries(Object.keys(people).map((key) => [key, crypto.randomUUID()]));
    for (const id of [used, quiet]) {
      await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Shop','en','GBP')", [id]);
      await db.query("insert into memberships (workspace_id,user_id,role,name) values ($1,'o','owner','O')", [
        id,
      ]);
    }
    for (const [key, had] of Object.entries(people))
      await db.query("insert into contacts (workspace_id,id,name,labels) values ($1,$2,'Sam',$3)", [
        used,
        ids[key],
        had,
      ]);
    for (const [workspace, chosen] of [
      [used, ['VIP', 'vip ', 'Nobody has it']],
      [quiet, []],
    ] as const)
      await db.query(
        `insert into broadcasts (workspace_id,name,audience,text_en,per_minute,created_by) values ($1,'News',$2,'Hi',5,'o')`,
        [workspace, { ...everyone, labels: chosen }],
      );
    // An owner agreed to each of these. Only the first gains people, those who had the other spelling.
    for (const [name, chosen, planned] of [
      ['Widened', ['vip '], false],
      ['Same people', ['عميل قديم'], false],
      ['Every spelling', ['VIP', 'vip '], false],
      ['Already planned', ['vip '], true],
    ] as const)
      await db.query(
        `insert into broadcasts (workspace_id,name,audience,text_en,per_minute,created_by,asked_by,approved_by,approved_at,planned_at)
         values ($1,$2,$3,'Hi',5,'o','o','o',now(),case when $4 then now() end)`,
        [used, name, { ...everyone, labels: chosen }, planned],
      );
    await run(files.filter((name) => name >= '051'));
    const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;
    const made = await rows<{ workspace_id: string; id: string; name: string; colour: string }>(
      'select workspace_id,id,name,colour from labels where archived_at is null order by name collate "C"',
    );
    expect(made.map(({ name }) => name)).toEqual(['Nobody has it', 'Repair waiting', 'VIP', 'عميل قديم']);
    expect(made.every(({ workspace_id }) => workspace_id === used)).toBe(true);
    expect(new Set(made.map(({ colour }) => colour)).size).toBe(4);
    // Every action that names a label reads its id with this.
    for (const { id, name } of made) expect(uuid.safeParse(id).success, name).toBe(true);
    const idOf = (name: string) => made.find((one) => one.name === name)!.id;
    const held = await rows<{ contact_id: string; label_id: string }>(
      'select contact_id,label_id from contact_labels where removed_at is null',
    );
    const pairs = (list: { contact_id: string; label_id: string }[]) =>
      list.map(({ contact_id, label_id }) => `${contact_id} ${label_id}`).sort();
    expect(pairs(held)).toEqual(
      pairs(
        (
          [
            ['a', 'VIP'],
            ['a', 'Repair waiting'],
            ['a', 'عميل قديم'],
            ['b', 'VIP'],
            ['b', 'Repair waiting'],
            ['c', 'VIP'],
          ] as const
        ).map(([key, name]) => ({ contact_id: ids[key], label_id: idOf(name) })),
      ),
    );
    const audiences = await rows<{ workspace_id: string; audience: { labels: string[] } }>(
      "select workspace_id,audience from broadcasts where name='News'",
    );
    for (const { workspace_id, audience } of audiences) {
      expect(audience).toMatchObject({ language: 'any', bought: 'any' });
      expect(new Set(audience.labels)).toEqual(
        new Set(workspace_id === used ? [idOf('VIP'), idOf('Nobody has it')] : []),
      );
    }
    expect(
      await rows("select name,approved_by,asked_by from broadcasts where name<>'News' order by name"),
    ).toEqual([
      { name: 'Already planned', approved_by: 'o', asked_by: 'o' },
      { name: 'Every spelling', approved_by: 'o', asked_by: 'o' },
      { name: 'Same people', approved_by: 'o', asked_by: 'o' },
      { name: 'Widened', approved_by: null, asked_by: 'o' },
    ]);
    expect(
      await rows(
        "select 1 from information_schema.columns where table_name='contacts' and column_name='labels'",
      ),
    ).toEqual([]);
    expect(
      await rows(
        `select relname from pg_class where relname in ('contacts','broadcasts','workspaces','labels','contact_labels')
           and not (relrowsecurity and relforcerowsecurity)`,
      ),
    ).toEqual([]);
    expect(await rows("select 1 from pg_proc where proname in ('tidy_label','typed_label')")).toEqual([]);
  } finally {
    await db.close();
  }
});

test('PH-D7 · a label holds up while two people press at once', async () => {
  const at = await shop(await person('Race owner'), 'Race shop', 'retail');
  const vip = await add(at, 'VIP');
  await Promise.all([tap(at, 'add-label', vip.id), tap(at, 'add-label', vip.id)]);
  expect(await at.query('select 1 from contact_labels')).toHaveLength(1);
  const both = await Promise.allSettled([add(at, 'Same'), add(at, 'same')]);
  expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(both.find(({ status }) => status === 'rejected')).toMatchObject({ reason: refusal('labelExists') });
  await act(at.owner, at.id, { action: 'opportunity', conversation: at.conversation, name: 'Still works' });
});

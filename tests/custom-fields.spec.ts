import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { shop, type Shop } from './commerce';
import { person, takesTurns, type User } from './people';
import { readClient } from '../src/client-api';
import {
  type CustomFields,
  customFieldAction,
  customFields,
  fieldLimit,
  type FieldFilter,
} from '../src/custom-fields';
import { customerImportAction, type CustomerPreview, importCustomers } from '../src/customer-import';
import { scoped } from '../src/db';
import { developerAction, developers } from '../src/developers';
import { tableIn } from '../src/csv';
import { actExports, buildExport, openExport } from '../src/exports';
import { runJobs } from '../src/jobs';
import { labelAction, labels } from '../src/labels';
import { decide } from '../src/outreach-policy';
import {
  changeContact,
  type Contact,
  contactChange,
  contactFilters,
  listContacts,
  readContact,
  readConversation,
} from '../src/records';
import { uuid } from '../src/http';
import { likelyZone } from '../src/zones';

takesTurns(test);

const define = (at: Shop, data: object, by: User = at.owner) =>
  customFields(by.id, at.id, customFieldAction.parse(data));
const field = async (at: Shop, en: string, ar: string, type = 'text', rest: object = {}) => {
  const { rows } = await define(at, {
    ...{ action: 'create', en, ar, type, required: false, options: [], ...rest },
  });
  return rows.at(-1)!;
};
const contactOf = async (at: Shop, by: User = at.owner, id = at.contact) =>
  (await readContact(by.id, at.id, id)).contact;
const fill = async (at: Shop, fields: Record<string, unknown>, extra: object = {}, by: User = at.owner) => {
  const contact = await contactOf(at, by);
  return changeContact(
    by.id,
    at.id,
    contact.id,
    contactChange.parse({
      ...{ action: 'profile', revision: contact.updated_at, name: contact.name },
      ...{ country: contact.country, language: contact.language },
      ...{ interests: contact.interests, fields, ...extra },
    }),
  );
};
const held = (contact: Contact) =>
  Object.fromEntries(contact.fields.map(({ key, value }): [string, unknown] => [key, value]));
/** Another customer who has written, so lists have more than one row. */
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
const bikes = [
  { en: 'Road bike', ar: 'دراجة طريق' },
  { en: 'City bike', ar: 'دراجة مدينة' },
];

test('PH-D5 · an owner defines fields of four kinds, renames, orders, archives and restores them', async () => {
  const at = await shop(await person('Field owner'), 'Field shop', 'retail');
  const [lead, agent] = [await person('Field lead'), await person('Field agent')];
  await at.join(lead, 'manager');
  await at.join(agent, 'agent');
  const other = await shop(await person('Other owner'), 'Other shop', 'retail');

  const bike = await field(at, 'Bike type', 'نوع الدراجة', 'choice', { options: bikes });
  expect(bike).toMatchObject({ key: 'bike_type', type: 'choice', required: false, archived: false });
  expect(bike.options).toEqual(bikes.map((one) => ({ value: one.en, ...one })));
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const service = await field(at, 'Next service', 'الصيانة القادمة', 'date');
  // A name that the customer file already uses, and one with no Latin letters, still get a key of their own.
  expect((await field(at, 'Labels', 'ملصقات')).key).toBe('labels_2');
  expect((await field(at, 'ملاحظات', 'ملاحظات')).key).toBe('field');

  // A manager of the whole business shares this work. Nobody else changes it, and everyone who serves customers reads it.
  await define(at, { action: 'move', id: service.id, by: -1 }, lead);
  const seen = await customFields(agent.id, at.id);
  expect(seen).toMatchObject({ mayEdit: false });
  expect(seen.rows.slice(0, 3).map(({ key }) => key)).toEqual(['bike_type', 'next_service', 'height_in_cm']);
  expect(seen.rows.every(({ used }) => used === null)).toBe(true);
  await at.query("update memberships set scope='teams' where user_id=$1", [lead.id]);
  for (const by of [agent, lead])
    await expect(define(at, { action: 'archive', id: height.id }, by)).rejects.toMatchObject({
      status: 403,
    });
  await expect(customFields(other.owner.id, at.id)).rejects.toMatchObject({ status: 403 });
  await expect(define(other, { action: 'archive', id: height.id })).rejects.toMatchObject({ status: 404 });
  expect((await customFields(other.owner.id, other.id)).rows).toEqual([]);

  // A new name keeps the key and the value, so nothing outside breaks. A choice somebody has is retired, not lost.
  await fill(at, { [bike.id]: 'Road bike' });
  const renamed = {
    action: 'change',
    id: bike.id,
    revision: bike.revision,
    en: 'Kind of bike',
    ar: 'نوع الدراجة',
    required: false,
    options: [
      { value: 'City bike', en: 'Town bike', ar: 'دراجة مدينة' },
      { en: 'Cargo bike', ar: 'دراجة نقل' },
    ],
  };
  const after = (await define(at, renamed)).rows[0];
  expect(after).toMatchObject({ key: 'bike_type', en: 'Kind of bike', used: 1 });
  expect(after.options).toEqual([
    { value: 'City bike', en: 'Town bike', ar: 'دراجة مدينة' },
    { value: 'Cargo bike', en: 'Cargo bike', ar: 'دراجة نقل' },
    { value: 'Road bike', ...bikes[0], retired: true },
  ]);
  await expect(define(at, renamed)).rejects.toMatchObject({ code: 'fieldChanged' });
  expect(held(await fill(at, { [bike.id]: 'Road bike' }))).toMatchObject({ bike_type: 'Road bike' });
  await fill(at, { [bike.id]: 'City bike' });
  await expect(fill(at, { [bike.id]: 'Road bike' })).rejects.toMatchObject({ code: 'fieldValue' });
  const back = (
    await define(at, {
      ...renamed,
      revision: after.revision,
      options: [...renamed.options.slice(0, 1), bikes[0]],
    })
  ).rows[0];
  expect(back.options.map(({ value, retired }) => [value, !!retired])).toEqual([
    ['City bike', false],
    ['Road bike', false],
  ]);

  await expect(field(at, 'HEIGHT IN CM', 'شيء آخر')).rejects.toMatchObject({ code: 'fieldExists' });
  await define(at, { action: 'archive', id: height.id });
  expect(Object.keys(held(await contactOf(at)))).not.toContain('height_in_cm');
  await field(at, 'Height in cm', 'الطول بالسم', 'number');
  await expect(define(at, { action: 'restore', id: height.id })).rejects.toMatchObject({
    code: 'fieldExists',
  });
  const { rows } = await customFields(at.owner.id, at.id);
  for (let count = rows.filter(({ archived }) => !archived).length; count < fieldLimit; count++)
    await field(at, `Extra ${count}`, `إضافي ${count}`);
  await expect(field(at, 'One too many', 'واحد زائد')).rejects.toMatchObject({ code: 'fieldLimit' });

  for (const bad of [
    { type: 'choice', options: [] },
    { type: 'text', options: bikes },
    { type: 'choice', options: [bikes[0], { ...bikes[0], ar: 'أخرى' }] },
    { type: 'colour', options: [] },
    { type: 'text', options: [], en: ' ' },
  ])
    expect(
      customFieldAction.safeParse({ action: 'create', en: 'A', ar: 'ب', required: false, ...bad }).success,
      JSON.stringify(bad),
    ).toBe(false);
  const log = await at.query<{ action: string }>(
    "select action from tenant_audit where action like 'field.%'",
  );
  expect(new Set(log.map(({ action }) => action))).toEqual(
    new Set(['field.created', 'field.moved', 'field.changed', 'field.archived']),
  );
});

test('PH-D5 · staff fill the fields in, and the server refuses what does not fit', async () => {
  const at = await shop(await person('Filling owner'), 'Filling shop', 'retail');
  const agent = await person('Filling agent');
  await at.join(agent, 'agent');
  await at.query('update conversations set assignee=$1', [agent.id]);
  const frame = await field(at, 'Frame number', 'رقم الهيكل');
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const service = await field(at, 'Next service', 'الصيانة القادمة', 'date');
  const bike = await field(at, 'Bike type', 'نوع الدراجة', 'choice', { options: bikes });

  const saved = await fill(
    at,
    {
      [frame.id]: '  WX-204 ',
      [height.id]: '١٧٢٫٥',
      [service.id]: '2027-03-09',
      [bike.id]: 'City bike',
    },
    {},
    agent,
  );
  const whole = {
    frame_number: 'WX-204',
    height_in_cm: 172.5,
    next_service: '2027-03-09',
    bike_type: 'City bike',
  };
  expect(held(saved)).toEqual(whole);
  // The same customer beside the conversation, with the same fields.
  expect(held((await readConversation(agent.id, at.id, at.conversation)).contact)).toEqual(whole);

  // A field that is not named keeps its value, and an empty one is cleared.
  expect(held(await fill(at, { [frame.id]: '', [height.id]: 0 }))).toEqual({
    ...whole,
    frame_number: null,
    height_in_cm: 0,
  });
  for (const [id, value] of [
    [height.id, 'tall'],
    [height.id, '1e5'],
    [height.id, '1.23456'],
    [service.id, '2027-02-30'],
    [service.id, '09/03/2027'],
    [service.id, '0027-03-09'],
    [bike.id, 'Unicycle'],
    [bike.id, 'دراجة مدينة'],
    [frame.id, 'x'.repeat(501)],
    [frame.id, 'two\nlines'],
  ])
    await expect(fill(at, { [id]: value }), String(value)).rejects.toMatchObject({ code: 'fieldValue' });
  await expect(fill(at, { [crypto.randomUUID()]: 'x' })).rejects.toMatchObject({ status: 404 });

  // A refused save changes nothing at all, and a form drawn before somebody else saved is stopped.
  const before = await contactOf(at);
  await expect(fill(at, { [height.id]: 'tall' }, { name: 'Half saved' })).rejects.toMatchObject({
    status: 400,
  });
  expect(await contactOf(at)).toEqual(before);
  await fill(at, { [frame.id]: 'WX-9' });
  await expect(fill(at, { [frame.id]: 'WX-8' }, { revision: before.updated_at })).rejects.toMatchObject({
    code: 'contactChanged',
  });

  await define(at, {
    ...{ action: 'change', id: frame.id, revision: frame.revision, en: frame.en, ar: frame.ar },
    ...{ required: true, options: [] },
  });
  await expect(fill(at, { [frame.id]: ' ' })).rejects.toMatchObject({ code: 'fieldRequired' });
  // A box that was archived while the form stood open does not hold up the rest.
  await define(at, { action: 'archive', id: service.id });
  const rest = held(await fill(at, { [service.id]: '2030-01-01', [frame.id]: 'WX-10' }));
  expect(rest).toEqual({ frame_number: 'WX-10', height_in_cm: 0, bike_type: 'City bike' });
  await define(at, { action: 'restore', id: service.id });
  expect(held(await contactOf(at))).toMatchObject({ next_service: '2027-03-09' });
});

test('PH-D5 · the customer list is searched and narrowed by what the fields hold', async () => {
  const at = await shop(await person('Finding owner'), 'Finding shop', 'retail');
  const agent = await person('Finding agent');
  await at.join(agent, 'agent');
  await at.query('update conversations set assignee=$1', [agent.id]);
  const area = await field(at, 'Area', 'المنطقة');
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const service = await field(at, 'Next service', 'الصيانة القادمة', 'date');
  const bike = await field(at, 'Bike type', 'نوع الدراجة', 'choice', { options: bikes });
  const second = await customer(at, 'Second Rider', '+201005550111', at.owner.id);
  const filled = async (id: string, fields: Record<string, unknown>) => {
    const { updated_at: revision, name } = await contactOf(at, at.owner, id);
    const profile = { action: 'profile', revision, name, country: null, language: null };
    await changeContact(at.owner.id, at.id, id, contactChange.parse({ ...profile, interests: [], fields }));
  };
  await filled(at.contact, {
    ...{ [area.id]: 'Harbour', [height.id]: 172.5, [service.id]: '2027-03-09', [bike.id]: 'City bike' },
  });
  await filled(second, { [area.id]: 'Old Town', [height.id]: 160, [service.id]: '2027-04-01' });

  const find = async (query: Record<string, string>, by = at.owner) =>
    (await listContacts(by.id, at.id, contactFilters.parse(query))).rows.map(({ id }) => id);
  for (const q of ['harb', 'مدينة', 'city b', '172.5', '2027-03'])
    expect(await find({ q }), q).toEqual([at.contact]);
  const by = (...filters: Partial<FieldFilter>[]) =>
    find({ fields: JSON.stringify(filters.map((one) => ({ values: [], from: null, to: null, ...one }))) });
  expect(await by({ field: area.id, values: ['Old Town', 'Nowhere'] })).toEqual([second]);
  expect(await by({ field: bike.id, values: ['City bike'] })).toEqual([at.contact]);
  expect(await by({ field: height.id, from: '172.5' })).toEqual([at.contact]);
  expect(await by({ field: height.id, from: '100', to: '172' })).toEqual([second]);
  expect(await by({ field: service.id, from: '2027-03-09', to: '2027-03-31' })).toEqual([at.contact]);
  expect(
    await by({ field: service.id, from: '2027-01-01' }, { field: area.id, values: ['Old Town'] }),
  ).toEqual([second]);
  await expect(by({ field: height.id, from: 'tall' })).rejects.toMatchObject({ code: 'fieldValue' });
  await expect(by({ field: height.id, values: ['172.5'] })).rejects.toMatchObject({ code: 'fieldValue' });
  await expect(by({ field: crypto.randomUUID(), values: ['x'] })).rejects.toMatchObject({ status: 404 });
  expect(() => contactFilters.parse({ fields: 'not json' })).toThrow();

  // Suggested words come only from customers this person can open.
  const words = async (who: User) => ((await customFields(who.id, at.id)) as CustomFields).known[area.id];
  expect(await words(at.owner)).toEqual(['Harbour', 'Old Town']);
  expect(await words(agent)).toEqual(['Harbour']);
  expect(await find({ q: 'old town' }, agent)).toEqual([]);
});

test('PH-D5 · the fields go into the customer file and come back in from one', async () => {
  const at = await shop(await person('Sheet owner'), 'Sheet shop', 'retail');
  const manager = await person('Sheet manager');
  await at.join(manager, 'manager');
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const service = await field(at, 'Next service', 'الصيانة القادمة', 'date');
  const bike = await field(at, 'Bike type', 'نوع الدراجة', 'choice', { options: bikes });
  const second = await customer(at, 'Second Rider', '+20 100 555 0111');
  const twin = await customer(at, 'Shares a phone', '+201005550199');
  await customer(at, 'Also shares it', '+201005550199');

  const read = (csv: string, by = at.owner) =>
    importCustomers(
      by.id,
      at.id,
      customerImportAction.parse({ action: 'preview', csv }),
    ) as Promise<CustomerPreview>;
  const commit = (csv: string, revision: string) =>
    importCustomers(at.owner.id, at.id, customerImportAction.parse({ action: 'commit', csv, revision }));
  const sheet = [
    'Phone,Name,Country,Time zone,Labels,Height in cm,نوع الدراجة,next_service,Shoe size',
    '+1 202-555-0101,,EG,africa/cairo,Club / Returning,172.5,city bike,2027-03-09,44',
    '0020 100 555 0111,Rana Adel,,,,,,,',
  ].join('\n');
  const preview = await read(sheet);
  expect(preview).toMatchObject({ status: 'ready', ignored: ['Shoe size'] });
  if (preview.status !== 'ready') throw new Error('unreachable');
  expect(preview.rows.map(({ record, changes }) => [record, changes.length])).toEqual([
    [2, 6],
    [3, 1],
  ]);
  expect((await contactOf(at)).country).toBeNull();
  await expect(read(sheet, manager)).rejects.toMatchObject({ status: 403 });

  // Somebody edits a customer between the preview and the import.
  await fill(at, { [height.id]: 150 });
  await expect(commit(sheet, preview.revision)).rejects.toMatchObject({ code: 'importChanged' });
  const again = await read(sheet);
  expect(await commit(sheet, (again as { revision: string }).revision)).toEqual({
    status: 'committed',
    changed: 2,
  });
  const contact = await contactOf(at);
  expect(contact).toMatchObject({ country: 'EG', time_zone: 'Africa/Cairo' });
  expect(contact.labels.map(({ name }) => name)).toEqual(['Club', 'Returning']);
  expect(held(contact)).toEqual({
    height_in_cm: 172.5,
    next_service: '2027-03-09',
    bike_type: 'City bike',
  });
  // An empty cell changes nothing.
  expect((await contactOf(at, at.owner, second)).name).toBe('Rana Adel');
  expect(await read(sheet)).toMatchObject({ status: 'ready', rows: [] });

  for (const [csv, issues] of [
    ['name,country\nSam,EG', [{ code: 'noKey' }]],
    ['phone,shoe size\n+12025550101,44', [{ code: 'nothing' }]],
    ['phone,phones,country\n1,2,EG', [{ code: 'headers', column: 'phones' }]],
    ['phone,country\n+12025550101,Egypt', [{ record: 2, column: 'country', code: 'value' }]],
    ['phone,height_in_cm\n+12025550101,tall', [{ record: 2, column: 'height_in_cm', code: 'value' }]],
    ['phone,name\n+12025550101,=1+1', [{ record: 2, column: 'name', code: 'formula' }]],
    ['phone,country\n+447700900999,EG', [{ record: 2, code: 'unknown' }]],
    ['phone,country\n+201005550199,EG', [{ record: 2, code: 'several' }]],
    ['phone,country\n+12025550101,EG\n12025550101,GB', [{ record: 3, code: 'duplicate' }]],
  ] as const) {
    const found = await read(csv);
    expect(found, csv).toMatchObject({ status: 'invalid', issues });
  }

  // The file this app writes can be corrected in a spreadsheet and brought back.
  const { id } = await actExports(at.owner.id, at.id, {
    ...{ action: 'request' as const, kind: 'customers' as const, filters: { grain: 'day' as const } },
    fullContacts: false,
  });
  await runJobs({ 'export.build': buildExport });
  const file = Buffer.from((await openExport(at.owner.id, at.id, id)).bytes).toString();
  // What the file holds stands above its table, and comes back with it without harm.
  expect(await read(file)).toMatchObject({ status: 'ready' });
  const [head, ...lines] = tableIn(file).text.trim().split('\r\n');
  expect(head).toContain('time_zone');
  expect(head).toMatch(/,height_in_cm,next_service,bike_type$/);
  expect(lines.find((line) => line.startsWith(at.contact))).toMatch(/,172\.5,2027-03-09,City bike$/);
  const corrected = [
    head,
    lines.find((line) => line.startsWith(twin))!.replace(/,,$/, ',2028-01-01,Road bike'),
  ];
  const returned = await read(corrected.join('\r\n'));
  expect(returned).toMatchObject({
    status: 'ready',
    rows: [
      {
        name: 'Shares a phone',
        changes: [
          { column: 'next_service', to: '2028-01-01' },
          { column: 'bike_type', to: 'Road bike' },
        ],
      },
    ],
  });
  expect((returned as { ignored: string[] }).ignored).toContain('paid_orders');
  expect(service.archived || bike.archived).toBe(false);
});

test('PH-D5 · a program reads the fields as keys and values, and a removed customer keeps none', async () => {
  const at = await shop(await person('Program owner'), 'Program shop', 'retail');
  const trade = await field(at, 'Profession', 'المهنة');
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const service = await field(at, 'Next service', 'الصيانة القادمة', 'date');
  await fill(
    at,
    { [trade.id]: 'Designer', [height.id]: 172.5, [service.id]: '2027-03-09' },
    { timeZone: 'Africa/Cairo' },
  );
  const { secret } = await developers(
    at.owner.id,
    at.id,
    developerAction.parse({ action: 'new-key', name: 'Website', scopes: ['contacts:read'], days: 30 }),
  );
  const ask = async () => {
    const headers = { host: '127.0.0.1', authorization: `Bearer ${secret}` };
    const request = new Request('http://127.0.0.1/api/v1/contacts', { headers });
    return ((await readClient(request, 'contacts')) as { data: Record<string, unknown>[] }).data[0];
  };
  expect(await ask()).toMatchObject({
    timeZone: 'Africa/Cairo',
    fields: { profession: 'Designer', height_in_cm: 172.5, next_service: '2027-03-09' },
    // Kept for programs written before a business had fields of its own.
    profession: 'Designer',
  });
  await define(at, { action: 'archive', id: trade.id });
  expect(await ask()).toMatchObject({
    fields: { height_in_cm: 172.5, next_service: '2027-03-09' },
    profession: null,
  });
  // An emptied box is left out everywhere, as if nobody had filled it in.
  await fill(at, { [service.id]: '' });
  expect((await ask()).fields).toEqual({ height_in_cm: 172.5 });
  const { rows } = await customFields(at.owner.id, at.id);
  expect(rows.map(({ key, used }) => [key, used])).toEqual([
    ['profession', 1],
    ['height_in_cm', 1],
    ['next_service', 0],
  ]);

  await at.query('select forget_customer($1)', [at.contact]);
  expect(await at.query('select 1 from contact_field_values')).toEqual([]);
  expect(await ask()).toMatchObject({ erased: true, fields: {}, timeZone: null });
});

test('PH-D5 · a choice is found by the name people read, in a file and in a search, and long names stay editable', async () => {
  const at = await shop(await person('Naming owner'), 'Naming shop', 'retail');
  const long = 'x'.repeat(60);
  const [, city] = bikes;
  const bike = await field(at, 'Bike type', 'نوع الدراجة', 'choice', {
    options: [...bikes, { en: long, ar: 'طويل' }],
  });
  const change = async (options: object[]) => {
    const { rows } = await customFields(at.owner.id, at.id);
    const { id, revision, en, ar } = rows[0];
    return (await define(at, { action: 'change', id, revision, en, ar, required: false, options })).rows[0];
  };
  // Two choices get new names, and new ones take the old names over.
  const names = [
    { value: 'Road bike', en: 'Gravel bike', ar: 'دراجة حصى' },
    { value: 'City bike', ...city },
    { value: long, en: 'Short', ar: 'قصير' },
    { en: 'Road bike', ar: 'دراجة طريق' },
    { en: long, ar: 'طويل جدًا' },
  ];
  const { options } = await change(names);
  expect(new Set(options.map(({ value }) => value)).size).toBe(5);
  expect((await change(options.map(({ value, en, ar }) => ({ value, en, ar })))).options).toEqual(options);

  const [gravel, , , road] = options;
  await fill(at, { [bike.id]: road.value });
  const find = async (q: string) =>
    (await listContacts(at.owner.id, at.id, contactFilters.parse({ q }))).rows.length;
  expect([await find('road'), await find('gravel')]).toEqual([1, 0]);
  await fill(at, { [bike.id]: gravel.value });
  expect([await find('road'), await find('gravel')]).toEqual([0, 1]);
  const read = (cell: string) =>
    importCustomers(
      at.owner.id,
      at.id,
      customerImportAction.parse({ action: 'preview', csv: `customer_id,bike_type\n${at.contact},${cell}` }),
    );
  // The customer file holds the names, so what it calls a road bike is the one called so now.
  expect(await read('Gravel bike')).toMatchObject({ status: 'ready', rows: [] });
  expect(await read('دراجة طريق')).toMatchObject({ rows: [{ changes: [{ to: 'Road bike' }] }] });
  const taken = await read('Road bike');
  expect(taken).toMatchObject({ rows: [{ changes: [{ to: 'Road bike' }] }] });
});

test('PH-D5 · a corrected customer file changes only what was corrected', async () => {
  const at = await shop(await person('Round owner'), 'Round shop', 'retail');
  const note = await field(at, 'Note', 'ملاحظة');
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const gears = await field(at, 'Gears', 'السرعات', 'choice', {
    options: [
      { en: '+10 gears', ar: 'أكثر من 10 سرعات' },
      { en: 'One gear', ar: 'سرعة واحدة' },
    ],
  });
  await fill(
    at,
    { [note.id]: '＋1 helmet', [height.id]: 172.5, [gears.id]: '+10 gears' },
    { interests: ['A/B'], country: 'EG' },
  );
  for (const name of ['24/7', 'Club']) {
    const action = labelAction.parse({ action: 'create', name, colour: '#1f6f8b' });
    const { id: label } = (await labels(at.owner.id, at.id, action)).rows.find((row) => row.name === name)!;
    await changeContact(at.owner.id, at.id, at.contact, { action: 'add-label', label });
  }
  const { id } = await actExports(at.owner.id, at.id, {
    ...{ action: 'request' as const, kind: 'customers' as const, filters: { grain: 'day' as const } },
    fullContacts: false,
  });
  await runJobs({ 'export.build': buildExport });
  const csv = Buffer.from((await openExport(at.owner.id, at.id, id)).bytes).toString();
  const read = async (text: string) =>
    importCustomers(at.owner.id, at.id, customerImportAction.parse({ action: 'preview', csv: text }));
  expect(await read(csv)).toMatchObject({ status: 'ready', rows: [] });
  expect(await read(csv.replace('172.5', '180'))).toMatchObject({
    rows: [{ changes: [{ column: 'height_in_cm', to: '180' }] }],
  });
});

test('PH-D5 · a number is found as people write it, and a filter takes every choice a field may have', async () => {
  const at = await shop(await person('Number owner'), 'Number shop', 'retail');
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const area = await field(at, 'Area', 'المنطقة');
  await fill(at, { [height.id]: 172.5, [area.id]: 'Harbour' });
  const find = async (query: Record<string, string>) =>
    (await listContacts(at.owner.id, at.id, contactFilters.parse(query))).rows.length;
  for (const [q, found] of [
    ['172.5', 1],
    ['172.50', 0],
    ['5000', 0],
    ['٢٫٥', 1],
  ] as const)
    expect(await find({ q }), q).toBe(found);
  // As with labels, a word means itself, so an audience holds nobody it did not name.
  const by = (...filters: Partial<FieldFilter>[]) =>
    find({ fields: JSON.stringify(filters.map((one) => ({ values: [], from: null, to: null, ...one }))) });
  expect(await by({ field: area.id, values: ['harbour'] })).toBe(0);
  const many = Array.from({ length: 49 }, (_, place) => `Area ${place}`);
  expect(await by({ field: area.id, values: [...many, 'Harbour'] })).toBe(1);
  const others = [];
  for (let count = 0; count < 12; count++) others.push(await field(at, `Extra ${count}`, `إضافي ${count}`));
  await fill(at, Object.fromEntries(others.map(({ id }) => [id, 'yes'])));
  expect(await by(...others.map(({ id }) => ({ field: id, values: ['yes'] })))).toBe(1);
});

test('PH-D5 · a value from before the rules does not hold up other changes', async () => {
  const at = await shop(await person('Older owner'), 'Older shop', 'retail');
  const note = await field(at, 'Note', 'ملاحظة');
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  await fill(at, { [note.id]: 'one' });
  await at.query("update contact_field_values set text_value=E'one\\ttwo '");
  const old = held(await contactOf(at));
  expect(held(await fill(at, { [note.id]: old.note, [height.id]: 180 }))).toEqual({
    ...old,
    height_in_cm: 180,
  });
  await expect(fill(at, { [note.id]: 'one\tthree' })).rejects.toMatchObject({ code: 'fieldValue' });
});

test('PH-D5 · the old fixed box becomes a field only where it was used, and no saved audience grows', async () => {
  const db = await PGlite.create();
  try {
    const files = readdirSync('migrations').filter((name) => /^\d{3}-.+\.sql$/.test(name));
    const run = (names: string[]) =>
      db.transaction(async (tx) => {
        for (const name of names.sort()) await tx.exec(readFileSync(`migrations/${name}`, 'utf8'));
      });
    await run(files.filter((name) => name < '048'));
    await db.query(
      `insert into "user" (id,name,email,"createdAt","updatedAt") values ('o','Owner','o@example.test',now(),now())`,
    );
    const [used, unused, named] = Array.from({ length: 3 }, () => crypto.randomUUID());
    const audience = (professions: string[]) => ({ language: 'any', labels: ['Regular'], professions });
    for (const id of [used, unused, named]) {
      await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Shop','en','GBP')", [id]);
      await db.query("insert into memberships (workspace_id,user_id,role,name) values ($1,'o','owner','O')", [
        id,
      ]);
      await db.query("insert into contacts (workspace_id,id,name,profession) values ($1,$2,'Sam',$3)", [
        id,
        crypto.randomUUID(),
        id === used ? 'Designer' : null,
      ]);
      await db.query(
        `insert into broadcasts (workspace_id,name,audience,text_en,per_minute,created_by) values ($1,'News',$2,'Hi',5,'o')`,
        [id, audience(id === unused ? [] : ['Designer', 'Baker'])],
      );
    }
    await run(files.filter((name) => name.startsWith('048')));
    const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;
    const fields = await rows<Record<string, unknown>>(
      'select workspace_id,id,key,label_en,label_ar,type,required from custom_fields',
    );
    expect(new Set(fields.map(({ workspace_id }) => workspace_id))).toEqual(new Set([used, named]));
    // Every action that names the field reads its id with this.
    for (const { id } of fields) expect(uuid.safeParse(id).success, String(id)).toBe(true);
    for (const one of fields)
      expect(one).toMatchObject({
        key: 'profession',
        label_en: 'Profession',
        label_ar: 'المهنة',
        type: 'text',
      });
    expect(await rows('select workspace_id,text_value from contact_field_values')).toEqual([
      { workspace_id: used, text_value: 'Designer' },
    ]);
    const kept = await rows<{ workspace_id: string; audience: object }>(
      'select workspace_id,audience from broadcasts',
    );
    for (const { workspace_id, audience } of kept)
      expect(audience).toEqual({
        language: 'any',
        labels: ['Regular'],
        fields:
          workspace_id === unused
            ? []
            : [
                {
                  field: fields.find((one) => one.workspace_id === workspace_id)!.id,
                  values: ['Designer', 'Baker'],
                  from: null,
                  to: null,
                },
              ],
      });
    expect(
      await rows(
        "select 1 from information_schema.columns where table_name='contacts' and column_name='profession'",
      ),
    ).toEqual([]);
    // Row security is back on everything the script had to look through.
    expect(
      await rows(
        `select relname from pg_class where relname in ('contacts','broadcasts','workspaces','custom_fields','contact_field_values')
           and not (relrowsecurity and relforcerowsecurity)`,
      ),
    ).toEqual([]);
  } finally {
    await db.close();
  }
});

test('PH-AI14 · a time zone is suggested only where the country or the number leaves no doubt', () => {
  expect(likelyZone('EG', [])).toBe('Africa/Cairo');
  expect(likelyZone(null, ['+201005550199'])).toBe('Africa/Cairo');
  expect(likelyZone(null, ['+962790000000', '+962780000000'])).toBe('Asia/Amman');
  // What somebody stated counts for more than a number brought from another country.
  expect(likelyZone('JO', ['+201005550199'])).toBe('Asia/Amman');
  for (const [country, phones] of [
    ['US', ['+201005550199']],
    [null, ['+12025550101']],
    [null, ['+79000000000']],
    [null, ['+201005550199', '+971500000000']],
    [null, ['01005550199']],
    [null, []],
    ['AU', []],
  ] as [string | null, string[]][])
    expect(likelyZone(country, phones), JSON.stringify([country, phones])).toBeNull();
});

test('PH-AI14 · quiet hours follow the zone of the customer, and of the business until it is known', async () => {
  const at = await shop(await person('Zone owner'), 'Zone shop', 'retail');
  await at.query('update workspaces set outreach_policy=outreach_policy||$1::jsonb', [
    JSON.stringify({ quietFrom: '21:00', quietTo: '09:00', consent: 'wroteFirst' }),
  ]);
  const now = new Date();
  const next = (hour: number) => {
    const at = new Date(now);
    at.setUTCHours(hour, 0, 0, 0);
    return at > now ? at : new Date(at.getTime() + 86_400_000);
  };
  // A message a person planned for noon in the business's own zone, which is UTC here.
  const noon = next(12);
  const plan = {
    ...{
      id: null,
      workflow: 'manual' as const,
      conversation_id: at.conversation,
      opportunity_id: null,
      ref: null,
    },
    ...{ anchor: '999999999999', text: 'Your bike is ready.', template: null, first_due_at: noon },
  };
  const verdict = () => scoped('', at.id, (tx) => decide(tx, plan, noon));
  expect(await verdict()).toMatchObject({ do: 'send' });
  // Noon in UTC is nine in the evening in Tokyo, so the message waits for the next morning there.
  const saved = await fill(at, {}, { timeZone: 'Asia/Tokyo' });
  expect(saved).toMatchObject({ time_zone: 'Asia/Tokyo', likely_zone: null });
  const waits = await verdict();
  expect(waits).toMatchObject({ do: 'wait', reason: 'quietHours' });
  expect((waits as { until: Date }).until.toISOString().slice(11, 16)).toBe('00:00');
  // A caller that does not speak of the zone leaves it alone, and an empty one takes it away.
  expect((await fill(at, {})).time_zone).toBe('Asia/Tokyo');
  expect((await fill(at, {}, { timeZone: '' })).time_zone).toBeNull();
  expect(await verdict()).toMatchObject({ do: 'send' });
  expect(contactChange.safeParse({ action: 'time-zone', value: 'Moon/Base' }).success).toBe(false);

  // The suggestion is taken in one step, and never over a zone that somebody chose.
  const suggested = await fill(at, {}, { country: 'EG' });
  expect(suggested).toMatchObject({ time_zone: null, likely_zone: 'Africa/Cairo' });
  const accept = (value: string) =>
    changeContact(at.owner.id, at.id, at.contact, contactChange.parse({ action: 'time-zone', value }));
  expect(await accept('Africa/Cairo')).toMatchObject({ time_zone: 'Africa/Cairo', likely_zone: null });
  expect(await accept('Asia/Tokyo')).toMatchObject({ time_zone: 'Africa/Cairo' });
  // The log holds what happened, not what was refused.
  expect(await at.query("select 1 from tenant_audit where action='contact.time-zone'")).toHaveLength(1);
});

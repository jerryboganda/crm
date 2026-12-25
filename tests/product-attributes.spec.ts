import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { draftOf, fakeAi } from './fake-ai';
import { fakeSite } from './fake-site';
import { person, takesTurns, type User } from './people';
import { draftAction, draftReply } from '../src/ai/drafts';
import { evidenceAt } from '../src/ai/evidence';
import { aiAction, aiSettings } from '../src/ai/settings';
import { catalogueImportAction, importCatalogue } from '../src/catalogue-import';
import { readClient, writeItem } from '../src/client-api';
import { records } from '../src/client-api-doc';
import { customFieldAction, customFields } from '../src/custom-fields';
import { developerAction, developers } from '../src/developers';
import { integrationAction, integrations } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { listOffers, offersNow } from '../src/offers';
import { productAttributeAction, productAttributes } from '../src/product-attributes';
import { reconcile } from '../src/reconcile';
import { changeContact, contactChange, readContact } from '../src/records';
import { readRepairs } from '../src/repair';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const services: { stop: () => Promise<unknown> }[] = [];
test.afterAll(() => Promise.all(services.map((service) => service.stop())));

const define = (at: Shop, data: object, by: User = at.owner) =>
  productAttributes(by.id, at.id, productAttributeAction.parse(data));
const attribute = async (at: Shop, en: string, ar: string, type: string, rest: object = {}) =>
  (
    await define(at, {
      ...{ action: 'create', en, ar, type, options: [], matters: true, field: null, rule: 'same', ...rest },
    })
  ).rows.at(-1)!;
const field = async (at: Shop, en: string, ar: string, type: string, options: object[] = []) =>
  (
    await customFields(
      at.owner.id,
      at.id,
      customFieldAction.parse({ action: 'create', en, ar, type, required: false, options }),
    )
  ).rows.at(-1)!;
const levels = [
  { en: 'Beginner', ar: 'مبتدئ' },
  { en: 'Experienced', ar: 'خبير' },
];
/** A bicycle shop that rents and teaches, with what it knows about riders and what it says about its items. */
async function bicycles(name: string) {
  const at = await shop(await person(`${name} owner`), name, 'retail');
  const level = await field(at, 'Riding level', 'مستوى القيادة', 'choice', levels);
  const height = await field(at, 'Height in cm', 'الطول بالسم', 'number');
  const trip = await field(at, 'Day of the trip', 'يوم الرحلة', 'date');
  const suits = await attribute(at, 'Suits', 'يناسب', 'choice', { options: levels, field: level.id });
  const tall = await attribute(at, 'Rider up to (cm)', 'حتى طول (سم)', 'number', {
    ...{ field: height.id, rule: 'at_least' },
  });
  const teacher = await attribute(at, 'Teacher', 'معلم', 'choice', {
    options: [
      { en: 'On your own', ar: 'بمفردك' },
      { en: 'With a teacher', ar: 'مع معلم' },
    ],
  });
  return { at, level, height, trip, suits, tall, teacher };
}
const sells = async (at: Shop, sku: string, more: object = {}, by = at.owner) =>
  act(by, at.id, { action: 'product', sku, name: `Item ${sku}`, amount: 1000, ...more });
const itemOf = async (at: Shop, sku: string) =>
  (await readWorkspace(at.owner.id, at.id)).products!.find((item) => item.sku === sku)!;
const rider = async (at: Shop, fields: Record<string, unknown>) => {
  const { contact } = await readContact(at.owner.id, at.id, at.contact);
  await changeContact(
    at.owner.id,
    at.id,
    at.contact,
    contactChange.parse({
      ...{ action: 'profile', revision: contact.updated_at, name: contact.name },
      ...{ country: contact.country, language: contact.language, interests: [], labels: [], fields },
    }),
  );
};

test('PH-AI9 · an owner says what is worth knowing about an item, whether it matters and what it is matched with', async () => {
  const { at, level, height, trip, suits, tall } = await bicycles('Defining attributes');
  const seen = await productAttributes(at.owner.id, at.id);
  expect(seen).toMatchObject({ mayEdit: true, cover: null });
  expect(seen.rows.map(({ key, type, matters, field, rule }) => [key, type, matters, field, rule])).toEqual([
    ['suits', 'choice', true, level.id, 'same'],
    ['rider_up_to_cm', 'number', true, height.id, 'at_least'],
    ['teacher', 'choice', true, null, 'same'],
  ]);
  expect(seen.fields.map(({ key }) => key)).toEqual(['riding_level', 'height_in_cm', 'day_of_the_trip']);

  // The price of an item has a column already, and two boxes with one name would leave people guessing.
  expect((await attribute(at, 'Price', 'السعر', 'text', { matters: false })).key).toBe('price_2');
  await expect(attribute(at, 'suits', 'آخر', 'text')).rejects.toMatchObject({ code: 'fieldExists' });
  // A number has nothing to say about a day, and only numbers and days can be more or less.
  for (const [type, more] of [
    ['number', { field: trip.id }],
    ['date', { field: level.id }],
    ['text', { field: level.id, rule: 'at_least' }],
    ['number', { rule: 'at_most' }],
  ] as const)
    await expect(attribute(at, `Odd ${type}`, `غريب ${type}`, type, more)).rejects.toMatchObject({
      status: 400,
    });
  await expect(
    attribute(at, 'Elsewhere', 'مكان آخر', 'text', { field: crypto.randomUUID() }),
  ).rejects.toMatchObject({ code: 'fieldChanged' });
  // Words and a list can both name the same thing.
  const words = await field(at, 'Where they ride', 'أين يركب', 'text');
  await attribute(at, 'Made for', 'مصنوع لـ', 'choice', {
    ...{ options: [{ en: 'City', ar: 'المدينة' }], field: words.id, matters: false },
  });

  const changed = await define(at, {
    ...{ action: 'change', id: tall.id, revision: tall.revision, en: 'Fits up to (cm)', ar: tall.ar },
    ...{ options: [], matters: false, field: height.id, rule: 'at_most' },
  });
  expect(changed.rows[1]).toMatchObject({ key: 'rider_up_to_cm', matters: false, rule: 'at_most' });
  await expect(
    define(at, { ...{ action: 'change', id: suits.id, revision: tall.revision, en: 'S', ar: 'ي' }, ...rest }),
  ).rejects.toMatchObject({ code: 'fieldChanged' });

  expect((await define(at, { action: 'cover', field: trip.id })).cover).toBe(trip.id);
  await expect(define(at, { action: 'cover', field: height.id })).rejects.toMatchObject({
    code: 'fieldChanged',
  });
  // A customer field in the archive asks nothing of anybody until it returns.
  for (const [action, matched, cover] of [
    ['archive', null, null],
    ['restore', level.id, trip.id],
  ] as const) {
    for (const { id } of [level, trip])
      await customFields(at.owner.id, at.id, customFieldAction.parse({ action, id }));
    const now = await productAttributes(at.owner.id, at.id);
    expect([now.rows[0].field, now.cover]).toEqual([matched, cover]);
  }
  expect((await define(at, { action: 'cover', field: null })).cover).toBeNull();

  const agent = await person('Attribute agent');
  await at.join(agent, 'agent');
  const read = await productAttributes(agent.id, at.id);
  expect(read).toMatchObject({ mayEdit: false, fields: [] });
  expect(read.rows).toHaveLength(changed.rows.length);
  await expect(define(at, { action: 'archive', id: suits.id }, agent)).rejects.toMatchObject({ status: 403 });
  const stranger = await shop(await person('Attribute stranger'), 'Another shop');
  await expect(productAttributes(stranger.owner.id, at.id)).rejects.toMatchObject({ status: 403 });
  expect((await productAttributes(stranger.owner.id, stranger.id)).rows).toEqual([]);
  expect(await at.query(`select count(*)::int n from tenant_audit where action like 'attribute.%'`)).toEqual([
    { n: 8 },
  ]);
});
const rest = { options: levels, matters: true, field: null, rule: 'same' };

test('PH-AI9 · an item carries its values, how long it lasts and a link in each language', async () => {
  const { at, suits, tall, teacher } = await bicycles('Item values');
  await sells(at, 'ROAD', {
    attributes: { [suits.id]: ['Experienced', 'Beginner'], [tall.id]: '١٩٠', [teacher.id]: [] },
    validFor: 'P3M',
    links: { en: 'https://shop.example.test/en/road', ar: 'https://shop.example.test/ar/road' },
  });
  const road = await itemOf(at, 'ROAD');
  expect(road).toMatchObject({
    // In the order of the list, whatever order somebody ticked them in.
    attributes: { [suits.id]: ['Beginner', 'Experienced'], [tall.id]: 190 },
    ...{ valid_for: 'P3M', link_en: 'https://shop.example.test/en/road' },
    ...{ link_ar: 'https://shop.example.test/ar/road', locked: [] },
  });
  expect(Object.keys(road.attributes)).toHaveLength(2);
  expect((await readWorkspace(at.owner.id, at.id)).attributes!.map(({ key }) => key)).toEqual([
    'suits',
    'rider_up_to_cm',
    'teacher',
  ]);
  // Whatever a form does not name stays, and null empties.
  await sells(at, 'ROAD', { attributes: { [tall.id]: null }, links: { ar: null } });
  expect(await itemOf(at, 'ROAD')).toMatchObject({
    ...{ attributes: { [suits.id]: ['Beginner', 'Experienced'] }, valid_for: 'P3M' },
    ...{ link_en: 'https://shop.example.test/en/road', link_ar: null },
  });
  for (const bad of [
    { attributes: { [tall.id]: 'tall' } },
    { attributes: { [suits.id]: ['Nobody'] } },
    { attributes: { [suits.id]: 3 } },
    { attributes: { [tall.id]: ['190'] } },
  ])
    await expect(sells(at, 'ROAD', bad), JSON.stringify(bad)).rejects.toMatchObject({ code: 'fieldValue' });
  for (const bad of [
    { validFor: '3 months' },
    { links: { en: 'http://shop.example.test' } },
    { links: { en: 'https://user:pass@shop.example.test' } },
    // Copied into a chat, these would end too early or read as another address.
    { links: { en: 'https://shop.example.test/road bike' } },
    { links: { en: 'https://shop.example.test/\u202egnp.exe' } },
    { links: { fr: 'https://shop.example.test' } },
  ])
    await expect(sells(at, 'ROAD', bad), JSON.stringify(bad)).rejects.toThrow();

  // A choice that is taken away stays with the items that have it, and nobody else can pick it.
  const [now] = (await productAttributes(at.owner.id, at.id)).rows;
  expect(now.used).toBe(1);
  await define(at, {
    ...{ action: 'change', id: suits.id, revision: now.revision, en: now.en, ar: now.ar },
    ...{ options: [{ value: 'Experienced', en: 'Fast rider', ar: 'راكب سريع' }] },
    ...{ matters: true, field: now.field, rule: 'same' },
  });
  await sells(at, 'ROAD', { attributes: { [suits.id]: ['Beginner', 'Experienced'] } });
  await expect(sells(at, 'CITY', { attributes: { [suits.id]: ['Beginner'] } })).rejects.toMatchObject({
    code: 'fieldValue',
  });

  // An archived attribute leaves the items, and what they said returns with it.
  await define(at, { action: 'archive', id: suits.id });
  await sells(at, 'ROAD', { attributes: { [suits.id]: ['Experienced'] }, validFor: 'unlimited' });
  expect((await itemOf(at, 'ROAD')).attributes).toEqual({});
  await define(at, { action: 'restore', id: suits.id });
  expect((await itemOf(at, 'ROAD')).attributes).toEqual({ [suits.id]: ['Beginner', 'Experienced'] });

  // A manager may define what is said about items. The items and their prices are the owner's.
  const { id } = await itemOf(at, 'ROAD');
  for (const role of ['manager', 'agent', 'finance'] as const) {
    const by = await person(`Values ${role}`);
    await at.join(by, role);
    await expect(
      act(by, at.id, { action: 'product-details', product: id, validFor: 'P1M' }),
    ).rejects.toMatchObject({ status: 403 });
  }
});

test('PH-AI9 · a website says what its items are like, and a detail it gets wrong never stops a price', async () => {
  const { at, level, suits, tall, teacher } = await bicycles('Website details');
  const site = await fakeSite();
  services.push(site);
  site.key = at.key;
  const road = {
    ...{ id: 'ROAD', name: 'Road bicycle', amount: 90_000, currency: 'GBP' },
    attributes: { suits: 'Beginner', rider_up_to_cm: 185, colour: 'red' },
    validFor: 'P1Y',
    links: { en: 'https://shop.example.test/road' },
  };
  // One from before this was possible keeps working as it is.
  site.offers = [road, { id: 'BELL', name: 'Bell', amount: 500, currency: 'GBP' }];
  await integrations(
    at.owner.id,
    at.id,
    integrationAction.parse({ action: 'commerce-site', endpoint: site.address, paymentLink: null }),
  );
  const daily = async () => {
    await at.query(
      `insert into jobs (workspace_id,kind,subject) values ($1::uuid,'sales.reconcile',$1::uuid::text)
       on conflict (workspace_id,kind,subject) do update set run_at=now()`,
      [at.id],
    );
    await runJobs({ 'sales.reconcile': reconcile }, 50);
  };
  await daily();
  const first = await itemOf(at, 'ROAD');
  expect(first).toMatchObject({
    ...{ managed: true, valid_for: 'P1Y', link_en: 'https://shop.example.test/road', link_ar: null },
    attributes: { [suits.id]: ['Beginner'], [tall.id]: 185 },
  });
  expect([...first.locked].sort()).toEqual([suits.id, tall.id, 'valid_for', 'link_en'].sort());
  expect((await itemOf(at, 'BELL')).locked).toEqual([]);

  // What the website leaves open is filled in here, and what it says is changed there.
  const fill = (more: object) =>
    act(at.owner, at.id, { action: 'product-details', product: first.id, ...more });
  await fill({
    attributes: { [teacher.id]: ['On your own'] },
    links: { ar: 'https://shop.example.test/ar/road' },
  });
  await expect(fill({ attributes: { [tall.id]: 200 } })).rejects.toMatchObject({ code: 'managedOnSite' });
  await expect(fill({ validFor: null })).rejects.toMatchObject({ code: 'managedOnSite' });
  await expect(sells(at, 'ROAD', { validFor: 'P1M' })).rejects.toMatchObject({ code: 'managedOnSite' });
  await daily();
  expect(await itemOf(at, 'ROAD')).toMatchObject({
    attributes: { [suits.id]: ['Beginner'], [tall.id]: 185, [teacher.id]: ['On your own'] },
    link_ar: 'https://shop.example.test/ar/road',
  });

  // Details that do not fit are left out and reported, while the item and its price stay on sale.
  Object.assign(road, {
    attributes: { suits: ['Beginner', 'Martian'], rider_up_to_cm: 'very tall' },
    ...{ validFor: 'soon', links: { en: 'http://shop.example.test/road' }, amount: 95_000 },
  });
  await daily();
  expect(await itemOf(at, 'ROAD')).toMatchObject({
    ...{ amount: 95_000, valid_for: 'P1Y', link_en: 'https://shop.example.test/road' },
    attributes: { [suits.id]: ['Beginner'], [tall.id]: 185 },
  });
  const reports = async () =>
    (await readRepairs(at.owner.id, at.id)).issues.map(({ kind, code, subject }) => [kind, code, subject]);
  expect(await reports()).toEqual([
    ['connection', 'offerDetails', 'ROAD: suits, rider_up_to_cm, validFor, links.en'],
  ]);
  const live = async () => (await offersNow(at.id, at.conversation)).offers;
  expect((await live())[0]).toMatchObject({ sku: 'ROAD', amount: 95_000, valid_for: 'P1Y' });
  // Even something that is not a list of details at all, or not an address.
  Object.assign(road, { attributes: 'none', validFor: 3, links: [] });
  await daily();
  expect(await reports()).toEqual([['connection', 'offerDetails', 'ROAD: attributes, validFor, links']]);
  Object.assign(road, { attributes: {}, validFor: '', links: { en: 'soon', ar: '' }, amount: 96_000 });
  await daily();
  expect(await reports()).toEqual([['connection', 'offerDetails', 'ROAD: validFor, links.en, links.ar']]);
  expect((await live())[0]).toMatchObject({ amount: 96_000, link_en: 'https://shop.example.test/road' });

  // Put right, the report closes by itself. A null takes the detail away.
  Object.assign(road, {
    ...{ attributes: { suits: ['Experienced'], rider_up_to_cm: null }, validFor: 'unlimited' },
    links: { en: 'https://shop.example.test/road-2' },
  });
  await daily();
  expect(await reports()).toEqual([]);
  expect(await itemOf(at, 'ROAD')).toMatchObject({
    ...{ valid_for: 'unlimited', link_en: 'https://shop.example.test/road-2' },
    attributes: { [suits.id]: ['Experienced'], [teacher.id]: ['On your own'] },
  });

  // What the website says at this moment counts for the customer in front of you.
  await rider(at, { [level.id]: 'Experienced' });
  Object.assign(road, { attributes: { suits: ['Beginner'], rider_up_to_cm: 170 } });
  const list = await listOffers(at.owner.id, at.id, { conversation: at.conversation });
  expect(list.offers[0].attributes).toEqual({
    ...{ [suits.id]: ['Beginner'], [tall.id]: 170, [teacher.id]: ['On your own'] },
  });
  expect(list.fit!.advice.ruledOut.map(({ product }) => product)).toEqual([first.id]);

  // Once the website is gone, nobody is asked to put right what it said.
  const connect = (endpoint: string | null) =>
    integrations(
      at.owner.id,
      at.id,
      integrationAction.parse({ action: 'commerce-site', endpoint, paymentLink: null }),
    );
  road.validFor = 'soon';
  await daily();
  expect(await reports()).toHaveLength(1);
  await connect(null);
  expect(await reports()).toEqual([]);
  await connect(site.address);
  await daily();
  expect(await reports()).toHaveLength(1);
  const { connected } = await integrations(at.owner.id, at.id);
  await integrations(
    at.owner.id,
    at.id,
    integrationAction.parse({
      action: 'disconnect',
      id: connected.find(({ kind }) => kind === 'commerce')!.id,
    }),
  );
  expect(await reports()).toEqual([]);
});

test('PH-AI9 · the catalogue file fills in details under the names people read', async () => {
  const { at, suits, tall, teacher } = await bicycles('Details from a file');
  await sells(at, 'ROAD', { attributes: { [teacher.id]: ['On your own'] }, validFor: 'P1Y' });
  const send = (data: object) =>
    importCatalogue(at.owner.id, at.id, catalogueImportAction.parse(data)) as Promise<any>;
  const file =
    'sku,name,price,Suits,حتى طول (سم),teacher,valid_for,link_en,Remarks\r\n' +
    'ROAD,Item ROAD,10.00,مبتدئ / Experienced,190,,90 days,https://shop.example.test/road,new\r\n' +
    'BELL,Bell,5.00,,,,,,\r\n';
  const preview = await send({ action: 'preview', csv: file });
  expect(preview).toMatchObject({
    status: 'ready',
    mapping: {
      ...{ sku: 'sku', valid_for: 'valid_for', link_en: 'link_en' },
      attributes: { [suits.id]: 'Suits', [tall.id]: 'حتى طول (سم)', [teacher.id]: 'teacher' },
    },
    rows: [
      {
        ...{ sku: 'ROAD', change: 'update' },
        details: {
          attributes: { [suits.id]: ['Beginner', 'Experienced'], [tall.id]: 190 },
          ...{ validFor: 'P90D', links: { en: 'https://shop.example.test/road' } },
        },
      },
      { sku: 'BELL', change: 'add', details: {} },
    ],
  });
  const { mapping, revision } = preview;
  expect(await send({ action: 'commit', csv: file, mapping, revision })).toEqual({
    ...{ status: 'committed', changed: 2 },
  });
  // The empty cell left what the item already said.
  expect(await itemOf(at, 'ROAD')).toMatchObject({
    attributes: { [suits.id]: ['Beginner', 'Experienced'], [tall.id]: 190, [teacher.id]: ['On your own'] },
    ...{ valid_for: 'P90D', link_en: 'https://shop.example.test/road', link_ar: null },
  });
  expect((await send({ action: 'preview', csv: file })).rows.map(({ change }: any) => change)).toEqual([
    ...['unchanged', 'unchanged'],
  ]);
  // A column can be left out by hand.
  const { attributes: _, ...plain } = mapping;
  expect((await send({ action: 'preview', csv: file, mapping: plain })).rows[0].details).toEqual({
    ...{ validFor: 'P90D', links: { en: 'https://shop.example.test/road' } },
  });
  const wrong = await send({
    action: 'preview',
    csv:
      'sku,name,price,suits,rider_up_to_cm,valid_for,link_ar\n' +
      'A,A,1,Martian,tall,soon,ftp://shop.example.test\nB,B,1,=1+1,-3,3 months,road page\n',
  });
  expect(wrong.issues).toEqual([
    { record: 2, attribute: suits.id, code: 'value' },
    { record: 2, attribute: tall.id, code: 'value' },
    { record: 2, field: 'valid_for', code: 'value' },
    { record: 2, field: 'link_ar', code: 'value' },
    { record: 3, attribute: suits.id, code: 'formula' },
    { record: 3, field: 'link_ar', code: 'value' },
  ]);
  // Two columns for one attribute leave nobody sure which one counts.
  expect(
    await send({ action: 'preview', csv: 'sku,name,price,suits,يناسب\nA,A,1,Beginner,خبير' }),
  ).toMatchObject({ status: 'invalid', issues: [{ code: 'mapping' }] });
});

test('PH-AI9 · a program reads and writes the details under their keys', async () => {
  const { at, suits, teacher } = await bicycles('Details for programs');
  const { secret } = await developers(
    at.owner.id,
    at.id,
    developerAction.parse({
      ...{ action: 'new-key', name: 'Stock', days: null, scopes: ['catalogue:read', 'catalogue:write'] },
    }),
  );
  const call = (sku: string, body?: object) => {
    const request = new Request(`http://127.0.0.1/api/v1/catalogue/${sku}`, {
      method: body ? 'PUT' : 'GET',
      headers: { host: '127.0.0.1', authorization: `Bearer ${secret}` },
    });
    return (
      body ? writeItem(request, sku, JSON.stringify(body)) : readClient(request, 'catalogue', sku)
    ) as Promise<any>;
  };
  const base = { name: 'Road bicycle', amount: 90_000, currency: 'GBP' };
  const full = {
    ...base,
    attributes: { suits: ['Experienced', 'Beginner'], rider_up_to_cm: 190, teacher: 'On your own' },
    ...{ validFor: 'P3M', links: { en: 'https://shop.example.test/road' } },
  };
  const saved = await call('ROAD', full);
  records.product.parse(JSON.parse(JSON.stringify(saved)));
  expect(saved).toMatchObject({
    attributes: { suits: ['Beginner', 'Experienced'], rider_up_to_cm: 190, teacher: ['On your own'] },
    ...{ validFor: 'P3M', links: { en: 'https://shop.example.test/road', ar: null } },
  });
  expect(await call('ROAD', full)).toEqual(saved);
  expect(await call('ROAD')).toEqual(saved);
  // A program written before this knows nothing of the details, and takes none away.
  expect(await call('ROAD', base)).toEqual(saved);
  expect(await call('ROAD', { ...base, attributes: { teacher: null }, validFor: null })).toMatchObject({
    ...{ attributes: { suits: ['Beginner', 'Experienced'], rider_up_to_cm: 190 }, validFor: null },
  });
  await expect(call('ROAD', { ...base, attributes: { colour: 'red' } })).rejects.toMatchObject({
    ...{ status: 422, code: 'attributeUnknown', detail: { about: 'colour' } },
  });
  await expect(call('ROAD', { ...base, attributes: { rider_up_to_cm: 'tall' } })).rejects.toMatchObject({
    ...{ status: 422, code: 'attributeValue', detail: { about: 'rider_up_to_cm' } },
  });
  await expect(call('ROAD', { ...base, links: { en: 'road' } })).rejects.toThrow(/links/);
  // A name that changed for people is the same to a program.
  const [now] = (await productAttributes(at.owner.id, at.id)).rows;
  await define(at, {
    ...{ action: 'change', id: suits.id, revision: now.revision, en: 'Rider', ar: 'الراكب' },
    options: [
      { value: 'Beginner', en: 'New rider', ar: 'راكب جديد' },
      { value: 'Experienced', en: 'Fast rider', ar: 'راكب سريع' },
    ],
    ...{ matters: true, field: now.field, rule: 'same' },
  });
  await define(at, { action: 'archive', id: teacher.id });
  expect((await call('ROAD')).attributes).toEqual({
    ...{ suits: ['Beginner', 'Experienced'], rider_up_to_cm: 190 },
  });
});

test('PH-AI9 · an offer says which items suit this customer, what to ask, and what sets the rest apart', async () => {
  const { at, level, height, trip, suits, tall, teacher } = await bicycles('Offers that fit');
  await define(at, { action: 'cover', field: trip.id });
  const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);
  const both = { [suits.id]: ['Beginner'], [tall.id]: 190 };
  await sells(at, 'ALONE', {
    ...{ amount: 3000, validFor: 'P90D', attributes: { ...both, [teacher.id]: ['On your own'] } },
  });
  await sells(at, 'TAUGHT', {
    ...{ amount: 9000, validFor: 'P1Y', attributes: { ...both, [teacher.id]: ['With a teacher'] } },
  });
  await sells(at, 'RACER', { validFor: 'P1Y', attributes: { ...both, [suits.id]: ['Experienced'] } });
  await sells(at, 'WEEK', { validFor: 'P1W', attributes: both });
  const read = async () => {
    const { offers, fit } = await listOffers(at.owner.id, at.id, { conversation: at.conversation });
    const named = (rows: { product: string }[]) =>
      rows.map(({ product }) => offers.find((offer) => offer.product === product)!.sku);
    const { advice } = fit!;
    return {
      ...{ suits: named(advice.suits), unsure: named(advice.unsure), ruledOut: named(advice.ruledOut) },
      ...{ ask: advice.ask, differences: advice.differences, fit: fit!, offers },
    };
  };
  const unknown = await read();
  expect(unknown.suits).toEqual([]);
  expect(unknown.ask).toEqual([level.id, height.id, trip.id]);
  expect(unknown.fit.attributes.map(({ key }) => key)).toEqual(['suits', 'rider_up_to_cm', 'teacher']);
  expect(unknown.fit.fields.map(({ key }) => key)).toEqual([
    'riding_level',
    'height_in_cm',
    'day_of_the_trip',
  ]);

  await rider(at, { [level.id]: 'Beginner', [height.id]: '172', [trip.id]: day(30) });
  const known = await read();
  expect(known).toMatchObject({ suits: ['ALONE', 'TAUGHT'], ask: [], differences: [teacher.id] });
  expect(known.ruledOut).toEqual(expect.arrayContaining(['RACER', 'WEEK']));
  expect(known.offers.find(({ sku }) => sku === 'ALONE')).toMatchObject({ valid_for: 'P90D', link_en: null });
  // The sample item says nothing about itself, so nobody can promise that it suits.
  expect(known.unsure).toEqual(['SAMPLE-001']);

  await rider(at, { [trip.id]: day(200) });
  expect(await read()).toMatchObject({ suits: ['TAUGHT'], differences: [] });

  // A business that says nothing about its items sees its offers as before.
  const plain = await shop(await person('Plain owner'), 'Plain shop', 'retail');
  expect(
    (await listOffers(plain.owner.id, plain.id, { conversation: plain.conversation })).fit,
  ).toBeUndefined();
});

test('PH-AI9 · a suggested reply and a checked reply know what an item is like', async () => {
  const { at, suits, tall } = await bicycles('Drafts with details');
  const delivery = await attribute(at, 'In the shop from', 'في المحل من', 'date', { matters: false });
  const extra = await attribute(at, 'Extra', 'إضافة', 'text', { matters: false });
  await sells(at, 'ROAD', {
    ...{ name: 'Road bicycle', validFor: 'P3M', links: { en: 'https://shop.example.test/road' } },
    attributes: {
      ...{ [suits.id]: ['Beginner', 'Experienced'], [tall.id]: 190 },
      ...{ [delivery.id]: '2040-03-09', [extra.id]: 'Lock worth £20' },
    },
  });
  const service = await fakeAi();
  services.push(service);
  const ai = (data: object) => aiSettings(at.owner.id, at.id, aiAction.parse(data));
  await ai({
    ...{ action: 'connect', purpose: 'text', provider: 'compatible', endpoint: service.address },
    ...{ key: service.key, model: 'steady-1', agreed: true },
  });
  await ai({
    ...{ action: 'save', drafts: true, voice: false, checks: 'off', arabic: 'egyptian' },
    ...{ textCap: 1_000_000, speechMinutes: 60 },
  });
  await at.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming',$3)`,
    [at.id, at.conversation, 'Is the road bicycle right for me on 14.02.2040?'],
  );
  let given: any;
  service.reply = ({ prompt }) => {
    given = JSON.parse(prompt.split('\n')[1]).offers.find(({ name }: any) => name === 'Road bicycle');
    return draftOf(
      `The Road bicycle suits beginners up to 190 cm and is yours for 3 months, from ${given.details['In the shop from']}.`,
      [given.id],
    );
  };
  const asked = draftAction.parse({ action: 'draft', conversation: at.conversation }) as {
    conversation: string;
  };
  const made = await draftReply(at.owner.id, at.id, asked);
  expect(given).toMatchObject({
    ...{ lasts: '3 months' },
    details: {
      ...{ Suits: 'Beginner, Experienced', 'Rider up to (cm)': '190' },
      // Money and days are filled in by the app, as everywhere else.
      ...{
        'In the shop from': expect.stringMatching(/^\[\[/),
        Extra: expect.stringMatching(/^Lock worth \[\[/),
      },
    },
  });
  expect(made).toMatchObject({
    help: null,
    text: 'The Road bicycle suits beginners up to 190 cm and is yours for 3 months, from 9 March 2040.',
  });
  const sent = JSON.stringify(service.asked.at(-1));
  expect(sent, 'the customer’s day stays readable').toContain('14.02.2040');
  expect(sent).not.toContain('£20');

  const { facts } = await evidenceAt(at.id, at.conversation, new Date().toISOString());
  const road = facts.filter(({ title, over }) => title === 'Road bicycle' && !over);
  expect(road).toHaveLength(1);
  for (const said of [
    'Suits: Beginner, Experienced',
    'Rider up to (cm): 190',
    'Lasts: 3 months',
    'In the shop from: 2040-03-09',
    'https://shop.example.test/road',
  ])
    expect(road[0].body).toContain(said);
  // A detail that changed later does not blame a reply that was right when it left.
  const then = new Date().toISOString();
  await new Promise((resolve) => setTimeout(resolve, 5));
  await sells(at, 'ROAD', { name: 'Road bicycle', validFor: 'P1M' });
  const old = await evidenceAt(at.id, at.conversation, then);
  expect(old.facts.find(({ title, over }) => title === 'Road bicycle' && !over)!.body).toContain(
    'Lasts: 3 months',
  );
});

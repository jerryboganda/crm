import { expect, test } from '@playwright/test';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { generateText } from 'ai';
import { act, shop, type Shop } from './commerce';
import { draftOf, type FakeAi, fakeAi, noFindings } from './fake-ai';
import { fakeSite } from './fake-site';
import { liveShops } from './live-shop';
import { asOwner, person, takesTurns } from './people';
import { answerAction, approvedAnswers } from '../src/ai/answers';
import { checkReply } from '../src/ai/checks';
import { type Draft, draftAction, draftReply, passOn } from '../src/ai/drafts';
import { lookUp } from '../src/ai/lookup';
import { providerIds, providers, textOptions } from '../src/ai/providers';
import { aiAction, type AiOverview, aiSettings } from '../src/ai/settings';
import { agentTopics, topicAction } from '../src/ai/topics';
import { approvedLinks, linkAction } from '../src/approved-links';
import { attachImage } from '../src/attachments';
import { storedBytes } from '../src/platform/usage';
import { scoped } from '../src/db';
import { integrationAction, integrations } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { writeItem } from '../src/client-api';
import { developerAction, developers } from '../src/developers';
import { reconcile } from '../src/reconcile';
import { actWorkspace, readWorkspace } from '../src/workspace';
import { imageLibrary, largestPicture, libraryAction, uploadImage, viewImage } from '../src/library';

takesTurns(test);
const live = liveShops(test);

let service: FakeAi;
test.beforeAll(async () => {
  service = await fakeAi();
});
test.afterAll(() => service.stop());

const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(200, 1)]);
const jpeg = Buffer.concat([Buffer.from('\xff\xd8\xff', 'latin1'), Buffer.alloc(300, 2)]);

const answers = (at: Shop, fields: object, user = at.owner) =>
  approvedAnswers(user.id, at.id, answerAction.parse(fields));
const says = (at: Shop, title: string, body: string, extra: object = {}) =>
  answers(at, { action: 'save', kind: 'faq', title, body, ...extra });
const links = (at: Shop, fields: object, user = at.owner) =>
  approvedLinks(user.id, at.id, linkAction.parse(fields));
const library = (at: Shop, fields: object, user = at.owner) =>
  imageLibrary(user.id, at.id, libraryAction.parse(fields));
const upload = (at: Shop, details: object, bytes: Buffer = png, user = at.owner) =>
  uploadImage(
    new Request('http://ignored.test/', {
      method: 'POST',
      headers: { 'x-details': encodeURIComponent(JSON.stringify(details)) },
      body: new Uint8Array(bytes),
    }),
    user.id,
    at.id,
  );
const product = async (at: Shop, name: string, amount: number, extra: object = {}) => {
  await act(at.owner, at.id, {
    action: 'product',
    name,
    sku: name.toUpperCase().replace(/\W/g, '-'),
    amount,
    ...extra,
  });
  return (await at.query<{ id: string }>('select id from products where name=$1', [name]))[0].id;
};
const hears = (at: Shop, text: string) =>
  at.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming',$3)`,
    [at.id, at.conversation, text],
  );
const draft = (at: Shop, fields: object = {}): Promise<Draft> =>
  draftReply(
    at.owner.id,
    at.id,
    draftAction.parse({ action: 'draft', conversation: at.conversation, ...fields }) as {
      conversation: string;
    },
  );
/** A business that sells bicycles and has suggestions switched on. */
const helped = async (name: string, checks = 'off') => {
  const at = await shop(await person(`${name} owner`), name);
  await aiSettings(
    at.owner.id,
    at.id,
    aiAction.parse({
      action: 'connect',
      purpose: 'text',
      provider: 'compatible',
      endpoint: service.address,
      key: service.key,
      model: 'steady-1',
      agreed: true,
    }),
  );
  await aiSettings(
    at.owner.id,
    at.id,
    aiAction.parse({
      ...{ action: 'save', drafts: true, voice: false, checks, arabic: 'egyptian' },
      ...{ textCap: 1_000_000, speechMinutes: 60 },
    }),
  );
  return at;
};
const given = () => JSON.parse(service.asked.at(-1)!.prompt.split('\n')[1]);
const quotes = (name: string) => () => {
  const offer = given().offers.find((item: any) => item.name === name);
  return draftOf(`${name}: ${offer.price}`, [offer.id]);
};
const ended = '2020-01-01T00:00:00Z';
const soon = (hours = 1) => new Date(Date.now() + hours * 3_600_000).toISOString();
/** What the app makes of one more question, once the ones before it have been answered. */
const asking = async (at: Shop, text: string) => {
  await at.say('One moment');
  await hears(at, text);
  return draft(at);
};

test('PH-Q4 · an approved answer keeps its source, dates, language and approver, and a change makes a new version', async () => {
  const [owner, manager, agent] = await Promise.all(
    ['Facts owner', 'Facts manager', 'Facts agent'].map(person),
  );
  const at = await shop(owner, 'Facts shop');
  await at.join(manager, 'manager');
  await at.join(agent, 'agent');
  await says(at, 'Delivery', 'We deliver in two days.', { source: 'Staff handbook, page 4' });
  await says(at, 'الشحن', 'خلال يومين');
  const { answers: listed } = await approvedAnswers(agent.id, at.id);
  const delivery = listed.find(({ title }) => title === 'Delivery')!;
  expect(delivery).toMatchObject({
    version: 1,
    source: 'Staff handbook, page 4',
    language: 'en',
    valid_until: null,
    approved_by: owner.name,
  });
  expect(Date.now() - +new Date(delivery.valid_from)).toBeLessThan(60_000);
  expect(listed.find(({ title }) => title === 'الشحن')).toMatchObject({ language: 'ar', source: null });

  const from = soon();
  const save = { action: 'save', answer: delivery.answer_id, kind: 'faq', title: 'Delivery' };
  await answers(at, { ...save, body: 'We deliver the next day.', validFrom: from }, manager);
  const texts = async (moment: string) => {
    const { rows } = await scoped(owner.id, at.id, (tx) =>
      tx.query<{ body: string; version: number }>(
        `select body,version from approved_answers where title='Delivery' and valid_from<=$1
           and (retired_at is null or retired_at>$1)`,
        [moment],
      ),
    );
    return rows;
  };
  expect(await texts(new Date().toISOString()), 'the present version stays until the next begins').toEqual([
    { body: 'We deliver in two days.', version: 1 },
  ]);
  expect(await texts(new Date(Date.parse(from) + 1000).toISOString())).toEqual([
    { body: 'We deliver the next day.', version: 2 },
  ]);
  const now = await scoped(owner.id, at.id, (tx) => lookUp(tx, 'en'));
  expect(now.answers.filter(({ title }) => title === 'Delivery')).toMatchObject([{ version: 1 }]);

  await answers(at, { ...save, body: 'We deliver today.' }, manager);
  expect(await texts(new Date(Date.parse(from) + 1000).toISOString())).toEqual([
    { body: 'We deliver today.', version: 3 },
  ]);
  await expect(answers(at, { ...save, body: 'x' }, agent)).rejects.toMatchObject({ status: 403 });
  await expect(
    answers(at, { ...save, body: 'x', validFrom: soon(), validUntil: ended }),
  ).rejects.toMatchObject({ code: 'datesCrossed' });
  await answers(at, { action: 'retire', answer: delivery.answer_id });
  await expect(answers(at, { action: 'retire', answer: delivery.answer_id })).rejects.toMatchObject({
    status: 404,
  });
});

test('PH-Q4 · every change to a product is a version with its source, its language and who made it', async () => {
  const at = await shop(await person('Product owner'), 'Product shop');
  const bike = await product(at, 'Road bike', 40000);
  await act(at.owner, at.id, {
    ...{ action: 'product', id: bike, name: 'Road bike', sku: 'ROAD-BIKE', amount: 45000 },
    inclusions: ['قفل'],
  });
  await scoped('', at.id, (tx) => tx.query('update products set amount=46000 where id=$1', [bike]));
  const versions = await at.query(
    'select version,amount,source,language,approved_by from product_versions where product_id=$1 order by version',
    [bike],
  );
  expect(versions).toEqual([
    { version: 1, amount: 40000, source: 'staff', language: 'en', approved_by: at.owner.id },
    { version: 2, amount: 45000, source: 'staff', language: 'both', approved_by: at.owner.id },
    { version: 3, amount: 46000, source: 'api', language: 'both', approved_by: null },
  ]);
  // What an item is like is part of it, also when nothing else changes.
  await act(at.owner, at.id, {
    ...{ action: 'product', id: bike, name: 'Road bike', sku: 'ROAD-BIKE', amount: 46000 },
    ...{ inclusions: ['قفل'], validFor: 'P1Y', links: { en: 'https://shop.example.test/road' } },
  });
  expect(
    await at.query(
      'select version,valid_for,link_en,approved_by from product_versions where product_id=$1 order by version desc limit 2',
      [bike],
    ),
  ).toEqual([
    { version: 4, valid_for: 'P1Y', link_en: 'https://shop.example.test/road', approved_by: at.owner.id },
    { version: 3, valid_for: null, link_en: null, approved_by: null },
  ]);
});

test('PH-Q4 · an item from the website names who chose that website, or confirmed it last', async () => {
  const at = await shop(await person('Website owner'), 'Website shop');
  const second = await person('Second owner');
  await at.join(second, 'agent');
  await asOwner("update memberships set role='owner' where workspace_id=$1 and user_id=$2", [
    at.id,
    second.id,
  ]);
  const site = await fakeSite();
  // Saving the website asks for a reading of it, and so does every day.
  const sync = async () => {
    await asOwner("update jobs set run_at=now() where workspace_id=$1 and kind='sales.reconcile'", [at.id]);
    await runJobs({ 'sales.reconcile': reconcile }, 50);
  };
  const confirms = (user: { id: string }, endpoint: string | null = site.address) =>
    integrations(
      user.id,
      at.id,
      integrationAction.parse({ action: 'commerce-site', endpoint, paymentLink: null }),
    );
  const shown = async () => {
    const { products } = await readWorkspace(at.owner.id, at.id);
    return products!.filter(({ managed }) => managed).map(({ sku, approved_by }) => [sku, approved_by]);
  };
  try {
    site.key = at.key;
    site.offers = [{ id: 'ROAD', name: 'Road bike', amount: 40000, currency: 'GBP' }];
    await confirms(at.owner);
    await sync();
    expect(await shown()).toEqual([['ROAD', at.owner.name]]);

    // Somebody else looks at it and saves the same website again. The price that comes next is theirs.
    site.offers[0].amount = 45000;
    await confirms(second);
    expect(await shown()).toEqual([['ROAD', second.name]]);
    await sync();
    expect(
      await at.query(
        `select v.amount,v.source,v.approved_by from product_versions v join products p on p.id=v.product_id
         where p.sku='ROAD' order by v.version`,
      ),
    ).toEqual([
      { amount: 40000, source: 'site', approved_by: at.owner.id },
      { amount: 45000, source: 'site', approved_by: second.id },
    ]);
  } finally {
    await site.stop();
  }
});

test('PH-Q4 · an item that a program writes with a key names who made that key', async () => {
  const at = await shop(await person('Key owner'), 'Key shop');
  const { secret } = (await developers(
    at.owner.id,
    at.id,
    developerAction.parse({
      action: 'new-key',
      name: 'Stock program',
      scopes: ['catalogue:write'],
      days: null,
    }),
  )) as { secret: string };
  const write = (amount: number) =>
    writeItem(
      new Request('https://crm.example.test/api/v1/catalogue/TANDEM', {
        method: 'PUT',
        headers: { authorization: `Bearer ${secret}` },
      }),
      'TANDEM',
      JSON.stringify({ name: 'Tandem', amount, currency: 'GBP' }),
    );
  await write(50000);
  await write(52000);
  expect(
    await at.query(
      `select v.amount,v.source,v.approved_by from product_versions v join products p on p.id=v.product_id
       where p.sku='TANDEM' order by v.version`,
    ),
  ).toEqual([
    { amount: 50000, source: 'api', approved_by: at.owner.id },
    { amount: 52000, source: 'api', approved_by: at.owner.id },
  ]);
  const { products } = await readWorkspace(at.owner.id, at.id);
  expect(products!.find(({ sku }) => sku === 'TANDEM')).toMatchObject({
    ...{ approved_by: at.owner.name, version_source: 'api' },
  });
});

test('PH-AI4 · a picture belongs to one product or a comparison, and only a current one can go into a chat', async () => {
  const [owner, agent, stranger] = await Promise.all(
    ['Picture owner', 'Picture agent', 'Picture other'].map(person),
  );
  const at = await shop(owner, 'Picture shop');
  await at.join(agent, 'agent');
  const [road, city] = [await product(at, 'Road bike', 40000), await product(at, 'City bike', 30000)];
  const details = { caption: 'Road bike in blue', products: [road] };
  await expect(upload(at, details, png, agent)).rejects.toMatchObject({ status: 403 });
  await expect(upload(at, details, Buffer.from('GIF89a....'))).rejects.toMatchObject({
    code: 'imageUnsupported',
  });
  await expect(upload(at, details, Buffer.alloc(largestPicture + 1))).rejects.toMatchObject({
    code: 'imageTooLarge',
  });
  await expect(upload(at, { ...details, products: [] })).rejects.toMatchObject({ status: 400 });
  await expect(upload(at, { ...details, products: [crypto.randomUUID()] })).rejects.toMatchObject({
    status: 404,
  });
  await upload(at, details);
  await upload(at, { caption: 'مقارنة', products: [road, city], source: 'Studio' }, jpeg);

  const { images, mayEdit } = await imageLibrary(agent.id, at.id);
  expect(mayEdit).toBe(false);
  const single = images.find(({ products }) => products.length === 1)!;
  const both = images.find(({ products }) => products.length === 2)!;
  expect(single).toMatchObject({
    version: 1,
    language: 'en',
    approved_by: owner.name,
    caption: 'Road bike in blue',
  });
  expect(both).toMatchObject({ language: 'ar', source: 'Studio' });
  expect(both.products.map(({ name }) => name)).toEqual(['City bike', 'Road bike']);
  const shown = await viewImage(agent.id, at.id, both.id);
  expect(shown.headers.get('content-type')).toBe('image/jpeg');
  expect(Buffer.from(await shown.arrayBuffer())).toEqual(jpeg);
  expect(await scoped(owner.id, at.id, (tx) => storedBytes(tx, at.id))).toBe(png.length + jpeg.length);

  // Owner rule, 30 December 2026: AI never sends audio. The library is all an automatic reply can attach.
  for (const sound of ['OggS', 'ID3', 'RIFF....WAVE'])
    await expect(
      upload(at, details, Buffer.concat([Buffer.from(sound), Buffer.alloc(200, 1)])),
    ).rejects.toMatchObject({ code: 'imageUnsupported' });
  await expect(
    asOwner("update media_assets set media_type='audio/ogg' where workspace_id=$1", [at.id]),
  ).rejects.toThrow(/check constraint/);

  const elsewhere = await shop(stranger, 'Other picture shop');
  await expect(viewImage(stranger.id, elsewhere.id, single.id)).rejects.toMatchObject({ status: 404 });
  await expect(
    attachImage(stranger.id, elsewhere.id, elsewhere.conversation, single.id),
  ).rejects.toMatchObject({
    code: 'imageOver',
  });
  await expect(upload(elsewhere, details)).rejects.toMatchObject({ status: 404 });
  expect((await imageLibrary(stranger.id, elsewhere.id)).images).toEqual([]);

  const file = await attachImage(owner.id, at.id, at.conversation, single.id);
  expect(file).toMatchObject({
    name: 'Road bike.png',
    media_type: 'image/png',
    caption: 'Road bike in blue',
  });
  await at.say('Here it is', owner, { files: [file.id] });
  expect((await at.chat()).messages.at(-1)!.files).toMatchObject([{ id: file.id }]);

  const late = await attachImage(owner.id, at.id, at.conversation, single.id);
  await library(at, { action: 'save', image: single.asset_id, caption: 'Road bike, 2027', products: [road] });
  await expect(at.say('Again', owner, { files: [late.id] })).rejects.toMatchObject({ code: 'imageOver' });
  await expect(attachImage(owner.id, at.id, at.conversation, single.id)).rejects.toMatchObject({
    code: 'imageOver',
  });
  const next = (await imageLibrary(owner.id, at.id)).images.find(({ version }) => version === 2)!;
  expect(next).toMatchObject({ caption: 'Road bike, 2027', byte_count: png.length });
  await upload(at, { image: next.asset_id, caption: 'Road bike, new photo', products: [road] }, jpeg);
  await library(at, { action: 'retire', image: next.asset_id });
  expect((await imageLibrary(owner.id, at.id)).images).toHaveLength(1);
});

test('PH-AI8 · an approved link has a purpose, needs and a language, and there is one for each purpose', async () => {
  const at = await shop(await person('Link owner'), 'Link shop');
  const level = {
    ...{ action: 'save', purpose: 'level', title: 'Level test', url: 'https://school.example/level' },
    ...{ language: 'en', needs: 'An email address and 20 minutes.' },
  };
  for (const url of ['http://school.example/a', 'https://user:pass@school.example/a', 'javascript:alert(1)'])
    expect(linkAction.safeParse({ ...level, url }).success, url).toBe(false);
  await links(at, level);
  await expect(links(at, { ...level, title: 'Second test' })).rejects.toMatchObject({ code: 'linkTaken' });
  await links(at, { ...level, title: 'اختبار المستوى', language: 'ar', url: 'https://school.example/ar' });
  await links(at, {
    ...level,
    purpose: 'other',
    title: 'Map',
    language: 'both',
    url: 'https://school.example/map',
  });
  const { links: listed } = await approvedLinks(at.owner.id, at.id);
  expect(listed.map(({ title, purpose, version }) => [title, purpose, version])).toEqual([
    ['Level test', 'level', 1],
    ['Map', 'other', 1],
    ['اختبار المستوى', 'level', 1],
  ]);
  const english = await scoped(at.owner.id, at.id, (tx) => lookUp(tx, 'en'));
  expect(english.links.map(({ title }) => title)).toEqual(['Level test', 'Map']);

  await at.say('Try https://school.example/level.');
  const one = listed[0];
  await links(at, { ...level, link: one.link_id, url: 'https://school.example/new' });
  await expect(at.say('Try https://school.example/level.')).rejects.toMatchObject({ code: 'linkOver' });
  await at.say('Try https://school.example/new or https://elsewhere.example/free');
});

test('PH-B01 · in Egyptian Arabic, a changed price and an ended discount are used at once, with sources and times', async () => {
  const at = await helped('Lookup shop');
  const bike = await product(at, 'Road bike', 40000);
  await says(at, 'Road bike', 'A light bike for long rides.', { product: bike, keywords: ['عجلة الطريق'] });
  await says(at, 'Summer discount', '20% off every bike.', { keywords: ['خصم الصيف'], validUntil: soon() });
  await hears(at, 'بكام عجلة الطريق؟');
  service.reply = quotes('Road bike');
  const before = await draft(at);
  expect(before).toMatchObject({ language: 'ar', help: null });
  expect(before.text).toContain('400');

  await act(at.owner, at.id, {
    action: 'product',
    id: bike,
    name: 'Road bike',
    sku: 'ROAD-BIKE',
    amount: 45000,
  });
  const after = await draft(at);
  expect(after.text).toContain('450');
  expect(after.sources).toMatchObject([{ kind: 'offer', id: bike, title: 'Road bike', version: 2 }]);
  expect(after.lookupMs).toBeGreaterThanOrEqual(0);
  expect(after.totalMs).toBeGreaterThanOrEqual(after.lookupMs);
  expect(await at.query('select sources,lookup_ms,total_ms from ai_drafts where id=$1', [after.id])).toEqual([
    { sources: after.sources, lookup_ms: after.lookupMs, total_ms: after.totalMs },
  ]);

  await asOwner(
    "update approved_answers set valid_until=now() where workspace_id=$1 and title='Summer discount'",
    [at.id],
  );
  await hears(at, 'هو خصم الصيف لسه موجود؟');
  service.reply = () => draftOf('أيوه موجود.', []);
  expect(await draft(at)).toMatchObject({ help: 'expired', question: 'Summer discount' });
  expect(JSON.stringify(given())).not.toContain('Summer discount');
});

test('PH-B01 · contradicting, ended and missing information each hand over with their own reason', async () => {
  const at = await helped('Reasons shop');
  const bike = await product(at, 'Road bike', 40000);
  await product(at, 'Old tandem', 90000, { priceUntil: ended });
  service.reply = () => draftOf('Let me tell you.', []);

  await says(at, 'Road bike offer', 'The price of the road bike is £380.', { product: bike });
  await hears(at, 'What is the price of the road bike?');
  expect(await draft(at)).toMatchObject({ help: 'conflict', question: 'Road bike offer' });
  expect(JSON.stringify(given().approved_answers)).toContain('a person must confirm this figure');

  await says(at, 'Repairs', 'A repair costs £30.');
  await says(at, 'Repairs', 'A repair costs £45.', { source: 'Old leaflet' });
  await hears(at, 'And how much are repairs?');
  expect(await draft(at)).toMatchObject({ help: 'conflict' });
  // A text with one of the disputed prices is thrown away, and the reason is still what disagrees.
  service.reply = () => draftOf('A repair is £30.', []);
  expect(await draft(at)).toMatchObject({
    text: '',
    help: 'conflict',
    question: expect.stringContaining('Repairs'),
  });
  service.reply = () => draftOf('Let me tell you.', []);

  await at.say('One moment');
  await hears(at, 'Is the old tandem still for sale?');
  expect(await draft(at)).toMatchObject({ help: 'expired', question: 'Old tandem' });

  await at.say('One moment');
  await hears(at, 'Do you teach children to ride?');
  expect(await draft(at)).toMatchObject({ help: 'policy', sources: [] });
  await hears(at, 'Thanks a lot!');
  await at.say('One moment');
  await hears(at, 'Thanks a lot!');
  expect(await draft(at)).toMatchObject({ help: null });
});

test('PH-AI4 · the app picks the picture for the products asked about, else the link, else a person', async () => {
  const at = await helped('Choice shop');
  const [road, city] = [await product(at, 'Road bike', 40000), await product(at, 'City bike', 30000)];
  await product(at, 'Tandem', 90000);
  await upload(at, { caption: 'Road bike in blue', products: [road] });
  await upload(at, { caption: 'Road bike £400, City bike £300', products: [road, city], language: 'en' });
  service.reply = () => draftOf('Here you go.', []);
  const asked = (text: string) => asking(at, text);
  const one = await asked('Can you send a photo of the road bike?');
  expect(one).toMatchObject({ help: null, image: { caption: 'Road bike in blue' } });
  expect(one.text).toBe('Here you go.\n\nRoad bike in blue');
  expect(one.sources).toMatchObject([{ kind: 'image', version: 1, title: 'Road bike in blue' }]);
  expect(given().attached_picture).toBe('Road bike');
  expect(await asked('What is the difference between the road bike and the city bike?')).toMatchObject({
    image: { caption: 'Road bike £400, City bike £300' },
  });
  expect(await asked('عايز صورة Road bike'), 'the caption is in another language').toMatchObject({
    image: null,
    help: 'noPicture',
  });
  await act(at.owner, at.id, {
    action: 'product',
    id: city,
    name: 'City bike',
    sku: 'CITY-BIKE',
    amount: 31000,
  });
  expect(await asked('Please compare the road bike and the city bike with a picture')).toMatchObject({
    image: null,
    help: 'conflict',
  });
  const tandem = await asked('Do you have a picture of the tandem?');
  expect(tandem).toMatchObject({ image: null, help: 'noPicture', question: 'Tandem' });
  const [{ id }] = await at.query<{ id: string }>("select id from products where name='Tandem'");
  await links(at, {
    ...{ action: 'save', purpose: 'other', title: 'Tandem page', url: 'https://bikes.example/tandem' },
    ...{ product: id },
  });
  const linked = await asked('Do you have a picture of the tandem?');
  expect(linked).toMatchObject({ image: null, help: null });
  expect(linked.text).toContain('Tandem page: https://bikes.example/tandem');
});

test('PH-AI8 · someone unsure of their level gets the approved test in their language, never another address', async () => {
  const at = await helped('Level shop');
  service.reply = () => draftOf('I can help with that.', []);
  await hears(at, 'I am not sure what my level is');
  expect(await draft(at)).toMatchObject({ help: 'noLink' });
  await links(at, {
    ...{ action: 'save', purpose: 'level', title: 'Level test', url: 'https://school.example/level' },
    ...{ language: 'en', needs: 'It needs an email address.' },
  });
  await links(at, {
    ...{ action: 'save', purpose: 'account', title: 'Open an account', url: 'https://school.example/join' },
    ...{ language: 'en', needs: 'You need an email address.' },
  });
  const level = await draft(at);
  expect(level).toMatchObject({ help: null, sources: [{ kind: 'link', title: 'Level test', version: 1 }] });
  expect(level.text).toBe(
    'I can help with that.\n\nLevel test: https://school.example/level\nIt needs an email address.',
  );
  await at.say(level.text, at.owner, { draft: level.id });

  await hears(at, 'How do I open an account?');
  service.reply = () => {
    const link = given().links.find((item: any) => item.title === 'Open an account');
    expect(link.customer_needs).toBe('You need an email address.');
    return draftOf(`Open it here: ${link.link}`, [link.id]);
  };
  const account = await draft(at);
  expect(account.text).toBe('Open it here: https://school.example/join\n\nYou need an email address.');
  service.reply = () => draftOf('Go to https://school.example/other', []);
  expect(await draft(at)).toMatchObject({ help: 'draftRefused', text: '' });
  service.reply = () => draftOf('Go to [[L9]]', []);
  expect(await draft(at)).toMatchObject({ help: 'draftRefused' });
});

test('PH-AI8 · a chat about something other than buying goes to its team with sales reminders held', async () => {
  const at = await helped('Study shop');
  const topic = (name: string, extra: object = {}) =>
    agentTopics(
      at.owner.id,
      at.id,
      topicAction.parse({
        ...{ action: 'topic', nameEn: name, nameAr: name, about: name, route: 'team', team },
        ...{ helperEn: 'Lesson desk', helperAr: 'مكتب الدروس' },
        ...extra,
      }),
    );
  const [{ id: team }] = await at.query<{ id: string }>(
    "insert into teams (workspace_id,id,name) values ($1,gen_random_uuid(),'Lessons') returning id",
    [at.id],
  );
  await topic('Homework', { sells: false });
  await hears(at, 'Can you check my homework?');
  service.reply = () => ({ ...draftOf('The lesson desk helps with that.', []), topic: 'T1' });
  const made = await draft(at);
  expect(made).toMatchObject({ help: null, topic: { nameEn: 'Homework' } });
  await passOn(at.owner.id, at.id, made.id);
  expect(
    await at.query('select outreach_held_at is not null held,team_id from conversations where id=$1', [
      at.conversation,
    ]),
  ).toEqual([{ held: true, team_id: team }]);
  expect(await at.query('select id from opportunities')).toEqual([]);
});

test('PH-B01 · the search returns one business only, whoever asks and whatever id they send', async () => {
  const [first, second] = [await helped('Apart one'), await helped('Apart two')];
  for (const at of [first, second]) {
    const bike = await product(at, `${at.id} bike`, 40000);
    await says(at, `${at.id} answer`, 'Only ours.');
    await says(at, `${at.id} ended`, 'Only ours.', { validUntil: ended });
    await links(at, {
      action: 'save',
      purpose: 'level',
      title: `${at.id} link`,
      url: `https://x.example/${at.id}`,
    });
    await upload(at, { caption: `${at.id} picture`, products: [bike] });
  }
  for (const [mine, theirs] of [
    [first, second],
    [second, first],
  ]) {
    const found = await scoped(mine.owner.id, mine.id, (tx) => lookUp(tx, 'en'));
    for (const list of [found.answers, found.links, found.images, found.ended]) expect(list).toHaveLength(1);
    expect(JSON.stringify(found)).toContain(mine.id);
    expect(JSON.stringify(found)).not.toContain(theirs.id);
    await expect(approvedLinks(mine.owner.id, theirs.id)).rejects.toMatchObject({ status: 403 });
    await expect(imageLibrary(mine.owner.id, theirs.id)).rejects.toMatchObject({ status: 403 });
    await expect(
      draftReply(mine.owner.id, mine.id, { conversation: theirs.conversation }),
    ).rejects.toMatchObject({ status: 404 });
    await hears(mine, `What does ${theirs.id} answer say?`);
    service.reply = () => draftOf('Let me check.', []);
    await draft(mine);
    expect(JSON.stringify(given())).not.toContain(`${theirs.id} answer`);
  }
});

test('PH-Q4 · versions planned for later never overlap, and one that will not begin leaves the list', async () => {
  const at = await shop(await person('Plan owner'), 'Plan shop');
  await says(at, 'Delivery', 'Two days.');
  const read = async () =>
    (await approvedAnswers(at.owner.id, at.id)).answers.map(({ body, version }) => [version, body]);
  const [{ answer_id: answer }] = (await approvedAnswers(at.owner.id, at.id)).answers;
  const plan = (body: string, hours: number) =>
    answers(at, {
      ...{ action: 'save', answer, kind: 'faq', title: 'Delivery', body },
      validFrom: soon(hours),
    });
  await plan('Next week.', 48);
  await plan('Tomorrow.', 24);
  expect(await read(), 'the second plan takes the place of the first').toEqual([
    [1, 'Two days.'],
    [3, 'Tomorrow.'],
  ]);
  await plan('In three days.', 72);
  expect(await read(), 'a later start keeps the present version longer').toEqual([
    [1, 'Two days.'],
    [4, 'In three days.'],
  ]);
  const until = await at.query<{ same: boolean }>(
    'select a.retired_at=b.valid_from same from approved_answers a join approved_answers b on b.version=4 where a.version=1',
  );
  expect(until).toEqual([{ same: true }]);

  const level = { action: 'save', purpose: 'level', title: 'Level test', language: 'en' };
  await links(at, { ...level, url: 'https://school.example/one' });
  const [{ link_id: link }] = (await approvedLinks(at.owner.id, at.id)).links;
  await links(at, { ...level, link, url: 'https://school.example/two', validFrom: soon(24) });
  // The first address is still in use until tomorrow, so a second one today would leave two to choose from.
  await links(at, {
    ...level,
    link,
    purpose: 'other',
    url: 'https://school.example/two',
    validFrom: soon(24),
  });
  await expect(
    links(at, { ...level, title: 'Second test', url: 'https://school.example/three' }),
  ).rejects.toMatchObject({ code: 'linkTaken' });
  await links(at, {
    ...{ ...level, title: 'Second test', url: 'https://school.example/three' },
    validFrom: soon(25),
  });
});

test('PH-Q4 · dropping a planned change leaves the version in use, for answers, links and pictures', async () => {
  const at = await shop(await person('Drop owner'), 'Drop shop');
  const bike = await product(at, 'Road bike', 40000);
  await says(at, 'Delivery', 'Two days.');
  const [{ answer_id: answer }] = (await approvedAnswers(at.owner.id, at.id)).answers;
  const plan = { action: 'save', answer, kind: 'faq', title: 'Delivery', body: 'One day.' };
  await answers(at, { ...plan, validFrom: soon() });
  const kept = await answers(at, { action: 'retire', answer });
  expect(kept.answers).toMatchObject([{ body: 'Two days.', version: 1, retired_at: null }]);
  await answers(at, { ...plan, validFrom: soon() });
  expect((await approvedAnswers(at.owner.id, at.id)).answers.map(({ version }) => version)).toEqual([1, 3]);
  await answers(at, { action: 'retire', answer });
  expect((await answers(at, { action: 'retire', answer })).answers).toEqual([]);

  await upload(at, { caption: 'Road bike', products: [bike] });
  const [{ asset_id: image }] = (await imageLibrary(at.owner.id, at.id)).images;
  await library(at, { action: 'save', image, caption: 'New bike', products: [bike], validFrom: soon() });
  expect((await library(at, { action: 'retire', image })).images).toMatchObject([
    { caption: 'Road bike', retired_at: null },
  ]);

  const level = { action: 'save', purpose: 'level', title: 'Level test', language: 'en' };
  await links(at, { ...level, url: 'https://school.example/one' });
  const [{ link_id: link }] = (await approvedLinks(at.owner.id, at.id)).links;
  await links(at, {
    ...{ ...level, link, purpose: 'other', url: 'https://school.example/one' },
    validFrom: soon(24),
  });
  await links(at, { ...level, title: 'Next test', url: 'https://school.example/two', validFrom: soon(25) });
  // Going on with the first would leave two level tests from tomorrow.
  await expect(links(at, { action: 'retire', link })).rejects.toMatchObject({ code: 'linkTaken' });
  expect((await approvedLinks(at.owner.id, at.id)).links).toHaveLength(3);
});

test('PH-AI8 · the link of a topic goes out although the same address once stood in the approved links', async () => {
  const at = await shop(await person('Topic link owner'), 'Topic link shop');
  const url = 'https://school.example/lessons';
  await links(at, { action: 'save', purpose: 'other', title: 'Lessons', url });
  const [{ link_id: link }] = (await approvedLinks(at.owner.id, at.id)).links;
  await links(at, { action: 'retire', link });
  await expect(at.say(`Look here: ${url}`)).rejects.toMatchObject({ code: 'linkOver' });
  const topic = { nameEn: 'Lessons', nameAr: 'دروس', about: 'Lessons', route: 'link', link: url };
  const list = await agentTopics(
    at.owner.id,
    at.id,
    topicAction.parse({ action: 'topic', ...topic, helperEn: 'Lesson page', helperAr: 'صفحة الدروس' }),
  );
  expect(list).toBeTruthy();
  await at.say(`Look here: ${url}`);
});

test('PH-B01 · something that has ended says so, also a picture, a price in a picture or a planned successor', async () => {
  const at = await helped('Ended shop');
  const [road, city] = [
    await product(at, 'Road bike', 40000),
    await product(at, 'City bike', 30000, { priceUntil: soon() }),
  ];
  service.reply = () => draftOf('Here you go.', []);
  await upload(at, { caption: 'Road bike in blue', products: [road], validUntil: soon() });
  await upload(at, { caption: 'City bike £300', products: [city] });
  expect(await asking(at, 'Can you send a photo of the city bike?')).toMatchObject({
    help: null,
    image: { caption: 'City bike £300' },
  });
  await asOwner('update media_assets set valid_until=now() where workspace_id=$1 and caption=$2', [
    ...[at.id, 'Road bike in blue'],
  ]);
  await asOwner('update products set price_until=now() where workspace_id=$1 and id=$2', [at.id, city]);
  expect(await asking(at, 'Can you send a photo of the road bike?')).toMatchObject({
    ...{ help: 'expired', question: 'Road bike in blue', image: null },
  });
  expect(await asking(at, 'Can you send a photo of the city bike?')).toMatchObject({
    ...{ help: 'expired', question: 'City bike', image: null },
  });

  await says(at, 'Summer discount', '20% off every bike.', { validUntil: soon() });
  const { answers: known } = await approvedAnswers(at.owner.id, at.id);
  await answers(at, {
    ...{ action: 'save', answer: known[0].answer_id, kind: 'faq', title: 'Summer discount' },
    ...{ body: '10% off.', validFrom: soon(48) },
  });
  await asOwner('update approved_answers set valid_until=now() where workspace_id=$1 and version=1', [at.id]);
  expect(await asking(at, 'Is there still a summer discount?')).toMatchObject({
    ...{ help: 'expired', question: 'Summer discount' },
  });
});

test('PH-AI4 · a silent website is the reason when a price in a picture cannot be checked, and never a missing picture', async () => {
  const at = await helped('Silent shop');
  const site = await fakeSite();
  try {
    site.key = at.key!;
    site.offers = [
      { id: 'ROAD', name: 'Road bike', amount: 40000, currency: 'GBP' },
      { id: 'CITY', name: 'City bike', amount: 30000, currency: 'GBP' },
    ];
    await integrations(
      at.owner.id,
      at.id,
      integrationAction.parse({ action: 'commerce-site', endpoint: site.address, paymentLink: null }),
    );
    service.reply = () => draftOf('Here you go.', []);
    await hears(at, 'Hello');
    await draft(at);
    const ids = await at.query<{ id: string; name: string }>('select id,name from products where active');
    const of = (name: string) => ids.find((item) => item.name === name)!.id;
    await upload(at, { caption: 'Road bike in blue', products: [of('Road bike')] });
    await upload(at, { caption: 'City bike £300', products: [of('City bike')] });
    site.down = true;
    expect(await asking(at, 'Can you send a photo of the road bike?')).toMatchObject({
      ...{ help: null, image: { caption: 'Road bike in blue' } },
    });
    expect(await asking(at, 'Can you send a photo of the city bike?')).toMatchObject({
      ...{ help: 'pricesUnavailable', image: null },
    });
  } finally {
    await site.stop();
  }
});

test('PH-AI4 · asking for a picture is heard after other words about sending', async () => {
  const at = await helped('Heard shop');
  const bike = await product(at, 'Road bike', 40000);
  await upload(at, { caption: 'Road bike', products: [bike], language: 'both' });
  service.reply = () => draftOf('Here you go.', []);
  for (const text of [
    'I got your message, can you send photos of the road bike',
    'I have time now, any pictures of the road bike',
    'بعتلك رسالة امبارح ممكن صورة road bike',
    'عندي سؤال ممكن صورة road bike',
  ])
    expect(await asking(at, text), text).toMatchObject({ image: { caption: 'Road bike' } });
});

test('PH-B01 · a question without a question mark needs a source too, and a customer’s own picture is no request', async () => {
  const at = await helped('Unmarked shop');
  service.reply = () => draftOf('Of course.', []);
  for (const text of [
    'I want to know when the evening classes start',
    'عايز اعرف مواعيد الورش',
    'محتاج تفاصيل عن الورش',
  ])
    expect(await asking(at, text), text).toMatchObject({ help: 'policy' });
  for (const text of [
    'ok see you tomorrow',
    'تمام شكرا',
    'ممكن ابعتلك صورة التحويل',
    'I can send you a photo',
  ])
    expect(await asking(at, text), text).toMatchObject({ help: null });
});

test('PH-AI8 · every way of being unsure gets the test, and what an account needs always goes with its link', async () => {
  const at = await helped('Unsure shop');
  const save = (title: string, extra: object) =>
    links(at, { action: 'save', title, url: 'https://school.example/', ...extra });
  await save('Level test', { purpose: 'level', url: 'https://school.example/level', language: 'en' });
  await save('اختبار المستوى', { purpose: 'level', url: 'https://school.example/ar', language: 'ar' });
  await save('Open an account', {
    ...{ purpose: 'account', url: 'https://school.example/join', language: 'en' },
    needs: 'You need an email address and a phone number.',
  });
  await save('افتح حسابك', {
    ...{ purpose: 'account', url: 'https://school.example/join-ar', language: 'ar' },
    needs: 'محتاج حساب Gmail ورقم موبايل.',
  });
  service.reply = () => draftOf('Of course.', []);
  for (const text of [
    "I don't know which level to choose",
    'Not sure about my level',
    'Which level is right for me',
  ])
    expect((await asking(at, text)).text, text).toContain('https://school.example/level');
  for (const text of ['مش عارف انا مستوى كام', 'محتارة في المستوى المناسب ليا', 'مش متأكد من مستوايا'])
    expect((await asking(at, text)).text, text).toContain('https://school.example/ar');

  // Arabic with a name in Latin letters is still Arabic.
  expect((await asking(at, 'ازاي افتح حساب')).text).toContain('محتاج حساب Gmail ورقم موبايل.');
  const placed = (words: string) => () => {
    const link = given().links.find((item: any) => item.title === 'Open an account');
    return draftOf(`${words} ${link.link}`, [link.id]);
  };
  service.reply = placed('Open it here:');
  expect((await asking(at, 'How do I open an account?')).text).toBe(
    'Open it here: https://school.example/join\n\nYou need an email address and a phone number.',
  );
  service.reply = placed('With your email address and phone number, open it here:');
  expect((await asking(at, 'How do I open an account?')).text).toBe(
    'With your email address and phone number, open it here: https://school.example/join',
  );

  // One address can be the start of another, and a long list still gives the model the link that was chosen.
  for (let index = 0; index < 45; index++)
    await save(`Page ${index}`, { purpose: 'other', url: `https://school.example/join/${index}` });
  service.reply = () => {
    const link = given().links.find((item: any) => item.title === 'Page 44');
    return draftOf(`See also ${link.link}`, [link.id]);
  };
  const long = await asking(at, 'How do I open an account? And where is page 44?');
  expect(long.text).toMatch(/https:\/\/school\.example\/join\n/);
  expect(long.sources.map(({ title }) => title).sort()).toEqual(['Open an account', 'Page 44']);
});

test('PH-Q4 · a reply that somebody typed is stored with the versions it was compared with', async () => {
  const at = await helped('Typed shop', 'silent');
  await product(at, 'Road bike', 40000);
  await says(at, 'Delivery', 'We deliver in two days.');
  service.reply = () => noFindings;
  await at.say('The Road bike is £400 and delivery takes two days.');
  await asOwner('update jobs set run_at=now() where workspace_id=$1', [at.id]);
  await runJobs({ 'reply.check': checkReply });
  const [{ compared }] = await at.query<{ compared: any[] }>('select compared from message_checks');
  expect(compared.map(({ kind, title, version }) => [kind, title, version])).toEqual(
    expect.arrayContaining([
      ['answer', 'Delivery', 1],
      ['offer', 'Road bike', 1],
    ]),
  );
  expect(compared.every(({ id }) => typeof id === 'string')).toBe(true);
});

test('PH-Q4 · a queued message whose picture or link ended meanwhile does not leave', async () => {
  const at = await live.shop('Queue shop');
  await at.deliver((await at.says('Hello')).event);
  const edit = (fields: object) => approvedLinks(at.owner.id, at.workspace, linkAction.parse(fields));
  const { links: listed } = await edit({
    ...{ action: 'save', purpose: 'other', title: 'Map', url: 'https://bikes.example/map' },
  });
  const text = 'We are here: https://bikes.example/map';
  const { id } = await live.reply(at, text);
  await edit({ action: 'retire', link: listed[0].link_id });
  await live.work();
  expect(live.sentTimes(text)).toBe(0);
  expect(await live.state(at, id)).toEqual({ state: 'failed', failure: 'linkOver' });
  await expect(
    actWorkspace(at.owner, at.workspace, { action: 'delivery', message: id, step: 'resend' }),
  ).rejects.toMatchObject({ code: 'linkOver' });
});

test('PH-Q4 · each provider shows what its terms say about training, and OpenRouter is told not to share', async () => {
  const at = await shop(await person('Terms owner'), 'Terms shop');
  const { providers: listed } = (await aiSettings(at.owner.id, at.id)) as AiOverview;
  expect(listed.map(({ id }) => id)).toEqual(providerIds);
  for (const { id, training, terms } of listed) {
    expect(['no', 'paid', 'setting', 'routed', 'ask'], id).toContain(training);
    // A promise needs a page that a person can read it on.
    if (training !== 'ask') expect(terms, id).toMatch(/^https:\/\//);
  }
  expect(providers.deepseek.training).toBe('ask');
  let body: any;
  const model = createOpenRouter({
    apiKey: 'not-a-real-key',
    fetch: async (_, init) => {
      body = JSON.parse(String(init!.body));
      return Response.json({ error: { message: 'stop' } }, { status: 400 });
    },
  }).chat('any/model');
  await generateText({ model, prompt: 'Hi', maxRetries: 0, providerOptions: textOptions }).catch(() => {});
  expect(body.provider).toEqual({ data_collection: 'deny' });
});

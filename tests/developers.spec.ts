import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { person, takesTurns, type User } from './people';
import { readClient, writeItem } from '../src/client-api';
import { describeApi, records } from '../src/client-api-doc';
import { scoped } from '../src/db';
import { developerAction, developers } from '../src/developers';
import { runJobs } from '../src/jobs';
import { handlers } from '../src/worker';

takesTurns(test);

const change = (owner: User, id: string, data: object) =>
  developers(owner.id, id, developerAction.parse(data));
const ask = (key: string | undefined, path: string, body?: object) => {
  const url = new URL(path, 'http://127.0.0.1/api/v1/');
  const request = new Request(url, {
    method: body ? 'PUT' : 'GET',
    headers: { host: '127.0.0.1', ...(key && { authorization: `Bearer ${key}` }) },
  });
  const [, , , name, item] = url.pathname.split('/');
  const id = item && decodeURIComponent(item);
  return (
    body ? writeItem(request, id, JSON.stringify(body)) : readClient(request, name, id)
  ) as Promise<any>;
};
const firstItem = async (home: Shop) => (await home.query<{ id: string }>('select id from products'))[0].id;
const work = async (id: string) => {
  // A repeat waits a while in real life. Here it is due at once.
  for (let turn = 0; turn < 12; turn++) {
    await scoped('', id, (tx) => tx.query("update jobs set run_at=now() where kind like 'webhook.%'"));
    if (!(await runJobs(handlers))) break;
  }
};

type Heard = { id: string; body: any; verified: (secret: string) => boolean };
async function listener() {
  const heard: Heard[] = [];
  const state = { status: 200, heard, before: async () => {} };
  const server = createServer(async (request, response) => {
    let raw = '';
    for await (const part of request) raw += part;
    const time = request.headers['x-event-time'];
    heard.push({
      id: String(request.headers['x-event-id']),
      body: JSON.parse(raw),
      verified: (secret) =>
        String(request.headers['x-event-signature'])
          .split(',')
          .includes(createHmac('sha256', secret).update(`${time}.${raw}`).digest('hex')),
    });
    await state.before();
    response.writeHead(state.status).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/updates`;
  return { ...state, state, url, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('S2.05 · a key reads only what it was given, only in its own business, and stops when revoked', async () => {
  const [owner, other, agent] = await Promise.all(['Key owner', 'Other owner', 'Key agent'].map(person));
  const [mine, theirs] = [await shop(owner, 'Key shop'), await shop(other, 'Other key shop', 'retail')];
  await mine.join(agent, 'agent');
  await expect(developers(agent.id, mine.id)).rejects.toMatchObject({ status: 403 });
  await expect(developers(other.id, mine.id)).rejects.toMatchObject({ status: 403 });

  const made = await change(owner, mine.id, {
    action: 'new-key',
    name: 'Website',
    scopes: ['contacts:read', 'orders:read'],
    days: 90,
  });
  const key = made.secret!;
  expect(made.keys[0]).toMatchObject({ name: 'Website', hint: key.slice(-4), by: owner.name, used_at: null });
  // Nothing that is kept or shown gives the key back.
  expect(JSON.stringify(made.keys)).not.toContain(key.slice(0, -4));
  expect(JSON.stringify(await mine.query('select * from api_keys'))).not.toContain(key.slice(-20));

  const people = await ask(key, 'contacts');
  expect(people).toMatchObject({
    data: [{ id: mine.contact, name: 'Sam Example', phones: ['+12025550101'] }],
    next: null,
  });
  expect(await ask(key, `contacts/${mine.contact}`)).toMatchObject({ id: mine.contact });
  await expect(ask(key, `contacts/${theirs.contact}`)).rejects.toMatchObject({ status: 404 });
  await expect(ask(key, 'conversations')).rejects.toMatchObject({ status: 403, code: 'scopeMissing' });
  await expect(ask(key, 'constructor')).rejects.toMatchObject({ status: 404 });
  for (const wrong of [undefined, 'nonsense', key.slice(0, -1) + (key.endsWith('0') ? '1' : '0')])
    await expect(ask(wrong, 'contacts')).rejects.toMatchObject({ status: 401 });
  // The same secret with another business's name in it opens nothing.
  const swapped = key.replace(mine.id.replaceAll('-', ''), theirs.id.replaceAll('-', ''));
  await expect(ask(swapped, 'contacts')).rejects.toMatchObject({ status: 401 });

  const deal = await mine.deal('Sample study pack');
  const quote = await mine.offer(deal, { product: await firstItem(mine) });
  await mine.event({ event: 'payment', ref: quote.ref, orderId: 'K-1', amount: 10_000, currency: 'GBP' });
  expect(await ask(key, `orders/${quote.ref}`)).toMatchObject({
    id: quote.ref,
    contact: mine.contact,
    amount: 10_000,
    currency: 'GBP',
    refunded: 0,
    paidAt: expect.anything(),
  });

  const shown = await developers(owner.id, mine.id);
  expect(shown.keys[0].used_at).not.toBeNull();
  expect(shown.secret).toBeUndefined();
  await change(owner, mine.id, { action: 'revoke-key', key: shown.keys[0].id });
  await expect(ask(key, 'contacts')).rejects.toMatchObject({ status: 401 });

  const short = (
    await change(owner, mine.id, { action: 'new-key', name: 'Short', scopes: ['contacts:read'], days: 30 })
  ).secret!;
  await mine.query("update api_keys set used_at=now() where name='Short'");
  await (
    await import('./people')
  ).asOwner(
    "update api_keys set expires_at=now()-interval '1 second' where name='Short' and workspace_id=$1",
    [mine.id],
  );
  await expect(ask(short, 'contacts')).rejects.toMatchObject({ status: 401 });
});

test('S2.05 · reading page by page misses nobody, and writing an item twice changes it once', async () => {
  const owner = await person('Catalogue owner');
  const mine = await shop(owner, 'Catalogue shop', 'retail');
  await mine.query(
    `insert into contacts (workspace_id,id,name,created_at)
     select $1,gen_random_uuid(),'Person '||n,'2026-01-01T00:00:00Z' from generate_series(1,7) n`,
    [mine.id],
  );
  const key = (
    await change(owner, mine.id, {
      action: 'new-key',
      name: 'Stock',
      scopes: ['contacts:read', 'catalogue:read', 'catalogue:write'],
      days: null,
    })
  ).secret!;
  const names: string[] = [];
  let next: string | null = '';
  for (let turn = 0; next !== null && turn < 9; turn++) {
    const page: any = await ask(key, `contacts?limit=3${next && `&after=${next}`}`);
    names.push(...page.data.map(({ name }: { name: string }) => name));
    next = page.next;
  }
  // Seven of them share one moment, so only the second part of the place tells them apart.
  expect(names).toHaveLength(8);
  expect(new Set(names).size).toBe(8);
  await expect(ask(key, 'contacts?after=bm90IGpzb24')).rejects.toThrow();
  await expect(ask(key, 'contacts?limit=101')).rejects.toThrow();

  const tea = { name: 'Mint tea', amount: 450, currency: 'GBP', stock: 12 };
  const first = await ask(key, 'catalogue/TEA%20100%25', tea);
  expect(first).toMatchObject({ id: 'TEA 100%', amount: 450, stock: 12, active: true });
  expect(await ask(key, 'catalogue/TEA%20100%25', tea)).toEqual(first);
  expect(await mine.query("select change from stock_moves where actor like 'key:%'")).toEqual([
    { change: 12 },
  ]);
  await expect(ask(key, 'catalogue/TEA', { ...tea, currency: 'USD' })).rejects.toMatchObject({
    code: 'currencyOther',
  });
  await expect(ask(key, 'catalogue/TEA', { ...tea, price: 1 })).rejects.toThrow();
  // Without a count the old one stays.
  expect(
    await ask(key, 'catalogue/TEA%20100%25', { name: 'Mint tea', amount: 500, currency: 'GBP' }),
  ).toMatchObject({ stock: 12, amount: 500 });
  expect(await ask(key, 'catalogue?limit=1')).toMatchObject({
    data: [{ id: 'SAMPLE-001' }],
    next: expect.any(String),
  });
});

test('S2.05 · changes reach the business’s own program signed, once per change, and are tried again', async () => {
  const owner = await person('Hook owner');
  const other = await person('Quiet hook owner');
  const [mine, theirs] = [await shop(owner, 'Hook shop'), await shop(other, 'No hook shop')];
  const program = await listener();
  try {
    expect(() =>
      change(owner, mine.id, {
        action: 'new-webhook',
        url: 'http://example.test/x',
        events: ['order.changed'],
      }),
    ).toThrow();
    const added = await change(owner, mine.id, {
      action: 'new-webhook',
      url: program.url,
      events: ['order.changed', 'opportunity.changed', 'contact.changed'],
    });
    const secret = added.secret!;
    const hook = added.webhooks[0].id;
    await change(owner, mine.id, { action: 'test-webhook', webhook: hook });
    await work(mine.id);
    expect(program.heard).toHaveLength(1);
    expect(program.heard[0].body).toEqual({
      id: program.heard[0].id,
      event: 'test',
      changedAt: expect.any(String),
    });
    expect(program.heard[0].verified(secret)).toBe(true);
    expect(program.heard[0].verified('wrong')).toBe(false);

    const deal = await mine.deal('Sample study pack');
    await theirs.deal('Nobody hears this');
    const quote = await mine.offer(deal, { product: await firstItem(mine) });
    await mine.event({ event: 'payment', ref: quote.ref, orderId: 'H-1', amount: 10_000, currency: 'GBP' });
    program.heard.length = 0;
    await work(mine.id);
    // Three changes to one order before the first try are one message that says how it stands now.
    const about = (event: string) => program.heard.filter(({ body }) => body.event === event);
    expect(about('order.changed')).toHaveLength(1);
    expect(about('order.changed')[0].body.data).toMatchObject({
      id: quote.ref,
      amount: 10_000,
      paidAt: expect.any(String),
    });
    expect(about('opportunity.changed')).toHaveLength(1);
    expect(program.heard.every(({ verified }) => verified(secret))).toBe(true);

    // Down for one try, then back
    program.state.status = 500;
    await mine.query("update contacts set name='New name' where id=$1", [mine.contact]);
    program.heard.length = 0;
    await scoped('', mine.id, (tx) => tx.query("update jobs set run_at=now() where kind='webhook.send'"));
    await runJobs(handlers);
    expect((await developers(owner.id, mine.id)).webhooks[0].recent[0]).toMatchObject({
      state: 'trying',
      status: 500,
      attempts: 1,
    });
    program.state.status = 200;
    await work(mine.id);
    expect(program.heard).toHaveLength(2);
    expect(program.heard[0].id).toBe(program.heard[1].id);
    expect((await developers(owner.id, mine.id)).webhooks[0].recent[0]).toMatchObject({
      state: 'delivered',
      attempts: 2,
    });

    // For one day after a new secret, both work.
    const fresh = (await change(owner, mine.id, { action: 'new-secret', webhook: hook })).secret!;
    await change(owner, mine.id, { action: 'test-webhook', webhook: hook });
    program.heard.length = 0;
    await work(mine.id);
    expect([secret, fresh].map(program.heard[0].verified)).toEqual([true, true]);

    // An address that keeps failing is stopped, and says so
    program.state.status = 500;
    await scoped('', mine.id, (tx) =>
      tx.query('update webhook_endpoints set failures=9 where id=$1', [hook]),
    );
    await mine.query("update contacts set name='Another name' where id=$1", [mine.contact]);
    await work(mine.id);
    let [seen] = (await developers(owner.id, mine.id)).webhooks;
    expect(seen.stopped_at).not.toBeNull();
    expect(seen.recent[0]).toMatchObject({ state: 'failed', status: 500, attempts: 8 });
    expect(await mine.query("select 1 from jobs where kind like 'webhook.%'")).toHaveLength(0);
    await mine.query("update contacts set name='Unheard name' where id=$1", [mine.contact]);
    expect(await mine.query("select 1 from jobs where kind='webhook.send'")).toHaveLength(0);
    await expect(
      change(owner, mine.id, { action: 'resend', delivery: seen.recent[0].id }),
    ).rejects.toMatchObject({ code: 'webhookStopped' });
    await change(owner, mine.id, { action: 'start-webhook', webhook: hook });
    program.state.status = 200;
    program.heard.length = 0;
    await change(owner, mine.id, { action: 'resend', delivery: seen.recent[0].id });
    await work(mine.id);
    expect(program.heard[0].body.data).toMatchObject({ id: mine.contact, name: 'Unheard name' });

    await change(owner, mine.id, { action: 'remove-webhook', webhook: hook });
    await mine.query("update contacts set name='Last name' where id=$1", [mine.contact]);
    await work(mine.id);
    expect(program.heard).toHaveLength(1);
    expect((await developers(owner.id, mine.id)).webhooks).toEqual([]);
  } finally {
    await program.close();
  }
});

test('S2.05 · an update that is being sent for the first time does not read as tried before', async () => {
  const owner = await person('First Try');
  const mine = await shop(owner, 'First try shop');
  const address = await listener();
  const latest = async () => (await developers(owner.id, mine.id)).webhooks[0].recent[0];
  try {
    await change(owner, mine.id, { action: 'new-webhook', url: address.url, events: ['order.changed'] });
    const { webhooks } = await developers(owner.id, mine.id);
    const during: unknown[] = [];
    address.state.before = async () => void during.push((await latest()).state);
    await change(owner, mine.id, { action: 'test-webhook', webhook: webhooks[0].id });
    await work(mine.id);
    // The screen looks again soon only for an update that waits.
    expect(during).toEqual(['waiting']);
    expect(await latest()).toMatchObject({ state: 'delivered', attempts: 1 });
  } finally {
    await address.close();
  }
});

test('S2.05 · an update never goes to an address inside our own network', async () => {
  const owner = await person('Inside owner');
  const mine = await shop(owner, 'Inside shop');
  const { webhooks } = await change(owner, mine.id, {
    action: 'new-webhook',
    url: 'https://localhost:1/updates',
    events: ['contact.changed'],
  });
  await change(owner, mine.id, { action: 'test-webhook', webhook: webhooks[0].id });
  await work(mine.id);
  expect((await developers(owner.id, mine.id)).webhooks[0].recent[0]).toMatchObject({
    state: 'failed',
    status: null,
    failure: 'unreachable',
  });
  await act(owner, mine.id, { action: 'opportunity', conversation: mine.conversation, name: 'Still works' });
});

test('B.028 · the published description of the client API matches what it really answers', async () => {
  const owner = await person('Description owner');
  const mine = await shop(owner, 'Description shop', 'retail');
  const deal = await mine.deal('Tea order');
  const quote = await mine.offer(deal, { product: await firstItem(mine) });
  await mine.event({
    event: 'payment',
    ref: quote.ref,
    orderId: 'D-1',
    ...(await mine.query<{ amount: number; currency: string }>('select amount,currency from quotes'))[0],
  });
  await mine.query("update contacts set country='EG'");
  await mine.query(
    `with l as (insert into labels (workspace_id,name,colour) values ($1,'Regular','#1f6f8b') returning id)
     insert into contact_labels (workspace_id,contact_id,label_id) select $1,$2,id from l`,
    [mine.id, mine.contact],
  );
  const key = (
    await change(owner, mine.id, {
      action: 'new-key',
      name: 'Everything',
      scopes: ['contacts:read', 'conversations:read', 'opportunities:read', 'orders:read', 'catalogue:read'],
      days: 30,
    })
  ).secret!;

  const described = JSON.parse(JSON.stringify(describeApi('https://crm.example.test')));
  expect(described.servers).toEqual([{ url: 'https://crm.example.test/api/v1' }]);
  const listed = Object.keys(described.paths).filter((path) => !path.includes('{'));
  expect(listed).toHaveLength(Object.keys(records).length);
  for (const path of listed) {
    const { items } =
      described.paths[path].get.responses[200].content['application/json'].schema.properties.data;
    const name = items.$ref.split('/').at(-1) as keyof typeof records;
    const { data } = JSON.parse(JSON.stringify(await ask(key, path.slice(1))));
    expect(data.length, path).toBeGreaterThan(0);
    // Strict, so a field the description leaves out fails as well as one it invents.
    for (const row of data) records[name].parse(row);
  }

  const inside = JSON.stringify(described);
  for (const [, name] of inside.matchAll(/"#\/components\/schemas\/(\w+)"/g))
    expect(described.components.schemas, name).toHaveProperty(name);
  const body = described.paths['/catalogue/{sku}'].put.requestBody.content['application/json'].schema;
  expect(body.required).toEqual(['name', 'amount', 'currency']);
  expect(inside).not.toContain(mine.id);
});

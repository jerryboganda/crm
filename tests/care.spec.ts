import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { liveShops } from './live-shop';
import { asOwner, operator, person, takesTurns } from './people';
import { exported, withheld } from '../src/business-file';
import { customFieldAction, customFields } from '../src/custom-fields';
import { applyRetention, scheduleRetention, watchHealth } from '../src/care';
import { businessData, dataAction } from '../src/closure';
import { scoped } from '../src/db';
import { developerAction, developers } from '../src/developers';
import { digestFor, scheduleDigests } from '../src/digest';
import { actExports, openExport, readExports } from '../src/exports';
import { enqueue, jobPool, runJobs } from '../src/jobs';
import { pictureKey } from '../src/knowledge';
import { uploadImage } from '../src/library';
import { objectStore } from '../src/object-store';
import { actConsole, consoleAction, readConsole } from '../src/operators';
import { tenantTables } from '../src/postgres';
import { readContact } from '../src/records';
import { handlers } from '../src/worker';
import { readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);

const data = (actor: string, workspace: string, action?: object) =>
  businessData(actor, workspace, action && dataAction.parse(action));
const query = async <T>(workspace: string, sql: string, args: unknown[] = []) =>
  (await scoped('', workspace, (tx) => tx.query<T & Record<string, unknown>>(sql, args))).rows as T[];
const work = async (id: string, kinds = '%') => {
  for (let turn = 0; turn < 15; turn++) {
    await query(id, 'update jobs set run_at=now() where failed_at is null and kind like $1', [kinds]);
    if (!(await runJobs(handlers, 64))) break;
  }
  expect(
    await query(id, 'select kind,last_error from jobs where attempts>0 and kind like $1', [kinds]),
  ).toEqual([]);
};
const post = async (purpose: string) => {
  const folder = process.env.CRM_LOCAL_AUTH_MAIL_DIR!;
  const all = await Promise.all(
    (await readdir(folder)).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))),
  );
  return all.filter((mail) => mail.purpose === purpose);
};
/** Reads the directory at the end of a zip file, the way an unpacking program does. */
function unzip(file: Uint8Array) {
  const bytes = Buffer.from(file);
  const end = bytes.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const found: Record<string, Buffer> = {};
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    const [packed, size, name, extra] = [
      bytes.readUInt32LE(at + 20),
      bytes.readUInt32LE(at + 24),
      bytes.readUInt16LE(at + 28),
      bytes.readUInt16LE(at + 30),
    ];
    const start = bytes.readUInt32LE(at + 42);
    const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
    const body = bytes.subarray(from, from + packed);
    const content = bytes.readUInt16LE(at + 10) ? inflateRawSync(body) : Buffer.from(body);
    expect(content.byteLength).toBe(size);
    found[bytes.toString('utf8', at + 46, at + 46 + name)] = content;
    at += 46 + name + extra;
  }
  return found;
}

const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(60, 1)]);
/** An approved picture of the first item for sale. */
async function keepPicture(user: string, workspace: string, caption: string) {
  const [{ id }] = await query<{ id: string }>(workspace, 'select id from products limit 1');
  await uploadImage(
    new Request('http://ignored.test/', {
      method: 'POST',
      headers: { 'x-details': encodeURIComponent(JSON.stringify({ caption, products: [id] })) },
      body: new Uint8Array(png),
    }),
    user,
    workspace,
  );
  return (await query<{ file_id: string }>(workspace, 'select file_id from media_assets'))[0].file_id;
}

test.beforeAll(async () => {
  process.env.CRM_LOCAL_AUTH_MAIL_DIR ||= await mkdtemp(join(tmpdir(), 'crm-care-'));
});

test('S2.07 · a business with slow work and a long queue does not hold up a quiet one', async () => {
  const [busy, quiet] = [
    await shop(await person('Busy owner'), 'Busy'),
    await shop(await person('Quiet owner'), 'Quiet'),
  ];
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const running = { now: 0, most: 0 };
  const done: string[] = [];
  const pool = jobPool(
    {
      'test.slow': async () => {
        running.most = Math.max(running.most, ++running.now);
        await held;
        running.now--;
      },
      'test.quick': async ({ workspace_id }) => void done.push(workspace_id),
    },
    6,
    4,
  );
  await scoped('', busy.id, async (tx) => {
    for (let n = 0; n < 40; n++) await enqueue(tx, busy.id, 'test.slow', String(n));
  });
  await pool.fill();
  await expect.poll(() => running.now).toBe(4);
  await scoped('', quiet.id, async (tx) => {
    for (let n = 0; n < 5; n++) await enqueue(tx, quiet.id, 'test.quick', String(n));
  });
  await pool.fill();
  await expect.poll(() => done.length).toBe(5);
  expect(running).toEqual({ now: 4, most: 4 });
  release();
  await expect
    .poll(async () => (await query(busy.id, "select 1 from jobs where kind='test.slow'")).length)
    .toBe(0);
  expect(running.most).toBe(4);
  await pool.idle();
});

test('S2.07 · support holds one kind of work for one business, says why, and the work goes on afterwards', async () => {
  const [staff, one, two] = [
    await operator('Pause operator'),
    await person('Held owner'),
    await person('Free owner'),
  ];
  const [held, free] = [await shop(one, 'Held'), await shop(two, 'Free')];
  const heard: string[] = [];
  const server = createServer((request, response) => {
    heard.push(request.url!);
    request.resume().on('end', () => response.writeHead(200).end());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const place of [held, free])
    await developers(
      place.owner.id,
      place.id,
      developerAction.parse({
        action: 'new-webhook',
        url: `${at}/${place.id}`,
        events: ['opportunity.changed'],
      }),
    );
  const pause = {
    action: 'pause-work',
    workspace: held.id,
    target: 'updates',
    reason: 'Your address is being flooded',
  };
  await expect(actConsole(one, consoleAction.parse(pause))).rejects.toMatchObject({ status: 403 });
  await actConsole(staff, consoleAction.parse(pause));
  await Promise.all([held, free].map((place) => place.deal('Course')));
  for (const place of [held, free]) await work(place.id, 'webhook.%');
  expect(new Set(heard)).toEqual(new Set([`/${free.id}`]));
  expect((await readWorkspace(one.id, held.id)).care).toMatchObject({
    pauses: [{ target: 'updates', reason: 'Your address is being flooded' }],
  });
  expect((await readWorkspace(two.id, free.id)).care!.pauses).toEqual([]);
  expect((await readConsole(staff.id)).pauses).toContainEqual(
    expect.objectContaining({ workspace_id: held.id, target: 'updates' }),
  );
  await actConsole(
    staff,
    consoleAction.parse({ action: 'resume-work', workspace: held.id, target: 'updates' }),
  );
  await work(held.id, 'webhook.%');
  expect(heard).toContain(`/${held.id}`);
  const log = await query<{ action: string }>(held.id, 'select action from tenant_audit where actor=$1', [
    staff.id,
  ]);
  expect(log.map(({ action }) => action).sort()).toEqual(['operator.work_paused', 'operator.work_resumed']);
  await new Promise((resolve) => server.close(resolve));
});

test('S2.07 · trouble in one business is told once to the people who can fix it, and clears by itself', async () => {
  const staff = await operator('Health operator');
  const [ill, well] = [await live.shop('Ill'), await live.shop('Well')];
  await query(ill.workspace, "update channels set state='attention'");
  let clock = Date.now() + 86_400_000;
  const look = () => watchHealth((clock += 600_000));
  await look();
  await look();
  await work(ill.workspace, 'health.tell');
  const told = (await post('needs-attention')).filter(({ to }) => to === ill.owner.email);
  expect(told).toHaveLength(1);
  expect((await post('needs-attention')).filter(({ to }) => to === well.owner.email)).toHaveLength(0);
  expect(
    (await post('client-trouble')).filter(
      ({ to, subject }) => to === staff.email && subject.startsWith('Ill '),
    ),
  ).toHaveLength(1);
  expect((await readWorkspace(ill.owner.id, ill.workspace)).care!.troubles).toEqual(['channel']);
  const agent = await live.colleague(ill, 'Ill agent');
  expect((await readWorkspace(agent.id, ill.workspace)).care!.troubles).toEqual([]);
  expect(
    (await readConsole(staff.id)).alerts.filter(({ workspace_id }) => workspace_id === ill.workspace),
  ).toMatchObject([{ code: 'channel', business: 'Ill' }]);
  await query(ill.workspace, "update channels set state='connected'");
  await look();
  expect((await readWorkspace(ill.owner.id, ill.workspace)).care!.troubles).toEqual([]);
  // It breaks again within the day, so it shows again and nobody gets a second email.
  await query(ill.workspace, "update channels set state='attention'");
  await look();
  await work(ill.workspace, 'health.tell');
  expect((await readWorkspace(ill.owner.id, ill.workspace)).care!.troubles).toEqual(['channel']);
  expect((await post('needs-attention')).filter(({ to }) => to === ill.owner.email)).toHaveLength(1);
});

test('B.053 · the morning summary goes only to those who asked, and counts only what each may see', async () => {
  const [owner, agent, finance] = await Promise.all(
    ['Digest owner', 'Digest agent', 'Digest finance'].map(person),
  );
  const at = await shop(owner, 'Digest shop');
  await at.join(agent, 'agent');
  await at.join(finance, 'finance');
  expect((await digestFor(owner.id, at.id)).lines).toContainEqual({ name: 'waiting', count: 1 });
  expect((await digestFor(agent.id, at.id)).lines).toEqual([]);
  expect((await digestFor(finance.id, at.id)).lines).toEqual([]);
  await act(owner, at.id, { action: 'digest', on: true });
  await act(finance, at.id, { action: 'digest', on: true });
  expect((await readWorkspace(owner.id, at.id)).care!.digest).toBe(true);
  expect((await readWorkspace(agent.id, at.id)).care!.digest).toBe(false);
  // Puts this business where it is nine in the morning now.
  const hour = new Date().getUTCHours();
  const east = ((9 - hour + 36) % 24) - 12;
  await asOwner('update workspaces set time_zone=$2 where id=$1', [
    at.id,

    `Etc/GMT${east > 0 ? '-' : '+'}${Math.abs(east)}`,
  ]);
  await scheduleDigests();
  await scheduleDigests();
  await work(at.id, 'digest.send');
  const mail = (await post('digest')).filter(({ to }) =>
    [owner, agent, finance].some(({ email }) => email === to),
  );
  expect(mail).toHaveLength(1);
  expect(mail[0]).toMatchObject({
    to: owner.email,
    text: expect.stringContaining('Customers waiting for a reply: 1'),
  });
});

test('S2.08 · every table is either in the file an owner takes away or named as left out', () => {
  expect([...exported, ...withheld].sort()).toEqual([...tenantTables].sort());
});

async function sold(at: Shop) {
  const offer = await at.offer(await at.deal('First course'), {
    product: (await at.query<{ id: string }>('select id from products order by amount'))[0].id,
  });
  await at.event({
    ref: offer.ref,
    orderId: `order-${offer.ref}`,
    event: 'payment',
    amount: offer.offer.amount,
    currency: 'GBP',
  });
  return offer;
}
async function keepFile(at: { id: string; conversation: string }, text: string) {
  const id = crypto.randomUUID();
  await objectStore().put(`${at.id}/${id}`, Buffer.from(text), 'text/plain');
  await asOwner(
    `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,ready_at)
     select workspace_id,$2,$4,user_id,'notes.pdf','application/pdf',$3,now()
     from memberships where workspace_id=$1 and role='owner' limit 1`,
    [at.id, id, Buffer.byteLength(text), at.conversation],
  );
  return id;
}

test('S2.08 · an owner takes the whole business away in files that open, without anyone else’s records or secrets', async () => {
  const [owner, manager, stranger] = await Promise.all(
    ['Take owner', 'Take manager', 'Take stranger'].map(person),
  );
  const at = await shop(owner, 'Take away');
  const other = await shop(stranger, 'Not included', 'retail');
  await at.join(manager, 'manager');
  await sold(at);
  const kept = await keepFile(at, 'A photo, in words');
  await keepFile(other, 'Somebody else’s photo');
  const picture = await keepPicture(owner.id, at.id, 'Course plan');
  await keepPicture(stranger.id, other.id, 'Somebody else’s bag');
  for (const [shop, value] of [
    [at, 'Harbour'],
    [other, 'Old Town'],
  ] as const) {
    const area = { action: 'create', en: 'Area', ar: 'المنطقة', type: 'text', required: false, options: [] };
    await customFields(shop.owner.id, shop.id, customFieldAction.parse(area));
    await shop.query(
      `insert into contact_field_values (workspace_id,contact_id,field_id,text_value)
       select $1,$2,id,$3 from custom_fields`,
      [shop.id, shop.contact, value],
    );
  }
  await developers(
    owner.id,
    at.id,
    developerAction.parse({ action: 'new-key', name: 'Site', scopes: ['contacts:read'], days: 90 }),
  );
  await expect(actExports(manager.id, at.id, { action: 'business' })).rejects.toMatchObject({ status: 403 });
  await actExports(owner.id, at.id, { action: 'business' });
  await expect(actExports(owner.id, at.id, { action: 'business' })).rejects.toMatchObject({
    code: 'exportRunning',
  });
  await work(at.id, 'export.build');
  const { rows } = await readExports(owner.id, at.id);
  const parts = rows.filter(({ kind }) => kind === 'business').sort((a, b) => a.part - b.part);
  expect(parts.map(({ part, state }) => [part, state])).toEqual([
    [1, 'ready'],
    [2, 'ready'],
  ]);
  await expect(openExport(manager.id, at.id, parts[0].id)).rejects.toMatchObject({ status: 404 });
  await expect(openExport(stranger.id, at.id, parts[0].id)).rejects.toMatchObject({ status: 403 });
  const records = await openExport(owner.id, at.id, parts[0].id);
  expect(records.name).toBe('business-records.zip');
  const files = unzip(records.bytes);
  const lines = (name: string) =>
    files[name]
      .toString()
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(lines('workspaces.jsonl')).toMatchObject([{ id: at.id, name: 'Take away' }]);
  expect(lines('orders.jsonl')).toHaveLength(1);
  expect(lines('custom_fields.jsonl')).toMatchObject([
    { key: 'area', label_en: 'Area', label_ar: 'المنطقة' },
  ]);
  expect(lines('contact_field_values.jsonl')).toMatchObject([
    { contact_id: at.contact, text_value: 'Harbour' },
  ]);
  for (const [name, content] of Object.entries(files)) {
    expect(content.includes(other.id), name).toBe(false);
    if (name.endsWith('.jsonl') && name !== 'workspaces.jsonl')
      expect(
        lines(name).every(({ workspace_id }) => workspace_id === at.id),
        name,
      ).toBe(true);
  }
  expect(Object.keys(files).some((name) => withheld.some((table) => name === `${table}.jsonl`))).toBe(false);
  const media = await openExport(owner.id, at.id, parts[1].id);
  expect(media.name).toBe('business-files-1.zip');
  const stored = unzip(media.bytes);
  expect(stored[`files/${at.conversation}/${kept}-notes.pdf`].toString()).toBe('A photo, in words');
  const pictures = Object.keys(stored).filter((name) => name.startsWith('library/'));
  expect(pictures).toHaveLength(1);
  expect(pictures[0]).toContain(picture);
  expect(stored[pictures[0]].equals(png)).toBe(true);
});

test('B.044 · one customer can be removed everywhere, while the sale and the other customer stay', async () => {
  const at = await live.shop('Forget');
  const first = await at.says('My passport is A1234567');
  await at.deliver(first.event);
  const second = await at.says(
    'Please keep me',
    {},
    { id: 77, name: 'Omar Said', phone_number: '+201000000002' },
  );
  await at.deliver(second.event);
  await live.work();
  const people = await query<{ id: string; name: string }>(
    at.workspace,
    "select id,name from contacts where name in ('Mona Adel','Omar Said')",
  );
  const [mona, omar] = ['Mona Adel', 'Omar Said'].map((name) => people.find((one) => one.name === name)!);
  const [{ id: chat }] = await query<{ id: string }>(
    at.workspace,
    'select id from conversations where contact_id=$1',
    [mona.id],
  );
  const file = await keepFile({ id: at.workspace, conversation: chat }, 'passport');
  const agent = await live.colleague(at, 'Forget agent');
  await expect(data(agent.id, at.workspace, { action: 'forget', contact: mona.id })).rejects.toMatchObject({
    status: 403,
  });
  await data(at.owner.id, at.workspace, { action: 'forget', contact: mona.id });
  await work(at.workspace, 'customer.forget');
  expect(live.server.requests.map(({ call }) => call)).toContain(
    `DELETE /api/v1/accounts/${at.account}/contacts/${at.customer.id}`,
  );
  await expect(objectStore().get(`${at.workspace}/${file}`, 8)).rejects.toThrow();
  await expect(readContact(at.owner.id, at.workspace, mona.id)).resolves.toMatchObject({
    contact: { name: 'Removed customer', erased: true, identities: [] },
  });
  expect((await readContact(at.owner.id, at.workspace, omar.id)).contact.name).toBe('Omar Said');
  // Looks in every column of every table for what she said and who she was.
  for (const table of tenantTables) {
    const found = await query<{ line: string }>(
      at.workspace,
      `select to_jsonb(t)::text line from ${table} t where to_jsonb(t)::text ~ 'A1234567|Mona Adel|201000000001'`,
    );
    expect(found, table).toEqual([]);
  }
});

test('B.044 · the owner’s rules clear old files and people, and leave recent ones and paying customers', async () => {
  const [owner, manager] = await Promise.all(['Keep owner', 'Keep manager'].map(person));
  const at = await shop(owner, 'Keep rules');
  await at.join(manager, 'manager');
  await sold(at);
  const [old, recent] = [await keepFile(at, 'old'), await keepFile(at, 'new')];
  await query(at.id, 'insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
    at.id,
    crypto.randomUUID(),
    'Long gone',
  ]);
  await asOwner("update attachments set created_at=now()-interval '13 months' where id=$1", [old]);
  await asOwner("update contacts set created_at=now()-interval '3 years' where workspace_id=$1", [at.id]);
  await asOwner(
    "update conversations set last_message_at=now()-interval '3 years',created_at=now()-interval '3 years' where workspace_id=$1",
    [at.id],
  );
  await expect(data(manager.id, at.id, { action: 'keep', files: 12, people: 24 })).rejects.toMatchObject({
    status: 403,
  });
  await applyRetention({ workspace_id: at.id } as never);
  expect(await query(at.id, 'select 1 from attachments where ready_at is not null')).toHaveLength(2);
  expect((await data(owner.id, at.id, { action: 'keep', files: 12, people: 24 })).keep).toEqual({
    files: 12,
    people: 24,
  });
  await work(at.id);
  expect(await query(at.id, 'select id,failure from attachments where ready_at is null')).toEqual([
    { id: old, failure: 'fileExpired' },
  ]);
  expect(Buffer.from(await objectStore().get(`${at.id}/${recent}`, 3)).toString()).toBe('new');
  const names = await query<{ name: string }>(at.id, 'select name from contacts order by name');
  expect(names.map(({ name }) => name)).toEqual(['Removed customer', 'Sam Example']);
  await scheduleRetention(Date.now() + 10 * 86_400_000);
  expect(await query(at.id, "select 1 from jobs where kind='retention.run'")).toHaveLength(1);
});

test('S2.08 · closing stops everything at once, can be undone, and then erases that business and no other', async () => {
  const [at, beside] = [await live.shop('Closing'), await live.shop('Beside')];
  for (const place of [at, beside]) await place.deliver((await place.says('Is this open?')).event);
  await live.work();
  const [{ id: chat }] = await query<{ id: string }>(
    at.workspace,
    "select conversation_id id from messages where text='Is this open?'",
  );
  const file = await keepFile({ id: at.workspace, conversation: chat }, 'to erase');
  const [picture, spared] = [
    await keepPicture(at.owner.id, at.workspace, 'To erase'),
    await keepPicture(beside.owner.id, beside.workspace, 'To keep'),
  ];
  const { secret: key } = await developers(
    at.owner.id,
    at.workspace,
    developerAction.parse({ action: 'new-key', name: 'Site', scopes: ['contacts:read'], days: 90 }),
  );
  await query(at.workspace, 'update outreach_workflows set enabled_at=now()');
  const manager = await live.colleague(at, 'Closing manager', 'manager');
  const close = { action: 'close', name: 'Closing' };
  await expect(data(manager.id, at.workspace, close)).rejects.toMatchObject({ status: 403 });
  await expect(data(at.owner.id, at.workspace, { action: 'close', name: 'closing?' })).rejects.toMatchObject({
    code: 'nameDiffers',
  });
  await data(at.owner.id, at.workspace, close);
  await expect(data(at.owner.id, at.workspace, close)).rejects.toMatchObject({ code: 'alreadyClosing' });
  expect(await query(at.workspace, 'select 1 from api_keys where revoked_at is null')).toHaveLength(0);
  expect(
    await query(at.workspace, 'select 1 from outreach_workflows where enabled_at is not null'),
  ).toHaveLength(0);
  expect(await query(at.workspace, 'select 1 from channels where archived_at is null')).toHaveLength(0);
  expect((await readWorkspace(manager.id, at.workspace)).care!.closing).toBeTruthy();
  const refused = { code: 'CRM01' };
  await expect(
    developers(
      at.owner.id,
      at.workspace,
      developerAction.parse({ action: 'new-key', name: 'Again', scopes: ['contacts:read'], days: 90 }),
    ),
  ).rejects.toMatchObject(refused);
  await expect(live.reply(at, 'Hello')).rejects.toMatchObject({ code: 'channelOff' });
  await runJobs(handlers, 64);
  expect(live.server.requests.map(({ call }) => call)).toContain(
    `DELETE /api/v1/accounts/${at.account}/inboxes/${at.inbox.id}`,
  );
  expect(await query(at.workspace, "select 1 from integrations where status='active'")).toHaveLength(0);
  // The owner can still take a copy.
  await actExports(at.owner.id, at.workspace, { action: 'business' });
  await runJobs(handlers, 64);
  expect((await readExports(at.owner.id, at.workspace)).rows.some(({ state }) => state === 'ready')).toBe(
    true,
  );

  await data(at.owner.id, at.workspace, { action: 'reopen' });
  await developers(
    at.owner.id,
    at.workspace,
    developerAction.parse({ action: 'new-key', name: 'Back', scopes: ['contacts:read'], days: 90 }),
  );
  await data(at.owner.id, at.workspace, close);
  await work(at.workspace, 'workspace.erase');
  expect(await query(at.workspace, 'select 1 from workspaces')).toHaveLength(1);
  await asOwner(
    "update workspace_closures set requested_at=now()-interval '31 days',erase_at=now()-interval '1 day' where workspace_id=$1",
    [at.workspace],
  );
  const before = await counts(beside.workspace);
  await work(at.workspace, 'workspace.erase');
  for (const [table, count] of Object.entries(await counts(at.workspace))) expect(count, table).toBe(0);
  expect(await counts(beside.workspace)).toEqual(before);
  await expect(objectStore().get(`${at.workspace}/${file}`, 8)).rejects.toThrow();
  await expect(objectStore().get(pictureKey(at.workspace, picture), png.length)).rejects.toThrow();
  expect(await objectStore().get(pictureKey(beside.workspace, spared), png.length)).toHaveLength(png.length);
  expect(live.server.accounts.some(({ id }) => id === at.account)).toBe(false);
  expect(live.server.accounts.some(({ id }) => id === beside.account)).toBe(true);
  await expect(readWorkspace(at.owner.id, at.workspace)).rejects.toMatchObject({ status: 403 });
  expect((await asOwner('select 1 from erased_workspaces where id=$1', [at.workspace])).rows).toHaveLength(1);
  expect(key).toBeTruthy();
});

async function counts(workspace: string) {
  const found: Record<string, number> = {};
  for (const table of tenantTables)
    found[table] = Number(
      (
        (
          await asOwner(
            `select count(*) n from ${table} where ${table === 'workspaces' ? 'id' : 'workspace_id'}=$1`,
            [workspace],
          )
        ).rows[0] as { n: string }
      ).n,
    );
  return found;
}

test('S2.08 · nobody can erase a business that is not closing, whatever they call', async () => {
  const at = await shop(await person('Safe owner'), 'Safe');
  await expect(
    scoped(at.owner.id, at.id, (tx) => tx.query('select erase_workspace($1)', [at.id])),
  ).rejects.toThrow(/not due/);
  const reach = await asOwner(
    `select c.relname from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attname='workspace_id' and not a.attisdropped
     where c.relnamespace='public'::regnamespace and c.relkind='r'
       and not exists (select 1 from pg_policy p where p.polrelid=c.oid and p.polname='erase_scope')`,
  );
  // A new table that the eraser cannot reach would leave a closed business's rows behind.
  expect(reach.rows).toEqual([]);
});

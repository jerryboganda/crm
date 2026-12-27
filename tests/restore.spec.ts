import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { act, sell, shop, type Shop } from './commerce';
import { asOwner, person } from './people';
import { agentProfile, profileAction } from '../src/ai/profile';
import { approvedLinks, linkAction } from '../src/approved-links';
import { customFieldAction, customFields } from '../src/custom-fields';
import { database, type Transaction } from '../src/db';
import { forgetCustomer } from '../src/care';
import { labelAction, labels } from '../src/labels';
import { imageLibrary, uploadImage } from '../src/library';
import { pgTransaction, poolFor, tenantTables } from '../src/postgres';
import { changeContact, contactChange, readContact } from '../src/records';
import { actMatch, compareContacts, readMatches } from '../src/merges';
import { deliberate, restoreWorkspace, type RestoreOptions } from '../src/restore';
import { readWorkspace } from '../src/workspace';

const postgres = process.env.CRM_TEST_OWNER_URL;
const tools = process.env.CRM_TEST_PG_BIN;
test.skip(!!postgres && !tools, 'needs pg_dump of the same version as the server, named in CRM_TEST_PG_BIN');
test.setTimeout(120_000);

type Owner = { inside<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>; close(): Promise<unknown> };
const pooled = (url: string): Owner => {
  const pool = poolFor(url, 1);
  return { inside: (fn) => pgTransaction(pool, fn), close: () => pool.end() };
};
/** A copy of everything: a real dump on PostgreSQL, a copied folder in the embedded database. */
async function backup(): Promise<Owner> {
  if (!postgres) {
    const connection = await database();
    if (connection.mode === 'postgres') throw new Error('unreachable');
    const db = await PGlite.create({ loadDataDir: await connection.db.dumpDataDir() });
    return { inside: (fn) => db.transaction(fn), close: () => db.close() };
  }
  const name = `crm_restore_${crypto.randomUUID().slice(0, 8)}`;
  const file = join(await mkdtemp(join(tmpdir(), 'crm-dump-')), 'dump');
  const url = new URL(postgres);
  const run = (tool: string, ...args: string[]) => execFileSync(join(tools!, tool), args, { stdio: 'pipe' });
  run('pg_dump', '--format=custom', `--file=${file}`, `--dbname=${url}`);
  await asOwner(`create database ${name} template template0`);
  url.pathname = `/${name}`;
  run('pg_restore', '--exit-on-error', `--dbname=${url}`, file);
  await rm(file);
  const copy = pooled(url.href);
  return {
    inside: copy.inside,
    close: async () => {
      await copy.close();
      await asOwner(`drop database ${name}`);
    },
  };
}
async function owned<T>(fn: (tx: Transaction) => Promise<T>) {
  if (postgres) {
    const owner = pooled(postgres);
    return owner.inside(fn).finally(owner.close);
  }
  const connection = await database();
  if (connection.mode === 'postgres') throw new Error('unreachable');
  return connection.db.transaction(fn);
}
const damage = (sql: string, args: unknown[]) =>
  owned(async (tx) => {
    await tx.exec('set local session_replication_role=replica');
    await tx.query(sql, args);
  });
const restore = (from: Owner, options: RestoreOptions) =>
  owned((tx) => from.inside((old) => restoreWorkspace(old, tx, options)));
/** Everything one business holds, as one value that changes when any row does. */
const print = async (workspace: string) => {
  const found: Record<string, unknown> = {};
  for (const table of tenantTables)
    found[table] = (
      await asOwner(
        `select count(*)::int rows,md5(coalesce(string_agg(r::text,'|' order by r::text),'')) mark from ${table} r
         where ${table === 'workspaces' ? 'id' : 'workspace_id'}=$1`,
        [workspace],
      )
    ).rows[0];
  return found;
};
const count = async (one: Shop, table: string) =>
  (await one.query<{ n: number }>(`select count(*)::int n from ${table}`))[0].n;

test('PH-D6 · what a restore brings back for a merged profile lies with the person it became', async () => {
  const one = await shop(await person('Rejoined Owner'), 'Rejoined');
  const [second, chat] = [crypto.randomUUID(), crypto.randomUUID()];
  await one.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
    one.id,
    second,
    'Sam again',
  ]);
  await one.query(
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Demo inbox')",
    [one.id, chat, second],
  );
  for (const contact of [one.contact, second])
    await one.query(
      `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
       values ($1,gen_random_uuid(),$2,'email','sam@example.test',now())`,
      [one.id, contact],
    );
  const saved = await backup();
  const { kept, merged } = await compareContacts(one.owner.id, one.id, one.contact, second);
  await actMatch(one.owner.id, one.id, kept.id, {
    action: 'merge',
    other: merged.id,
    revisions: { [kept.id]: kept.updated_at, [merged.id]: merged.updated_at },
    choices: { name: kept.id },
  });
  await damage('delete from conversations where workspace_id=$1 and id=$2', [one.id, chat]);
  await restore(saved, { workspace: one.id, replace: ['contacts'] });
  await saved.close();
  expect(await one.query('select contact_id from conversations where id=$1', [chat])).toEqual([
    { contact_id: kept.id },
  ]);
  expect(await one.query('select merged_into from contacts where id=$1', [merged.id])).toEqual([
    { merged_into: kept.id },
  ]);
});

/** A customer with an email and one with nothing but that email, merged so that the older one took over its details. */
async function merged(one: Shop) {
  const [second, chat] = [crypto.randomUUID(), crypto.randomUUID()];
  await one.query('insert into contacts (workspace_id,id,name,country) values ($1,$2,$3,$4)', [
    one.id,
    second,
    'Alex Private',
    'EG',
  ]);
  await one.query(
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Demo inbox')",
    [one.id, chat, second],
  );
  for (const [contact, value] of [
    [one.contact, 'shared@example.test'],
    [second, 'shared@example.test'],
    [second, 'private@example.test'],
  ])
    await one.query(
      `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
       values ($1,gen_random_uuid(),$2,'email',$3,now())`,
      [one.id, contact, value],
    );
  const label = (
    await labels(
      one.owner.id,
      one.id,
      labelAction.parse({ action: 'create', name: 'VIP', colour: '#1f6f8b' }),
    )
  ).rows[0].id;
  await changeContact(one.owner.id, one.id, second, contactChange.parse({ action: 'add-label', label }));
  const found = await compareContacts(one.owner.id, one.id, one.contact, second);
  await actMatch(one.owner.id, one.id, found.kept.id, {
    action: 'merge',
    other: found.merged.id,
    revisions: { [found.kept.id]: found.kept.updated_at, [found.merged.id]: found.merged.updated_at },
    choices: { name: found.merged.id },
  });
  const undo = async () => {
    const { merges } = await readMatches(one.owner.id, one.id, one.contact);
    await actMatch(one.owner.id, one.id, one.contact, { action: 'undo', merge: merges[0].id });
  };
  return { second, chat, undo };
}

test('PH-D6 · a backup from while two profiles were one brings nothing of the merge back after it was undone', async () => {
  const one = await shop(await person('Parted Owner'), 'Parted');
  const { undo } = await merged(one);
  const saved = await backup();
  await undo();
  const tables = ['contacts', 'contact_identities', 'contact_labels', 'conversations', 'contact_merges'];
  const now = async () => {
    const all = await print(one.id);
    return tables.map((table) => [table, all[table]]);
  };
  const before = await now();
  await restore(saved, { workspace: one.id });
  expect(await now()).toEqual(before);
  await restore(saved, { workspace: one.id, replace: ['contacts', 'contact_identities', 'conversations'] });
  await saved.close();
  expect(await now()).toEqual(before);
});

test('PH-D6 · who was erased after a merge was undone stays erased alone, and leaves nothing with the other', async () => {
  const one = await shop(await person('Apart again Owner'), 'Apart again');
  const { second, chat, undo } = await merged(one);
  const saved = await backup();
  await undo();
  await forgetCustomer({ workspace_id: one.id, subject: second } as never);
  await restore(saved, { workspace: one.id, replace: ['contacts', 'conversations'] });
  await saved.close();
  expect(
    await one.query(
      'select id,name,country,erased_at is not null erased from contacts order by erased_at nulls first',
    ),
  ).toEqual([
    { id: one.contact, name: 'Sam Example', country: null, erased: false },
    { id: second, name: 'Removed customer', country: null, erased: true },
  ]);
  const { contact } = await readContact(one.owner.id, one.id, one.contact);
  expect(contact.identities.map(({ value }) => value)).not.toContain('private@example.test');
  expect(contact.labels).toEqual([]);
  expect(contact.conversations.map(({ id }) => id)).toEqual([one.conversation]);
  expect(
    await one.query('select contact_id,erased_at is not null erased from conversations where id=$1', [chat]),
  ).toEqual([{ contact_id: second, erased: true }]);
  expect(await one.query('select 1 from contact_merges')).toEqual([]);
});

test('S2.09 · one business gets back what it lost, keeps what came later, and no other business changes', async () => {
  const [owner, leaver, other] = [
    await person('Restored Owner'),
    await person('Restored Leaver'),
    await person('Restored Other'),
  ];
  const [one, two] = [await shop(owner, 'Restored'), await shop(other, 'Untouched')];
  await one.join(leaver, 'agent');
  const { products } = await readWorkspace(owner.id, one.id);
  const deal = await one.deal('Course');
  const quote = await one.offer(deal, { product: products![0].id });
  const paid = {
    event: 'payment' as const,
    orderId: 'restored-1',
    ref: quote.ref,
    amount: quote.offer.amount,
    currency: 'GBP',
  };
  await one.event(paid);
  await one.say('Before the backup');
  // A second customer, who will ask to be removed, and two messages caught on their way out.
  const gone = crypto.randomUUID();
  await one.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [one.id, gone, 'Salma']);
  await one.query(
    "insert into contact_identities (workspace_id,id,contact_id,kind,value) values ($1,gen_random_uuid(),$2,'phone','+201000000077')",
    [one.id, gone],
  );
  const caught = (
    await one.query<{ id: string }>("select id from messages where direction='outgoing' limit 1")
  )[0].id;
  await one.query("update messages set state='queued' where id=$1", [caught]);
  await one.query(
    `insert into outreach (workspace_id,id,conversation_id,workflow,send_key,anchor,text,created_by,due_at,first_due_at,state)
     values ($1,gen_random_uuid(),$2,'manual','restore-test',1,'Later',$3,now()+interval '1 day',now()+interval '1 day','scheduled')`,
    [one.id, one.conversation, owner.id],
  );
  await one.query(
    `insert into broadcasts (workspace_id,id,name,audience,text_en,per_minute,created_by,approved_by,approved_at)
     values ($1,gen_random_uuid(),'Going out','{}','News',30,$2,$2,now())`,
    [one.id, owner.id],
  );

  const saved = await backup();

  await one.say('After the backup');
  await two.say('Business as usual');
  await asOwner('update memberships set revoked_at=now() where workspace_id=$1 and user_id=$2', [
    one.id,
    leaver.id,
  ]);
  await one.query('select forget_customer($1)', [gone]);
  const whole = await print(one.id);
  const untouched = await print(two.id);
  await damage(
    'delete from messages where workspace_id=$1 and created_at<(select max(created_at) from messages where workspace_id=$1)',
    [one.id],
  );
  for (const table of ['quote_lines', 'outreach', 'broadcasts', 'orders', 'merchant_events'])
    await damage(`delete from ${table} where workspace_id=$1`, [one.id]);
  await damage("update contacts set name='broken' where workspace_id=$1 and erased_at is null", [one.id]);

  // Looking first changes nothing.
  const damaged = await print(one.id);
  await expect(
    owned(async (tx) => {
      const seen = await saved.inside((old) => restoreWorkspace(old, tx, { workspace: one.id }));
      expect(seen.lines).toContainEqual(
        expect.objectContaining({ table: 'orders', missing: 1, action: 'added' }),
      );
      expect(seen.lines).toContainEqual(expect.objectContaining({ table: 'contacts', action: 'left' }));
      throw new Error('looked');
    }),
  ).rejects.toThrow('looked');
  expect(await print(one.id)).toEqual(damaged);

  const done = await restore(saved, { workspace: one.id, replace: ['contacts'] });
  expect(done.removedAgain).toBe(1);
  expect(done.lines).toContainEqual(expect.objectContaining({ table: 'contacts', action: 'replaced' }));

  const after = await print(one.id);
  for (const table of [
    'quote_lines',
    'orders',
    'merchant_events',
    'opportunities',
    'memberships',
    'conversations',
  ])
    expect(after[table], table).toEqual(whole[table]);
  expect((after.messages as { rows: number }).rows).toBe((whole.messages as { rows: number }).rows);
  const chat = await one.chat();
  expect(chat.contact.name).toBe('Sam Example');
  expect(chat.messages.filter(({ text }) => text === 'After the backup')).toHaveLength(1);
  // Nothing goes out a second time.
  expect(
    (await one.query<{ state: string }>('select state from messages where id=$1', [caught]))[0].state,
  ).toBe('unsure');
  expect(await one.query('select state,reason from outreach')).toEqual([
    { state: 'stopped', reason: 'restored' },
  ]);
  expect(await one.query('select stopped_at is not null stopped from broadcasts')).toEqual([
    { stopped: true },
  ]);
  await expect(readWorkspace(leaver.id, one.id)).rejects.toThrow('denied');
  expect(
    await one.query('select name,erased_at is not null erased from contacts where id=$1', [gone]),
  ).toEqual([{ name: 'Removed customer', erased: true }]);
  expect(await one.query('select 1 from contact_identities where contact_id=$1', [gone])).toEqual([]);
  // The website sends its payment again after the outage, and it still counts once.
  const { rows } = await asOwner('select event_id,payload from merchant_events where workspace_id=$1', [
    one.id,
  ]);
  expect(rows).toHaveLength(1);
  expect(await one.event({ ...paid, id: (rows[0] as { event_id: string }).event_id } as typeof paid)).toBe(
    'duplicate',
  );
  expect(await count(one, 'orders')).toBe(1);
  expect((await one.order(quote.ref)).status).toBe('paid');
  expect(await print(two.id)).toEqual(untouched);

  await expect(
    restore(saved, { workspace: one.id, replace: ['conversation_consent_events'] }),
  ).rejects.toThrow('cannot be replaced');
  // An old backup holds a credential that has ended since, and an older choice of model than the one that was tested.
  for (const table of ['linked_accounts', 'ai_feature_settings', 'linked_account_models'])
    await expect(restore(saved, { workspace: one.id, replace: [table] })).rejects.toThrow(
      'cannot be replaced',
    );
  await expect(restore(saved, { workspace: crypto.randomUUID() })).rejects.toThrow('does not hold');
  await asOwner('insert into erased_workspaces (id,closed_at) values ($1,now())', [one.id]);
  await expect(restore(saved, { workspace: one.id })).rejects.toThrow('erased at its owner');
  await asOwner('delete from erased_workspaces where id=$1', [one.id]);
  await saved.inside((tx) => tx.query("delete from schema_migrations where id like '031%'"));
  await expect(restore(saved, { workspace: one.id })).rejects.toThrow('same migrations');
  await saved.close();
});

test('PH-R7 · deals that come back from a backup leave out what staff wrote about a customer who was removed', async () => {
  const owner = await person('Restored Marker');
  const one = await shop(owner, 'Restored marks');
  const deal = await one.deal('Course');
  await act(owner, one.id, {
    action: 'exclude',
    opportunity: deal,
    as: 'support',
    reason: 'Sam lost the password',
  });
  const marks = () => one.query('select excluded_as,excluded_reason from opportunities where id=$1', [deal]);
  const saved = await backup();
  expect(await marks()).toEqual([{ excluded_as: 'support', excluded_reason: 'Sam lost the password' }]);
  await one.query('select forget_customer($1)', [one.contact]);
  expect(await marks()).toEqual([{ excluded_as: 'support', excluded_reason: null }]);

  await damage('delete from opportunities where workspace_id=$1', [one.id]);
  await restore(saved, { workspace: one.id });
  expect(await marks()).toEqual([{ excluded_as: 'support', excluded_reason: null }]);
  await restore(saved, { workspace: one.id, replace: ['opportunities'] });
  expect(await marks()).toEqual([{ excluded_as: 'support', excluded_reason: null }]);
  await saved.close();
});

test('PH-D11 · a backup from before two customers who paid by hand were erased can be restored, and names neither', async () => {
  const owner = await person('Restored Till');
  const one = await shop(owner, 'Restored till', 'retail');
  const [item] = (await readWorkspace(owner.id, one.id)).products!;
  const second = crypto.randomUUID();
  await one.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [one.id, second, 'Mona']);
  const chat = crypto.randomUUID();
  await one.query(
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Demo inbox')",
    [one.id, chat, second],
  );
  const paid = async (conversation: string, reference: string) => {
    const deal = await act(owner, one.id, { action: 'opportunity', conversation, name: 'Bike' });
    const { ref } = await act(owner, one.id, { action: 'quote', opportunity: deal.id, product: item.id });
    const { id } = (await sell(owner, one.id, {
      action: 'record-payment',
      ref,
      method: 'bank',
      reference,
      paidAt: new Date().toISOString(),
    })) as { id: string };
    await sell(owner, one.id, { action: 'review-payment', payment: id, approve: true });
    return ref as string;
  };
  const refund = (ref: string, reference: string) =>
    sell(owner, one.id, { action: 'record-refund', ref, amount: 100, reference, reason: 'A dent' });
  const kept = await paid(one.conversation, 'SAM 1');
  await refund(kept, 'BACK TO SAM 1');
  const lost = await paid(one.conversation, 'SAM 2');
  await refund(lost, 'BACK TO SAM 2');
  await paid(chat, 'MONA 1');
  const saved = await backup();
  for (const contact of [one.contact, second])
    await forgetCustomer({ workspace_id: one.id, subject: contact } as never);
  await damage('delete from manual_payments where workspace_id=$1', [one.id]);
  await damage('delete from refunds where workspace_id=$1 and ref=$2', [one.id, lost]);

  const { lines } = await restore(saved, { workspace: one.id });
  await saved.close();
  expect(lines).toContainEqual(expect.objectContaining({ table: 'manual_payments', missing: 3, blocked: 0 }));
  expect(lines).toContainEqual(expect.objectContaining({ table: 'refunds', missing: 1, blocked: 0 }));
  expect(await one.query('select reference from manual_payments')).toEqual(
    Array(3).fill({ reference: '[erased]' }),
  );
  // Each refund is there once, and neither says who got it.
  const refunds = await one.query<{ ref: string; refund_id: string }>('select ref,refund_id from refunds');
  expect(refunds.map(({ ref }) => ref).sort()).toEqual([kept, lost].sort());
  expect(JSON.stringify(refunds)).not.toContain('SAM');

  // An upgrade gives such a refund a name of its own in the backup and another one here. It is still one refund.
  const later = await backup();
  await damage(
    "update refunds set refund_id='manual:[erased]:'||gen_random_uuid() where workspace_id=$1 and ref=$2",
    [one.id, kept],
  );
  await restore(later, { workspace: one.id });
  await later.close();
  expect(await one.query('select ref from refunds')).toHaveLength(2);
});

test('PH-D5 · lost customer details come back, and one that staff emptied or changed since stays that way', async () => {
  const one = await shop(await person('Details Owner'), 'Details', 'retail');
  const define = async (en: string, ar: string, type: string) => {
    const action = customFieldAction.parse({
      action: 'create',
      en,
      ar,
      type,
      required: false,
      options: [],
    });
    return (await customFields(one.owner.id, one.id, action)).rows.at(-1)!.id;
  };
  const [note, height, service] = [
    await define('Note', 'ملاحظة', 'text'),
    await define('Height in cm', 'الطول بالسم', 'number'),
    await define('Next service', 'الصيانة القادمة', 'date'),
  ];
  const read = async () => (await readContact(one.owner.id, one.id, one.contact)).contact;
  const fill = async (fields: Record<string, string>) => {
    const { name, updated_at: revision } = await read();
    const profile = {
      action: 'profile',
      name,
      revision,
      country: '',
      language: '',
      interests: [],
    };
    await changeContact(one.owner.id, one.id, one.contact, contactChange.parse({ ...profile, fields }));
  };
  await fill({ [note]: 'Left-handed', [height]: '172.5', [service]: '2027-03-09' });
  const saved = await backup();
  await fill({ [note]: '', [height]: '180' });
  await damage('delete from contact_field_values where workspace_id=$1 and field_id=$2', [one.id, service]);
  await damage('delete from custom_fields where workspace_id=$1 and id=$2', [one.id, service]);
  await restore(saved, { workspace: one.id });
  await saved.close();
  expect((await read()).fields.map(({ key, value }) => [key, value])).toEqual([
    ['note', null],
    ['height_in_cm', 180],
    ['next_service', '2027-03-09'],
  ]);
});

test('PH-D7 · lost labels come back with who had them, and one taken off or renamed since stays that way', async () => {
  const one = await shop(await person('Labels Back Owner'), 'Labels back', 'retail');
  const define = async (data: object) => (await labels(one.owner.id, one.id, labelAction.parse(data))).rows;
  const add = async (name: string) =>
    (await define({ action: 'create', name, colour: '#1f6f8b' })).find((row) => row.name === name)!;
  const [vip, club, spare] = [await add('VIP'), await add('Club'), await add('Spare')];
  const tap = (action: 'add-label' | 'remove-label', label: string) =>
    changeContact(one.owner.id, one.id, one.contact, { action, label });
  for (const { id } of [vip, club, spare]) await tap('add-label', id);
  const saved = await backup();
  await tap('remove-label', vip.id);
  await define({
    action: 'change',
    id: club.id,
    revision: club.revision,
    name: 'Regular',
    colour: '#2e7d32',
  });
  // Someone starts over under a name that the backup holds too.
  await damage('delete from contact_labels where workspace_id=$1 and label_id=$2', [one.id, spare.id]);
  await damage('delete from labels where workspace_id=$1 and id=$2', [one.id, spare.id]);
  await add('Spare');
  await restore(saved, { workspace: one.id });
  await saved.close();
  const { contact } = await readContact(one.owner.id, one.id, one.contact);
  expect(contact.labels).toEqual([
    { id: club.id, name: 'Regular', colour: '#2e7d32' },
    { id: spare.id, name: 'Spare', colour: '#1f6f8b' },
  ]);
});

test('PH-W6 · an agent profile draft that was thrown away does not come back from a backup', async () => {
  const one = await shop(await person('Draft Owner'), 'Thrown away', 'retail');
  const words = {
    ...{
      nameEn: 'Robin',
      nameAr: 'روبن',
      roleEn: 'advisor',
      roleAr: 'مستشار',
      brandEn: 'Shop',
      brandAr: 'متجر',
    },
    ...{ greetingEn: '', greetingAr: '', identityEn: '', identityAr: '', tone: '' },
    ...{ language: null, dialect: 'standard' as const },
  };
  const change = (action: object) => agentProfile(one.owner.id, one.id, profileAction.parse(action));
  await change({ action: 'save', channel: null, seen: null, words });
  const saved = await backup();
  await change({ action: 'discard', channel: null });
  const { lines } = await restore(saved, { workspace: one.id });
  await saved.close();
  expect(lines).toContainEqual(expect.objectContaining({ table: 'agent_profiles', action: 'skipped' }));
  expect(await one.query('select 1 from agent_profiles')).toEqual([]);
});

test('PH-Q4 · approved pictures and links that were lost come back, with the list of files to fetch', async () => {
  const one = await shop(await person('Library Owner'), 'Library back', 'retail');
  const { products } = await readWorkspace(one.owner.id, one.id);
  await uploadImage(
    new Request('http://ignored.test/', {
      method: 'POST',
      headers: {
        'x-details': encodeURIComponent(JSON.stringify({ caption: 'A tote', products: [products![0].id] })),
      },
      body: new Uint8Array(Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(60, 1)])),
    }),
    one.owner.id,
    one.id,
  );
  await approvedLinks(
    one.owner.id,
    one.id,
    linkAction.parse({
      ...{ action: 'save', purpose: 'account', title: 'Join', url: 'https://totes.example/join' },
      ...{ needs: null, product: null },
    }),
  );
  const [{ file_id: file }] = await one.query<{ file_id: string }>('select file_id from media_assets');
  const saved = await backup();
  for (const table of ['media_asset_products', 'media_assets', 'approved_links'])
    await damage(`delete from ${table} where workspace_id=$1`, [one.id]);
  const { files } = await restore(saved, { workspace: one.id });
  await saved.close();
  expect(files).toContain(`library-${file}`);
  expect(await imageLibrary(one.owner.id, one.id)).toMatchObject({
    images: [{ caption: 'A tote', version: 1, products: [{ name: products![0].name }] }],
  });
  expect(await approvedLinks(one.owner.id, one.id)).toMatchObject({ links: [{ title: 'Join' }] });
});

test('PH-T6 · costs that were taken away on purpose come back only when somebody asks for them', async () => {
  const one = await shop(await person('Costs Owner'), 'Costs back');
  const campaign = crypto.randomUUID();
  await one.query("insert into campaigns (workspace_id,id,family,name) values ($1,$2,'meta','Spring')", [
    one.id,
    campaign,
  ]);
  await one.query(
    "insert into ad_spend (workspace_id,campaign_id,day,currency,amount) values ($1,$2,'2026-03-01','GBP',500)",
    [one.id, campaign],
  );
  await one.query(
    "insert into ad_spend_days (workspace_id,family,day,time_zone) values ($1,'meta','2026-03-01','UTC')",
    [one.id],
  );
  const saved = await backup();
  for (const table of ['ad_spend', 'ad_spend_days'])
    await damage(`delete from ${table} where workspace_id=$1`, [one.id]);
  const { lines } = await restore(saved, { workspace: one.id });
  expect(lines).toEqual(
    expect.arrayContaining(
      ['ad_spend', 'ad_spend_days'].map((table) =>
        expect.objectContaining({ table, missing: 1, action: 'skipped' }),
      ),
    ),
  );
  expect(await count(one, 'ad_spend')).toBe(0);
  await restore(saved, { workspace: one.id, include: ['ad_spend', 'ad_spend_days'] });
  expect([await count(one, 'ad_spend'), await count(one, 'ad_spend_days')]).toEqual([1, 1]);
  await saved.close();
});

test('S2.09 · every table is either restored, or named with the reason that it is not', () => {
  for (const table of deliberate) expect(tenantTables).toContain(table);
});

test('PH-H3 · after a restore the message server is read again from the backup on, so nothing in between stays lost', async () => {
  const one = await shop(await person('Reread Owner'), 'Reread');
  const integration = crypto.randomUUID();
  await one.query(
    `insert into integrations (workspace_id,id,kind,external_id,caught_up_at)
     values ($1,$2,'chatwoot','77',now()-interval '1 day')`,
    [one.id, integration],
  );
  await one.say('Before the backup');
  await one.query('update conversations set read_to=100 where id=$1', [one.conversation]);
  const marks = async () =>
    (
      await one.query<{ read_to: string | null; days: number }>(
        `select c.read_to::text,round(extract(epoch from now()-i.caught_up_at)/86400)::int days
           from conversations c,integrations i where c.id=$1 and i.id=$2`,
        [one.conversation, integration],
      )
    )[0];
  const saved = await backup();
  await one.query('update conversations set read_to=150 where id=$1', [one.conversation]);
  await one.query('update integrations set caught_up_at=now() where id=$1', [integration]);
  // With every message still there, the marks still stand.
  await restore(saved, { workspace: one.id });
  expect(await marks()).toEqual({ read_to: '150', days: 0 });
  await damage('delete from messages where workspace_id=$1', [one.id]);
  await restore(saved, { workspace: one.id });
  expect(await marks()).toEqual({ read_to: null, days: 1 });
  await saved.close();
});

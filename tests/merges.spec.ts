import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { liveShops } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import { exported } from '../src/business-file';
import { forgetCustomer } from '../src/care';
import { readClient } from '../src/client-api';
import { businessData } from '../src/closure';
import { developerAction, developers } from '../src/developers';
import { conversationConsent } from '../src/consent';
import { actExports, buildExport, openExport } from '../src/exports';
import { runJobs } from '../src/jobs';
import { customFieldAction, customFields } from '../src/custom-fields';
import { customerImportAction, type CustomerPreview, importCustomers } from '../src/customer-import';
import { labelAction, labels } from '../src/labels';
import {
  actMatch,
  compareContacts,
  type Comparison,
  listMatches,
  type MergeAction,
  readMatches,
} from '../src/merges';
import { tenantTables } from '../src/postgres';
import { changeContact, contactChange, listContacts, readContact } from '../src/records';

takesTurns(test);
const live = liveShops(test);

/** Fields of the business by the word they were asked for. */
async function fieldsFor(at: Shop, ...wanted: [string, string][]) {
  const found: Record<string, string> = {};
  for (const [en, type] of wanted)
    found[en] = (
      await customFields(
        at.owner.id,
        at.id,
        customFieldAction.parse({ action: 'create', en, ar: en, type, required: false, options: [] }),
      )
    ).rows.at(-1)!.id;
  return found;
}

type Given = {
  phone?: string;
  verified?: boolean;
  email?: string;
  assignee?: string | null;
  country?: string | null;
};
let born = 0;
/** One more customer with one chat. Each is younger than the one before. */
async function customer(at: Shop, name: string, { phone, email, verified, assignee, country }: Given = {}) {
  const [id, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await at.query(
    `insert into contacts (workspace_id,id,name,country,created_at) values ($1,$2,$3,$4,now()+make_interval(secs=>$5))`,
    [at.id, id, name, country ?? null, ++born],
  );
  for (const [kind, value] of Object.entries({ phone, email }))
    if (value)
      await at.query(
        `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
         values ($1,gen_random_uuid(),$2,$3,$4,case when $5::boolean then now() end)`,
        [at.id, id, kind, value, !!verified],
      );
  await at.query(
    "insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,$2,$3,'Demo inbox',$4)",
    [at.id, conversation, id, assignee ?? null],
  );
  return { id, conversation };
}
const suggested = async (at: Shop, id: string, by: User = at.owner) =>
  (await readMatches(by.id, at.id, id)).matches;
const names = (rows: { name: string }[]) => rows.map(({ name }) => name).sort();
const refusal = (code: string) => expect.objectContaining({ code });
const compare = (at: { id: string; owner: User }, one: string, two: string) =>
  compareContacts(at.owner.id, at.id, one, two);
const decision = ({ kept, merged }: Comparison, choices: Record<string, string> = {}): MergeAction => ({
  action: 'merge',
  other: merged.id,
  revisions: { [kept.id]: kept.updated_at, [merged.id]: merged.updated_at },
  choices,
});
/** Merges two profiles and keeps the older one's value wherever they differ, unless told otherwise. */
async function join(
  at: { id: string; owner: User },
  one: string,
  two: string,
  choices?: Record<string, string>,
) {
  const found = await compare(at, one, two);
  const all = Object.fromEntries(found.differences.map(({ key }) => [key, found.kept.id]));
  await actMatch(at.owner.id, at.id, found.kept.id, decision(found, { ...all, ...choices }));
  return found.kept.id;
}
const undo = async (at: { id: string; owner: User }, contact: string) => {
  const { merges } = await readMatches(at.owner.id, at.id, contact);
  return actMatch(at.owner.id, at.id, contact, { action: 'undo', merge: merges[0].id });
};
/** What a merge writes beside the records themselves: its own log, the log of the business and messages about both. */
const logs = ['contact_merges', 'tenant_audit', 'record_views', 'webhook_deliveries', 'jobs'];
/** Every row of every table of one business. */
async function everything(workspace: string) {
  const tables = tenantTables.filter((name) => !logs.includes(name));
  // One question for all of them, because on PostgreSQL each question here opens a connection of its own.
  const { rows } = await asOwner(
    `select jsonb_object_agg(name,held) found from (${tables
      .map(
        (table) =>
          `select '${table}' name,(select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from ${table} r
             where ${table === 'workspaces' ? 'id' : 'workspace_id'}=$1) held`,
      )
      .join(' union all ')}) x`,
    [workspace],
  );
  return (rows[0] as { found: Record<string, unknown[]> }).found;
}

test('PH-D1 · a phone is one person with or without its plus and country code, once one side is verified', async () => {
  const at = await shop(await person('Match owner'), 'Match shop', 'retail');
  const known = await customer(at, 'Known', { phone: '+201005550101', verified: true, country: 'EG' });
  const same = [
    await customer(at, 'No plus', { phone: '201005550101' }),
    await customer(at, 'Local', { phone: '01005550101' }),
    await customer(at, 'Bare', { phone: '1005550101', country: 'EG' }),
  ];
  await customer(at, 'Elsewhere', { phone: '01005550101', country: 'GB' });
  await customer(at, 'Other number', { phone: '+201005550102' });
  await customer(at, 'Whole other number', { phone: '+1005550101' });
  expect(names(await suggested(at, known.id))).toEqual(['Bare', 'Local', 'No plus']);
  // Two typed numbers prove nothing about each other, so these three only match the verified one.
  for (const { id } of same) expect(names(await suggested(at, id))).toEqual(['Known']);
  expect((await suggested(at, known.id)).find(({ name }) => name === 'Local')!.reasons).toEqual([
    { kind: 'phone', value: '+201005550101', other: '01005550101', verified: true, otherVerified: false },
  ]);
  expect((await listMatches(at.owner.id, at.id)).rows).toHaveLength(3);

  // Adding the number to a profile is enough to see who else has it.
  const late = await customer(at, 'Late');
  expect(await suggested(at, late.id)).toEqual([]);
  await changeContact(
    at.owner.id,
    at.id,
    late.id,
    contactChange.parse({ action: 'add-phone', value: '0100 555 0101' }),
  );
  expect(names(await suggested(at, late.id))).toEqual(['Known']);
});

test('PH-D6 · an email matches when one side is verified, and one name never does', async () => {
  const at = await shop(await person('Name owner'), 'Name shop', 'retail');
  const first = await customer(at, 'Mona Adel', { email: 'mona@example.test', phone: '+201005550110' });
  const second = await customer(at, 'Mona Adel', { email: 'mona@example.test' });
  const namesake = await customer(at, 'Mona Adel', { email: 'other@example.test', verified: true });
  expect(await suggested(at, first.id)).toEqual([]);
  expect((await listMatches(at.owner.id, at.id)).rows).toEqual([]);
  await expect(compare(at, first.id, namesake.id)).rejects.toEqual(refusal('matchGone'));
  await at.query("update contact_identities set verified_at=now() where contact_id=$1 and kind='email'", [
    second.id,
  ]);
  expect((await suggested(at, first.id)).map(({ id }) => id)).toEqual([second.id]);
  expect((await listMatches(at.owner.id, at.id)).rows).toEqual([
    expect.objectContaining({ name: 'Mona Adel', with: expect.objectContaining({ name: 'Mona Adel' }) }),
  ]);
  // Not even somebody who asks for it can merge two people because of their name.
  const { kept, merged } = await compare(at, first.id, second.id);
  await expect(
    actMatch(at.owner.id, at.id, kept.id, {
      ...decision({ kept, merged } as Comparison),
      other: namesake.id,
    } as MergeAction),
  ).rejects.toEqual(refusal('matchGone'));
});

test('PH-D6 · an account that the website reports for a second profile suggests that both are one person', async () => {
  const at = await shop(await person('Account owner'), 'Account shop', 'retail');
  const [holder, visitor] = [await customer(at, 'Holder'), await customer(at, 'Visitor')];
  const signIn = async (contact: string) => {
    const token = createHash('sha256').update(crypto.randomUUID()).digest('hex');
    await at.query(
      `insert into account_requests (workspace_id,integration_id,contact_id,digest,requested_by)
       select $1,id,$2,$3,$4 from integrations where kind='commerce'`,
      [at.id, contact, createHash('sha256').update(token).digest('hex'), at.owner.id],
    );
    await at.event({
      event: 'registration',
      account: { id: 'A-1', hint: 'rider@example.test' },
      link: token,
    } as never);
  };
  await signIn(holder.id);
  expect(await suggested(at, holder.id)).toEqual([]);
  await signIn(visitor.id);
  const [match] = await suggested(at, visitor.id);
  expect(match).toMatchObject({
    id: holder.id,
    reasons: [{ kind: 'account', value: null, otherVerified: true, verified: false }],
  });
  // An account that was taken off again is no reason any more.
  await at.query('update customer_accounts set unlinked_at=now()');
  expect(await suggested(at, visitor.id)).toEqual([]);
  await at.query('update customer_accounts set unlinked_at=null');
  const kept = await join(at, holder.id, visitor.id);
  expect(kept).toBe(holder.id);
  expect((await suggested(at, holder.id)).length).toBe(0);
});

/** Two profiles of one person with something of every kind on both sides. */
async function pair(at: Shop) {
  const { owner } = at;
  const fields = await fieldsFor(
    at,
    ['size', 'text'],
    ['since', 'date'],
    ['visits', 'number'],
    ['colour', 'text'],
  );
  const define = async (name: string) =>
    (
      await labels(owner.id, at.id, labelAction.parse({ action: 'create', name, colour: '#1f6f8b' }))
    ).rows.find((row) => row.name === name)!.id;
  const [vip, repairs, old] = [await define('VIP'), await define('Repairs'), await define('Old')];
  const one = { id: at.contact, conversation: at.conversation };
  await at.query(
    `insert into contact_identities (workspace_id,id,contact_id,kind,value) values
     ($1,gen_random_uuid(),$2,'phone','+201005550120'),($1,gen_random_uuid(),$2,'email','rider@example.test')`,
    [at.id, one.id],
  );
  const two = await customer(at, 'Sam E.', {
    phone: '+201005550120',
    email: 'sam@example.test',
    verified: true,
    country: 'EG',
  });
  const save = async (id: string, name: string, more: object) => {
    const { contact } = await readContact(owner.id, at.id, id);
    await changeContact(
      owner.id,
      at.id,
      id,
      contactChange.parse({
        action: 'profile',
        revision: contact.updated_at,
        name,
        country: contact.country,
        language: contact.language,
        interests: [],
        ...more,
      }),
    );
  };
  await save(one.id, 'Sam Example', {
    language: 'en',
    interests: ['Bikes', 'Helmets'],
    fields: { [fields.size]: 'M', [fields.since]: '2026-01-02', [fields.colour]: 'red' },
  });
  // Emptied by a person, which is not the same as never filled in.
  await save(one.id, 'Sam Example', {
    interests: ['Bikes', 'Helmets'],
    language: 'en',
    fields: { [fields.colour]: null },
  });
  await save(two.id, 'Sam E.', {
    language: 'ar',
    interests: ['Helmets', 'Locks'],
    timeZone: 'Africa/Cairo',
    fields: { [fields.size]: 'L', [fields.visits]: 12.5, [fields.colour]: 'blue' },
  });
  const label = (id: string, action: string, which: string) =>
    changeContact(owner.id, at.id, id, contactChange.parse({ action, label: which }));
  await label(one.id, 'add-label', vip);
  await label(one.id, 'add-label', old);
  await label(one.id, 'remove-label', old);
  for (const which of [vip, repairs, old]) await label(two.id, 'add-label', which);

  // Sales, money and tasks on both sides.
  const deal = await at.deal('City bike');
  const second = (
    await act(owner, at.id, { action: 'opportunity', conversation: two.conversation, name: 'Bike lock' })
  ).id;
  await at.offer(deal, {
    product: (await at.query<{ id: string }>('select id from products limit 1'))[0].id,
  });
  for (const about of [
    { contact: one.id },
    { contact: two.id },
    { conversation: two.conversation },
    { opportunity: second },
  ])
    await act(owner, at.id, {
      action: 'followup',
      ...about,
      note: 'Call back',
      due: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
    });
  await at.query(
    `insert into customer_accounts (workspace_id,integration_id,contact_id,external_id,hint,method,linked_by)
     select $1,id,$2,'B-7','s•••@e•••','sign-in',$3 from integrations where kind='commerce'`,
    [at.id, two.id, owner.id],
  );
  await at.query(
    `insert into account_requests (workspace_id,integration_id,contact_id,digest,requested_by)
     select $1,id,$2,$3,$4 from integrations where kind='commerce'`,
    [at.id, two.id, createHash('sha256').update(two.id).digest('hex'), owner.id],
  );
  // The agent read this one in a message, and that stays known on whichever profile it stands.
  await asOwner(
    `update contact_field_values set message_id=(select id from messages where workspace_id=$1 limit 1)
     where contact_id=$2 and field_id=$3`,
    [at.id, two.id, fields.visits],
  );
  return { one, two, fields, labels: { vip, repairs, old }, deal, second };
}

test('PH-D6 · a merge moves everything in one go and undoing it puts every row back', async () => {
  test.setTimeout(120_000);
  const at = await shop(await person('Merge owner'), 'Merge shop', 'retail');
  const { one, two, fields, labels: marks, deal, second } = await pair(at);
  const before = await everything(at.id);

  const seen = await compare(at, two.id, one.id);
  expect([seen.kept.id, seen.merged.id]).toEqual([one.id, two.id]);
  expect(seen.kept).toMatchObject({ chats: 1, deals: 1, tasks: 1, accounts: [] });
  expect(seen.merged).toMatchObject({ chats: 1, deals: 1, tasks: 3, accounts: ['s•••@e•••'] });
  expect(seen.differences.map(({ key, kept, merged }) => [key, kept, merged])).toEqual([
    ['name', 'Sam Example', 'Sam E.'],
    ['language', 'en', 'ar'],
    [fields.size, 'M', 'L'],
  ]);
  // Nothing is chosen for them, and nothing is merged from an old screen.
  await expect(
    actMatch(at.owner.id, at.id, one.id, decision(seen, { name: one.id, language: two.id })),
  ).rejects.toEqual(refusal('mergeChoices'));
  await expect(
    actMatch(at.owner.id, at.id, one.id, {
      ...decision(seen, { name: one.id, language: two.id, [fields.size]: two.id }),
      revisions: { [one.id]: seen.kept.updated_at, [two.id]: seen.kept.updated_at },
    } as MergeAction),
  ).rejects.toEqual(refusal('contactChanged'));
  expect(await everything(at.id)).toEqual(before);

  await join(at, one.id, two.id, { name: one.id, language: two.id, [fields.size]: two.id });
  const { contact, opportunities, tasks, accounts } = await readContact(at.owner.id, at.id, one.id);
  expect(contact).toMatchObject({
    name: 'Sam Example',
    country: 'EG',
    language: 'ar',
    time_zone: 'Africa/Cairo',
    interests: ['Bikes', 'Helmets', 'Locks'],
  });
  expect(Object.fromEntries(contact.fields.map(({ id, value }) => [id, value]))).toEqual({
    [fields.size]: 'L',
    [fields.since]: '2026-01-02',
    [fields.visits]: 12.5,
    [fields.colour]: 'blue',
  });
  const heardIn = (await at.query(
    'select field_id from contact_field_values where contact_id=$1 and message_id is not null',
    [one.id],
  )) as { field_id: string }[];
  expect(heardIn).toEqual([{ field_id: fields.visits }]);
  expect(contact.labels.map(({ id }) => id).sort()).toEqual([marks.vip, marks.repairs, marks.old].sort());
  expect(contact.identities.map(({ value, verified }) => [value, verified]).sort()).toEqual([
    ['+12025550101', false],
    ['+201005550120', true],
    ['rider@example.test', false],
    ['sam@example.test', true],
  ]);
  expect(contact.conversations.map(({ id }) => id).sort()).toEqual(
    [one.conversation, two.conversation].sort(),
  );
  expect(opportunities.map(({ id }) => id).sort()).toEqual([deal, second].sort());
  expect(tasks).toHaveLength(4);
  expect(accounts).toHaveLength(1);
  expect((await listContacts(at.owner.id, at.id, {})).rows.map(({ id }) => id)).toEqual([one.id]);

  // An old link still opens the person, and an old form cannot write on the empty record.
  expect((await readContact(at.owner.id, at.id, two.id)).contact.id).toBe(one.id);
  await expect(
    changeContact(
      at.owner.id,
      at.id,
      two.id,
      contactChange.parse({ action: 'add-phone', value: '0100555999' }),
    ),
  ).rejects.toEqual(refusal('contactChanged'));
  // Work that was on its way to the merged profile lands on the one that stands.
  await at.query("insert into tasks (workspace_id,id,contact_id,due_at,note) values ($1,$2,$3,now(),'x')", [
    at.id,
    second,
    two.id,
  ]);
  expect((await at.query('select contact_id from tasks where id=$1', [second]))[0]).toEqual({
    contact_id: one.id,
  });
  await asOwner('delete from reminder_jobs where workspace_id=$1 and task_id=$2', [at.id, second]);
  await asOwner('delete from tasks where workspace_id=$1 and id=$2', [at.id, second]);

  expect((await readMatches(at.owner.id, at.id, one.id)).merges).toEqual([
    expect.objectContaining({ name: 'Sam E.', by: 'Merge owner', last: true }),
  ]);
  expect(await undo(at, one.id)).toEqual({ id: two.id });
  expect(await everything(at.id)).toEqual(before);
  expect((await readMatches(at.owner.id, at.id, one.id)).merges).toEqual([]);
  // The log keeps both decisions, on both profiles.
  const log = await at.query<{ action: string; subject: string }>(
    "select action,subject from tenant_audit where action in ('contact.merged','contact.unmerged')",
  );
  expect(log).toHaveLength(4);
  expect(new Set(log.map(({ subject }) => subject))).toEqual(new Set([one.id, two.id]));
  await expect(
    actMatch(at.owner.id, at.id, one.id, {
      action: 'undo',
      merge: (await at.query<{ id: string }>('select id from contact_merges'))[0].id,
    }),
  ).rejects.toEqual(refusal('mergeGone'));
});

test('PH-D6 · what staff changed after a merge stands when it is undone', async () => {
  const at = await shop(await person('Later owner'), 'Later shop', 'retail');
  const { one, two, fields, labels: marks } = await pair(at);
  await join(at, one.id, two.id, { [fields.size]: two.id });
  const { contact } = await readContact(at.owner.id, at.id, one.id);
  await changeContact(
    at.owner.id,
    at.id,
    one.id,
    contactChange.parse({
      action: 'profile',
      revision: contact.updated_at,
      name: 'Sam the rider',
      country: contact.country,
      language: contact.language,
      interests: contact.interests,
      fields: { [fields.visits]: 13 },
    }),
  );
  await changeContact(
    at.owner.id,
    at.id,
    one.id,
    contactChange.parse({ action: 'remove-label', label: marks.repairs }),
  );
  await undo(at, one.id);
  const after = (await readContact(at.owner.id, at.id, one.id)).contact;
  expect(after).toMatchObject({ name: 'Sam the rider', country: null, language: 'en', time_zone: null });
  const values = Object.fromEntries(after.fields.map(({ id, value }) => [id, value]));
  expect(values).toEqual({
    [fields.size]: 'M',
    [fields.since]: '2026-01-02',
    [fields.visits]: 13,
    [fields.colour]: null,
  });
  expect(after.labels.map(({ id }) => id)).toEqual([marks.vip]);
  expect((await readContact(at.owner.id, at.id, two.id)).contact).toMatchObject({
    id: two.id,
    name: 'Sam E.',
  });
});

test('PH-D6 · several merges come apart in the opposite order', async () => {
  const at = await shop(await person('Chain owner'), 'Chain shop', 'retail');
  const [a, b, c] = [
    await customer(at, 'First', { phone: '+201005550130', verified: true }),
    await customer(at, 'Second', { phone: '+201005550130', email: 'c@example.test', verified: true }),
    await customer(at, 'Third', { email: 'c@example.test' }),
  ];
  const before = await everything(at.id);
  expect(await join(at, b.id, c.id)).toBe(b.id);
  const middle = await everything(at.id);
  expect(await join(at, a.id, b.id)).toBe(a.id);
  for (const { id } of [b, c]) expect((await readContact(at.owner.id, at.id, id)).contact.id).toBe(a.id);
  const { merges } = await readMatches(at.owner.id, at.id, a.id);
  expect(merges.map(({ name, last }) => [name, last])).toEqual([
    ['Second', true],
    ['Third', false],
  ]);
  await expect(actMatch(at.owner.id, at.id, a.id, { action: 'undo', merge: merges[1].id })).rejects.toEqual(
    refusal('mergeGone'),
  );
  await undo(at, a.id);
  expect(await everything(at.id)).toEqual(middle);
  await undo(at, b.id);
  expect(await everything(at.id)).toEqual(before);
});

test('PH-D6 · “not the same person” stays until somebody takes it back, also through a merge', async () => {
  const at = await shop(await person('Apart owner'), 'Apart shop', 'retail');
  const [mother, son, laptop] = [
    await customer(at, 'Mother', { phone: '+201005550140', verified: true }),
    await customer(at, 'Son', { phone: '+201005550140', email: 'son@example.test', verified: true }),
    await customer(at, 'Son at work', { email: 'son@example.test' }),
  ];
  await actMatch(at.owner.id, at.id, son.id, { action: 'apart', other: mother.id });
  expect(names(await suggested(at, son.id))).toEqual(['Son at work']);
  expect(await suggested(at, mother.id)).toEqual([]);
  await expect(compare(at, mother.id, son.id)).rejects.toEqual(refusal('matchGone'));
  await join(at, son.id, laptop.id);
  expect(await suggested(at, son.id)).toEqual([]);
  expect((await readMatches(at.owner.id, at.id, son.id)).apart).toEqual([{ id: mother.id, name: 'Mother' }]);
  await actMatch(at.owner.id, at.id, mother.id, { action: 'again', other: laptop.id });
  expect(names(await suggested(at, mother.id))).toEqual(['Son']);
});

test('PH-D6 · only people who work with both customers see and decide', async () => {
  const at = await shop(await person('Scope owner'), 'Scope shop', 'retail');
  const [agent, clerk] = [await person('Scope agent'), await person('Scope clerk')];
  await at.join(agent, 'agent');
  await at.join(clerk, 'finance');
  const mine = await customer(at, 'Mine', { phone: '+201005550150', verified: true, assignee: agent.id });
  const theirs = await customer(at, 'Theirs', { phone: '01005550150', assignee: at.owner.id });
  expect(names(await suggested(at, mine.id))).toEqual(['Theirs']);
  expect(await suggested(at, mine.id, agent)).toEqual([]);
  expect((await listMatches(agent.id, at.id)).rows).toEqual([]);
  const seen = await compare(at, mine.id, theirs.id);
  for (const attempt of [
    () => compareContacts(agent.id, at.id, mine.id, theirs.id),
    () => actMatch(agent.id, at.id, mine.id, decision(seen, { name: mine.id })),
    () => actMatch(agent.id, at.id, mine.id, { action: 'apart', other: theirs.id }),
  ])
    await expect(attempt()).rejects.toMatchObject({ status: 404, code: 'missing' });
  for (const attempt of [
    () => listMatches(clerk.id, at.id),
    () => readMatches(clerk.id, at.id, mine.id),
    () => actMatch(clerk.id, at.id, mine.id, decision(seen, { name: mine.id })),
  ])
    await expect(attempt()).rejects.toMatchObject({ status: 403 });
  const other = await shop(await person('Scope stranger'), 'Other scope shop', 'retail');
  await expect(compareContacts(other.owner.id, other.id, mine.id, theirs.id)).rejects.toMatchObject({
    status: 404,
  });
  await expect(readMatches(other.owner.id, at.id, mine.id)).rejects.toMatchObject({ status: 403 });
});

test('PH-D6 · erasing the person erases every profile that was merged into it', async () => {
  const at = await shop(await person('Erase owner'), 'Erase shop', 'retail');
  const { one, two } = await pair(at);
  await join(at, one.id, two.id);
  await businessData(at.owner.id, at.id, { action: 'forget', contact: two.id });
  await forgetCustomer({ workspace_id: at.id, subject: two.id } as never);
  for (const table of [
    'contact_identities',
    'contact_field_values',
    'contact_labels',
    'contact_merges',
    'customer_accounts',
  ])
    expect(await at.query(`select 1 from ${table}`), table).toEqual([]);
  const left = await at.query<{ name: string; erased: boolean }>(
    'select name,erased_at is not null erased from contacts',
  );
  expect(left).toEqual([
    { name: 'Removed customer', erased: true },
    { name: 'Removed customer', erased: true },
  ]);
  expect(JSON.stringify(await everything(at.id))).not.toMatch(/Sam E|sam@example|1005550120/);
});

test('PH-D6 · programs, files and the old customer number follow the person', async () => {
  const at = await shop(await person('Follow owner'), 'Follow shop', 'retail');
  const { one, two } = await pair(at);
  const change = (action: object) => developers(at.owner.id, at.id, developerAction.parse(action));
  const { secret } = await change({
    action: 'new-key',
    name: 'Website',
    scopes: ['contacts:read'],
    days: 30,
  });
  await change({ action: 'new-webhook', url: 'https://example.test/hook', events: ['contact.changed'] });
  await join(at, one.id, two.id);
  const { data } = (await readClient(
    new Request('http://127.0.0.1/api/v1/contacts', {
      headers: { host: '127.0.0.1', authorization: `Bearer ${secret}` },
    }),
    'contacts',
  )) as { data: { id: string; mergedInto: string | null }[] };
  expect(Object.fromEntries(data.map(({ id, mergedInto }) => [id, mergedInto]))).toEqual({
    [one.id]: null,
    [two.id]: one.id,
  });
  const told = await at.query<{ subject: string }>(
    "select subject from webhook_deliveries where event='contact.changed'",
  );
  expect(told.map(({ subject }) => subject)).toEqual(expect.arrayContaining([one.id, two.id]));
  expect(exported).toEqual(expect.arrayContaining(['contact_merges', 'contact_pairs']));
  const preview = (await importCustomers(
    at.owner.id,
    at.id,
    customerImportAction.parse({ action: 'preview', csv: `customer_id,country\n${two.id},GB\n` }),
  )) as CustomerPreview;
  expect(preview).toMatchObject({ rows: [{ name: 'Sam Example' }] });
});

test('PH-D6 · messages that arrive after a merge go back with the person who wrote them', async () => {
  test.setTimeout(120_000);
  const at = await live.shop('Return shop');
  const [phone, web] = [
    at.customer,
    { ...at.customer, id: at.customer.id + 1, name: 'Mona work', phone_number: '+201000000002' },
  ];
  await at.deliver((await at.says('Do you repair wheels?', {}, phone)).event);
  await at.deliver((await at.says('Is it ready?', {}, web)).event);
  await live.work();
  const contacts = await live.query<{ id: string; name: string }>(
    at.workspace,
    'select id,name from contacts order by created_at,id',
  );
  const by = Object.fromEntries(contacts.map(({ id, name }) => [name, id]));
  const [one, two] = [by['Mona Adel'], by['Mona work']];
  await changeContact(
    at.owner.id,
    at.workspace,
    one,
    contactChange.parse({ action: 'add-phone', value: '01000000002' }),
  );
  const scope = { id: at.workspace, owner: at.owner };
  const kept = await join(scope, one, two);

  // The same number writes again in a new chat of the message server, and both numbers go on in the old ones.
  await at.deliver((await at.says('A new question', {}, web)).event);
  const chat = live.server.chat(at.account, at.inbox.id, web, 'second');
  const message = live.server.addMessage(chat, { content: 'Started later' });
  await at.deliver(live.server.event('message_created', chat, message));
  await live.work();
  const owners = () =>
    live.query<{ text: string; contact_id: string }>(
      at.workspace,
      `select m.text,c.contact_id from messages m join conversations c on c.id=m.conversation_id where m.direction='incoming' and c.channel_id is not null`,
    );
  const now = await owners();
  expect(now.map(({ text }) => text)).toContain('Started later');
  expect(now.filter(({ contact_id }) => contact_id !== kept)).toEqual([]);

  await undo(scope, kept);
  const after = Object.fromEntries((await owners()).map(({ text, contact_id }) => [text, contact_id]));
  expect(after['Do you repair wheels?']).toBe(one);
  for (const text of ['Is it ready?', 'A new question', 'Started later']) expect(after[text], text).toBe(two);
  // And the next message finds the right profile by itself.
  const last = await at.says('One more', {}, web);
  await at.deliver(last.event);
  await live.work();
  expect((await owners()).find(({ text }) => text === 'One more')!.contact_id).toBe(two);
});

test('PH-D6 · messages arriving at the very moment of a merge are never lost or left behind', async () => {
  test.setTimeout(120_000);
  const at = await shop(await person('Race owner'), 'Race shop', 'retail');
  for (let round = 0; round < 4; round++) {
    const phone = `+2010055502${10 + round}`;
    const [one, two] = [
      await customer(at, 'Racer', { phone, verified: true }),
      await customer(at, 'Racer', { phone, verified: true }),
    ];
    const arrive = () =>
      at.query(
        "insert into conversations (workspace_id,id,contact_id,channel) values ($1,gen_random_uuid(),$2,'Demo inbox')",
        [at.id, two.id],
      );
    const [kept] = await Promise.all([join(at, one.id, two.id), arrive(), arrive(), arrive()]);
    expect(await at.query('select 1 from conversations where contact_id=$1', [two.id])).toEqual([]);
    expect(await at.query('select 1 from conversations where contact_id=$1', [kept])).toHaveLength(5);
  }
});

test('PH-D6 · a no on either side quiets both, a yes stays with its chat, and undoing plans again', async () => {
  test.setTimeout(120_000);
  const at = await live.shop('Consent shop');
  const second = {
    ...at.customer,
    id: at.customer.id + 1,
    name: 'Second line',
    phone_number: '+201000000003',
  };
  await at.deliver((await at.says('Hello', {}, at.customer)).event);
  await at.deliver((await at.says('Hello again', {}, second)).event);
  await live.work();
  const chats = await live.query<{ id: string; contact_id: string; name: string }>(
    at.workspace,
    'select c.id,c.contact_id,p.name from conversations c join contacts p on p.id=c.contact_id order by p.created_at',
  );
  const [one, two] = ['Mona Adel', 'Second line'].map((name) => chats.find((row) => row.name === name)!);
  const consent = (
    conversation: string,
    purpose: 'marketing' | 'sales-followup' | 'ads',
    status: 'opt-in' | 'opt-out',
  ) =>
    conversationConsent(at.owner.id, at.workspace, conversation, {
      purpose,
      status,
      source: 'Asked by phone',
    });
  await consent(one.id, 'marketing', 'opt-in');
  await consent(two.id, 'sales-followup', 'opt-out');
  const [plan] = await live.query<{ id: string }>(
    at.workspace,
    `insert into outreach (workspace_id,id,conversation_id,workflow,send_key,anchor,text,created_by,due_at,first_due_at,state)
     values ($1,gen_random_uuid(),$2,'manual','merge-test',1,'Later',$3,now()+interval '1 day',now()+interval '1 day','scheduled') returning id`,
    [at.workspace, one.id, at.owner.id],
  );
  const state = async () =>
    (
      await live.query(at.workspace, 'select state,reason,settled_at from outreach where id=$1', [plan.id])
    )[0];
  await changeContact(
    at.owner.id,
    at.workspace,
    one.contact_id,
    contactChange.parse({ action: 'add-phone', value: '01000000003' }),
  );
  const scope = { id: at.workspace, owner: at.owner };
  const kept = await join(scope, one.contact_id, two.contact_id);
  expect(await state()).toMatchObject({ state: 'stopped', reason: 'optedOut' });
  const { contact } = await readContact(at.owner.id, at.workspace, kept);
  // Nobody said yes for the second number, so the profile does not say so either.
  expect(Object.fromEntries(contact.conversations.map(({ id, consent }) => [id, consent]))).toEqual({
    [one.id]: { marketing: 'opt-in', 'sales-followup': null, ads: null },
    [two.id]: { marketing: null, 'sales-followup': 'opt-out', ads: null },
  });
  await undo(scope, kept);
  expect(await state()).toEqual({ state: 'scheduled', reason: null, settled_at: null });
  // A no to advertising platforms concerns no message.
  await consent(two.id, 'sales-followup', 'opt-in');
  await consent(two.id, 'ads', 'opt-out');
  await join(scope, one.contact_id, two.contact_id);
  expect(await state()).toEqual({ state: 'scheduled', reason: null, settled_at: null });
});

test('PH-D4 · a profile shows the latest answer of each chat for each purpose, and never one for all', async () => {
  const at = await shop(await person('Answer owner'), 'Answer shop', 'retail');
  const second = crypto.randomUUID();
  await at.query(
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Second line')",
    [at.id, second, at.contact],
  );
  const read = async () =>
    Object.fromEntries(
      (await readContact(at.owner.id, at.id, at.contact)).contact.conversations.map(
        ({ channel, consent }) => [channel, consent],
      ),
    );
  const none = { marketing: null, 'sales-followup': null, ads: null };
  expect(await read()).toEqual({ 'Demo inbox': none, 'Second line': none });
  const say = (conversation: string, status: 'opt-in' | 'opt-out', verifiedAt?: string) =>
    conversationConsent(at.owner.id, at.id, conversation, {
      purpose: 'marketing',
      status,
      source: 'Asked at the counter',
      verifiedAt,
    });
  await say(at.conversation, 'opt-in');
  // An older answer that is written down later does not replace the newer one.
  await say(at.conversation, 'opt-out', new Date(Date.now() - 86_400_000).toISOString());
  expect(await read()).toEqual({ 'Demo inbox': { ...none, marketing: 'opt-in' }, 'Second line': none });
  await say(second, 'opt-out');
  expect(await read()).toEqual({
    'Demo inbox': { ...none, marketing: 'opt-in' },
    'Second line': { ...none, marketing: 'opt-out' },
  });
});

test('PH-D4 · a file and a program never read yes while the customer refused in another chat', async () => {
  const at = await shop(await person('Said no owner'), 'Said no shop', 'retail');
  const second = crypto.randomUUID();
  await at.query(
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Second line')",
    [at.id, second, at.contact],
  );
  const { secret } = await developers(
    at.owner.id,
    at.id,
    developerAction.parse({ action: 'new-key', name: 'Website', scopes: ['contacts:read'], days: 30 }),
  );
  const told = async () => {
    const { data } = (await readClient(
      new Request('http://127.0.0.1/api/v1/contacts', {
        headers: { host: '127.0.0.1', authorization: `Bearer ${secret}` },
      }),
      'contacts',
    )) as { data: { marketing: string | null }[] };
    const { id } = await actExports(at.owner.id, at.id, {
      ...{ action: 'request' as const, kind: 'customers' as const, filters: { grain: 'day' as const } },
      fullContacts: false,
    });
    await runJobs({ 'export.build': buildExport });
    const file = Buffer.from((await openExport(at.owner.id, at.id, id)).bytes).toString();
    return [data[0].marketing, /,(opt-in|opt-out|none)\b/.exec(file.trim().split('\n').at(-1)!)?.[1]];
  };
  const say = (conversation: string, status: 'opt-in' | 'opt-out', daysAgo: number) =>
    conversationConsent(at.owner.id, at.id, conversation, {
      purpose: 'marketing',
      status,
      source: 'Asked at the counter',
      verifiedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    });
  expect(await told()).toEqual([null, 'none']);
  await say(at.conversation, 'opt-out', 3);
  await say(second, 'opt-in', 2);
  expect(await told()).toEqual(['opt-out', 'opt-out']);
  // The same chat changed its mind, so nobody refuses any more.
  await say(at.conversation, 'opt-in', 1);
  expect(await told()).toEqual(['opt-in', 'opt-in']);
});

test('PH-D6 · a long list of suggestions says that there are more', async () => {
  const at = await shop(await person('Many owner'), 'Many shop', 'retail');
  await customer(at, 'Front desk', { phone: '+201005550160', verified: true });
  for (let one = 0; one < 50; one++) await customer(at, `Visitor ${one}`, { phone: '01005550160' });
  const shown = async () => {
    const { rows, more } = await listMatches(at.owner.id, at.id);
    return [rows.length, more];
  };
  expect(await shown()).toEqual([50, false]);
  await customer(at, 'One more', { phone: '01005550160' });
  expect(await shown()).toEqual([50, true]);
});

test('PH-D4 · each chat says which number it is with, because a yes holds for that number', async () => {
  const at = await live.shop('Which number shop');
  await at.deliver((await at.says('Hello', {}, at.customer)).event);
  await live.work();
  const [{ contact_id }] = await live.query<{ contact_id: string }>(
    at.workspace,
    'select contact_id from conversations where person_key is not null',
  );
  const { contact } = await readContact(at.owner.id, at.workspace, contact_id);
  expect(contact.conversations.map(({ number }) => number)).toEqual([at.customer.phone_number]);
});

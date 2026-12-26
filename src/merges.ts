import { z } from 'zod';
import { audit, auditOnce, inScope, membership, readsInbox, worksInbox } from './access.ts';
import type { ContactField, FieldValue } from './custom-fields.ts';
import { reading, scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue } from './jobs.ts';
import { agreedLater, stopOutreach } from './outreach-stop.ts';
import { type Contact, contactIn } from './records.ts';
import { followDates } from './reminder-rules.ts';
import { seen } from './views.ts';

/** Why two profiles may be one person. A name is never among the reasons. */
export type MatchReason = {
  kind: 'phone' | 'email' | 'account';
  /** What this profile holds and what the other one does. For an account, only the profile that has it. */
  value: string | null;
  other: string | null;
  verified: boolean;
  otherVerified: boolean;
};
export type Match = { id: string; name: string; reasons: MatchReason[] };
export type MatchPair = Match & { with: { id: string; name: string } };
export type PastMerge = { id: string; name: string; by: string; at: string; last: boolean };
export type Matches = {
  matches: Match[];
  /** Profiles that somebody said belong to other people. */
  apart: { id: string; name: string }[];
  merges: PastMerge[];
};

/** Both ends of a remembered pair, as the profiles they belong to now. */
const ends = `contact_pairs x join contacts a on (a.workspace_id,a.id)=(x.workspace_id,x.one_id)
  join contacts b on (b.workspace_id,b.id)=(x.workspace_id,x.two_id)
  cross join lateral (values (coalesce(a.merged_into,a.id),coalesce(b.merged_into,b.id)),
    (coalesce(b.merged_into,b.id),coalesce(a.merged_into,a.id))) e(here,there)`;
const open = (contact: string) => `(${contact}.merged_into is null and ${contact}.erased_at is null
  and exists (select 1 from conversations c where (c.workspace_id,c.contact_id)=(${contact}.workspace_id,${contact}.id) and ${inScope('c')}))`;
/** `$1` is one profile, or null for every pair once. The person asking must reach both sides. */
const suggested = `with found as (
    select i.contact_id here,j.contact_id there,i.kind,i.value,j.value other,i.verified_at is not null verified,
        j.verified_at is not null "otherVerified"
      from contact_identities i join contact_identities j on (j.workspace_id,j.kind,j.match)=(i.workspace_id,i.kind,i.match)
        and j.contact_id<>i.contact_id and (i.verified_at is not null or j.verified_at is not null)
      join contacts p on (p.workspace_id,p.id)=(i.workspace_id,i.contact_id)
      join contacts o on (o.workspace_id,o.id)=(j.workspace_id,j.contact_id)
      where ($1::uuid is null or i.contact_id=$1) and (i.kind='email' or same_number(i.value,p.country,j.value,o.country))
    union all
    select e.here,e.there,'account',case when n.contact_id=e.here then n.hint end,case when n.contact_id=e.there then n.hint end,
        n.contact_id=e.here,n.contact_id=e.there
      from ${ends} join customer_accounts n on (n.workspace_id,n.id)=(x.workspace_id,x.account_id) and n.unlinked_at is null
      where $1::uuid is null or e.here=$1)
  select o.id,o.name,json_build_object('id',p.id,'name',p.name) "with",
    json_agg(json_build_object('kind',f.kind,'value',f.value,'other',f.other,'verified',f.verified,'otherVerified',f."otherVerified")
      order by f.kind desc,f.value,f.other) reasons
  from found f join contacts p on p.id=f.here join contacts o on o.id=f.there
  where f.here<>f.there and ${open('p')} and ${open('o')}
    and not exists (select 1 from ${ends} where x.kept_apart_at is not null and (e.here,e.there)=(f.here,f.there))`;
const listed = 50;

const matchesOf = async (tx: Transaction, contact: string, other: string | null = null) =>
  (
    await tx.query<MatchPair>(
      `${suggested} and ($2::uuid is null or f.there=$2) group by o.workspace_id,o.id,p.workspace_id,p.id order by o.created_at,o.id limit ${listed}`,
      [contact, other],
    )
  ).rows;

/** Every two profiles this person can open that may be one customer, for the list of customers. */
export function listMatches(actor: string, workspace: string) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (!readsInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query<MatchPair>(
        `${suggested} and f.here<f.there group by o.workspace_id,o.id,p.workspace_id,p.id order by greatest(o.created_at,p.created_at) desc,p.id,o.id limit ${listed + 1}`,
        [null],
      );
      // The list of customers asks this each time, and an empty answer names nobody.
      if (rows.length) await seen(tx, workspace, actor, 'list', 'matches');
      return { rows: rows.slice(0, listed), more: rows.length > listed };
    },
    'contact.matches',
  );
}

const standing = `contact_merges g join contacts k on (k.workspace_id,k.id)=(g.workspace_id,g.kept_id)
  where g.undone_at is null and coalesce(k.merged_into,k.id)=$1`;
/** A person merged more than once comes apart in the opposite order, so only the last merge can be undone. */
const newest = 'g.merged_at desc,g.id desc';

export function readMatches(actor: string, workspace: string, id: string): Promise<Matches> {
  uuid.parse(workspace);
  uuid.parse(id);
  return reading(
    actor,
    workspace,
    async (tx) => {
      if (!readsInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const contact = await contactIn(tx, id);
      const { rows: apart } = await tx.query<{ id: string; name: string }>(
        `select distinct o.id,o.name from ${ends} join contacts o on (o.workspace_id,o.id)=(x.workspace_id,e.there)
         where x.kept_apart_at is not null and e.here=$1 and ${open('o')} order by o.name,o.id`,
        [contact.id],
      );
      const { rows: merges } = await tx.query<PastMerge>(
        `select g.id,o.name,m.name "by",g.merged_at at,row_number() over (order by ${newest})=1 "last"
         from contact_merges g join contacts k on (k.workspace_id,k.id)=(g.workspace_id,g.kept_id)
           join contacts o on (o.workspace_id,o.id)=(g.workspace_id,g.merged_id)
           join memberships m on (m.workspace_id,m.user_id)=(g.workspace_id,g.merged_by)
         where g.undone_at is null and coalesce(k.merged_into,k.id)=$1 order by ${newest}`,
        [contact.id],
      );
      const matches = contact.erased ? [] : await matchesOf(tx, contact.id);
      // The profile asks this each time it opens, and an empty answer names nobody else.
      if (matches.length || apart.length || merges.length)
        await seen(tx, workspace, actor, 'list', 'matches');
      return { matches, apart, merges };
    },
    'contact.matches',
  );
}

const own = ['name', 'country', 'language', 'time_zone'] as const;
export type Difference = {
  /** One of the profile's own columns, or the id of a field of the business. */
  key: string;
  field: ContactField | null;
  kept: FieldValue;
  merged: FieldValue;
};
export type Side = Contact & {
  created_at: string;
  chats: number;
  deals: number;
  orders: number;
  tasks: number;
  accounts: (string | null)[];
};
export type Comparison = { kept: Side; merged: Side; reasons: MatchReason[]; differences: Difference[] };

async function sideOf(tx: Transaction, contact: Contact): Promise<Side> {
  const { rows } = await tx.query<Omit<Side, keyof Contact>>(
    `with chat as (select id from conversations where contact_id=$1),deal as (select id from opportunities where conversation_id in (select id from chat))
     select p.created_at,(select count(*)::int from chat) chats,(select count(*)::int from deal) deals,
       (select count(*)::int from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
         where q.opportunity_id in (select id from deal) and o.settled_at is not null) orders,
       (select count(*)::int from tasks t where t.status='scheduled' and (t.contact_id=$1 or t.conversation_id in (select id from chat)
         or t.opportunity_id in (select id from deal))) tasks,
       array(select n.hint from customer_accounts n where n.contact_id=$1 and n.unlinked_at is null order by n.linked_at,n.id) accounts
     from contacts p where p.id=$1`,
    [contact.id],
  );
  return { ...contact, ...rows[0] };
}

const differ = (kept: Contact, merged: Contact): Difference[] => {
  const all = [
    ...own.map((key) => ({ key: key as string, field: null, kept: kept[key], merged: merged[key] })),
    ...kept.fields.map((field) => ({
      key: field.id,
      field,
      kept: field.value,
      merged: merged.fields.find(({ id }) => id === field.id)?.value ?? null,
    })),
  ];
  return all.filter((one) => one.kept !== null && one.merged !== null && one.kept !== one.merged);
};

async function compare(tx: Transaction, id: string, other: string): Promise<Comparison> {
  const found = [await contactIn(tx, id), await contactIn(tx, other)];
  if (found[0].id === found[1].id) throw new ClientError(404, 'matchGone');
  const [first] = await matchesOf(tx, found[0].id, found[1].id);
  if (!first) throw new ClientError(404, 'matchGone');
  const [kept, merged] = (await Promise.all(found.map((contact) => sideOf(tx, contact)))).sort(
    (one, two) => +new Date(one.created_at) - +new Date(two.created_at) || (one.id < two.id ? -1 : 1),
  );
  const reasons =
    kept.id === found[0].id
      ? first.reasons
      : first.reasons.map(({ kind, value, other: there, verified, otherVerified }) => ({
          kind,
          value: there,
          other: value,
          verified: otherVerified,
          otherVerified: verified,
        }));
  return { kept, merged, reasons, differences: differ(kept, merged) };
}

/** Two profiles side by side. The one that is older stays, so its links and its history keep their place. */
export function compareContacts(actor: string, workspace: string, id: string, other: string) {
  for (const one of [workspace, id, other]) uuid.parse(one);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (!readsInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const found = await compare(tx, id, other);
      for (const side of [found.kept, found.merged]) {
        await auditOnce(tx, workspace, actor, 'contact.viewed', side.id);
        await seen(tx, workspace, actor, 'customer', side.id);
      }
      return found;
    },
    'contact.compare',
  );
}

export const mergeAction = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('merge'),
    other: uuid,
    /** What each profile looked like to the person who decided, by its id. */
    revisions: z.record(uuid, z.iso.datetime({ precision: 6 })),
    /** For each difference, the profile whose value stays. */
    choices: z.record(z.string().max(40), uuid),
  }),
  z.strictObject({ action: z.literal('apart'), other: uuid }),
  z.strictObject({ action: z.literal('again'), other: uuid }),
  z.strictObject({ action: z.literal('undo'), merge: uuid }),
]);
export type MergeAction = z.infer<typeof mergeAction>;

type Row = Record<string, unknown>;
type Change = { key: string; before: Row | null; after: Row };
/** Every record that moved and every one that was changed, which is all that undoing needs. No value leaves the database. */
export type Moved = {
  conversations: string[];
  sources: { integration: string; person: string }[];
  identities: string[];
  /** Phones and emails of the kept profile that the other side had verified. */
  verified: { id: string; at: string }[];
  accounts: string[];
  requests: string[];
  tasks: string[];
  /** Profiles that had been merged into the merged one. */
  followers: string[];
  profile: { kept: Omit<Change, 'key'>; merged: Omit<Change, 'key'> };
  fields: Change[];
  labels: Change[];
  stopped: string[];
};

/** In the order in which a message takes them as it arrives, so the two never wait for each other. */
async function hold(tx: Transaction, contacts: string[]) {
  await tx.query(
    'select 1 from conversations where contact_id=any($1::uuid[]) order by id for no key update',
    [contacts],
  );
  await tx.query(
    'select 1 from contact_sources where contact_id=any($1::uuid[]) order by integration_id,external_id for update',
    [contacts],
  );
  await tx.query('select 1 from contacts where id=any($1::uuid[]) order by id for update', [contacts]);
}

const moveRows = async (tx: Transaction, table: string, from: string, to: string, where = 'true') =>
  (
    await tx.query<{ id: string }>(
      `update ${table} x set contact_id=$2 where contact_id=$1 and ${where} returning id`,
      [from, to],
    )
  ).rows.map(({ id }) => id);

const profileOf = async (tx: Transaction, id: string) =>
  (
    await tx.query<{ row: Row }>(
      `select jsonb_build_object('name',name,'country',country,'language',language,'time_zone',time_zone,'interests',interests,
         'updated_at',updated_at) "row" from contacts where id=$1`,
      [id],
    )
  ).rows[0].row;

async function merge(
  tx: Transaction,
  workspace: string,
  actor: string,
  id: string,
  { other, revisions, choices }: Extract<MergeAction, { action: 'merge' }>,
) {
  // Taken in turn, so that two people who decide about one customer do not cross.
  await hold(tx, [id, other]);
  const { kept, merged, reasons, differences } = await compare(tx, id, other);
  // One of them may have been merged elsewhere while this waited.
  if (![id, other].includes(kept.id) || ![id, other].includes(merged.id))
    throw new ClientError(409, 'contactChanged');
  if (revisions[kept.id] !== kept.updated_at || revisions[merged.id] !== merged.updated_at)
    throw new ClientError(409, 'contactChanged');
  if (differences.some(({ key }) => ![kept.id, merged.id].includes(choices[key])))
    throw new ClientError(422, 'mergeChoices');
  const [to, from] = [kept.id, merged.id];
  const before = { kept: await profileOf(tx, to), merged: await profileOf(tx, from) };
  const taken = (key: string) => choices[key] === from;

  const conversations = await moveRows(tx, 'conversations', from, to);
  const { rows: sources } = await tx.query<Moved['sources'][number]>(
    `update contact_sources set contact_id=$2 where contact_id=$1
     returning integration_id integration,external_id::text person`,
    [from, to],
  );
  const { rows: verified } = await tx.query<Moved['verified'][number]>(
    `update contact_identities k set verified_at=o.verified_at from contact_identities o
     where k.contact_id=$2 and o.contact_id=$1 and (o.kind,o.value)=(k.kind,k.value) and k.verified_at is null and o.verified_at is not null
     returning k.id,to_json(k.verified_at)#>>'{}' "at"`,
    [from, to],
  );
  const moved: Moved = {
    conversations,
    sources,
    verified,
    identities: await moveRows(
      tx,
      'contact_identities',
      from,
      to,
      'not exists (select 1 from contact_identities k where k.contact_id=$2 and (k.kind,k.value)=(x.kind,x.value))',
    ),
    accounts: await moveRows(tx, 'customer_accounts', from, to),
    requests: await moveRows(tx, 'account_requests', from, to),
    tasks: await moveRows(tx, 'tasks', from, to),
    followers: [],
    profile: {} as Moved['profile'],
    fields: [],
    labels: [],
    stopped: [],
  };

  const { rows: fields } = await tx.query<Change>(
    `with theirs as (select v.* from contact_field_values v left join contact_field_values k on k.contact_id=$2 and k.field_id=v.field_id
         where v.contact_id=$1 and num_nonnulls(v.text_value,v.number_value,v.date_value)>0
           and (coalesce(num_nonnulls(k.text_value,k.number_value,k.date_value),0)=0 or v.field_id=any($3::uuid[]))),
       old as (select v.field_id,to_jsonb(v) before from contact_field_values v where v.contact_id=$2),
       new as (insert into contact_field_values (workspace_id,contact_id,field_id,text_value,number_value,date_value,message_id,updated_at)
         select workspace_id,$2,field_id,text_value,number_value,date_value,message_id,clock_timestamp() from theirs
         on conflict (workspace_id,contact_id,field_id) do update set text_value=excluded.text_value,number_value=excluded.number_value,
           date_value=excluded.date_value,message_id=excluded.message_id,updated_at=excluded.updated_at returning *)
     select n.field_id "key",o.before,to_jsonb(n) "after" from new n left join old o on o.field_id=n.field_id`,
    [from, to, differences.filter(({ key, field }) => field && taken(key)).map(({ key }) => key)],
  );
  const { rows: labels } = await tx.query<Change>(
    `with old as (select h.label_id,h.removed_at,to_jsonb(h) before from contact_labels h where h.contact_id=$2),
       new as (insert into contact_labels (workspace_id,contact_id,label_id,applied_at)
         select h.workspace_id,$2,h.label_id,clock_timestamp() from contact_labels h left join old o on o.label_id=h.label_id
           where h.contact_id=$1 and h.removed_at is null and (o.label_id is null or o.removed_at is not null)
         on conflict (workspace_id,contact_id,label_id) do update set applied_at=excluded.applied_at,removed_at=null returning *)
     select n.label_id "key",o.before,to_jsonb(n) "after" from new n left join old o on o.label_id=n.label_id`,
    [from, to],
  );
  const pick = (key: (typeof own)[number]) => (taken(key) ? merged[key] : (kept[key] ?? merged[key]));
  await tx.query(
    `update contacts set name=$2,country=$3,language=$4,time_zone=$5,interests=$6,updated_at=clock_timestamp() where id=$1`,
    [
      to,
      pick('name'),
      pick('country'),
      pick('language'),
      pick('time_zone'),
      [...new Set([...kept.interests, ...merged.interests])].slice(0, 20),
    ],
  );
  const { rows: followers } = await tx.query<{ id: string }>(
    'update contacts set merged_into=$2 where merged_into=$1 returning id',
    [from, to],
  );
  await tx.query('update contacts set merged_into=$2,updated_at=clock_timestamp() where id=$1', [from, to]);
  Object.assign(moved, {
    fields,
    labels,
    followers: followers.map((row) => row.id),
    stopped: await quieten(tx, to),
    profile: {
      kept: { before: before.kept, after: await profileOf(tx, to) },
      merged: { before: before.merged, after: await profileOf(tx, from) },
    },
  });
  const { rows } = await tx.query<{ id: string }>(
    `insert into contact_merges (workspace_id,kept_id,merged_id,reasons,moved,merged_by) values ($1,$2,$3,$4,$5,$6) returning id`,
    [workspace, to, from, [...new Set(reasons.map(({ kind }) => kind))], JSON.stringify(moved), actor],
  );
  await followDates(tx, workspace, [to]);
  for (const subject of [to, from])
    await audit(tx, workspace, actor, 'contact.merged', subject, {
      after: {
        merge: rows[0].id,
        kept: to,
        merged: from,
        chats: conversations.length,
        taken: Object.values(choices).filter((one) => one === from).length,
      },
    });
  return { id: to };
}

/** What this person has refused in any chat, by what a message is for. Advertising platforms get none. */
const refusals = `select distinct purpose from (select distinct on (e.conversation_id,e.purpose) e.purpose,e.status
    from conversation_consent_events e join conversations c on (c.workspace_id,c.id)=(e.workspace_id,e.conversation_id)
    where c.contact_id=$1 and e.purpose<>'ads' order by e.conversation_id,e.purpose,e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc) x
  where status='opt-out'`;
const refused = async (tx: Transaction, contact: string) =>
  (await tx.query<{ purpose: string }>(refusals, [contact])).rows.map(({ purpose }) => purpose);

/**
 * A no on either side counts for the whole person now, and of two agreed times only the later agreement stands. Says
 * which planned messages this took away.
 */
async function quieten(tx: Transaction, contact: string) {
  const { rows: planned } = await tx.query<{ id: string }>(
    "select id from outreach where state='scheduled' and conversation_id in (select id from conversations where contact_id=$1)",
    [contact],
  );
  for (const purpose of await refused(tx, contact))
    await stopOutreach(tx, { contact }, 'optedOut', { broadcasts: purpose === 'marketing' ? 'only' : false });
  await tx.query(
    `update outreach o set state='stopped',reason='replaced',settled_at=now() where o.workflow='agreed' and o.state='scheduled'
       and o.conversation_id in (select id from conversations where contact_id=$1) and exists (select 1 from outreach n
         join conversations c on c.id=n.conversation_id where n.workflow='agreed' and n.state='scheduled' and c.contact_id=$1
           and (n.created_at,n.id)>(o.created_at,o.id))`,
    [contact],
  );
  const { rows } = await tx.query<{ id: string }>(
    "select id from outreach where id=any($1::uuid[]) and state='stopped'",
    [planned.map(({ id }) => id)],
  );
  return rows.map(({ id }) => id);
}

/** Puts one changed row back as it was, unless somebody has changed it again since. */
async function putBack(tx: Transaction, table: string, key: string, contact: string, changes: Change[]) {
  for (const { key: id, before, after } of changes) {
    const same = `x.contact_id=$1 and x.${key}=$2 and to_jsonb(x)=$3::jsonb`;
    const values = [contact, id, JSON.stringify(after)];
    if (!before) await tx.query(`delete from ${table} x where ${same}`, values);
    else {
      const columns = Object.keys(before).filter(
        (name) => !['workspace_id', 'contact_id', key].includes(name),
      );
      await tx.query(
        `update ${table} x set ${columns.map((name) => `${name}=o.${name}`).join(',')}
         from jsonb_populate_record(null::${table},$4::jsonb) o where ${same}`,
        [...values, JSON.stringify(before)],
      );
    }
  }
}

type Parted = { kept: string; merged: string; moved: Moved };

/** Gives every row back to the profile it came from. `profiles` also puts back what the two said about themselves. */
export async function part(tx: Transaction, { kept, merged, moved }: Parted, profiles = true) {
  // Chats that began since then go back with the person who began them.
  const { rows: chats } = await tx.query<{ id: string }>(
    `update conversations c set contact_id=$2 where contact_id=$1 and (id=any($3::uuid[]) or exists (
       select 1 from channels h join jsonb_to_recordset($4::jsonb) s(integration uuid,person bigint)
         on s.integration=h.integration_id where h.id=c.channel_id and s.person=c.source_person)
       or (c.source_person is null and c.person_key is not null and exists (select 1 from conversations o
         where o.id=any($3::uuid[]) and (o.channel_id,o.person_key)=(c.channel_id,c.person_key)))) returning id`,
    [kept, merged, moved.conversations, JSON.stringify(moved.sources)],
  );
  await tx.query(
    `update contact_sources s set contact_id=$2 where contact_id=$1 and (exists (select 1 from jsonb_to_recordset($3::jsonb)
         m(integration uuid,person bigint) where (m.integration,m.person)=(s.integration_id,s.external_id))
       or exists (select 1 from conversations c join channels h on h.id=c.channel_id
         where c.contact_id=$2 and (h.integration_id,c.source_person)=(s.integration_id,s.external_id)))`,
    [kept, merged, JSON.stringify(moved.sources)],
  );
  for (const [table, ids] of [
    ['contact_identities', moved.identities],
    ['customer_accounts', moved.accounts],
    ['account_requests', moved.requests],
    ['tasks', moved.tasks],
  ] as const)
    await tx.query(`update ${table} set contact_id=$2 where contact_id=$1 and id=any($3::uuid[])`, [
      kept,
      merged,
      ids,
    ]);
  for (const { id, at } of moved.verified)
    await tx.query(
      'update contact_identities set verified_at=null where id=$1 and verified_at=$2::timestamptz',
      [id, at],
    );
  await putBack(tx, 'contact_field_values', 'field_id', kept, moved.fields);
  await putBack(tx, 'contact_labels', 'label_id', kept, moved.labels);
  await tx.query('update contacts set merged_into=null where id=$1', [merged]);
  await tx.query('update contacts set merged_into=$2 where id=any($1::uuid[]) and merged_into=$3', [
    moved.followers,
    merged,
    kept,
  ]);
  for (const [id, { before, after }] of profiles
    ? ([
        [kept, moved.profile.kept],
        [merged, moved.profile.merged],
      ] as const)
    : [])
    await tx.query(
      `update contacts x set ${[...own, 'interests']
        .map(
          (name) =>
            `${name}=case when x.${name} is not distinct from a.${name} then b.${name} else x.${name} end`,
        )
        .join(
          ',',
        )},updated_at=case when x.updated_at=a.updated_at then b.updated_at else clock_timestamp() end
       from jsonb_populate_record(null::contacts,$2::jsonb) b,jsonb_populate_record(null::contacts,$3::jsonb) a where x.id=$1`,
      [id, JSON.stringify(before), JSON.stringify(after)],
    );
  return chats.length;
}

async function undo(tx: Transaction, workspace: string, actor: string, contact: string, wanted: string) {
  const last = async () => {
    const { rows } = await tx.query<{ id: string; kept_id: string; merged_id: string; moved: Moved }>(
      `select g.id,g.kept_id,g.merged_id,g.moved from ${standing} order by ${newest} limit 1`,
      [contact],
    );
    if (rows[0]?.id !== wanted) throw new ClientError(409, 'mergeGone');
    return rows[0];
  };
  const { kept_id: kept, merged_id: merged } = await last();
  await hold(tx, [kept, merged]);
  const { id: found, moved } = await last();
  await tx.query('update contact_merges set undone_at=now(),undone_by=$2 where id=$1', [found, actor]);
  const chats = await part(tx, { kept, merged, moved });
  await resume(tx, workspace, found, [kept, merged], moved.stopped);
  await followDates(tx, workspace, [kept, merged]);
  for (const subject of [kept, merged])
    await audit(tx, workspace, actor, 'contact.unmerged', subject, {
      after: { merge: found, kept, merged, chats },
    });
  return { id: merged };
}

/** Plans again what only the merge had stopped, when its time has not passed and nobody has said no since. */
async function resume(
  tx: Transaction,
  workspace: string,
  merge: string,
  contacts: string[],
  stopped: string[],
) {
  for (const contact of contacts) {
    const no = await refused(tx, contact);
    const { rows } = await tx.query<{ id: string; wait: number }>(
      `update outreach o set state='scheduled',reason=null,settled_at=null,settled_by=null from contact_merges g
       where g.id=$1 and o.id=any($2::uuid[]) and o.state='stopped' and o.reason in ('optedOut','replaced') and o.settled_at=g.merged_at and o.due_at>now()
         and o.conversation_id in (select id from conversations where contact_id=$3)
         and o.workflow<>'rule' and not (o.workflow='agreed' and ${agreedLater('o')}) and not (case when o.workflow='broadcast' then 'marketing' else 'sales-followup' end=any($4::text[]))
       returning o.id,ceil(extract(epoch from o.due_at-now()))::int wait`,
      [merge, stopped, contact, no],
    );
    for (const { id, wait } of rows) await enqueue(tx, workspace, 'outreach.send', id, wait);
  }
}

async function decide(
  tx: Transaction,
  workspace: string,
  actor: string,
  id: string,
  { action, other }: Extract<MergeAction, { action: 'apart' | 'again' }>,
) {
  const found = [await contactIn(tx, id), await contactIn(tx, other)].map((contact) => contact.id);
  if (action === 'apart') {
    const [match] = await matchesOf(tx, found[0], found[1]);
    if (!match) throw new ClientError(409, 'matchGone');
    await tx.query(
      `insert into contact_pairs (workspace_id,one_id,two_id,kept_apart_by,kept_apart_at)
       values ($1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),$4,now())
       on conflict (workspace_id,one_id,two_id) do update set kept_apart_by=excluded.kept_apart_by,kept_apart_at=excluded.kept_apart_at`,
      [workspace, ...found, actor],
    );
  } else {
    const { rows } = await tx.query(
      `update contact_pairs t set kept_apart_by=null,kept_apart_at=null where t.kept_apart_at is not null and exists (
         select 1 from ${ends} where (x.workspace_id,x.one_id,x.two_id)=(t.workspace_id,t.one_id,t.two_id) and (e.here,e.there)=($1,$2))
       returning 1`,
      found,
    );
    if (!rows.length) throw new ClientError(409, 'matchGone');
  }
  for (const subject of found)
    await audit(
      tx,
      workspace,
      actor,
      action === 'apart' ? 'contact.kept_apart' : 'contact.suggested_again',
      subject,
    );
  return { id: found[0] };
}

export function actMatch(
  actor: string,
  workspace: string,
  id: string,
  action: MergeAction,
): Promise<{ id: string }> {
  uuid.parse(workspace);
  uuid.parse(id);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      if (action.action === 'merge') return merge(tx, workspace, actor, id, action);
      if (action.action === 'undo')
        return undo(tx, workspace, actor, (await contactIn(tx, id)).id, action.merge);
      return decide(tx, workspace, actor, id, action);
    },
    `contact.${action.action}`,
  );
}

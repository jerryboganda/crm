import { z } from 'zod';
import { audit, can, inScope, membership, type Membership, teamOf } from './access.ts';
import { filesAfter, writeFiles, writeRecords } from './business-file.ts';
import { csvLine } from './csv.ts';
import { marketingIn } from './consent.ts';
import { type FieldValue, fieldsInUse, valuesOf } from './custom-fields.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue, PermanentFailure, type Job } from './jobs.ts';
import { labelNames } from './labels.ts';
import { limit } from './limits.ts';
import { currencyDigits } from './money.ts';
import { objectStore } from './object-store.ts';
import { platformLook } from './platform-look.ts';
import { facts } from './reports/facts.ts';
import { factValues, filterShape, periodOf, validPeriod } from './reports/filters.ts';
import { overview } from './reports/overview.ts';
import { seen } from './views.ts';

const kinds = ['sales', 'customers', 'staff'] as const;
export type ExportKind = (typeof kinds)[number];
type AnyKind = ExportKind | 'business';
/** What each role can read on screen, as files. Finance sees money and no names, and staff reports are for supervisors. */
const readable: Partial<Record<Membership['role'], readonly ExportKind[]>> = {
  owner: kinds,
  manager: kinds,
  finance: ['sales'],
  agent: ['sales', 'customers'],
};
const kindsFor = (member: Membership) =>
  (can(member, 'export_data') && readable[member.role]) || ([] as readonly ExportKind[]);

async function requireExporter(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  const allowed = kindsFor(member);
  if (!allowed.length) throw new ClientError(403, 'denied');
  return { role: member.role, allowed };
}
const lifetimeHours = 24;
const rowLimit = 100_000;

export const exportAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('request'),
      kind: z.enum(kinds),
      filters: z.object(filterShape).strict().refine(validPeriod).default({ grain: 'day' }),
      fullContacts: z.boolean().default(false),
    })
    .strict(),
  z.object({ action: z.literal('business') }).strict(),
  z.object({ action: z.literal('discard'), export: uuid }).strict(),
]);

export type ExportRow = {
  id: string;
  kind: AnyKind;
  part: number;
  filters: { from?: string; through?: string };
  full_contacts: boolean;
  by: string;
  mine: boolean;
  state: 'waiting' | 'ready' | 'failed' | 'gone';
  rows: number | null;
  byte_count: number | null;
  created_at: string;
  expires_at: string | null;
};

const objectKey = (workspace: string, id: string) => `exports/${workspace}/${id}`;

export function readExports(actor: string, workspace: string) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role, allowed } = await requireExporter(tx, workspace, actor);
      const { rows } = await tx.query<ExportRow>(
        `select e.id,e.kind,e.part,e.filters,e.full_contacts,m.name "by",e.requested_by=$1 mine,
           case when e.state='ready' and e.expires_at<=now() then 'gone' else e.state end state,e.rows,e.byte_count::float8 byte_count,
           e.created_at,e.expires_at from exports e join memberships m on (m.workspace_id,m.user_id)=(e.workspace_id,e.requested_by)
         where $2 or e.requested_by=$1 order by e.created_at desc,e.id limit 50`,
        [actor, role === 'owner'],
      );
      return { kinds: allowed, fullContacts: role === 'owner', rows };
    },
    'export.list',
  );
}
export type Exports = Awaited<ReturnType<typeof readExports>>;

export async function actExports(actor: string, workspace: string, action: z.infer<typeof exportAction>) {
  uuid.parse(workspace);
  if (action.action !== 'discard') await limit('export', actor);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role, allowed } = await requireExporter(tx, workspace, actor);
      if (action.action === 'discard') {
        const { rows } = await tx.query(
          "select id from exports where id=$1 and ($2 or requested_by=$3) and state<>'gone' for update",
          [action.export, role === 'owner', actor],
        );
        if (!rows.length) throw new ClientError(404, 'missing', { subject: action.export });
        await enqueue(tx, workspace, 'export.expire', action.export);
        await tx.query("update exports set state='gone' where id=$1", [action.export]);
        await audit(tx, workspace, actor, 'export.discarded', action.export);
        return { id: action.export };
      }
      if (action.action === 'business') {
        if (role !== 'owner') throw new ClientError(403, 'denied');
        const { rows: busy } = await tx.query(
          "select 1 from exports where kind='business' and state='waiting'",
        );
        if (busy.length) throw new ClientError(409, 'exportRunning');
        const id = await nextPart(tx, workspace, actor);
        await audit(tx, workspace, actor, 'export.requested', id, { after: { kind: 'business' } });
        return { id };
      }
      if (!allowed.includes(action.kind) || (action.fullContacts && role !== 'owner'))
        throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{ id: string }>(
        'insert into exports (workspace_id,kind,filters,full_contacts,requested_by) values ($1,$2,$3,$4,$5) returning id',
        [workspace, action.kind, action.filters, action.fullContacts && action.kind === 'customers', actor],
      );
      await enqueue(tx, workspace, 'export.build', rows[0].id);
      await audit(tx, workspace, actor, 'export.requested', rows[0].id, {
        after: { kind: action.kind, contacts: action.fullContacts ? 'full' : 'masked' },
      });
      return { id: rows[0].id };
    },
    `export.${action.action}`,
  );
}

async function nextPart(tx: Transaction, workspace: string, actor: string, part = 1, after?: string) {
  const { rows } = await tx.query<{ id: string }>(
    `insert into exports (workspace_id,kind,filters,requested_by,part,after_file) values ($1,'business','{}',$2,$3,$4)
     returning id`,
    [workspace, actor, part, after ?? null],
  );
  await enqueue(tx, workspace, 'export.build', rows[0].id);
  return rows[0].id;
}

/** Reads the file for one download. The person must still be allowed to have it, and each download leaves a record. */
export async function openExport(actor: string, workspace: string, id: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  await limit('download', actor);
  const file = await scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      const { role } = member;
      const allowed = kindsFor(member);
      const { rows } = await tx.query<{
        kind: AnyKind;
        part: number;
        byte_count: number;
        full_contacts: boolean;
      }>(
        `select kind,part,byte_count::float8 byte_count,full_contacts from exports where id=$1 and ($2 or requested_by=$3)
           and state='ready' and expires_at>now()`,
        [id, role === 'owner', actor],
      );
      const found = rows[0];
      if (!allowed.length || (found && found.kind !== 'business' && !allowed.includes(found.kind)))
        throw new ClientError(403, 'denied', { subject: id });
      if (!found) throw new ClientError(404, 'missing', { subject: id });
      if ((found.full_contacts || found.kind === 'business') && role !== 'owner')
        throw new ClientError(403, 'denied', { subject: id });
      await audit(tx, workspace, actor, 'export.downloaded', id);
      await seen(tx, workspace, actor, 'export', id);
      return found;
    },
    'export.download',
  );
  const name =
    file.kind === 'business'
      ? file.part === 1
        ? 'business-records.zip'
        : `business-files-${file.part - 1}.zip`
      : `${file.kind}.csv`;
  return { bytes: await objectStore().get(objectKey(workspace, id), file.byte_count), name };
}

/**
 * A file holds what somebody could see on the day they asked. When they see less, it closes and they ask again. One
 * that is still being made closes too, because it may have been read before the change.
 */
export async function closeFiles(tx: Transaction, workspace: string, people: string[]) {
  const { rows } = await tx.query<{ id: string }>(
    `update exports e set state='gone' from memberships m
     where (m.workspace_id,m.user_id)=(e.workspace_id,e.requested_by) and m.user_id=any($1::text[])
       and (m.role in ('agent','finance') or m.scope='teams') and e.kind<>'business' and e.state in ('waiting','ready')
     returning e.id`,
    [people],
  );
  for (const { id } of rows) await enqueue(tx, workspace, 'export.expire', id);
}

const major = (minor: number, currency: string) =>
  (minor / 10 ** currencyDigits(currency)).toFixed(currencyDigits(currency));
export const maskPhone = (value: string) =>
  `${value.slice(0, 3)}${'*'.repeat(Math.max(3, value.length - 6))}${value.slice(-3)}`;
export const maskEmail = (value: string) => value.replace(/^(.).*(@.+)$/, '$1***$2');

type Written = { text: string; rows: number };
type Builder = (
  tx: Transaction,
  workspace: string,
  member: Membership,
  filters: z.infer<z.ZodObject<typeof filterShape>>,
  full: boolean,
) => Promise<Written>;

const table = (header: string[], lines: Parameters<typeof csvLine>[0][]): Written => {
  if (lines.length > rowLimit) throw new PermanentFailure('tooLarge');
  // The mark at the front is how Excel knows that Arabic names are in UTF-8.
  return { text: '\uFEFF' + csvLine(header) + lines.map(csvLine).join(''), rows: lines.length };
};

const sales: Builder = async (tx, workspace, member, filters) => {
  const period = periodOf(filters, member.time_zone);
  const names = member.role !== 'finance';
  const { rows } = await tx.query<{
    id: string;
    customer: string;
    label: string;
    kind: string;
    at: Date;
    amount: number;
    refunded: number;
    currency: string;
    staff: string | null;
    team: string | null;
    channel: string;
    journey: string | null;
    campaign: string | null;
    origin: string;
    reference: string | null;
  }>(
    `with ${facts} select x.id,x.reference,n.name customer,x.label,x.kind,x.at,x.amount::float8,x.refunded::float8,x.currency,s.name staff,
       t.name team,c.channel,x.journey,coalesce(g.name,x.campaign_name) campaign,x.origin
     from sale x join conversations c on c.workspace_id=$1 and c.id=x.conversation_id
       join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
       left join teams t on (t.workspace_id,t.id)=(c.workspace_id,c.team_id) and t.archived_at is null
       left join campaigns g on g.workspace_id=$1 and g.id=x.campaign_id
       left join memberships s on s.workspace_id=$1 and s.user_id=x.staff order by x.at,x.id limit ${rowLimit + 1}`,
    factValues(workspace, member.time_zone, period),
  );
  return table(
    [
      'order',
      ...(names ? ['customer'] : []),
      'item',
      'kind',
      'paid_at',
      'currency',
      'amount',
      'refunded',
      'net',
      'credited_to',
      'team',
      'channel',
      'source',
      'campaign',
      'recorded',
      'reference',
    ],
    rows.map((row) => [
      row.id,
      ...(names ? [row.customer] : []),
      row.label,
      row.kind,
      row.at.toISOString(),
      row.currency,
      major(row.amount, row.currency),
      major(row.refunded, row.currency),
      major(row.amount - row.refunded, row.currency),
      row.staff,
      row.team,
      row.channel,
      row.journey ?? 'unknown',
      row.campaign,
      row.origin,
      row.reference,
    ]),
  );
};

const customers: Builder = async (tx, workspace, member, filters, full) => {
  const fields = await fieldsInUse(tx);
  // Without dates this is everyone, because a customer list for one week is rarely what somebody wants.
  const { rows } = await tx.query<{
    id: string;
    name: string;
    phones: string[];
    emails: string[];
    country: string | null;
    language: string | null;
    time_zone: string | null;
    fields: Record<string, FieldValue>;
    interests: string[];
    labels: string[];
    created_at: Date;
    last_at: Date | null;
    chats: number;
    deals: number;
    orders: number;
    net: { currency: string; net: number }[];
    marketing: string | null;
  }>(
    `select n.id,n.name,n.country,n.language,n.time_zone,n.interests,${labelNames('n')} labels,n.created_at,${valuesOf('n')} fields,
       array(select value from contact_identities i where i.workspace_id=$1 and i.contact_id=n.id and i.kind='phone' order by value) phones,
       array(select value from contact_identities i where i.workspace_id=$1 and i.contact_id=n.id and i.kind='email' order by value) emails,
       c.last_at,c.chats,c.deals,coalesce(o.orders,0) orders,coalesce(o.net,'[]'::json) net,
       ${marketingIn('select unnest(c.ids)')} marketing
     from contacts n join lateral (select max(coalesce(c.last_message_at,c.created_at)) last_at,count(*)::int chats,array_agg(c.id) ids,
         sum((select count(*) from opportunities p where p.workspace_id=$1 and p.conversation_id=c.id))::int deals
       from conversations c where c.workspace_id=$1 and c.contact_id=n.id and ${inScope('c')}
         and ($4::text is null or c.channel=$4) and ($5::text is null or c.team_id::text=$5 or ($5='none' and ${teamOf('c')} is null))) c on c.chats>0
     left join lateral (select sum(k)::int orders,json_agg(json_build_object('currency',currency,'net',net) order by currency) net from (
         select q.currency,count(*) k,sum(q.amount-o.refunded)::float8 net from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
           join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
         where o.workspace_id=$1 and p.conversation_id=any(c.ids) and o.settled_at is not null group by q.currency) s) o on true
     where n.workspace_id=$1 and ($2::date is null or n.created_at>=$2::date::timestamp at time zone $6)
       and ($3::date is null or n.created_at<($3::date+1)::timestamp at time zone $6)
     order by n.created_at,n.id limit ${rowLimit + 1}`,
    [
      workspace,
      filters.from ?? null,
      filters.through ?? null,
      filters.channel ?? null,
      filters.team ?? null,
      member.time_zone,
    ],
  );
  return table(
    [
      'customer_id',
      'name',
      'phones',
      'emails',
      'country',
      'language',
      'time_zone',
      'interests',
      'labels',
      'first_seen',
      'last_message',
      'conversations',
      'opportunities',
      'paid_orders',
      'net_receipts',
      'marketing_consent',
      ...fields.map(({ key }) => key),
    ],
    rows.map((row) => [
      row.id,
      row.name,
      // The quote keeps a spreadsheet from reading a number that starts with a plus as a sum.
      row.phones.map((value) => (full ? value : maskPhone(value))).join(' / '),
      row.emails.map((value) => (full ? value : maskEmail(value))).join(' / '),
      row.country,
      row.language,
      row.time_zone,
      row.interests.join(' / '),
      row.labels.join(' / '),
      row.created_at.toISOString(),
      row.last_at?.toISOString(),
      row.chats,
      row.deals,
      row.orders,
      row.net.map(({ currency, net }) => `${currency} ${major(net, currency)}`).join(' / '),
      row.marketing ?? 'none',
      ...fields.map(({ key, options }) => {
        const value = row.fields[key];
        return options.find((option) => option.value === value)?.en ?? value;
      }),
    ]),
  );
};

async function staffFile(
  actor: string,
  workspace: string,
  filters: z.infer<z.ZodObject<typeof filterShape>>,
) {
  const report = await overview(actor, workspace, filters);
  const share = (part: number, whole: number) => (whole ? (part / whole).toFixed(4) : null);
  return table(
    [
      'person',
      'first_replies',
      'median_first_reply_seconds',
      'mean_first_reply_seconds',
      'waiting_now',
      'opportunities',
      'excluded',
      'qualified',
      'paid_within_30_days',
      'still_inside_30_days',
      'conversion',
      'paid_orders',
      'repeat_orders',
      'refunded_orders',
      'currency',
      'net_receipts',
      'currencies_without_a_rate',
      'replies_sent',
      'replies_judged',
      'replies_with_an_error',
      'surveys_asked',
      'surveys_answered',
      'positive_share',
    ],
    report.staff.map((row) => [
      row.staffName ?? 'nobody credited',
      row.replies,
      row.medianSeconds === null ? null : Math.round(row.medianSeconds),
      row.meanSeconds === null ? null : Math.round(row.meanSeconds),
      row.unanswered,
      row.opportunities,
      row.excluded,
      row.qualified,
      row.converted,
      row.provisional,
      share(row.converted, row.qualified),
      row.orders,
      row.repeatOrders,
      row.refundedOrders,
      row.receipts.currency,
      major(row.receipts.netMinor, row.receipts.currency),
      row.receipts.missing.join(' / '),
      row.quality.sent,
      row.quality.judged,
      row.quality.wrong,
      row.satisfaction.asked,
      row.satisfaction.answered,
      share(row.satisfaction.positive, row.satisfaction.answered),
    ]),
  );
}

/** Builds as the person who asked, so the file holds only what they could have read on the screen. */
export async function buildExport({ workspace_id: workspace, subject: id }: Job) {
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{
      kind: AnyKind;
      filters: z.infer<z.ZodObject<typeof filterShape>>;
      full_contacts: boolean;
      requested_by: string;
      part: number;
      after_file: string | null;
    }>(
      "select kind,filters,full_contacts,requested_by,part,after_file from exports where id=$1 and state='waiting'",
      [id],
    ),
  );
  const asked = rows[0];
  if (!asked) return;
  const fail = () =>
    scoped('', workspace, (tx) =>
      tx.query("update exports set state='failed' where id=$1 and state='waiting'", [id]),
    );
  const { kind } = asked;
  let made: { bytes: Buffer; rows: number };
  let next: string | undefined;
  try {
    if (kind === 'business') {
      const look = await platformLook();
      const found = await scoped(asked.requested_by, workspace, async (tx) => {
        if ((await membership(tx, workspace, asked.requested_by)).role !== 'owner')
          throw new ClientError(403, 'denied');
        return asked.part === 1
          ? { records: await writeRecords(tx, look), ...(await filesAfter(tx, null)) }
          : { records: null, ...(await filesAfter(tx, asked.after_file)) };
      });
      made = found.records ?? (await writeFiles(workspace, found.files));
      // The first part holds the records, so its files all still wait.
      if (found.records ? found.files.length : found.more) next = found.records ? '' : found.files.at(-1)!.id;
    } else {
      const written = await scoped(asked.requested_by, workspace, async (tx) => {
        const member = await membership(tx, workspace, asked.requested_by);
        if (!kindsFor(member).includes(kind)) throw new ClientError(403, 'denied');
        if (kind === 'staff') return null;
        const build = kind === 'sales' ? sales : customers;
        return build(tx, workspace, member, asked.filters, asked.full_contacts && member.role === 'owner');
      });
      const { text, rows } = written ?? (await staffFile(asked.requested_by, workspace, asked.filters));
      made = { bytes: Buffer.from(text, 'utf8'), rows };
    }
  } catch (error) {
    // Someone who has left, or a file nobody could open, will not get better by trying again.
    if (error instanceof ClientError || error instanceof PermanentFailure) {
      await fail();
      return;
    }
    throw error;
  }
  const { bytes } = made;
  const key = objectKey(workspace, id);
  // A try that stopped half way may have left the file behind.
  await objectStore().remove(key);
  await objectStore().put(key, bytes, kind === 'business' ? 'application/zip' : 'text/csv; charset=utf-8');
  await scoped('', workspace, async (tx) => {
    const { rows: kept } = await tx.query(
      `update exports set state='ready',rows=$2,byte_count=$3,ready_at=now(),expires_at=now()+interval '${lifetimeHours} hours'
       where id=$1 and state='waiting' returning id`,
      [id, made.rows, bytes.byteLength],
    );
    if (kept.length && next !== undefined)
      await nextPart(tx, workspace, asked.requested_by, asked.part + 1, next || undefined);
    // Discarded while it was being written, so it goes at once.
    await enqueue(tx, workspace, 'export.expire', id, kept.length ? lifetimeHours * 3600 : 0);
  });
}

export async function expireExport({ workspace_id: workspace, subject: id }: Job) {
  await objectStore().remove(objectKey(workspace, id));
  await scoped('', workspace, (tx) => tx.query("update exports set state='gone' where id=$1", [id]));
}

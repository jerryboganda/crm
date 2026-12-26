import { z } from 'zod';
import {
  audit,
  auditAll,
  inScope,
  isColleague,
  membership,
  readsInbox,
  requireConversation,
  requireLead,
  worksInbox,
} from './access.ts';
import { addEntry, type CaseChanges, holdChat, holdSales, releaseSales } from './case-hold.ts';
import { checkoutRef } from './connector.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { cursor, encodeCursor } from './inbox.ts';
import { notify } from './routing.ts';
import { dueOf, when } from './tasks.ts';
import { seen } from './views.ts';

/** What the app itself knows a case to be about. Every other category is the business's own. */
export type CaseKind = 'payment' | 'sign-in' | 'activation' | 'refund' | 'complaint' | 'other';
export type CaseCategory = {
  id: string;
  kind: CaseKind | null;
  en: string;
  ar: string;
  hidden: boolean;
};
export const caseStatuses = ['open', 'waiting', 'closed'] as const;
export type CaseStatus = (typeof caseStatuses)[number];
export type CustomerCase = {
  id: string;
  category: string;
  status: CaseStatus;
  owner_id: string | null;
  owner: string | null;
  due_at: string;
  /** The app opened it, because a paid order was not given in time. */
  late: boolean;
  /** The agent opened it, from what the customer wrote. */
  agent: boolean;
  opened_by: string | null;
  opened_at: string;
  closed_at: string | null;
  order: { ref: string; name: string } | null;
  conversation: string;
  contact: string;
  customer: string;
  /** Whether the reader may open the chat. Whoever has the case may not always. */
  open: boolean;
  /** What was written and changed, newest first. */
  entries: {
    id: string;
    at: string;
    /** Null when the app did it. */
    by: string | null;
    note: string | null;
    /** An owner stands here by name, and a category by its id. */
    changes: CaseChanges;
  }[];
};

export const listCategories = async (tx: Transaction) =>
  (
    await tx.query<CaseCategory>(
      `select id,kind,name_en en,name_ar ar,hidden_at is not null hidden from case_categories order by position,id`,
    )
  ).rows;

/** A case is open to whoever may read its chat, and to the person who was given it. `$1` is the reader. */
const readable = `(${inScope('c')} or k.owner_id=$1)`;
const named = (table: string, person: string) =>
  `(select m.name from memberships m where (m.workspace_id,m.user_id)=(${table}.workspace_id,${person}))`;

async function casesWhere(tx: Transaction, actor: string, where: string, values: unknown[], rest: string) {
  const { rows } = await tx.query<Omit<CustomerCase, 'entries'> & { due: string; closed: string | null }>(
    `select k.id,k.category_id category,k.status,k.owner_id,${named('k', 'k.owner_id')} "owner",k.due_at,
       coalesce(k.cause='late',false) late,coalesce(k.cause='agent',false) agent,${named('k', 'k.opened_by')} opened_by,k.opened_at,k.closed_at,
       (select json_build_object('ref',o.ref,'name',q.name) from orders o join quotes q
         on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) where (o.workspace_id,o.ref)=(k.workspace_id,k.ref)) "order",
       k.conversation_id conversation,n.id contact,n.name customer,${inScope('c')} open
     from customer_cases k join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
       join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
     where ${readable} and ${where} ${rest}`,
    [actor, ...values],
  );
  const { rows: entries } = await tx.query<CustomerCase['entries'][number] & { case_id: string }>(
    `select e.case_id,e.id,e.at,${named('e', 'e.actor')} "by",e.note,
       case when e.changes ? 'owner' then e.changes||jsonb_build_object('owner',jsonb_build_array(
         ${named('e', "e.changes->'owner'->>0")},${named('e', "e.changes->'owner'->>1")})) else e.changes end changes
     from case_entries e where e.case_id=any($1::uuid[]) order by e.at desc,e.id`,
    [rows.map(({ id }) => id)],
  );
  return rows.map((row): CustomerCase => ({
    ...row,
    entries: entries.filter((entry) => entry.case_id === row.id).map(({ case_id: _, ...entry }) => entry),
  }));
}

/** What is and was wrong for one customer, what is open first. */
export const casesOf = (tx: Transaction, contact: string, actor: string) =>
  casesWhere(tx, actor, 'c.contact_id=$2', [contact], "order by k.status='closed',k.due_at,k.id limit 50");

export const caseFilters = z
  .object({
    /** Those that wait for me, every open one I may see, or those that are over. */
    view: z.enum(['mine', 'open', 'closed']).default('mine'),
    cursor: cursor.optional(),
  })
  .strict();
const page = 50;

export function readCases(actor: string, workspace: string, filters: z.infer<typeof caseFilters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (!readsInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      await seen(tx, workspace, actor, 'list', 'cases');
      const closed = filters.view === 'closed';
      const [column, after] = closed ? ['k.closed_at', '<'] : ['k.due_at', '>'];
      const rows = await casesWhere(
        tx,
        actor,
        `(k.status='closed')=$2 and ($3::boolean or k.owner_id=$1 or k.owner_id is null)
           and ($4::timestamptz is null or (${column},k.id)${after}($4::timestamptz,$5::uuid))`,
        [closed, filters.view !== 'mine', filters.cursor?.[0] ?? null, filters.cursor?.[1] ?? null],
        `order by ${column} ${closed ? 'desc' : ''},k.id ${closed ? 'desc' : ''} limit ${page + 1}`,
      );
      const shown = rows.slice(0, page);
      const last = shown.at(-1);
      const { rows: at } =
        rows.length > page && last
          ? await tx.query<{ at: string }>(
              `select to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at from customer_cases k where k.id=$1`,
              [last.id],
            )
          : { rows: [] };
      return { rows: shown, next: at[0] && last ? encodeCursor(at[0].at, last.id) : null };
    },
    'case.view',
  );
}

/** Open cases that wait for this person: their own, and those that nobody has and they may take. */
export const waitingCases = async (tx: Transaction, actor: string) =>
  (
    await tx.query<{ count: number; overdue: number }>(
      `select count(*)::int count,count(*) filter(where k.due_at<now())::int overdue from customer_cases k
         join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
       where k.status<>'closed' and (k.owner_id=$1 or (k.owner_id is null and ${inScope('c')}))`,
      [actor],
    )
  ).rows[0];

const note = z.string().trim().min(1).max(4000);
const owner = z.string().min(1).max(100).nullable();
export const caseAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('open'),
      /** What it is about: a chat, a customer or one order. */
      conversation: uuid.optional(),
      contact: uuid.optional(),
      ref: checkoutRef.optional(),
      category: uuid,
      note,
      due: when,
      /** Left out, it belongs to whoever opens it. Null leaves it for anyone who may read the chat. */
      owner: owner.optional(),
    })
    .strict()
    .refine(({ conversation, contact, ref }) => [conversation, contact, ref].filter(Boolean).length === 1),
  z
    .object({
      action: z.literal('update'),
      case: uuid,
      category: uuid.optional(),
      status: z.enum(caseStatuses).optional(),
      due: when.optional(),
      owner: owner.optional(),
      note: note.optional(),
    })
    .strict()
    // Closing a case says how it ended, and opening it again says why.
    .refine(({ status, note }) => status !== 'closed' || note),
]);
type CaseAction = z.infer<typeof caseAction>;

/** The chat a case is about, locked, with a customer who is still here. */
async function chatFor(
  tx: Transaction,
  { conversation, contact, ref }: Extract<CaseAction, { action: 'open' }>,
) {
  const { rows } = await tx.query<{ id: string }>(
    ref
      ? `select p.conversation_id id from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
           join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id) where o.ref=$1`
      : contact
        ? `select c.id from conversations c where c.contact_id=$1 and ${inScope('c')}
             order by coalesce(c.last_message_at,c.created_at) desc,c.id limit 1`
        : 'select $1::uuid id',
    [ref ?? contact ?? conversation],
  );
  const subject = (ref ?? contact ?? conversation)!;
  if (!rows[0]) throw new ClientError(404, 'missing', { subject });
  await requireConversation(tx, rows[0].id);
  const { rows: here } = await tx.query(
    `select 1 from contacts n where n.id=(select contact_id from conversations where id=$1) and n.erased_at is null
     for key share`,
    [rows[0].id],
  );
  if (!here.length) throw new ClientError(404, 'missing', { subject });
  return rows[0].id;
}

/** Anybody who answers customers may work on a case, also without its chat. Giving it to them shows them the case only. */
async function requireWorker(tx: Transaction, workspace: string, who: string) {
  const { rows } = await tx.query(
    `select 1 from memberships m where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null
       and m.role<>'finance' and ${isColleague('m')} for share`,
    [workspace, who],
  );
  if (!rows.length) throw new ClientError(404, 'missing');
}

async function requireCategory(tx: Transaction, id: string) {
  const { rows } = await tx.query(
    'select 1 from case_categories where id=$1 and hidden_at is null for share',
    [id],
  );
  if (!rows.length) throw new ClientError(409, 'categoryHidden');
}

const ahead = (due: string) => {
  if (Date.parse(due) <= Date.now()) throw new ClientError(400, 'past');
  return due;
};

/** Somebody whose last open case in this chat is over, or is somebody else's now, has no news of it to read. */
const settleNotices = (tx: Transaction, conversation: string, person: string | null) =>
  tx.query(
    `update notifications n set read_at=now() where n.conversation_id=$1 and n.kind='case' and n.read_at is null
       and n.user_id=$2 and not exists (select 1 from customer_cases k
         where k.conversation_id=$1 and k.owner_id=$2 and k.status<>'closed')`,
    [conversation, person],
  );

async function openCase(
  tx: Transaction,
  workspace: string,
  zone: string,
  actor: string,
  action: Extract<CaseAction, { action: 'open' }>,
) {
  const conversation = await chatFor(tx, action);
  const due = ahead(dueOf(action.due, zone));
  await requireCategory(tx, action.category);
  const who = action.owner === undefined ? actor : action.owner;
  if (who && who !== actor) await requireWorker(tx, workspace, who);
  const id = crypto.randomUUID();
  await tx.query(
    `insert into customer_cases (workspace_id,id,category_id,conversation_id,ref,owner_id,due_at,opened_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [workspace, id, action.category, conversation, action.ref ?? null, who, due, actor],
  );
  await addEntry(tx, workspace, id, actor, { note: action.note });
  await holdSales(tx, conversation);
  if (who && who !== actor) await notify(tx, workspace, [who], 'case', conversation);
  await audit(tx, workspace, actor, 'case.opened', id, { after: { status: 'open', owner: who } });
  return { id };
}

async function updateCase(
  tx: Transaction,
  workspace: string,
  zone: string,
  actor: string,
  action: Extract<CaseAction, { action: 'update' }>,
) {
  const { rows: about } = await tx.query<{ chat: string }>(
    'select conversation_id chat from customer_cases where id=$1',
    [action.case],
  );
  if (!about[0] || !(await holdChat(tx, about[0].chat)))
    throw new ClientError(404, 'missing', { subject: action.case });
  const { rows } = await tx.query<{
    conversation_id: string;
    category_id: string;
    status: CaseStatus;
    owner_id: string | null;
    due_at: Date;
  }>(
    `select k.conversation_id,k.category_id,k.status,k.owner_id,k.due_at from customer_cases k
       join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
       join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id) and n.erased_at is null
     where k.id=$2 and ${readable} for update of k`,
    [actor, action.case],
  );
  const now = rows[0];
  if (!now) throw new ClientError(404, 'missing', { subject: action.case });
  const { status = now.status, owner = now.owner_id, category = now.category_id } = action;
  const before = now.due_at.toISOString();
  const asked = action.due ? new Date(dueOf(action.due, zone)).toISOString() : before;
  // A form shows whole minutes, so the same minute is the same time.
  const due = asked.slice(0, 16) === before.slice(0, 16) ? before : asked;
  const changes: CaseChanges = {
    ...(status !== now.status && { status: [now.status, status] }),
    ...(owner !== now.owner_id && { owner: [now.owner_id, owner] }),
    ...(due !== before && { due: [before, due] }),
    ...(category !== now.category_id && { category: [now.category_id, category] }),
  };
  // Somebody closed it while this was written. Only opening it again changes a case that is over.
  if (now.status === 'closed' && (!changes.status || !action.note)) throw new ClientError(409, 'caseClosed');
  if (!action.note && !Object.keys(changes).length) return { id: action.case };
  if (changes.due) ahead(due);
  if (changes.category) await requireCategory(tx, category);
  if (changes.owner && owner && owner !== actor) await requireWorker(tx, workspace, owner);
  await tx.query(
    `update customer_cases set status=$2,owner_id=$3,due_at=case when $4::boolean then $5::timestamptz else due_at end,
       category_id=$6,updated_at=now(),closed_at=case when $2='closed' then now() end where id=$1`,
    [action.case, status, owner, !!changes.due, due, category],
  );
  await addEntry(tx, workspace, action.case, actor, { note: action.note, changes });
  if (changes.owner || status === 'closed') await settleNotices(tx, now.conversation_id, now.owner_id);
  if (changes.owner && owner && owner !== actor && status !== 'closed')
    await notify(tx, workspace, [owner], 'case', now.conversation_id);
  if (changes.status) {
    if (status === 'closed') await releaseSales(tx, workspace, now.conversation_id);
    else if (now.status === 'closed') await holdSales(tx, now.conversation_id);
  }
  const name = !changes.status
    ? 'changed'
    : status === 'closed'
      ? 'closed'
      : now.status === 'closed'
        ? 'reopened'
        : 'changed';
  await audit(tx, workspace, actor, `case.${name}`, action.case, {
    before: { status: now.status, owner: now.owner_id, due: before },
    after: { status, owner, due },
  });
  return { id: action.case };
}

export function actCase(actor: string, workspace: string, action: CaseAction) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role, time_zone } = await membership(tx, workspace, actor);
      if (!worksInbox(role)) throw new ClientError(403, 'denied');
      return action.action === 'open'
        ? openCase(tx, workspace, time_zone, actor, action)
        : updateCase(tx, workspace, time_zone, actor, action);
    },
    `case.${action.action}`,
  );
}

/** The open cases of somebody who left wait for anyone who may read their chats. */
export async function releaseCases(tx: Transaction, workspace: string, actor: string, member: string) {
  const { rows } = await tx.query<{ id: string }>(
    `update customer_cases set owner_id=null,updated_at=now() where owner_id=$1 and status<>'closed' returning id`,
    [member],
  );
  for (const { id } of rows) await addEntry(tx, workspace, id, actor, { changes: { owner: [member, null] } });
  await auditAll(
    tx,
    workspace,
    actor,
    'case.released',
    rows.map(({ id }) => ({ subject: id, detail: { before: { owner: member }, after: { owner: null } } })),
  );
}

export type CaseSettings = { mayEdit: boolean; categories: CaseCategory[] };
const word = z.string().trim().min(1).max(60);
export const categoryAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), en: word, ar: word }).strict(),
  z.object({ action: z.literal('save'), id: uuid, en: word, ar: word }).strict(),
  z.object({ action: z.literal('hide'), id: uuid }).strict(),
  z.object({ action: z.literal('show'), id: uuid }).strict(),
]);
const mostCategories = 24;

async function changeCategory(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: z.infer<typeof categoryAction>,
) {
  // One change at a time, or two people could each hide the last category that the other left.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,72072))', [workspace]);
  const all = await listCategories(tx);
  const one = 'id' in action ? all.find(({ id }) => id === action.id) : undefined;
  if ('id' in action && !one) throw new ClientError(404, 'missing');
  if (action.action === 'add' || action.action === 'save') {
    const { en, ar } = action;
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    if (all.some((other) => other !== one && (same(other.en, en) || same(other.ar, ar))))
      throw new ClientError(409, 'categoryNameTaken');
    if (one) {
      await tx.query('update case_categories set name_en=$2,name_ar=$3 where id=$1', [one.id, en, ar]);
      return audit(tx, workspace, actor, 'case_category.renamed', one.id, {
        before: { en: one.en, ar: one.ar },
        after: { en, ar },
      });
    }
    if (all.length >= mostCategories) throw new ClientError(409, 'categoryLimit');
    const id = crypto.randomUUID();
    await tx.query(
      `insert into case_categories (workspace_id,id,name_en,name_ar,position)
       select $1,$2,$3,$4,coalesce(max(position),0)+1 from case_categories`,
      [workspace, id, en, ar],
    );
    return audit(tx, workspace, actor, 'case_category.added', id, { after: { en, ar } });
  }
  const hide = action.action === 'hide';
  if (one!.hidden === hide) return;
  if (hide && !all.some((other) => other !== one && !other.hidden))
    throw new ClientError(409, 'categoryNeeded');
  await tx.query('update case_categories set hidden_at=case when $2::boolean then now() end where id=$1', [
    one!.id,
    hide,
  ]);
  await audit(tx, workspace, actor, `case_category.${hide ? 'hidden' : 'shown'}`, one!.id);
}

export function caseCategories(
  actor: string,
  workspace: string,
  action?: z.infer<typeof categoryAction>,
): Promise<CaseSettings> {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { mayEdit } = await requireLead(tx, workspace, actor);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await changeCategory(tx, workspace, actor, action);
      }
      return { mayEdit, categories: await listCategories(tx) };
    },
    'case.categories',
  );
}
